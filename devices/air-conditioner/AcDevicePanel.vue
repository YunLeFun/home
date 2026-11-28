<script setup lang="ts">
import type { AcFanSpeed, AcMode, AcSoundMode, AcState, HeatLevel } from '@yunlefun-home/air-conditioner-core'
import {
  acTone,
  createComputePressureSource,
  defaultAcState,
  getEnergyTip,
  nextAcFanSpeed,
  nextAcSoundMode,
  planCooling,
} from '@yunlefun-home/air-conditioner-core'
import { AcTemperatureDial, useHeatSource } from '@yunlefun-home/air-conditioner/controls'
import { computed, onMounted, shallowRef, watch } from 'vue'
import type { AirConditionerState } from '~/types'
import AcComfortBar from './AcComfortBar.vue'
import AcDeviceBinding from './AcDeviceBinding.vue'
import AcVisualStage from './AcVisualStage.vue'
import { playAcTone } from './ac-sound'
import { airConditionerManifest } from './manifest'
import { capabilitiesToLimits } from './state'

const props = withDefaults(defineProps<{
  deviceId?: string
}>(), {
  deviceId: 'air-conditioner',
})

const ORIGINAL_AC_URL = 'https://ac.yunyoujun.cn/'
const PREFS_STORAGE_KEY = 'yun-home:ac-ui-prefs'

const device = useDeviceState('air-conditioner', props.deviceId)
const state = computed(() => device.state.value)
const tone = computed(() => acTone(state.value))
const limits = device.capabilities
const dialLimits = computed(() => capabilitiesToLimits(limits.value))
const controllable = computed(() => device.linkReady.value)
const isBound = computed(() => Boolean(device.binding.value))
const modeIndex = computed(() => device.acMode.value === 'cool' ? 0 : device.acMode.value === 'heat' ? 1 : -1)

const mounted = shallowRef(false)
const viewMode = shallowRef<'2d' | '3d'>('2d')
const fan = shallowRef<AcFanSpeed>(defaultAcState.fan ?? 'auto')
const swing = shallowRef<boolean>(defaultAcState.swing)
const sound = shallowRef<AcSoundMode>(defaultAcState.sound)
const coolingAssist = shallowRef(false)

const heatSource = import.meta.client ? createComputePressureSource() : null
const { supported: heatSupported, level: heatLevel } = useHeatSource(heatSource, { enabled: coolingAssist })
const canShowHeatAssist = computed(() => mounted.value && heatSupported.value)

const visualState = computed<AcState>(() => ({
  ...defaultAcState,
  ...state.value,
  fan: fan.value,
  swing: swing.value,
  sound: sound.value,
}))

const syncStatus = computed(() => {
  if (isBound.value)
    return device.linkStatus.value
  return device.syncStatus.value
})

const syncLabel = computed(() => {
  if (isBound.value)
    return device.linkLabel.value
  if (!device.syncEnabled.value)
    return '保存在此设备'
  if (device.syncStatus.value === 'syncing')
    return '正在同步'
  if (device.syncStatus.value === 'synced')
    return '已同步到云端'
  if (device.syncStatus.value === 'unauthorized')
    return '登录后可同步'
  if (device.syncStatus.value === 'error')
    return '等待恢复同步'
  return '本地设备'
})

const studioSubtitle = computed(() => {
  if (isBound.value) {
    const name = device.linkName.value || '真实空调'
    if (!controllable.value)
      return `${name} · 等待连接恢复`
    return state.value.status ? `${name} · ${device.acModeLabel.value}运转中` : `${name} · 已待机`
  }
  return state.value.status
    ? `云端虚拟模式 · ${device.acModeLabel.value}送风中`
    : '云端虚拟模式 · 联网即开，不费一度电'
})

const dialCaption = computed(() => {
  if (isBound.value && !controllable.value)
    return '显示上次状态 · 当前不可控制'
  if (state.value.status && device.hvacActionLabel.value)
    return device.hvacActionLabel.value
  return state.value.status ? `${device.acModeLabel.value}运行中` : '设备已关闭'
})

const energyTip = computed(() => {
  if (!state.value.status)
    return null
  return getEnergyTip(state.value.mode, state.value.temperature)
})

