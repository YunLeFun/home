<script setup lang="ts">
import type { AcFanSpeed, AcMode, AcSoundMode, HeatLevel } from '@yunlefun-home/air-conditioner-core'
import { acFanSpeedLabels, acSoundModeLabels } from '@yunlefun-home/air-conditioner-core'
import { computed } from 'vue'

interface ScenePreset {
  id: string
  label: string
  mode: AcMode
  temperature: number
  icon: string
}

const props = defineProps<{
  status: boolean
  mode: AcMode
  temperature: number | null
  fan: AcFanSpeed
  swing: boolean
  sound: AcSoundMode
  controllable: boolean
  canCool: boolean
  canHeat: boolean
  isBound: boolean
  coolingAssist: boolean
  heatSupported: boolean
  heatLevel: HeatLevel | null
}>()

const emit = defineEmits<{
  applyPreset: [preset: { mode: AcMode, temperature: number }]
  cycleFan: []
  toggleSwing: []
  cycleSound: []
  toggleCoolingAssist: []
}>()

const PRESETS: readonly ScenePreset[] = [
  { id: 'chill', label: '22° 速冷', mode: 'cold', temperature: 22, icon: 'i-carbon-snowflake' },
  { id: 'eco', label: '26° 节能', mode: 'cold', temperature: 26, icon: 'i-carbon-sprout' },
  { id: 'warm', label: '28° 暖居', mode: 'hot', temperature: 28, icon: 'i-carbon-sun' },
]

const HEAT_LEVEL_LABELS: Record<HeatLevel, string> = {
  nominal: '负载正常',
  fair: '轻度升温',
  serious: '高负载散热中',
  critical: '满载全力降温',
}

const heatStatusLabel = computed(() => {
  if (!props.coolingAssist)
    return '点击开启'
  return props.heatLevel ? HEAT_LEVEL_LABELS[props.heatLevel] : '正在监测负载'
})

function isPresetDisabled(preset: ScenePreset) {
  if (!props.controllable)
    return true
  return preset.mode === 'cold' ? !props.canCool : !props.canHeat
}

function isPresetActive(preset: ScenePreset) {
  return props.status && props.mode === preset.mode && props.temperature === preset.temperature
}
</script>

<template>
  <div class="ac-comfort">
    <div class="ac-comfort__row" role="group" aria-label="快捷场景">
      <button
        v-for="preset in PRESETS"
        :key="preset.id"
        class="ac-comfort__chip"
        :class="{ 'is-active': isPresetActive(preset) }"
        :data-tone="preset.mode === 'cold' ? 'cool' : 'heat'"
        type="button"
        :disabled="isPresetDisabled(preset)"
        :aria-pressed="isPresetActive(preset)"
        @click="emit('applyPreset', { mode: preset.mode, temperature: preset.temperature })"
      >
        <span :class="preset.icon" />
        <span>{{ preset.label }}</span>
      </button>
    </div>

    <div class="ac-comfort__row" role="group" aria-label="体感与音效设置">
      <button class="ac-comfort__pill" type="button" @click="emit('cycleFan')">
        <span class="i-carbon-wind-stream" />
        <span>风速 · {{ acFanSpeedLabels[fan] }}</span>
      </button>
      <button
        class="ac-comfort__pill"
        :class="{ 'is-on': swing }"
        type="button"
        :aria-pressed="swing"
        @click="emit('toggleSwing')"
      >
        <span class="i-carbon-direction-fork" />
        <span>{{ swing ? '扫风开' : '扫风关' }}</span>
      </button>
      <button class="ac-comfort__pill" type="button" @click="emit('cycleSound')">
        <span :class="sound === 'mute' ? 'i-carbon-volume-mute' : 'i-carbon-volume-up'" />
        <span>{{ acSoundModeLabels[sound] }}</span>
      </button>
    </div>

    <button
      v-if="heatSupported && !isBound"
      class="ac-comfort__assist"
      :class="{ 'is-active': coolingAssist }"
      type="button"
      :aria-pressed="coolingAssist"
      @click="emit('toggleCoolingAssist')"
    >
      <span class="ac-comfort__assist-main">
        <span class="i-carbon-chip" />
        <span>
          <strong>电脑降温联动</strong>
          <small>按浏览器 CPU 负载等级调节虚拟送风，不写云端也不控真机</small>
        </span>
      </span>
      <em class="ac-comfort__assist-badge">{{ heatStatusLabel }}</em>
    </button>
  </div>
</template>

