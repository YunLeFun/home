<script setup lang="ts">
import type { AcState, AcTone } from '@yunlefun-home/air-conditioner-core'
import { acFanSpeedLabels, acSoundModeLabels } from '@yunlefun-home/air-conditioner-core'
import { AirConditioner } from '@yunlefun-home/air-conditioner'
import yunLogoUrl from '@yunlefun-home/air-conditioner/yun-logo.svg'
import { computed } from 'vue'
import AcStage3D from './AcStage3D.vue'
import '@yunlefun-home/air-conditioner/style.css'

const props = defineProps<{
  state: AcState
  tone: AcTone
  viewMode: '2d' | '3d'
  entityName: string
  isBound: boolean
  currentTemperature: number | null
  currentHumidity: number | null
  hvacActionLabel: string | null
  energyTip: { message: string, detail: string } | null
  heatBadge: string | null
}>()

const emit = defineEmits<{
  'update:viewMode': [mode: '2d' | '3d']
  'drip': []
}>()

const ORIGINAL_AC_URL = 'https://ac.yunyoujun.cn/'

const stageIdentity = computed(() => {
  if (props.isBound && props.entityName)
    return `${props.entityName} · 实机联动`
  return '云端壁挂机 · 晴空墙面'
})

const airflowStrength = computed(() => {
  if (!props.state.status)
    return 0
  if (props.state.fan === 'high')
    return 1
  if (props.state.fan === 'medium')
    return 0.72
  if (props.state.fan === 'low')
    return 0.45
  return 0.65
})

const hasSensorTelemetry = computed(() => props.currentTemperature !== null || props.currentHumidity !== null || Boolean(props.hvacActionLabel))
const displayTempText = computed(() => props.state.status ? `${props.state.temperature}°` : '')
</script>

<template>
  <section class="ac-wall-stage" :data-tone="tone" :data-active="state.status" aria-label="空调实景展示">
    <div class="ac-wall-stage__wash" aria-hidden="true" />

    <header class="ac-wall-stage__topbar">
      <span class="ac-wall-stage__identity">
        <span class="ac-wall-stage__dot" :class="{ 'is-on': state.status }" />
        {{ stageIdentity }}
      </span>
      <div class="ui-segments ac-wall-stage__view-switch" :style="{ '--count': 2, '--index': viewMode === '2d' ? 0 : 1 }" role="group" aria-label="展示模式">
        <button type="button" :aria-pressed="viewMode === '2d'" @click="emit('update:viewMode', '2d')">
          <span class="i-carbon-image" />2D 实物
        </button>
        <button type="button" :aria-pressed="viewMode === '3d'" @click="emit('update:viewMode', '3d')">
          <span class="i-carbon-cube" />3D 立体
        </button>
      </div>
    </header>

    <div class="ac-wall-stage__showcase">
      <Transition name="stage-fade" mode="out-in">
        <div v-if="viewMode === '2d'" key="2d" class="ac-wall-stage__unit-2d">
          <AirConditioner
            :overrides="state"
            :logo-url="yunLogoUrl"
            :logo-href="ORIGINAL_AC_URL"
            :show-energy-label="true"
            size="wide"
            @drip="emit('drip')"
          />
        </div>
        <div v-else key="3d" class="ac-wall-stage__unit-3d">
          <ClientOnly>
            <AcStage3D
              :active="state.status"
              :tone="tone"
              :display="displayTempText"
              @failed="emit('update:viewMode', '2d')"
            />
            <template #fallback>
              <div class="ac-wall-stage__3d-fallback">
                正在载入 3D 空调模型…
              </div>
            </template>
          </ClientOnly>
        </div>
      </Transition>

      <span class="ac-wall-stage__airflow" :style="{ '--airflow-strength': airflowStrength }" aria-hidden="true" />
    </div>

    <footer class="ac-wall-stage__telemetry">
      <div v-if="hasSensorTelemetry" class="ac-wall-stage__pills">
        <span v-if="currentTemperature !== null" class="ac-telemetry-pill">
          <span class="i-carbon-temperature" />室温 <strong>{{ currentTemperature }}°C</strong>
        </span>
        <span v-if="currentHumidity !== null" class="ac-telemetry-pill">
          <span class="i-carbon-humidity" />湿度 <strong>{{ currentHumidity }}%</strong>
        </span>
        <span v-if="hvacActionLabel" class="ac-telemetry-pill is-accent">
          <span class="i-carbon-activity" />{{ hvacActionLabel }}
        </span>
      </div>

      <div v-else class="ac-wall-stage__pills">
        <span class="ac-telemetry-pill">
          <span class="i-carbon-wind-stream" />{{ acFanSpeedLabels[state.fan ?? 'auto'] }}风速
        </span>
        <span class="ac-telemetry-pill">
          <span class="i-carbon-direction-fork" />{{ state.swing ? '左右扫风' : '定向送风' }}
        </span>
        <span class="ac-telemetry-pill">
          <span class="i-carbon-volume-up" />{{ acSoundModeLabels[state.sound] }}音效
        </span>
        <span v-if="heatBadge" class="ac-telemetry-pill is-accent">
          <span class="i-carbon-chip" />{{ heatBadge }}
        </span>
      </div>

      <p v-if="energyTip" class="ac-wall-stage__tip">
        <span class="i-carbon-sprout" />
        <span><strong>{{ energyTip.message }}</strong> · {{ energyTip.detail }}</span>
      </p>
      <p v-else class="ac-wall-stage__tip is-muted">
        <span class="i-carbon-windy" />
        <span>{{ state.status ? '柔和送风中 · 点击右侧表盘或按钮可实时微调' : '待机静候 · 点击电源键开启送风与声光反馈' }}</span>
      </p>
    </footer>
  </section>
