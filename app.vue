<script setup lang="ts">
import { appName } from '~/constants'

useHomeTheme()
useYunleHost()

useHead({
  title: appName,
})
</script>

<template>
  <NuxtPwaManifest />
  <NuxtLayout>
    <NuxtPage />
  </NuxtLayout>
</template>

<style>
html, body, #__nuxt {
  min-height: 100dvh;
  margin: 0;
  padding: 0;
}

html.dark {
  color: white;
}
</style>
