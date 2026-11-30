// the health checks of the metrics API's own dependencies
import type { HealthCheck } from '@data-fair/lib-express'
import mongo from '#mongo'

export const ownChecks = (): HealthCheck[] => [
  { name: 'mongodb', fn: async () => { await mongo.db.command({ ping: 1 }) } }
]
