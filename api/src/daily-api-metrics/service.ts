import type { Account } from '@data-fair/lib-express/session.js'
import type { DailyApiMetric } from '#types'
import type { AggQuery, AggResult, AggRowsResult } from '#doc'

import { camelCase } from 'camel-case'
import dayjs from 'dayjs'
import dayjsUtc from 'dayjs/plugin/utc.js'
import mongo from '#mongo'

dayjs.extend(dayjsUtc)

export const list = async (account: Account) => {
  const query: Record<string, string> = {
    'owner.type': account.type,
    'owner.id': account.id
  }
  if (account.department) {
    query['owner.department'] = account.department
  }
  const results = (await mongo.dailyApiMetrics
    .find(query)
    .sort({ day: 1 })
    .limit(10000)
    .toArray()) as DailyApiMetric[]
  return results
}

// the accounts whose metrics are aggregated: the active account, or with showAll (super admin
// only, checked by the router) every account, optionally restricted to the owner filter
const ownerMatch = (account: Account, query: AggQuery) => {
  if (query.showAll !== 'true') {
    const $match: Record<string, any> = { 'owner.type': account.type, 'owner.id': account.id }
    if (account.department) $match['owner.department'] = account.department
    return $match
  }
  if (!query.owner) return {}
  const owners = Array.isArray(query.owner) ? query.owner : [query.owner]
  return {
    $or: owners.map(owner => {
      const [type, id, department] = owner.split(':')
      const filter: Record<string, string> = { 'owner.type': type, 'owner.id': id }
      if (department) filter['owner.department'] = department
      return filter
    })
  }
}

// like the traceability of the events service: a super admin reads the audience of a resource of any account
// without switching to it, the metrics of its current owner (the one of its last metric). The application of a
// refererApp filter is that resource too, it is the audience of the application's page in data-fair.
export const aggAccount = async (account: Account, adminMode: unknown, query: AggQuery): Promise<Account> => {
  if (!adminMode) return account
  let resource: { type: string, id: string } | undefined
  if (typeof query.resourceType === 'string' && typeof query.resourceId === 'string') resource = { type: query.resourceType, id: query.resourceId }
  else if (typeof query.refererApp === 'string') resource = { type: 'applications', id: query.refererApp }
  if (!resource) return account
  const metric = await mongo.dailyApiMetrics.findOne(
    { 'resource.type': resource.type, 'resource.id': resource.id },
    { projection: { owner: 1 }, sort: { day: -1 } }
  )
  return (metric?.owner as Account | undefined) ?? account
}

const aggMatch = (account: Account, query: AggQuery) => {
  const $match: Record<string, any> = ownerMatch(account, query)

  if (query.start) $match.day = { $gte: query.start }
  if (query.end) $match.day = { ...$match.day, $lte: query.end }
  if (query.statusClass) $match.statusClass = query.statusClass
  if (query.userClass) $match.userClass = Array.isArray(query.userClass) ? { $in: query.userClass } : query.userClass
  if (query.operationTrack) $match.operationTrack = query.operationTrack
  if (query.resourceType) $match['resource.type'] = query.resourceType
  if (query.resourceId) $match['resource.id'] = Array.isArray(query.resourceId) ? { $in: query.resourceId } : query.resourceId
  if (query.refererDomain) $match.refererDomain = Array.isArray(query.refererDomain) ? { $in: query.refererDomain } : query.refererDomain
  if (query.refererApp) $match.refererApp = Array.isArray(query.refererApp) ? { $in: query.refererApp } : query.refererApp
  if (query.refererCategory) {
    const refererCategories = Array.isArray(query.refererCategory) ? query.refererCategory : [query.refererCategory]
    // legacy data recorded before refererCategory was introduced has no such field, treat it as 'other'
    $match.refererCategory = { $in: refererCategories.includes('other') ? [...refererCategories, null] : refererCategories }
  }
  return $match
}