const HEAT_BADGES: Record<HeatLevel, string> = {
  nominal: 'CPU 负载正常',
  fair: 'CPU 轻度升温',
  serious: 'CPU 高负载散热中',
  critical: 'CPU 满载全力降温',
}

const heatBadge = computed(() => {
  if (!coolingAssist.value || isBound.value || !heatLevel.value)
    return null
  return HEAT_BADGES[heatLevel.value]
})

function persistPrefs() {
  if (!import.meta.client)
    return
  try {
    localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify({
      viewMode: viewMode.value,
      fan: fan.value,
      swing: swing.value,
      sound: sound.value,
    }))
  }
  catch {
    // Ignore storage quota or private-mode failures for purely cosmetic UI preferences.
  }
}

onMounted(() => {
  mounted.value = true
  try {
    const raw = localStorage.getItem(PREFS_STORAGE_KEY)
    if (!raw)
      return
    const parsed = JSON.parse(raw) as Record<string, unknown>
    if (parsed.viewMode === '2d' || parsed.viewMode === '3d')
      viewMode.value = parsed.viewMode
    if (parsed.fan === 'auto' || parsed.fan === 'low' || parsed.fan === 'medium' || parsed.fan === 'high')
      fan.value = parsed.fan
    if (typeof parsed.swing === 'boolean')
      swing.value = parsed.swing
    if (parsed.sound === 'normal' || parsed.sound === 'sleep' || parsed.sound === 'mute')
      sound.value = parsed.sound
  }
  catch {
    // Ignore malformed local preferences.
  }
})

watch([viewMode, fan, swing, sound], persistPrefs)

watch(isBound, (bound) => {
  if (bound)
    coolingAssist.value = false
})

watch(heatLevel, (level) => {
  if (!coolingAssist.value || isBound.value || !level)
    return
  const plan = planCooling(level, dialLimits.value)
  if (!plan)
    return
  device.dispatch({
    type: 'update',
    payload: {
      status: plan.status,
      mode: plan.mode,
      temperature: plan.temperature,
    },
  })
})

function pauseAssistOnManualAction() {
  if (coolingAssist.value)
    coolingAssist.value = false
}

function togglePower() {
  pauseAssistOnManualAction()
  playAcTone(state.value.status ? 'off' : 'on', sound.value)
  device.dispatch({ type: 'toggleStatus' })
}

function changeTemperature(delta: -1 | 1) {
  pauseAssistOnManualAction()
  playAcTone('beep', sound.value)
  device.dispatch({ type: delta > 0 ? 'increment' : 'decrement' })
}

function setMode(mode: AirConditionerState['mode']) {
  pauseAssistOnManualAction()
  playAcTone('beep', sound.value)
  device.dispatch({ type: 'mode', mode })
}

function applyPreset(preset: { mode: AcMode, temperature: number }) {
  pauseAssistOnManualAction()
  playAcTone(state.value.status ? 'beep' : 'on', sound.value)
  if (isBound.value) {
    if (!state.value.status)
      device.dispatch({ type: 'toggleStatus' })
    if (state.value.mode !== preset.mode)
      device.dispatch({ type: 'mode', mode: preset.mode })
    device.dispatch({ type: 'update', payload: { temperature: preset.temperature } })
    return
  }
  device.dispatch({
    type: 'update',
    payload: {
      status: true,
      mode: preset.mode,
      temperature: preset.temperature,
    },
  })
}

function cycleFan() {
  playAcTone('beep', sound.value)
  fan.value = nextAcFanSpeed(fan.value)
}

function toggleSwing() {
  playAcTone('beep', sound.value)
  swing.value = !swing.value
}

function cycleSound() {
  const next = nextAcSoundMode(sound.value)
  sound.value = next
  playAcTone('beep', next)
}

function toggleCoolingAssist() {
  playAcTone('beep', sound.value)
  coolingAssist.value = !coolingAssist.value
}
</script>

