<script setup lang="ts">
import type { HeatLevel } from '@yunlefun-home/air-conditioner-core'
import { computed } from 'vue'
import type { CoolingAutomationSnapshot } from './cooling-automation'
import type { HaTemperatureSensor } from './ha-heat-source'

export type HeatSourceKind = 'compute-pressure' | 'ha-sensor'

interface Props {
  isBound: boolean
  controllable: boolean
  canCool: boolean
  pressureSupported: boolean
  sensors: HaTemperatureSensor[]
  sourceKind: HeatSourceKind
  selectedSensorId: string
  virtualAssist: boolean
  virtualLevel: HeatLevel | null
  automation: CoolingAutomationSnapshot
  now: number
}

const props = defineProps<Props>()

const emit = defineEmits<{
  'update:sourceKind': [value: HeatSourceKind]
  'update:selectedSensorId': [value: string]
  toggleVirtualAssist: []
  toggleRealAutomation: []
}>()

const HEAT_LABELS: Record<HeatLevel, string> = {
  nominal: '正常',
  fair: '轻度升温',
  serious: '高热负载',
  critical: '过热警报',
}

const hasHaSensors = computed(() => props.isBound && props.sensors.length > 0)
const hasAnySource = computed(() => props.pressureSupported || hasHaSensors.value)
const activeLevel = computed(() => props.isBound ? props.automation.level : props.virtualLevel)

const canToggleReal = computed(() => {
  if (!props.isBound || !props.controllable || !props.canCool)
    return false
  if (props.sourceKind === 'ha-sensor')
    return Boolean(props.selectedSensorId && props.sensors.some(sensor => sensor.entityId === props.selectedSensorId))
  return props.pressureSupported
})

const pauseMinutesLeft = computed(() => {
  if (!props.automation.pausedUntil || props.automation.pausedUntil <= props.now)
    return 0
  return Math.max(1, Math.ceil((props.automation.pausedUntil - props.now) / 60_000))
})

const cooldownMinutesLeft = computed(() => {
  if (!props.automation.cooldownUntil || props.automation.cooldownUntil <= props.now)
    return 0
  return Math.max(1, Math.ceil((props.automation.cooldownUntil - props.now) / 60_000))
})

const statusChip = computed(() => {
  if (props.isBound) {
    if (!props.automation.enabled)
      return { status: 'local', text: '联动默认关闭' }
    if (pauseMinutesLeft.value > 0)
      return { status: 'syncing', text: `手动操作暂停中 · 剩 ${pauseMinutesLeft.value} 分钟` }
    if (activeLevel.value) {
      const temp = props.automation.lastCelsius !== null ? ` · ${props.automation.lastCelsius.toFixed(1)}°C` : ''
      return { status: 'online', text: `${HEAT_LABELS[activeLevel.value]}${temp}` }
    }
    return { status: 'connecting', text: '正在监测发热源' }
  }
  if (!props.virtualAssist)
    return { status: 'local', text: '虚拟降温未开启' }
  if (activeLevel.value)
    return { status: 'online', text: `虚拟送风 · ${HEAT_LABELS[activeLevel.value]}` }
  return { status: 'connecting', text: '正在监测 CPU 负载' }
})

function onSensorChange(event: Event) {
  emit('update:selectedSensorId', (event.target as HTMLSelectElement).value)
}
</script>