export const agg = async (account: Account, query: AggQuery) => {
  const $match = aggMatch(account, query)

  const $group: Record<string, any> = {
    _id: {},
    count: { $sum: 1 },
    nbRequests: { $sum: '$nbRequests' },
    bytes: { $sum: '$bytes' },
    duration: { $sum: '$duration' }
  }

  const seriesKey = []
  const split = query.split ?? ['day']
  for (const part of split) {
    // TODO: always require the split property ?
    if (part === 'refererApp') {
      $match.refererApp = { $ne: null }
    }
    if (part === 'resource') {
      $group._id.resourceType = '$resource.type'
      $group._id.resourceId = '$resource.id'
      $group.resource = { $last: '$resource' }
    } else if (part === 'owner') {
      // grouped by account, the departments of an organization are summed together
      $group._id.ownerType = '$owner.type'
      $group._id.ownerId = '$owner.id'
    } else {
      if (part !== 'day') seriesKey.push(camelCase(part))
      // legacy data recorded before refererCategory was introduced has no such field, group it with 'other'
      $group._id[camelCase(part)] = part === 'refererCategory' ? { $ifNull: ['$' + part, 'other'] } : '$' + part
    }
  }

  const pipeline = [
    { $match },
    { $group },
    { $sort: { '_id.day': 1 } }
  ]
  const aggResult = await mongo.dailyApiMetrics.aggregate(pipeline).toArray()
  const items = aggResult.map((r) => ({ ...r._id, ...r, meanDuration: r.duration / r.nbRequests }))
  const result: AggResult = {
    series: [],
    nbRequests: 0,
    bytes: 0
  }
  if (split[0] === 'day') {
    result.days = []
    if (items.length) {
      const start = query.start || items[0].day
      const end = query.end || items[items.length - 1].day
      let current = dayjs.utc(start)
      while (current.toISOString().slice(0, 10) <= end) {
        const day = current.toISOString().slice(0, 10)
        if (!result.days.includes(day)) result.days.push(day)
        current = current.add(1, 'days')
      }
    }
  }
  // the series by identity of their key, instead of a deep comparison with every series for every item
  const seriesById = new Map<string, AggResult['series'][number]>()
  for (const item of items) {
    const key = seriesKey.reduce((a, key) => { a[key] = item[key]; return a }, {} as Record<string, any>)
    const keyId = JSON.stringify([...seriesKey.map(k => item[k]), item.resourceType, item.resourceId, item.ownerType, item.ownerId])
    if (item.resource) key.resource = item.resource
    if (split.includes('owner')) key.owner = { type: item.ownerType, id: item.ownerId }
    let serie = seriesById.get(keyId)
    if (!serie) {
      serie = {
        key,
        nbRequests: 0,
        bytes: 0
      }
      result.series.push(serie)
      seriesById.set(keyId, serie)
    }
    serie.nbRequests += item.nbRequests
    serie.bytes += item.bytes
    result.nbRequests += item.nbRequests
    result.bytes += item.bytes
    if (split[0] === 'day') {
      serie.days = serie.days ?? {}
      serie.days[item.day] = { nbRequests: item.nbRequests, bytes: item.bytes, meanDuration: item.meanDuration }
    }
  }
  result.series.sort((s1, s2) => s2.nbRequests - s1.nbRequests)
  return result
}

/**
 * Same filters and splits as agg, but one flat row per group instead of series with a nested day map.
 * This is the shape served to AI agents, whose tools render rows as a markdown table.
 */