<template>
  <section class="ac-studio" :data-tone="tone" aria-labelledby="ac-studio-title">
    <header class="ac-studio__header">
      <div class="ac-studio__heading">
        <p>设备插件 · v{{ airConditionerManifest.version }}</p>
        <h1 id="ac-studio-title">
          云端空调
        </h1>
        <span class="ac-studio__subtitle">{{ studioSubtitle }}</span>
      </div>

      <div class="ac-studio__actions">
        <span class="ui-chip" :data-status="syncStatus" aria-live="polite">
          <i />{{ syncLabel }}
        </span>
        <a class="ui-chip ac-studio__origin" :href="ORIGINAL_AC_URL" target="_blank" rel="noopener noreferrer">
          原版空调<span class="i-carbon-launch" />
        </a>
      </div>
    </header>

    <div class="ac-studio__grid">
      <AcVisualStage
        v-model:view-mode="viewMode"
        :state="visualState"
        :tone="tone"
        :entity-name="device.linkName.value"
        :is-bound="isBound"
        :current-temperature="device.currentTemperature.value"
        :current-humidity="device.currentHumidity.value"
        :hvac-action-label="device.hvacActionLabel.value"
        :energy-tip="energyTip"
        :heat-badge="heatBadge"
        @drip="() => playAcTone('beep', sound)"
      />

      <div class="ac-console">
        <ClientOnly>
          <AcTemperatureDial
            size="large"
            :value="device.targetTemperature.value"
            :limits="dialLimits"
            :tone="tone"
            :caption="dialCaption"
            :disabled="!controllable || !device.temperatureAvailable.value"
            @change="changeTemperature"
          />
          <template #fallback>
            <div class="ac-console__dial-fallback" aria-hidden="true">
              <strong>{{ device.targetTemperature.value ?? '—' }}<sup>°C</sup></strong>
              <small>{{ dialCaption }}</small>
            </div>
          </template>
        </ClientOnly>

        <div class="ac-console__controls">
          <button
            class="ui-orb ac-console__power"
            :class="{ 'is-on': state.status }"
            :data-tone="tone"
            type="button"
            :disabled="!controllable"
            :aria-pressed="state.status"
            :aria-label="state.status ? '关闭空调' : '开启空调'"
            @click="togglePower"
          >
            <span class="i-carbon-power" />
          </button>

          <div
            class="ui-segments ac-console__modes"
            :style="{ '--index': Math.max(0, modeIndex) }"
            :data-empty="modeIndex < 0"
            role="group"
            aria-label="运行模式"
          >
            <button
              type="button"
              :disabled="!controllable || !limits.hvacModes.includes('cool')"
              :aria-pressed="modeIndex === 0"
              style="--segment-tone: var(--tone-cool)"
              @click="setMode('cold')"
            >
              <span class="i-carbon-snowflake" />
              <span><strong>制冷</strong><small>清凉送风</small></span>
            </button>
            <button
              type="button"
              :disabled="!controllable || !limits.hvacModes.includes('heat')"
              :aria-pressed="modeIndex === 1"
              style="--segment-tone: var(--tone-heat)"
              @click="setMode('hot')"
            >
              <span class="i-carbon-sun" />
              <span><strong>制热</strong><small>温暖送风</small></span>
            </button>
          </div>
        </div>

        <AcComfortBar
          :status="state.status"
          :mode="state.mode"
          :temperature="device.targetTemperature.value"
          :fan="fan"
          :swing="swing"
          :sound="sound"
          :controllable="controllable"
          :can-cool="limits.hvacModes.includes('cool')"
          :can-heat="limits.hvacModes.includes('heat')"
          :is-bound="isBound"
          :cooling-assist="coolingAssist"
          :heat-supported="canShowHeatAssist"
          :heat-level="heatLevel"
          @apply-preset="applyPreset"
          @cycle-fan="cycleFan"
          @toggle-swing="toggleSwing"
          @cycle-sound="cycleSound"
          @toggle-cooling-assist="toggleCoolingAssist"
        />

        <footer class="ac-console__footer">
          <span>
            <i class="i-carbon-information" />
            温度范围 {{ limits.minTemperature }}–{{ limits.maxTemperature }}°C · 步长 {{ limits.temperatureStep }}°
          </span>
          <span v-if="device.linkError.value" class="ac-console__error" role="alert">
            {{ device.linkError.value }}
          </span>
          <span v-else-if="device.syncStatus.value === 'error' && device.syncError.value" class="ac-console__error" role="alert">
            {{ device.syncError.value }}
          </span>
          <span v-else-if="device.syncStatus.value === 'unauthorized'">
            当前为本地模式 · 登录后同步到云端
          </span>
          <span v-else-if="device.lastSyncedAt.value">云端已同步</span>
          <span v-else>更改会自动保存在当前设备</span>
        </footer>
      </div>
    </div>

    <AcDeviceBinding :device-id="props.deviceId" />
  </section>
