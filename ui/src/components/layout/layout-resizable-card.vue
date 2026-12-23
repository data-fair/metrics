<template>
  <v-col
    :sm="large ? 12 : 4"
    cols="12"
  >
    <v-card
      :variant="large ? 'outlined' : 'text'"
      style="position: relative"
      @mouseover="hover = true"
      @mouseleave="hover = false"
    >
      <v-card-title class="text-label-medium font-weight-bold text-primary text-center text-uppercase">
        {{ title }}

        <!-- Expand/Collapse Button -->
        <v-btn
          v-if="$vuetify.display.mdAndUp && (large || hover)"
          :icon="mdiImageSizeSelectSmall"
          :title="large ? t('collapse') : t('expand')"
          variant="flat"
          style="position: absolute; right:0; top: 0;"
          @click="toggle"
        />
      </v-card-title>
      <v-card-text>
        <v-alert
          v-if="error"
          :text="t('fetchError', { msg: getErrorMsg(error) })"
          type="error"
          variant="outlined"
          density="compact"
        />
        <!-- hidden, not unmounted: the chart keeps its canvas for the next fetch -->
        <v-responsive
          v-show="!error"
          :aspect-ratio="aspectRatio"
        >
          <v-progress-linear
            :indeterminate="loading"
            color="primary"
            bg-opacity="0"
          />

          <slot />
        </v-responsive>
      </v-card-text>
    </v-card>
  </v-col>
</template>

<i18n lang="yaml">
en:
  collapse: Collapse
  expand: Expand
  fetchError: "Error while fetching the metrics: {msg}"
fr:
  collapse: Réduire
  expand: Agrandir
  fetchError: "Erreur pendant la récupération des métriques : {msg}"
</i18n>

<script setup lang="ts">
import { getErrorMsg } from '@data-fair/lib-vue/ui-notif.js'
import { useI18n } from 'vue-i18n'

defineProps<{
  title: string
  aspectRatio?: number
  loading?: boolean
  /** shown in the chart's place */
  error?: any
}>()

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
}>()

const { t } = useI18n()

const large = ref(false)
const hover = ref(false)

const toggle = () => {
  large.value = !large.value
  emit('update:modelValue', large.value)
}
</script>

<style scoped>
</style>
