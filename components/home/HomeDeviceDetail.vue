<script setup lang="ts">
import type { DeviceKind } from '~/types'
import { computed, onMounted } from 'vue'
import HomeDeviceGlyph from './HomeDeviceGlyph.vue'
import { HOME_DEVICES } from '~/constants/home'
import { getDevicePlugin, resolveDevicePluginComponent } from '~/devices/registry'
import { getDeviceMotionSpeed, getDeviceTone, isDeviceRunning } from '~/utils/device'

const props = defineProps<{ deviceId: DeviceKind }>()
const definition = computed(() => HOME_DEVICES[props.deviceId])
const plugin = computed(() => getDevicePlugin(props.deviceId))
const pluginPanel = computed(() => resolveDevicePluginComponent(props.deviceId, 'panel'))
const isStudio = computed(() => plugin.value?.manifest.detailLayout === 'studio')
const device = useDeviceState(props.deviceId)
const { refresh: refreshSession } = useYunleSession()
const colorMode = useColorMode()
const { haptic } = useYunleHost()
const running = computed(() => isDeviceRunning(props.deviceId, device.state.value))
const tone = computed(() => getDeviceTone(props.deviceId, device.state.value))
const motionSpeed = computed(() => getDeviceMotionSpeed(props.deviceId, device.state.value))

function toggleTheme() {
  haptic('light')
  colorMode.preference = colorMode.value === 'dark' ? 'light' : 'dark'
}
const topbarStatus = computed(() => {
  if (props.deviceId === 'air-conditioner' && device.binding.value)
    return device.linkReady.value ? 'synced' : device.linkStatus.value
  return running.value ? 'synced' : 'local'
})
const topbarLabel = computed(() => {
  if (props.deviceId === 'air-conditioner' && device.binding.value)
    return device.linkLabel.value || '正在连接真实设备'
  return running.value ? '运行中' : '待机'
})

onMounted(() => {
  void refreshSession()
})

useHead({ title: () => definition.value.name })
</script>

<template>
  <div class="device-detail" :class="{ 'is-studio': isStudio }" :data-tone="tone">
    <header class="device-detail__topbar">
      <NuxtLink class="home-back" to="/">
        <span class="i-carbon-arrow-left" />回到家园
      </NuxtLink>
      <div class="device-detail__topbar-right">
        <span class="ui-chip" :data-status="topbarStatus"><i />{{ topbarLabel }}</span>
        <button
          class="ui-chip device-detail__theme"
          type="button"
          aria-label="切换浅色或深色模式"
          title="切换浅色或深色模式"
          @click="toggleTheme"
        >
          <span class="i-carbon-sun dark:i-carbon-moon" />
        </button>
      </div>
    </header>
    <div v-if="isStudio" class="device-detail__studio">
      <slot>
        <component :is="pluginPanel" v-if="pluginPanel" />
        <HomeDeviceQuickControl v-else :device-id="deviceId" standalone />
      </slot>
    </div>
    <main v-else class="device-detail__main">
      <section class="device-detail__intro">
        <span class="device-detail__eyebrow">{{ plugin ? '设备插件' : '云之彼端设备' }}</span>
        <h1>{{ definition.name }}</h1>
        <p>{{ definition.description }}。登录后，设备状态会同步到你的家园。</p>
        <ul v-if="plugin?.manifest.integrations.length" class="device-detail__integrations" aria-label="支持的集成">
          <li v-for="integration in plugin.manifest.integrations" :key="integration.id">
            <span :class="integration.icon" />{{ integration.name }}<small>{{ integration.domain }}</small>
          </li>
        </ul>
        <div class="device-detail__vector" :class="{ 'is-running': running }">
          <span class="device-detail__aurora" aria-hidden="true" />
          <span class="device-detail__orbit" aria-hidden="true" />
          <HomeDeviceGlyph :device-id="deviceId" :active="running" :tone="tone" :title="definition.name" :speed="motionSpeed" :state="device.state.value" />
        </div>
      </section>
      <section class="device-detail__panel">
        <slot>
          <component :is="pluginPanel" v-if="pluginPanel" />
          <HomeDeviceQuickControl v-else :device-id="deviceId" standalone />
        </slot>
      </section>
    </main>
  </div>
</template>

<style scoped>
.device-detail {
  --detail-tone: var(--brand-secondary);
  position: relative;
  min-height: 100dvh;
  padding: var(--safe-top, 0px) 24px calc(40px + var(--safe-bottom, 0px));
  color: var(--brand-ink);
}