<template>
  <section v-if="hasAnySource" class="ui-card ac-cooling" aria-labelledby="ac-cooling-title">
    <header class="ac-cooling__head">
      <div class="ac-cooling__title-group">
        <span class="ac-cooling__icon" aria-hidden="true">
          <span class="i-carbon-temperature-hot" />
        </span>
        <div>
          <h2 id="ac-cooling-title" class="ac-cooling__title">
            电脑降温
          </h2>
          <p class="ac-cooling__lead">
            {{ isBound ? '可按发热情形自动调节真实空调；默认关闭，需手动授权开启。' : '仅调节虚拟空调界面与送风动画，不会写入云端或发送真实设备指令。' }}
          </p>
        </div>
      </div>

      <span class="ui-chip" :data-status="statusChip.status" aria-live="polite">
        <i />{{ statusChip.text }}
      </span>
    </header>

    <div class="ac-cooling__body">
      <div class="ac-cooling__row">
        <span class="ac-cooling__label">发热源</span>
        <div class="ac-cooling__sources" role="group" aria-label="选择发热源">
          <button
            v-if="pressureSupported"
            type="button"
            class="ui-btn ui-btn--sm"
            :class="{ 'is-active': sourceKind === 'compute-pressure' }"
            :aria-pressed="sourceKind === 'compute-pressure'"
            @click="emit('update:sourceKind', 'compute-pressure')"
          >
            <span class="i-carbon-chip" />
            浏览器 CPU 负载
          </button>
          <button
            v-if="hasHaSensors"
            type="button"
            class="ui-btn ui-btn--sm"
            :class="{ 'is-active': sourceKind === 'ha-sensor' }"
            :aria-pressed="sourceKind === 'ha-sensor'"
            @click="emit('update:sourceKind', 'ha-sensor')"
          >
            <span class="i-carbon-meter" />
            HA 温度传感器 ({{ sensors.length }})
          </button>
        </div>
      </div>

      <div v-if="sourceKind === 'ha-sensor' && hasHaSensors" class="ac-cooling__row">
        <label class="ac-cooling__label" for="ac-ha-sensor-select">传感器实体</label>
        <select
          id="ac-ha-sensor-select"
          class="ac-cooling__select"
          :value="selectedSensorId"
          @change="onSensorChange"
        >
          <option value="" disabled>
            请选择摄氏温度传感器
          </option>
          <option v-for="sensor in sensors" :key="sensor.entityId" :value="sensor.entityId">
            {{ sensor.name }} ({{ sensor.celsius !== null ? `${sensor.celsius.toFixed(1)}°C` : '不可用' }})
          </option>
        </select>
      </div>

      <div class="ac-cooling__controls">
        <button
          v-if="!isBound"
          type="button"
          class="ui-btn ui-btn--sm"
          :class="{ 'ui-btn--primary': virtualAssist }"
          :aria-pressed="virtualAssist"
          @click="emit('toggleVirtualAssist')"
        >
          <span class="i-carbon-snowflake" />
          {{ virtualAssist ? '停止虚拟降温' : '开启虚拟降温' }}
        </button>

        <button
          v-else
          type="button"
          class="ui-btn ui-btn--sm"
          :class="{ 'ui-btn--primary': automation.enabled }"
          :disabled="!automation.enabled && !canToggleReal"
          :aria-pressed="automation.enabled"
          @click="emit('toggleRealAutomation')"
        >
          <span class="i-carbon-flash" />
          {{ automation.enabled ? '关闭真实空调联动' : '开启联动真实空调' }}
        </button>

        <span v-if="isBound && automation.lastPlan && automation.enabled" class="ac-cooling__meta">
          上次规划：制冷 {{ automation.lastPlan.temperature }}°C
          <template v-if="cooldownMinutesLeft > 0">· 冷却剩余 {{ cooldownMinutesLeft }} 分钟</template>
        </span>
      </div>

      <p class="ui-note ac-cooling__disclaimer">
        <span class="i-carbon-information" />
        <template v-if="sourceKind === 'compute-pressure'">
          浏览器无法读取真实 CPU 温度，Compute Pressure 仅反映系统负载等级。
        </template>
        <template v-else>
          传感器阈值默认 60 / 75 / 90°C（回差 5°C，降档驻留 30 秒）。
        </template>
        <template v-if="isBound">
          真机指令至少间隔 10 分钟；手动操作空调将暂停联动 30 分钟；离线、解绑或切换账号时立即停止。
        </template>
      </p>
    </div>
  </section>
</template>

<style scoped>
.ac-cooling {
  display: grid;
  gap: 14px;
  padding: 18px 20px;
}

.ac-cooling__head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px;
}

.ac-cooling__title-group {
  display: flex;
  align-items: flex-start;
  gap: 12px;
}

.ac-cooling__icon {
  display: grid;
  place-items: center;
  flex: none;
  width: 38px;
  height: 38px;
  border: 1px solid var(--brand-line);
  border-radius: 12px;
  background: var(--brand-glass-sunken);
  color: var(--tone-cool);
  font-size: 18px;
}

.ac-cooling__title {
  margin: 0;
  font-size: 15px;
  font-weight: 750;
}

.ac-cooling__lead {
  margin: 3px 0 0;
  color: var(--brand-muted);
  font-size: 12px;
  line-height: 1.5;
}

.ac-cooling__body {
  display: grid;
  gap: 12px;
}

.ac-cooling__row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
}

.ac-cooling__label {
  min-width: 72px;
  color: var(--brand-muted);
  font-size: 12px;
  font-weight: 650;
}

.ac-cooling__sources {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.ac-cooling__select {
  min-width: min(320px, 100%);
  min-height: 36px;
  padding: 0 12px;
  border: 1px solid var(--brand-outline);
  border-radius: 10px;
  background: var(--brand-glass-sunken);
  color: var(--brand-ink);
  font: inherit;
  font-size: 12px;
}

.ac-cooling__controls {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
}

.ac-cooling__meta {
  color: var(--brand-muted);
  font-size: 11px;
  font-weight: 600;
}

.ac-cooling__disclaimer {
  align-items: flex-start;
  line-height: 1.5;
}

.ac-cooling__disclaimer > span {
  flex: none;
  margin-top: 2px;
}
</style>