<style scoped>
.ac-comfort {
  display: grid;
  gap: 10px;
  width: 100%;
}

.ac-comfort__row {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}

.ac-comfort__chip,
.ac-comfort__pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  min-height: 36px;
  padding: 0 8px;
  border: 1px solid var(--brand-line);
  border-radius: 12px;
  background: var(--brand-glass);
  color: var(--brand-muted);
  font: inherit;
  font-size: 11px;
  font-weight: 650;
  white-space: nowrap;
  cursor: pointer;
  transition:
    transform var(--dur-2) var(--ease-spring),
    border-color var(--dur-2) ease,
    background var(--dur-2) ease,
    color var(--dur-2) ease;
}

.ac-comfort__chip:hover:not(:disabled),
.ac-comfort__pill:hover:not(:disabled) {
  border-color: var(--brand-line-strong);
  color: var(--brand-ink);
}

.ac-comfort__chip:active:not(:disabled),
.ac-comfort__pill:active:not(:disabled) {
  transform: scale(0.96);
}

.ac-comfort__chip:disabled {
  cursor: not-allowed;
  opacity: 0.45;
}

.ac-comfort__chip.is-active[data-tone="cool"] {
  border-color: color-mix(in oklab, var(--tone-cool) 55%, transparent);
  background: var(--tone-cool-soft);
  color: var(--brand-ink);
}

.ac-comfort__chip.is-active[data-tone="heat"] {
  border-color: color-mix(in oklab, var(--tone-heat) 55%, transparent);
  background: var(--tone-heat-soft);
  color: var(--brand-ink);
}

.ac-comfort__pill.is-on {
  border-color: color-mix(in oklab, var(--brand-primary) 45%, transparent);
  background: var(--brand-primary-soft);
  color: var(--brand-ink);
}

:global(html.dark) .ac-comfort__chip.is-active[data-tone="cool"] {
  border-color: color-mix(in oklab, var(--tone-cool) 65%, transparent);
  background: color-mix(in oklab, var(--tone-cool) 20%, var(--brand-glass));
  color: #e0f7ff;
}

:global(html.dark) .ac-comfort__chip.is-active[data-tone="heat"] {
  border-color: color-mix(in oklab, var(--tone-heat) 65%, transparent);
  background: color-mix(in oklab, var(--tone-heat) 20%, var(--brand-glass));
  color: #ffece6;
}

:global(html.dark) .ac-comfort__pill.is-on {
  border-color: color-mix(in oklab, var(--brand-primary) 65%, transparent);
  background: color-mix(in oklab, var(--brand-primary) 22%, var(--brand-glass));
  color: var(--brand-ink);
}

.ac-comfort__assist {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  width: 100%;
  padding: 10px 12px;
  border: 1px solid var(--brand-line);
  border-radius: 14px;
  background: var(--brand-glass);
  color: var(--brand-ink);
  text-align: left;
  cursor: pointer;
  transition: border-color var(--dur-2) ease, background var(--dur-2) ease;
}

.ac-comfort__assist.is-active {
  border-color: color-mix(in oklab, var(--tone-cool) 55%, transparent);
  background: var(--tone-cool-soft);
}

:global(html.dark) .ac-comfort__assist.is-active {
  border-color: color-mix(in oklab, var(--tone-cool) 65%, transparent);
  background: color-mix(in oklab, var(--tone-cool) 16%, var(--brand-glass));
}

.ac-comfort__assist-main {
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
}

.ac-comfort__assist-main > span:first-child {
  flex: none;
  color: var(--tone-cool);
  font-size: 16px;
}

.ac-comfort__assist-main > span:last-child {
  display: grid;
  gap: 1px;
}

.ac-comfort__assist-main strong {
  font-size: 11px;
  font-weight: 700;
}

.ac-comfort__assist-main small {
  color: var(--brand-muted);
  font-size: 10px;
  line-height: 1.35;
}

.ac-comfort__assist-badge {
  flex: none;
  padding: 3px 8px;
  border-radius: 999px;
  background: var(--brand-glass-sunken);
  color: var(--brand-muted);
  font-size: 10px;
  font-style: normal;
  font-weight: 650;
}

.ac-comfort__assist.is-active .ac-comfort__assist-badge {
  background: var(--brand-glass-strong);
  color: var(--brand-ink);
}

@media (max-width: 440px) {
  .ac-comfort__row {
    gap: 6px;
  }

  .ac-comfort__chip,
  .ac-comfort__pill {
    padding: 0 5px;
    font-size: 10px;
  }
}
</style>