export const aggRows = async (account: Account, query: AggQuery): Promise<AggRowsResult> => {
  const $match = aggMatch(account, query)
  const split = query.split ?? ['day']
  const size = query.size ? Number(query.size) : 1000

  const $group: Record<string, any> = {
    _id: {},
    nbRequests: { $sum: '$nbRequests' },
    bytes: { $sum: '$bytes' },
    duration: { $sum: '$duration' }
  }
  for (const part of split) {
    if (part === 'refererApp') $match.refererApp = { $ne: null }
    if (part === 'resource') {
      $group._id.resourceType = '$resource.type'
      $group._id.resourceId = '$resource.id'
      $group.resourceTitle = { $last: '$resource.title' }
    } else if (part === 'owner') {
      $group._id.ownerType = '$owner.type'
      $group._id.ownerId = '$owner.id'
    } else {
      // legacy data recorded before refererCategory was introduced has no such field, group it with 'other'
      $group._id[part] = part === 'refererCategory' ? { $ifNull: ['$' + part, 'other'] } : '$' + part
    }
  }
  const $sort: Record<string, 1 | -1> = split.includes('day') ? { '_id.day': 1, nbRequests: -1 } : { nbRequests: -1 }

  const [result] = await mongo.dailyApiMetrics.aggregate([
    { $match },
    { $group },
    {
      $facet: {
        total: [{ $group: { _id: null, count: { $sum: 1 }, nbRequests: { $sum: '$nbRequests' }, bytes: { $sum: '$bytes' } } }],
        results: [{ $sort }, { $limit: size }]
      }
    }
  ]).toArray()

  const total = result?.total[0]
  // the rows are read by agents: whole bytes, a mean duration to the millisecond, not 17 digits of either
  return {
    nbRequests: total?.nbRequests ?? 0,
    bytes: Math.round(total?.bytes ?? 0),
    count: total?.count ?? 0,
    results: (result?.results ?? []).map((r: any) => {
      const row: AggRowsResult['results'][number] = { ...r._id, nbRequests: r.nbRequests, bytes: Math.round(r.bytes) }
      if (r.resourceTitle) row.resourceTitle = r.resourceTitle
      if (r.nbRequests) row.meanDuration = Math.round(r.duration / r.nbRequests * 1000) / 1000
      return row
    })
  }
}

export const getHistory = async (account: Account, query: { start: string, end: string }) => {
  const $match: Record<string, any> = {
    'owner.type': account.type,
    'owner.id': account.id,
    statusClass: 'ok',
    day: {
      $gte: query.start,
      $lte: query.end
    },
    operationTrack: { $in: ['readDataAPI', 'readDataFiles'] }
  }
  if (account.department) $match['owner.department'] = account.department

  const aggregate = [
    { $match },
    {
      $group: {
        _id: {
          day: '$day',
          userClass: '$userClass'
        },
        nbRequests: { $sum: { $cond: [{ $eq: ['$operationTrack', 'readDataAPI'] }, '$nbRequests', 0] } },
        nbFiles: { $sum: { $cond: [{ $eq: ['$operationTrack', 'readDataFiles'] }, '$nbRequests', 0] } }
      }
    },
    {
      $group: {
        _id: '$_id.day',
        nbRequests: { $sum: '$nbRequests' },
        nbFiles: { $sum: '$nbFiles' },
        nbRequestsAnonymous: { $sum: { $cond: [{ $eq: ['$_id.userClass', 'anonymous'] }, '$nbRequests', 0] } },
        nbRequestsOwner: { $sum: { $cond: [{ $eq: ['$_id.userClass', 'owner'] }, '$nbRequests', 0] } },
        nbRequestsExternal: { $sum: { $cond: [{ $eq: ['$_id.userClass', 'external'] }, '$nbRequests', 0] } },
        nbRequestsOwnerAPIKey: { $sum: { $cond: [{ $eq: ['$_id.userClass', 'ownerAPIKey'] }, '$nbRequests', 0] } },
        nbRequestsExternalAPIKey: { $sum: { $cond: [{ $eq: ['$_id.userClass', 'externalAPIKey'] }, '$nbRequests', 0] } },
        nbFilesAnonymous: { $sum: { $cond: [{ $eq: ['$_id.userClass', 'anonymous'] }, '$nbFiles', 0] } },
        nbFilesOwner: { $sum: { $cond: [{ $eq: ['$_id.userClass', 'owner'] }, '$nbFiles', 0] } },
        nbFilesExternal: { $sum: { $cond: [{ $eq: ['$_id.userClass', 'external'] }, '$nbFiles', 0] } }
      }
    },
    {
      $project: {
        _id: 0,
        day: '$_id',
        nbRequests: 1,
        nbFiles: 1,
        nbRequestsAnonymous: 1,
        nbRequestsOwner: 1,
        nbRequestsExternal: 1,
        nbRequestsOwnerAPIKey: 1,
        nbRequestsExternalAPIKey: 1,
        nbFilesAnonymous: 1,
        nbFilesOwner: 1,
        nbFilesExternal: 1
      }
    },
    { $sort: { day: -1 } }
  ]

  return await mongo.db.collection('daily-api-metrics').aggregate(aggregate).toArray()
}

