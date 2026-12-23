<template>
  <v-container data-iframe-height>
    <v-toolbar
      class="mb-4"
      height="auto"
      rounded
    >
      <!-- two rows when the super admin view is on: the owner filter under the period fields, as wide as them -->
      <div class="d-flex align-start flex-wrap w-100">
        <div class="d-flex flex-column">
          <div class="toolbar-row">
            <v-icon
              :icon="mdiCalendarRange"
              class="mx-4"
              color="primary"
              size="x-large"
            />
          </div>
          <div
            v-if="adminMode && showAll"
            class="toolbar-row"
          >
            <v-icon
              :icon="mdiShieldAccount"
              class="mx-4"
              color="admin"
              size="x-large"
            />
          </div>
        </div>
        <div class="d-flex flex-column period-fields">
          <div class="toolbar-row">
            <filter-period @update:model-value="(v: any) => periods = v" />
          </div>
          <div
            v-if="adminMode && showAll"
            class="toolbar-row"
          >
            <v-autocomplete
              v-model="owners"
              :loading="ownerLoading"
              :items="ownerItems"
              :label="t('owner')"
              variant="outlined"
              density="compact"
              color="admin"
              class="mr-4"
              clearable
              multiple
              chips
              closable-chips
            />
          </div>
        </div>
        <div class="toolbar-row flex-shrink-0">
          <chart-legend />
        </div>
        <div class="toolbar-row ml-auto mr-4 flex-shrink-0">
          <!-- super admin: the metrics of every account, optionally restricted to some owners -->
          <v-switch
            v-if="adminMode"
            v-model="showAll"
            :label="t('showAllAccounts')"
            color="admin"
            density="compact"
            class="ml-4 flex-grow-0 flex-shrink-0 text-admin text-no-wrap"
          />
          <!-- the export is built for the active account only, it does not follow the super admin view -->
          <v-btn
            v-if="!adminFilter.showAll"
            :prepend-icon="mdiTableArrowDown"
            :href="exportUrl"
            class="ml-4"
            color="primary"
            variant="elevated"
          >
            {{ t('export') }}
          </v-btn>
        </div>
      </div>
    </v-toolbar>
    <template v-if="periods">
      <template v-if="adminMode">
        <v-row
          v-if="showAll"
          class="mb-4"
          density="compact"
        >
          <chart-categories
            :title="t('chartTitles.apiCallsByOwner')"
            :filter="{ statusClass: 'ok', operationTrack: 'readDataAPI', ...adminFilter }"
            :periods="periods"
            :labels="ownerNames"
            category="owner"
            @update:agg="onOwnerAgg"
          />
          <chart-categories
            :title="t('chartTitles.downloadsByOwner')"
            :filter="{ statusClass: 'ok', operationTrack: 'readDataFiles', ...adminFilter }"
            :periods="periods"
            :labels="ownerNames"
            category="owner"
            @update:agg="onOwnerAgg"
          />
          <chart-categories
            :title="t('chartTitles.applicationOpeningsByOwner')"
            :filter="{ statusClass: 'ok', operationTrack: 'openApplication', ...adminFilter }"
            :periods="periods"
            :labels="ownerNames"
            category="owner"
            @update:agg="onOwnerAgg"
          />
        </v-row>

        <!-- super admin: every request whatever its status, its volume and its error rate -->
        <template v-if="showAll">
          <!-- without its aggregation, the chart below shows the error -->
          <v-row
            v-if="!statusClassFailed"
            density="compact"
          >
            <v-col
              v-for="(metric, i) in adminMetrics"
              :key="i"
              cols="12"
              sm="4"
            >
              <chart-simple-metric
                :value="metric.value"
                :title="metric.title"
                :subtitle="metric.subtitle"
                :loading="metric.loading"
                :trend="metric.trend"
                :invert-trend="metric.invertTrend"
              />
            </v-col>
          </v-row>
          <v-row
            class="mb-4"
            density="compact"
          >
            <chart-categories
              :title="t('chartTitles.requestsByStatusClass')"
              :filter="adminFilter"
              :periods="periods"
              :labels="statusClassLabels"
              category="statusClass"
              @update:agg="onStatusClassAgg"
              @error="statusClassFailed = true"
            />
            <chart-categories
              :title="t('chartTitles.bytesByOperationTrack')"
              :filter="adminFilter"
              :periods="periods"
              :labels="operationTrackLabels"
              category="operationTrack"
              metric="bytes"
            />
            <chart-categories
              :title="t('chartTitles.bytesByOwner')"
              :filter="adminFilter"
              :periods="periods"
              :labels="ownerNames"
              category="owner"
              metric="bytes"
              @update:agg="onOwnerAgg"
            />
          </v-row>
        </template>
      </template>

      <v-row density="compact">
        <chart-categories
          :title="t('chartTitles.downloadsByDataset')"
          :filter="{ statusClass: 'ok', operationTrack: 'readDataFiles', ...adminFilter }"
          :periods="periods"
          category="resource"
        />
        <chart-categories
          :title="t('chartTitles.apiCallsByDataset')"
          :filter="{ statusClass: 'ok', operationTrack: 'readDataAPI', ...adminFilter }"
          :periods="periods"
          category="resource"
          @update:agg="(v: any) => aggResultDataAPI = v"
          @error="failedOptions.dataset = true"
        />
        <chart-categories
          :title="t('chartTitles.applicationOpenings')"
          :filter="{ statusClass: 'ok', operationTrack: 'openApplication', ...adminFilter }"
          :periods="periods"
          category="resource"
        />
      </v-row>

      <v-toolbar
        class="my-4"
        height="auto"
        rounded
      >
        <v-icon
          :icon="mdiDatabase"
          class="mx-4"
          color="primary"
          size="x-large"
        />

        <!-- Dataset filter -->
        <v-autocomplete
          v-model="datasets"
          :loading="!aggResultDataAPI && !failedOptions.dataset"
          :items="datasetItems"
          :label="t('dataset')"
          variant="outlined"
          density="compact"
          max-width="400"
          class="mr-4 my-2"
          clearable
          multiple
        >
          <template #selection="{ internalItem, index }">
            <div
              v-if="index === 0"
              class="d-flex overflow-hidden"
            >
              <span class="text-truncate flex-grow-1">{{ internalItem.title }}</span>
              <span
                v-if="datasets.length > 1"
                class="text-grey text-body-small align-self-center ml-1"
              >
                (+{{ datasets.length - 1 }})
              </span>
            </div>
          </template>
        </v-autocomplete>

        <!-- Referrer domain filter -->
        <v-autocomplete
          v-model="refererDomains"
          :loading="refererDomainLoading"
          :items="refererDomainItems"
          :label="t('refererDomain')"
          variant="outlined"
          density="compact"
          max-width="400"
          class="mr-4 my-2"
          clearable
          multiple
        >
          <template #selection="{ internalItem, index }">
            <span
              v-if="index === 0"
              class="d-flex overflow-hidden"
            >
              <span class="text-truncate flex-grow-1">{{ internalItem.title }}</span>
              <span
                v-if="refererDomains.length > 1"
                class="text-grey text-body-small align-self-center ml-1"
              >(+{{ refererDomains.length - 1 }})</span>
            </span>
          </template>
        </v-autocomplete>

        <!-- User class filter -->
        <v-autocomplete
          v-model="userClasses"
          :loading="userClassLoading"
          :items="userClassItems"
          :label="t('userClass')"
          variant="outlined"
          density="compact"
          max-width="400"
          class="mr-4 my-2"
          clearable
          multiple
        >
          <template #selection="{ internalItem, index }">
            <span
              v-if="index === 0"
              class="d-flex overflow-hidden"
            >
              <span class="text-truncate flex-grow-1">{{ internalItem.title }}</span>

              <span
                v-if="userClasses.length > 1"
                class="text-grey text-body-small align-self-center ml-1"
              >(+{{ userClasses.length - 1 }})</span>
            </span>
          </template>
        </v-autocomplete>
      </v-toolbar>

      <audience-datasets
        :filter="baseFilter"
        :periods="periods"
        @update:referer-domain-agg="(v: any) => refererDomainChartAgg = v"
        @update:user-class-agg="(v: any) => userClassChartAgg = v"
        @error="category => failedOptions[category] = true"
      />
    </template>
  </v-container>