</template>

<style scoped>
.ac-studio {
  --panel-tone: var(--brand-secondary);
  display: grid;
  gap: 20px;
  width: 100%;
  color: var(--brand-ink);
}

.ac-studio[data-tone="cool"] {
  --panel-tone: var(--tone-cool);
}

.ac-studio[data-tone="heat"] {
  --panel-tone: var(--tone-heat);
}

.ac-studio__header {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
}

.ac-studio__heading {
  display: grid;
  gap: 4px;
}

.ac-studio__heading p {
  margin: 0;
  color: var(--panel-tone);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.06em;
  transition: color var(--dur-3) ease;
}

.ac-studio__heading h1 {
  margin: 0;
  font-size: clamp(28px, 3.6vw, 40px);
  letter-spacing: -0.04em;
  line-height: 1.08;
}

.ac-studio__subtitle {
  color: var(--brand-muted);
  font-size: 13px;
}

.ac-studio__actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.ac-studio__origin {
  color: var(--brand-ink);
  text-decoration: none;
  transition: transform var(--dur-2) var(--ease-spring);
}

.ac-studio__origin:hover {
  transform: translateY(-1px);
}

.ac-studio__grid {
  display: grid;
  grid-template-columns: minmax(0, 1.18fr) minmax(340px, 440px);
  align-items: stretch;
  gap: 20px;
}

.ac-console {
  position: relative;
  display: grid;
  justify-items: center;
  align-content: space-between;
  gap: 14px;
  padding: clamp(18px, 3vw, 26px);
  border: 1px solid var(--brand-line);
  border-radius: 30px;
  background:
    radial-gradient(110% 60% at 50% 0%, color-mix(in oklab, var(--panel-tone) 14%, transparent), transparent 64%),
    var(--brand-glass-strong);
  box-shadow: var(--shadow-lg), inset 0 1px 0 var(--brand-highlight);
  transition: background var(--dur-4) ease;
}

.ac-console__controls {
  display: grid;
  grid-template-columns: auto 1fr;
  align-items: center;
  gap: 14px;
  width: 100%;
}

.ac-console__dial-fallback {
  display: grid;
  place-content: center;
  justify-items: center;
  gap: 6px;
  min-height: 274px;
  color: var(--brand-ink);
}

.ac-console__dial-fallback strong {
  font-size: 46px;
  font-weight: 650;
  letter-spacing: -0.04em;
  line-height: 1;
}

.ac-console__dial-fallback sup {
  margin-left: 3px;
  color: var(--brand-muted);
  font-size: 16px;
}

.ac-console__dial-fallback small {
  color: var(--brand-muted);
  font-size: 12px;
}

.ac-console__power {
  width: 68px;
  height: 68px;
  font-size: 22px;
}

.ac-console__modes > button {
  min-height: 56px;
  justify-content: flex-start;
  gap: 10px;
  padding: 0 14px;
  text-align: left;
}

.ac-console__modes > button > span:first-child {
  font-size: 19px;
}

.ac-console__modes > button > span:last-child {
  display: grid;
  gap: 2px;
}

.ac-console__modes strong {
  font-size: 12px;
}

.ac-console__modes small {
  font-size: 9px;
  opacity: 0.72;
}

.ac-console__footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 14px;
  width: 100%;
  padding-top: 8px;
  border-top: 1px solid var(--brand-line);
  color: var(--brand-muted);
  font-size: 11px;
}

.ac-console__footer span {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.ac-console__error {
  color: var(--tone-danger);
}

@media (max-width: 960px) {
  .ac-studio__grid {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 560px) {
  .ac-console {
    border-radius: 24px;
    padding: 16px;
  }

  .ac-console__controls {
    grid-template-columns: 1fr;
    justify-items: center;
  }

  .ac-console__modes {
    width: 100%;
  }
}
</style>
