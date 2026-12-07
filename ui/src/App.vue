<template>
  <v-app>
    <v-main>
      <RouterView />
      <df-ui-notif />
    </v-main>
  </v-app>
</template>

<script setup lang="ts">
const session = useSession()
// index.html declares a static lang, replaced by the session language once known
watchEffect(() => { document.documentElement.lang = session.lang.value ?? 'fr' })
</script>