export const getDataset = async (account: Account, query: { start: string, end: string }, datasetsId: string[]) => {
  const $match: Record<string, any> = {
    'owner.type': account.type,
    'owner.id': account.id,
    statusClass: 'ok',
    day: {
      $gte: query.start,
      $lte: query.end
    },
    operationTrack: { $in: ['readDataAPI', 'readDataFiles'] },
    'resource.type': 'datasets',
    'resource.id': { $in: datasetsId }
  }

  if (account.department) $match['owner.department'] = account.department

  const aggregate = [
    { $match },
    {
      $group: {
        _id: {
          datasetId: '$resource.id',
          userClass: '$userClass'
        },
        nbRequests: { $sum: { $cond: [{ $eq: ['$operationTrack', 'readDataAPI'] }, '$nbRequests', 0] } },
        nbFiles: { $sum: { $cond: [{ $eq: ['$operationTrack', 'readDataFiles'] }, '$nbRequests', 0] } },
        title: { $last: '$resource.title' }
      }
    },
    {
      $group: {
        _id: '$_id.datasetId',
        title: { $last: '$title' },
        nbRequests: { $sum: '$nbRequests' },
        nbFiles: { $sum: '$nbFiles' },
        nbRequestsAnonymous: { $sum: { $cond: [{ $eq: ['$_id.userClass', 'anonymous'] }, '$nbRequests', 0] } },
        nbRequestsOwner: { $sum: { $cond: [{ $eq: ['$_id.userClass', 'owner'] }, '$nbRequests', 0] } },
        nbRequestsExternal: { $sum: { $cond: [{ $eq: ['$_id.userClass', 'external'] }, '$nbRequests', 0] } },
        nbRequestsOwnerAPIKey: { $sum: { $cond: [{ $eq: ['$_id.userClass', 'ownerAPIKey'] }, '$nbRequests', 0] } },
        nbRequestsExternalAPIKey: { $sum: { $cond: [{ $eq: ['$_id.userClass', 'externalAPIKey'] }, '$nbRequests', 0] } },
        nbFilesAnonymous: { $sum: { $cond: [{ $eq: ['$_id.userClass', 'anonymous'] }, '$nbFiles', 0] } },
        nbFilesOwner: { $sum: { $cond: [{ $eq: ['$_id.userClass', 'owner'] }, '$nbFiles', 0] } },
        nbFilesExternal: { $sum: { $cond: [{ $eq: ['$_id.userClass', 'external'] }, '$nbFiles', 0] } }
      }
    },
    {
      $project: {
        _id: 0,
        id: '$_id',
        title: 1,
        nbRequests: 1,
        nbFiles: 1,
        nbRequestsAnonymous: 1,
        nbRequestsOwner: 1,
        nbRequestsExternal: 1,
        nbRequestsOwnerAPIKey: 1,
        nbRequestsExternalAPIKey: 1,
        nbFilesAnonymous: 1,
        nbFilesOwner: 1,
        nbFilesExternal: 1
      }
    },
    { $sort: { nbRequests: -1 } }
  ]

  const results = await mongo.db.collection('daily-api-metrics').aggregate(aggregate).toArray()
  return new Map(results.map(item => [item.id, item]))
}