</template>

<style scoped>
.ac-wall-stage {
  --stage-tone: var(--brand-secondary);
  position: relative;
  display: grid;
  grid-template-rows: auto 1fr auto;
  gap: 18px;
  min-height: 440px;
  padding: 20px 22px 20px;
  overflow: hidden;
  border: 1px solid var(--brand-line);
  border-radius: 30px;
  background:
    linear-gradient(180deg, var(--brand-glass-strong) 0%, var(--brand-glass-sunken) 100%);
  box-shadow: var(--shadow-lg), inset 0 1px 0 var(--brand-highlight);
}

:global(html.dark) .ac-wall-stage {
  background:
    radial-gradient(85% 55% at 50% 38%, rgba(56, 86, 132, 0.24), transparent 70%),
    linear-gradient(180deg, rgba(24, 36, 56, 0.96) 0%, rgba(14, 22, 36, 0.98) 100%);
}

.ac-wall-stage[data-tone="cool"] {
  --stage-tone: var(--tone-cool);
}

.ac-wall-stage[data-tone="heat"] {
  --stage-tone: var(--tone-heat);
}

.ac-wall-stage__wash {
  position: absolute;
  inset: 0;
  background:
    radial-gradient(90% 60% at 50% 8%, color-mix(in oklab, var(--stage-tone) 16%, transparent), transparent 68%),
    radial-gradient(60% 40% at 50% 96%, color-mix(in oklab, var(--stage-tone) 10%, transparent), transparent 72%);
  opacity: 0.72;
  pointer-events: none;
  transition: background var(--dur-4) ease, opacity var(--dur-4) ease;
}

.ac-wall-stage[data-active="true"] .ac-wall-stage__wash {
  opacity: 1;
}

.ac-wall-stage__topbar {
  position: relative;
  z-index: 1;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.ac-wall-stage__identity {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-height: 30px;
  padding: 0 12px;
  border: 1px solid var(--brand-line);
  border-radius: 999px;
  background: var(--brand-glass);
  color: var(--brand-muted);
  font-size: 11px;
  font-weight: 650;
}

.ac-wall-stage__dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--brand-faint);
  transition: background var(--dur-2) ease, box-shadow var(--dur-2) ease;
}

.ac-wall-stage__dot.is-on {
  background: var(--stage-tone);
  box-shadow: 0 0 0 4px color-mix(in oklab, var(--stage-tone) 24%, transparent);
}

.ac-wall-stage__view-switch {
  min-width: 176px;
}

.ac-wall-stage__view-switch > button {
  min-height: 30px;
  padding: 0 10px;
  font-size: 11px;
}

