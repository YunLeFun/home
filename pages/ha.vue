<script setup lang="ts">
import { computed, onMounted, shallowRef } from 'vue'
import HaConnectPanel from '~/components/home/HaConnectPanel.vue'
import { useHaRemoteHub } from '~/composables/ha-remote-hub'
import { appName } from '~/constants'
import {
  consumeHaConnectHashFromLocation,
  stashPendingHaConnect,
  takePendingHaConnect,
} from '~/utils/ha-connect-payload'
import type { HaHubEntityMap } from '~/utils/ha-hub'

definePageMeta({ layout: 'home' })
useHead({ title: '连接 Home Assistant' })
useShareMeta({
  title: `连接 Home Assistant · ${appName}`,
  description: `在手机或电脑上快速绑定你的 Home Assistant，令牌仅保存在本机。`,
})

const { isAuthenticated, login, refresh } = useYunleSession()
const remoteHub = useHaRemoteHub()

const draft = shallowRef<{ baseUrl?: string, token?: string, autoScan?: boolean, autoBind?: boolean } | null>(null)
const banner = shallowRef('')

const statusText = computed(() => {
  if (remoteHub.localMode.value)
    return '本机网关模式'
  if (!isAuthenticated.value)
    return '待登录'
  if (remoteHub.status.value === 'connected')
    return '已直连 HA'
  if (remoteHub.status.value === 'connecting')
    return '连接中…'
  if (remoteHub.configured.value)
    return '已保存配置'
  return '未绑定'
})

async function handleLogin() {
  if (draft.value?.baseUrl || draft.value?.token)
    stashPendingHaConnect(sessionStorage, draft.value)
  await login()
}

async function handleSave(payload: { baseUrl: string, token: string, entities: HaHubEntityMap }) {
  await remoteHub.saveAndConnect(payload)
  await navigateTo('/')
}

onMounted(() => {
  const fromHash = consumeHaConnectHashFromLocation()
  const payload = fromHash ?? takePendingHaConnect(sessionStorage)
  if (payload) {
    const ready = Boolean(payload.baseUrl && payload.token)
    draft.value = { ...payload, autoScan: ready, autoBind: ready }
    if (fromHash)
      banner.value = '已从配对链接载入配置，地址栏参数已自动清除，正在自动绑定…'
  }
  void refresh()
})
</script>

<template>
  <div class="ha-page">
    <header class="ha-page__top">
      <NuxtLink class="home-back" to="/">
        <span class="i-carbon-arrow-left" />回到家园
      </NuxtLink>
      <span class="ha-page__status" :data-connected="remoteHub.status.value === 'connected'">
        {{ statusText }}
      </span>
    </header>

    <main class="ha-page__card ui-card">
      <p v-if="banner" class="ha-page__banner" role="status">
        {{ banner }}
      </p>

      <div v-if="remoteHub.localMode.value" class="ha-page__local">
        <h1>当前为本机屋主面板</h1>
        <p>你正在使用本机授权网关控制模式，无需在此绑定远程 Home Assistant。</p>
        <NuxtLink class="ui-btn ui-btn--primary" to="/">
          返回家园
        </NuxtLink>
      </div>

      <HaConnectPanel
        v-else
        :logged-in="isAuthenticated"
        :secure-page="remoteHub.securePage.value"
        :config="remoteHub.config.value"
        :has-saved-token="remoteHub.hasSavedToken"
        :read-saved-token="remoteHub.readSavedToken"
        :initial-draft="draft"
        :show-close="false"
        :on-test="remoteHub.testAndDiscover"
        :on-save="handleSave"
        :on-forget="remoteHub.forgetCredentials"
        @login="handleLogin"
        @close="navigateTo('/')"
      />
    </main>
  </div>
</template>

<style scoped>
.ha-page {
  min-height: 100dvh;
  padding: calc(16px + var(--safe-top, 0px)) max(16px, var(--safe-right, 0px)) calc(40px + var(--safe-bottom, 0px)) max(16px, var(--safe-left, 0px));
  color: var(--brand-ink);
}

.ha-page__top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  max-width: 540px;
  margin: 0 auto 16px;
  padding-right: var(--app-capsule-right, 0px);
}

.ha-page__status {
  padding: 4px 10px;
  border: 1px solid var(--brand-line);
  border-radius: 999px;
  background: var(--brand-glass);
  color: var(--brand-muted);
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
}

.ha-page__status[data-connected='true'] {
  border-color: color-mix(in oklab, var(--tone-active) 35%, transparent);
  background: var(--tone-active-soft);
  color: var(--tone-active);
}

.ha-page__card {
  max-width: 540px;
  margin: 0 auto;
  overflow: hidden;
}

.ha-page__banner {
  margin: 12px 16px 0;
  padding: 8px 12px;
  border-radius: 10px;
  background: var(--tone-active-soft);
  color: var(--tone-active);
  font-size: 12px;
  line-height: 1.45;
}

.ha-page__local {
  display: grid;
  gap: 12px;
  justify-items: start;
  padding: 20px 18px;
}

.ha-page__local h1 {
  margin: 0;
  font-size: 18px;
}

.ha-page__local p {
  margin: 0;
  color: var(--brand-muted);
  font-size: 13px;
  line-height: 1.6;
}
</style>