export const getOrigin = async (account: Account, query: { start: string, end: string }) => {
  const $match: Record<string, any> = {
    'owner.type': account.type,
    'owner.id': account.id,
    statusClass: 'ok',
    day: {
      $gte: query.start,
      $lte: query.end
    },
    operationTrack: { $in: ['readDataAPI', 'readDataFiles'] }
  }
  if (account.department) $match['owner.department'] = account.department

  const apiCond = (userClass?: string) => {
    const conds: any[] = [{ $eq: ['$_id.operationTrack', 'readDataAPI'] }]
    if (userClass) conds.push({ $eq: ['$_id.userClass', userClass] })
    return { $sum: { $cond: [conds.length > 1 ? { $and: conds } : conds[0], '$nbRequests', 0] } }
  }
  const filesCond = (userClass?: string) => {
    const conds: any[] = [{ $eq: ['$_id.operationTrack', 'readDataFiles'] }]
    if (userClass) conds.push({ $eq: ['$_id.userClass', userClass] })
    return { $sum: { $cond: [conds.length > 1 ? { $and: conds } : conds[0], '$nbRequests', 0] } }
  }

  const aggregate = [
    { $match },
    {
      $group: {
        _id: {
          origin: '$refererDomain',
          userClass: '$userClass',
          operationTrack: '$operationTrack'
        },
        nbRequests: { $sum: '$nbRequests' }
      }
    },
    {
      $group: {
        _id: '$_id.origin',
        nbRequests: apiCond(),
        nbRequestsAnonymous: apiCond('anonymous'),
        nbRequestsOwner: apiCond('owner'),
        nbRequestsExternal: apiCond('external'),
        nbRequestsOwnerAPIKey: apiCond('ownerAPIKey'),
        nbRequestsExternalAPIKey: apiCond('externalAPIKey'),
        nbFiles: filesCond(),
        nbFilesAnonymous: filesCond('anonymous'),
        nbFilesOwner: filesCond('owner'),
        nbFilesExternal: filesCond('external'),
        nbFilesOwnerAPIKey: filesCond('ownerAPIKey'),
        nbFilesExternalAPIKey: filesCond('externalAPIKey')
      }
    },
    {
      $project: {
        _id: 0,
        origin: '$_id',
        nbRequests: 1,
        nbRequestsAnonymous: 1,
        nbRequestsOwner: 1,
        nbRequestsExternal: 1,
        nbRequestsOwnerAPIKey: 1,
        nbRequestsExternalAPIKey: 1,
        nbFiles: 1,
        nbFilesAnonymous: 1,
        nbFilesOwner: 1,
        nbFilesExternal: 1,
        nbFilesOwnerAPIKey: 1,
        nbFilesExternalAPIKey: 1
      }
    },
    { $sort: { nbRequests: -1 } }
  ]

  return await mongo.db.collection('daily-api-metrics').aggregate(aggregate).toArray()
}

export const getApp = async (account: Account, query: { start: string, end: string }, applicationsId: string[]) => {
  const $match: Record<string, any> = {
    'owner.type': account.type,
    'owner.id': account.id,
    statusClass: 'ok',
    day: {
      $gte: query.start,
      $lte: query.end
    },
    operationTrack: { $eq: 'openApplication' },
    'resource.type': 'applications',
    'resource.id': { $in: applicationsId }
  }
  if (account.department) $match['owner.department'] = account.department

  const aggregate = [
    { $match },
    {
      $group: {
        _id: {
          app: '$resource.id',
          userClass: '$userClass'
        },
        nbRequests: { $sum: '$nbRequests' },
        title: { $last: '$resource.title' }
      }
    },
    {
      $group: {
        _id: '$_id.app',
        title: { $last: '$title' },
        nbRequests: { $sum: '$nbRequests' },
        nbRequestsAnonymous: { $sum: { $cond: [{ $eq: ['$_id.userClass', 'anonymous'] }, '$nbRequests', 0] } },
        nbRequestsOwner: { $sum: { $cond: [{ $eq: ['$_id.userClass', 'owner'] }, '$nbRequests', 0] } },
        nbRequestsExternal: { $sum: { $cond: [{ $eq: ['$_id.userClass', 'external'] }, '$nbRequests', 0] } }
      }
    },
    {
      $project: {
        _id: 0,
        id: '$_id',
        title: 1,
        nbRequests: 1,
        nbFiles: 1,
        nbRequestsAnonymous: 1,
        nbRequestsOwner: 1,
        nbRequestsExternal: 1
      }
    },
    { $sort: { nbRequests: -1 } }
  ]

  const results = await mongo.db.collection('daily-api-metrics').aggregate(aggregate).toArray()
  return new Map(results.map(item => [item.id, item]))
}