.ac-wall-stage__view-switch > button[aria-pressed="true"] {
  color: var(--brand-ink);
}

.ac-wall-stage__showcase {
  position: relative;
  z-index: 1;
  display: grid;
  place-items: center;
  min-height: 248px;
  padding: 10px 4px 28px;
  view-transition-name: device-hero;
}

.ac-wall-stage__unit-2d {
  display: grid;
  place-items: center;
  width: 100%;
}

.ac-wall-stage__unit-2d :deep(.acw-unit) {
  width: min(100%, 500px);
}

:global(html.dark) .ac-wall-stage__unit-2d :deep(.acw-shell) {
  filter: brightness(0.93) drop-shadow(0 18px 34px rgba(2, 6, 15, 0.58));
  transition: filter var(--dur-4) ease;
}

:global(html.dark) .ac-wall-stage[data-active="true"] .ac-wall-stage__unit-2d :deep(.acw-shell) {
  filter: brightness(0.99) drop-shadow(0 18px 34px rgba(2, 6, 15, 0.58));
}

.ac-wall-stage__unit-3d {
  width: 100%;
}

.ac-wall-stage__3d-fallback {
  display: grid;
  place-items: center;
  height: 248px;
  color: var(--brand-muted);
  font-size: 12px;
}

.ac-wall-stage__airflow {
  position: absolute;
  bottom: -16px;
  left: 50%;
  width: 78%;
  height: 110px;
  border-radius: 50%;
  background: radial-gradient(closest-side, color-mix(in oklab, var(--stage-tone) 34%, transparent), transparent);
  filter: blur(12px);
  opacity: 0;
  pointer-events: none;
  transform: translateX(-50%) scale(calc(0.85 + var(--airflow-strength, 0.5) * 0.3));
  transition: opacity var(--dur-4) ease, transform var(--dur-3) ease, background var(--dur-4) ease;
}

.ac-wall-stage[data-active="true"] .ac-wall-stage__airflow {
  opacity: calc(0.45 + var(--airflow-strength, 0.5) * 0.45);
  animation: ac-stage-breeze 3.4s ease-in-out infinite;
}

:global(html.dark) .ac-wall-stage__airflow {
  mix-blend-mode: screen;
}

.ac-wall-stage__telemetry {
  position: relative;
  z-index: 1;
  display: grid;
  gap: 10px;
  padding-top: 12px;
  border-top: 1px solid var(--brand-line);
}

.ac-wall-stage__pills {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.ac-telemetry-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 28px;
  padding: 0 10px;
  border: 1px solid var(--brand-line);
  border-radius: 999px;
  background: var(--brand-glass);
  color: var(--brand-muted);
  font-size: 11px;
  font-weight: 600;
}

.ac-telemetry-pill strong {
  color: var(--brand-ink);
  font-weight: 700;
}

.ac-telemetry-pill.is-accent {
  border-color: color-mix(in oklab, var(--stage-tone) 38%, var(--brand-line));
  background: color-mix(in oklab, var(--stage-tone) 12%, var(--brand-glass));
  color: var(--brand-ink);
}

.ac-wall-stage__tip {
  display: flex;
  align-items: center;
  gap: 7px;
  margin: 0;
  color: var(--brand-ink);
  font-size: 12px;
  line-height: 1.5;
}

.ac-wall-stage__tip > span:first-child {
  flex: none;
  color: var(--stage-tone);
}

.ac-wall-stage__tip.is-muted {
  color: var(--brand-muted);
}

.stage-fade-enter-active,
.stage-fade-leave-active {
  transition: opacity var(--dur-2) ease, transform var(--dur-2) var(--ease-out);
}

.stage-fade-enter-from,
.stage-fade-leave-to {
  opacity: 0;
  transform: scale(0.985);
}

@keyframes ac-stage-breeze {
  50% {
    opacity: 0.35;
    transform: translateX(-50%) scale(1.06, 0.92);
  }
}

@media (max-width: 640px) {
  .ac-wall-stage {
    min-height: 360px;
    padding: 16px;
    border-radius: 24px;
  }

  .ac-wall-stage__showcase {
    min-height: 205px;
    padding-bottom: 18px;
  }
}
</style>