.device-detail[data-tone="cool"] { --detail-tone: var(--tone-cool); }
.device-detail[data-tone="heat"] { --detail-tone: var(--tone-heat); }
.device-detail[data-tone="warm"] { --detail-tone: var(--tone-warm); }

.device-detail__topbar { display: flex; align-items: center; justify-content: space-between; min-height: 76px; max-width: 1100px; margin: 0 auto; padding-right: var(--app-capsule-right, 0px); animation: rise-in var(--dur-3) var(--ease-out) backwards; }
.device-detail__topbar-right { display: flex; align-items: center; gap: 8px; }
.device-detail__theme { justify-content: center; width: 38px; min-height: 38px; padding: 0; color: var(--brand-ink); font-size: 14px; cursor: pointer; transition: transform var(--dur-2) var(--ease-spring), border-color var(--dur-2) ease; }
.device-detail__theme:hover { transform: translateY(-1px); border-color: var(--brand-line-strong); }
.device-detail.is-studio .device-detail__topbar { max-width: 1160px; }
.device-detail__studio { max-width: 1160px; margin: 0 auto; padding-top: 4px; animation: rise-in var(--dur-3) var(--ease-out) 60ms backwards; }
.device-detail__main { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr); align-items: center; gap: clamp(28px, 5vw, 72px); min-height: calc(100dvh - 120px); max-width: 1100px; margin: 0 auto; }
.device-detail__intro { display: grid; justify-items: center; text-align: center; animation: rise-in var(--dur-3) var(--ease-out) 80ms backwards; }
.device-detail__eyebrow { color: var(--detail-tone); font-size: 11px; font-weight: 800; letter-spacing: 0.18em; text-transform: uppercase; transition: color var(--dur-4) ease; }
.device-detail__intro h1 { margin: 10px 0 12px; font-size: clamp(32px, 4.2vw, 52px); letter-spacing: -0.025em; line-height: 1.02; }
.device-detail__intro p { max-width: 430px; margin: 0; color: var(--brand-muted); font-size: 14px; line-height: 1.8; }
.device-detail__integrations { display: flex; flex-wrap: wrap; gap: 8px; margin: 16px 0 0; padding: 0; list-style: none; }
.device-detail__integrations li { display: inline-flex; align-items: center; gap: 6px; padding: 6px 11px; border: 1px solid var(--brand-line); border-radius: 999px; background: var(--brand-glass); font-size: 11px; font-weight: 650; }
.device-detail__integrations small { color: var(--brand-faint); font-size: 9px; letter-spacing: 0.06em; text-transform: uppercase; }

.device-detail__vector {
  position: relative;
  display: grid;
  place-items: center;
  width: min(78%, 300px);
  aspect-ratio: 1;
  grid-row: 1;
  margin-bottom: 24px;
  view-transition-name: device-hero;
}

.device-detail__vector :deep(.device-glyph) { position: relative; z-index: 1; width: 78%; height: 78%; filter: drop-shadow(0 22px 24px rgba(30, 64, 115, 0.18)); animation: float-y 5s ease-in-out infinite; }
.device-detail__aurora { position: absolute; inset: 6%; border-radius: 50%; background: radial-gradient(circle, color-mix(in oklab, var(--detail-tone) 34%, transparent), transparent 68%); filter: blur(18px); opacity: 0.45; transition: opacity var(--dur-4) ease, background var(--dur-4) ease; }
.device-detail__vector.is-running .device-detail__aurora { opacity: 1; animation: breathe 4s ease-in-out infinite; }
.device-detail__orbit { position: absolute; inset: 2%; border: 1px solid var(--brand-line); box-shadow: 0 0 0 12px color-mix(in srgb, var(--detail-tone) 4%, transparent); border-radius: 50%; opacity: 0.6; animation: spin 40s linear infinite; }
.device-detail__vector.is-running .device-detail__orbit { border-color: color-mix(in oklab, var(--detail-tone) 50%, transparent); animation-duration: 14s; }
.device-detail__panel { display: grid; place-items: center; min-width: 0; animation: rise-in var(--dur-3) var(--ease-out) 160ms backwards; }

@media (max-width: 860px) {
  .device-detail { padding: var(--safe-top, 0px) max(14px, var(--safe-right, 0px)) calc(32px + var(--safe-bottom, 0px)) max(14px, var(--safe-left, 0px)); }
  .device-detail__main { grid-template-columns: 1fr; gap: 24px; padding-top: 12px; }
  .device-detail__topbar { min-height: 60px; }
  .device-detail__integrations { justify-content: center; }
  .device-detail__vector { width: min(40%, 158px); margin-bottom: 16px; }
}
</style>