export const getUserClass = async (account: Account, query: { start: string, end: string }) => {
  const $match: Record<string, any> = {
    'owner.type': account.type,
    'owner.id': account.id,
    statusClass: 'ok'
  }
  if (account.department) $match['owner.department'] = account.department

  // Calculate the previous period
  const startDate = new Date(query.start)
  const endDate = new Date(query.end)
  const durationInMs = endDate.getTime() - startDate.getTime()

  const previousEnd = new Date(startDate.getTime() - 86400000) // 1 day before current start
  const previousStart = new Date(previousEnd.getTime() - durationInMs)

  const aggregate = [
    { $match },
    {
      $facet: {
        current: [
          {
            $match: {
              day: {
                $gte: query.start,
                $lte: query.end
              }
            }
          },
          {
            $group: {
              _id: '$userClass',
              nbRequests: { $sum: '$nbRequests' }
            }
          },
          { $sort: { nbRequests: -1 } }
        ],
        previous: [
          {
            $match: {
              day: {
                $gte: previousStart.toISOString().split('T')[0],
                $lte: previousEnd.toISOString().split('T')[0]
              }
            }
          },
          {
            $group: {
              _id: '$userClass',
              nbRequests: { $sum: '$nbRequests' }
            }
          },
          { $sort: { nbRequests: -1 } }
        ]
      }
    }
  ]

  const result = await mongo.db.collection('daily-api-metrics').aggregate(aggregate).toArray()

  return {
    current: result[0]?.current || [],
    previous: result[0]?.previous || []
  }
}

export const getTotal = async (account: Account, query: { start: string; end: string }) => {
  const $match: Record<string, any> = {
    'owner.type': account.type,
    'owner.id': account.id,
    statusClass: 'ok'
  }
  if (account.department) $match['owner.department'] = account.department

  // Calculate the previous period
  const startDate = new Date(query.start)
  const endDate = new Date(query.end)
  const durationInMs = endDate.getTime() - startDate.getTime()

  const previousEnd = new Date(startDate.getTime() - 86400000)
  const previousStart = new Date(previousEnd.getTime() - durationInMs)

  const aggregate = [
    { $match },
    {
      $facet: {
        current: [
          {
            $match: {
              day: {
                $gte: query.start,
                $lte: query.end
              }
            }
          },
          {
            $group: {
              _id: '$operationTrack',
              nbRequests: { $sum: '$nbRequests' }
            }
          }
        ],
        previous: [
          {
            $match: {
              day: {
                $gte: previousStart.toISOString().split('T')[0],
                $lte: previousEnd.toISOString().split('T')[0]
              }
            }
          },
          {
            $group: {
              _id: '$operationTrack',
              nbRequests: { $sum: '$nbRequests' }
            }
          }
        ]
      }
    }
  ]

  const result = await mongo.db.collection('daily-api-metrics').aggregate(aggregate).toArray()

  if (result.length === 0) {
    return {
      current: { openApplication: 0, readDataAPI: 0, readDataFiles: 0 },
      previous: { openApplication: 0, readDataAPI: 0, readDataFiles: 0 }
    }
  }

  const ensureClasses = (data: Record<string, number>) => {
    const classes = ['openApplication', 'readDataAPI', 'readDataFiles']
    for (const cls of classes) if (!(cls in data)) data[cls] = 0
    return data
  }

  return {
    current: ensureClasses(
      Object.fromEntries(result[0].current.map(({ _id, nbRequests }: { _id: string; nbRequests: number }) => [_id, nbRequests]))
    ),
    previous: ensureClasses(
      Object.fromEntries(result[0].previous.map(({ _id, nbRequests }: { _id: string; nbRequests: number }) => [_id, nbRequests]))
    )
  }
}