</template>

<i18n lang="yaml">
en:
  export: Export
  dataset: Dataset
  refererDomain: Origin site
  userClass: User category
  unknown: Unknown
  none: None
  onPreviousPeriod: "{value} over the previous period"
  chartTitles:
    downloadsByDataset: Downloads / dataset
    apiCallsByDataset: API calls / dataset
    applicationOpenings: Application openings
    apiCallsByOwner: API calls / owner
    downloadsByOwner: Downloads / owner
    applicationOpeningsByOwner: Application openings / owner
    requestsByStatusClass: Requests / status class
    bytesByOperationTrack: Volume / operation type
    bytesByOwner: Volume / owner
  owner: Owner
  showAllAccounts: Show every account
  adminMetrics:
    requests: requests (any status) | request (any status) | requests (any status)
    bytes: data volume served
    errorRate: of errors (4xx and 5xx)
  statusClasses:
    info: Information (1xx)
    ok: Success (2xx)
    redirect: Redirect (3xx)
    clientError: Client error (4xx)
    serverError: Server error (5xx)
  operationTracks:
    readDataAPI: API calls
    readDataFiles: Downloads
    openApplication: Applications
  userClasses:
    anonymous: Anonymous
    owner: Owner
    external: External user
    ownerAPIKey: Owner (API key)
    externalAPIKey: External user (API key)
fr:
  export: Exporter
  dataset: Jeu de données
  refererDomain: Site d'origine
  userClass: Catégorie d'utilisateur
  unknown: Inconnu
  none: Aucune
  onPreviousPeriod: "{value} sur la période précédente"
  chartTitles:
    downloadsByDataset: Téléchargements / jeu de données
    apiCallsByDataset: Appels API / jeu de données
    applicationOpenings: Ouvertures de visualisations
    apiCallsByOwner: Appels API / propriétaire
    downloadsByOwner: Téléchargements / propriétaire
    applicationOpeningsByOwner: Ouvertures de visualisations / propriétaire
    requestsByStatusClass: Requêtes / classe de statut
    bytesByOperationTrack: Volume / type d'opération
    bytesByOwner: Volume / propriétaire
  owner: Propriétaire
  showAllAccounts: Voir tous les comptes
  adminMetrics:
    requests: requête (tous statuts) | requête (tous statuts) | requêtes (tous statuts)
    bytes: volume de données servi
    errorRate: d'erreurs (4xx et 5xx)
  statusClasses:
    info: Information (1xx)
    ok: Succès (2xx)
    redirect: Redirection (3xx)
    clientError: Erreur client (4xx)
    serverError: Erreur serveur (5xx)
  operationTracks:
    readDataAPI: Appels d'API
    readDataFiles: Téléchargements
    openApplication: Visualisations
  userClasses:
    anonymous: Anonyme
    owner: Propriétaire
    external: Utilisateur externe
    ownerAPIKey: Propriétaire (clé d'API)
    externalAPIKey: Utilisateur externe (clé d'API)
</i18n>

<script setup lang="ts">
import formatBytes from '@data-fair/lib-vue/format/bytes.js'
import { useI18n } from 'vue-i18n'
import { fetchOwnerNames, ownerKey, parseOwnerKey } from '~/utils/owners'

const { t, te, locale } = useI18n()
const session = useSession()

const periods = ref<any>(null)
const aggResultDataAPI = ref<any>(null)
const datasets = useStringsArraySearchParam('datasets')
const refererDomains = useStringsArraySearchParam('refererDomains')
const userClasses = useStringsArraySearchParam('userClasses')
const fetchedRefererDomainAgg = ref<any>(null)
const fetchedUserClassAgg = ref<any>(null)
const refererDomainChartAgg = ref<any>(null)
const userClassChartAgg = ref<any>(null)
// without a value selected in it, the options of a filter are the series of its chart (same
// filter, same current period), they are not requested a second time
const refererDomainAgg = computed(() => refererDomains.value.length ? fetchedRefererDomainAgg.value : refererDomainChartAgg.value)
const userClassAgg = computed(() => userClasses.value.length ? fetchedUserClassAgg.value : userClassChartAgg.value)
// a filter whose chart failed has no options to wait for
const failedOptions = reactive({ dataset: false, refererDomain: false, userClass: false })
const fetchedRefererDomainLoading = ref(false)
const fetchedUserClassLoading = ref(false)
const refererDomainLoading = computed(() => refererDomains.value.length ? fetchedRefererDomainLoading.value : !refererDomainChartAgg.value && !failedOptions.refererDomain)
const userClassLoading = computed(() => userClasses.value.length ? fetchedUserClassLoading.value : !userClassChartAgg.value && !failedOptions.userClass)

const datasetItems = computed(() => {
  if (!aggResultDataAPI.value) return []
  return aggResultDataAPI.value.current.series
    .map((s: any) => ({ title: safeDecodeUriComponent(s.key.resource.title), value: s.key.resource.id, serie: s }))
})

const refererDomainItems = computed(() => {
  if (!refererDomainAgg.value) return []
  return refererDomainAgg.value.series.map((serie: any) => {
    const value = serie.key.refererDomain
    let title = value
    if (value === 'none') title = t('unknown')
    if (value === null || value === undefined) title = t('none')
    return { title, value }
  })
})

const userClassItems = computed(() => {
  if (!userClassAgg.value) return []
  return userClassAgg.value.series.map((serie: any) => {
    const value = serie.key.userClass
    return { title: te(`userClasses.${value}`) ? t(`userClasses.${value}`) : value, value }
  })
})

// super admin view: the metrics of every account, optionally restricted to some owners
const adminMode = computed(() => !!session.user.value?.adminMode)
const showAll = useBooleanSearchParam('showAll')
const owners = useStringsArraySearchParam('owners')
const ownerAgg = ref<any>(null)
const ownerLoading = ref(false)
const ownerNames = ref<Record<string, string>>({})

const adminFilter = computed(() => {
  if (!adminMode.value || !showAll.value) return {}
  const filter: Record<string, any> = { showAll: 'true' }
  if (owners.value.length) filter.owner = owners.value
  return filter
})

// the owners of the period, and the selected ones even without metrics on it (a shared url)
const ownerItems = computed(() => {
  const values = new Set<string>((ownerAgg.value?.series ?? []).map((serie: any) => ownerKey(serie.key.owner)))
  for (const value of owners.value) values.add(value)
  return [...values].map(value => {
    const owner = parseOwnerKey(value)
    return { title: ownerNames.value[ownerKey(owner)] ?? owner.id, value }
  })
})

// every owner displayed somewhere is resolved once, the unresolved ones keep their id as name
const requestedOwners = new Set<string>()
const resolveOwnerNames = async (keys: string[]) => {
  const missing = [...new Set(keys.map(key => ownerKey(parseOwnerKey(key))))].filter(key => !requestedOwners.has(key))
  if (!missing.length) return
  for (const key of missing) requestedOwners.add(key)
  ownerNames.value = { ...ownerNames.value, ...await fetchOwnerNames(missing.map(parseOwnerKey)) }
}
const onOwnerAgg = (agg: any) => resolveOwnerNames(
  [...agg.current.series, ...agg.previous.series].map((serie: any) => ownerKey(serie.key.owner))
)

watch(showAll, (value) => {
  if (!value) owners.value = []
})

const statusClassLabels = computed<Record<string, string>>(() => Object.fromEntries(
  ['info', 'ok', 'redirect', 'clientError', 'serverError'].map(key => [key, t(`statusClasses.${key}`)])
))

const operationTrackLabels = computed<Record<string, string>>(() => Object.fromEntries(
  ['readDataAPI', 'readDataFiles', 'openApplication'].map(key => [key, t(`operationTracks.${key}`)])
))

// totals by status class of the current and previous periods, whatever the status: the
// aggregation of the requests / status class chart, not requested a second time
const statusClassAgg = ref<{ current: any, previous: any } | null>(null)
const statusClassFailed = ref(false)
const onStatusClassAgg = (agg: any) => {
  statusClassAgg.value = agg
  statusClassFailed.value = false
}
watch([periods, adminFilter], () => { statusClassAgg.value = null }, { deep: true })

const getTrend = (current: number, previous: number) => current > previous ? 'up' : current < previous ? 'down' : 'neutral'
const formatRate = (rate: number) => rate.toLocaleString(locale.value, { style: 'percent', maximumFractionDigits: 2 })

type AdminMetric = { loading?: boolean, value?: string, title?: string, subtitle?: string, trend?: string, invertTrend?: boolean }

const adminMetrics = computed<AdminMetric[]>(() => {
  if (!statusClassAgg.value) return Array.from({ length: 3 }, () => ({ loading: true }))
  const { current, previous } = statusClassAgg.value
  const classCount = (agg: any, statusClass: string) => agg.series.find((s: any) => s.key.statusClass === statusClass)?.nbRequests ?? 0
  const errorRate = (agg: any) => agg.nbRequests ? (classCount(agg, 'clientError') + classCount(agg, 'serverError')) / agg.nbRequests : 0
  const currentErrorRate = errorRate(current)
  const previousErrorRate = errorRate(previous)
  return [{
    value: current.nbRequests.toLocaleString(locale.value),
    title: t('adminMetrics.requests', current.nbRequests),
    subtitle: t('onPreviousPeriod', { value: previous.nbRequests.toLocaleString(locale.value) }),
    trend: getTrend(current.nbRequests, previous.nbRequests)
  }, {
    value: formatBytes(current.bytes, locale.value),
    title: t('adminMetrics.bytes'),
    subtitle: t('onPreviousPeriod', { value: formatBytes(previous.bytes, locale.value) }),
    trend: getTrend(current.bytes, previous.bytes)
  }, {
    value: formatRate(currentErrorRate),
    title: t('adminMetrics.errorRate'),
    subtitle: t('onPreviousPeriod', { value: formatRate(previousErrorRate) }),
    trend: getTrend(currentErrorRate, previousErrorRate),
    invertTrend: true
  }]
})

const baseFilter = computed(() => {
  const filter: any = { statusClass: 'ok', ...adminFilter.value }
  if (datasets.value.length) filter.resourceId = datasets.value
  if (refererDomains.value.length) filter.refererDomain = refererDomains.value
  if (userClasses.value.length) filter.userClass = userClasses.value
  return filter
})

const refererDomainOptionFilter = computed(() => {
  const filter: any = { statusClass: 'ok', ...adminFilter.value }
  if (datasets.value.length) filter.resourceId = datasets.value
  if (userClasses.value.length) filter.userClass = userClasses.value
  return filter
})

const userClassOptionFilter = computed(() => {
  const filter: any = { statusClass: 'ok', ...adminFilter.value }
  if (datasets.value.length) filter.resourceId = datasets.value
  if (refererDomains.value.length) filter.refererDomain = refererDomains.value
  return filter
})

// a response to an older filter or period, slower than the current one, is dropped
const optionFetchIds: Record<string, number> = {}

const fetchOptionAgg = async (split: string, filter: Record<string, any>, target: Ref<any>, loading: Ref<boolean>) => {
  if (!periods.value?.current?.start || !periods.value?.current?.end) return
  const id = optionFetchIds[split] = (optionFetchIds[split] ?? 0) + 1
  loading.value = true
  let result = null
  try {
    result = await $fetch('daily-api-metrics/_agg', {
      query: {
        split,
        ...filter,
        start: periods.value.current.start,
        end: periods.value.current.end
      }
    })
  } catch {
    result = null
  }
  if (optionFetchIds[split] !== id) return
  target.value = result
  loading.value = false
}

const exportUrl = computed(() => {
  if (!periods.value) return undefined
  return `${$apiPath}/daily-api-metrics/_export?start=${periods.value.current.start}&end=${periods.value.current.end}`
})

watch([periods, adminMode, showAll], async () => {
  if (!adminMode.value || !showAll.value) return
  await fetchOptionAgg('owner', { statusClass: 'ok', showAll: 'true' }, ownerAgg, ownerLoading)
  await resolveOwnerNames((ownerAgg.value?.series ?? []).map((s: any) => ownerKey(s.key.owner)))
}, { immediate: true })

watch([owners, adminMode, showAll], () => {
  if (adminMode.value && showAll.value) resolveOwnerNames(owners.value)
}, { immediate: true })

watch([periods, refererDomainOptionFilter, () => refererDomains.value.length > 0], async () => {
  if (!refererDomains.value.length) return
  await fetchOptionAgg('refererDomain', refererDomainOptionFilter.value, fetchedRefererDomainAgg, fetchedRefererDomainLoading)
}, { immediate: true, deep: true })

watch([periods, userClassOptionFilter, () => userClasses.value.length > 0], async () => {
  if (!userClasses.value.length) return
  await fetchOptionAgg('userClass', userClassOptionFilter.value, fetchedUserClassAgg, fetchedUserClassLoading)
}, { immediate: true, deep: true })


</script>

<style scoped>
.toolbar-row {
  display: flex;
  align-items: center;
  min-height: 64px;
}
/* the period fields keep their size (select from 200px to 400px, dates 150px each, with their
   right margins), the owner filter below takes the same width; the basis is the minimum so the
   column grows in the free space instead of pushing the rest of the bar to the next line */
.period-fields {
  flex: 1 1 548px;
  max-width: 748px;
}
</style>
