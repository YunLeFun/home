<script setup lang="ts">
import { computed, onMounted, shallowRef } from 'vue'
import type { SceneWeather } from '~/composables/scene-weather'
import { ambientLamp, intensity, zones } from '~/utils/scene3d/home-lights'
import type { LightMode, phaseLamp, RoomLighting, Zone } from '~/utils/scene3d/home-lights'
const props = withDefaults(defineProps<{ phase: keyof typeof phaseLamp, weather?: SceneWeather }>(), { weather: 'clear' })
const settings = defineModel<RoomLighting>({ required: true })
const emit = defineEmits<{ close: [] }>()
const closeButton = shallowRef<HTMLButtonElement>()
const modes = [
  ['auto', '自动'],
  ['on', '开'],
  ['off', '关'],
] as const
const level = (id: Zone) => intensity(id, settings.value, ambientLamp(props.phase, props.weather))
const count = computed(() => zones.filter(([id]) => level(id) > 0).length)
function change(mode: LightMode, zone?: Zone) {
  const next = { ...settings.value.modes }
  for (const [key] of zones) {
    if (zone && key !== zone) continue
    if (mode === 'auto') Reflect.deleteProperty(next, key)
    else next[key] = mode
  }
  settings.value = { ...settings.value, modes: next }
}
function setBrightness(event: Event) {
  settings.value = { ...settings.value, brightness: (event.target as HTMLInputElement).valueAsNumber }
}
onMounted(() => closeButton.value?.focus({ preventScroll: true }))
</script>
<template>
  <aside id="my-home-lights" class="light-panel" aria-label="分区灯光" @keydown.esc.stop="emit('close')">
    <header>
      <strong>分区灯光</strong>
      <span aria-live="polite">模拟 · {{ count }} / {{ zones.length }} 亮起</span>
      <button ref="closeButton" type="button" aria-label="关闭灯光面板" @click="emit('close')">
        <i class="i-carbon-close" />
      </button>
    </header>
    <div class="presets" role="group" aria-label="全屋照明">
      <button
        v-for="[mode, label] in modes"
        :key="mode"
        type="button"
        :aria-pressed="zones.every(([id]) => (settings.modes[id] ?? 'auto') === mode)"
        @click="change(mode)"
      >
        {{ mode === 'auto' ? '跟随昼夜' : '全' + label }}
      </button>
    </div>
    <label class="dim"
      >亮度
      <input
        type="range"
        min="10"
        max="100"
        step="5"
        aria-label="模拟灯光亮度"
        :value="settings.brightness"
        @input="setBrightness"
      >
      <output>{{ settings.brightness }}%</output>
    </label>
    <div class="lights">
      <div v-for="[id, name, fixture] in zones" :key="id" class="light-row" role="group" :aria-label="name + fixture">
        <span class="status" :class="{ lit: level(id) > 0 }" aria-hidden="true" />
        <b>{{ name }}</b><small>{{ fixture }}</small>
        <div class="choices">
          <button
            v-for="[mode, label] in modes"
            :key="mode"
            type="button"
            :aria-label="name + ' · ' + label"
            :aria-pressed="(settings.modes[id] ?? 'auto') === mode"
            @click="change(mode, id)"
          >
            {{ label }}
          </button>
        </div>
      </div>
    </div>
    <footer>只改变模型中的灯光，不控制家中设备</footer>
  </aside>
</template>
<style scoped>
.light-panel {
  --tint: color-mix(in srgb, var(--brand-primary) 14%, transparent);
  position: absolute;
  top: 64px;
  right: 14px;
  z-index: 16;
  width: min(318px, calc(100% - 24px));
  max-height: calc(100% - 78px);
  padding: 12px 14px;
  box-sizing: border-box;
  overflow: auto;
  overscroll-behavior: contain;
  color: var(--brand-ink);
  background: var(--brand-glass-strong);
  border: 1px solid var(--brand-line);
  border-radius: 20px;
  backdrop-filter: blur(26px) saturate(1.35);
  box-shadow: var(--shadow-lg);
  font-size: 13px;
  scrollbar-width: thin;
  font-variant-numeric: tabular-nums;
}
header,
.dim,
.light-row,
.choices,
.presets {
  display: flex;
  align-items: center;
}
header {
  gap: 10px;
  margin-bottom: 9px;
}
header strong {
  font-size: 16px;
}
header span,
small,
footer {
  font-size: 11px;
  color: var(--brand-muted);
}
button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: inherit;
  cursor: pointer;
  font: inherit;
  border: none;
  padding: 0;
  border-radius: 9px;
  min-width: 34px;
  height: 30px;
  background: transparent;
  touch-action: manipulation;
}
button:hover {
  background: var(--tint);
}
button:focus-visible,
input:focus-visible {
  outline: 2px solid var(--brand-primary);
  outline-offset: 1px;
}
header button {
  margin-left: auto;
  background: var(--brand-glass-sunken);
  font-size: 19px;
  border-radius: 50%;
  min-width: 30px;
}
.presets,
.choices {
  border-radius: 11px;
  padding: 3px;
  gap: 2px;
  background: var(--brand-glass-sunken);
}
.presets button {
  flex: 1;
  font-weight: 600;
}
.presets button[aria-pressed='true'] {
  background: var(--brand-primary);
  color: var(--ylf-c-text-on-accent);
}
.dim {
  padding: 12px 1px;
  gap: 11px;
  border-bottom: 1px solid var(--brand-line);
  font-weight: 600;
}
.dim input {
  flex: 1;
  min-width: 60px;
  height: 22px;
  accent-color: var(--brand-primary);
  cursor: pointer;
}
.dim output {
  width: 39px;
  color: var(--brand-primary);
  text-align: right;
}
.lights {
  margin: 4px 0;
}
.light-row {
  min-height: 42px;
  gap: 7px;
}
.light-row b {
  font-weight: 600;
}
.status {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  margin: 0 2px;
  background: var(--brand-muted);
  opacity: 0.48;
}
.status.lit {
  background: #ffb02f;
  opacity: 1;
  box-shadow:
    0 0 0 3px #f8b74729,
    0 0 9px #ffb02f77;
}
.choices {
  margin-left: auto;
  font-size: 12px;
}
.choices button:first-child {
  width: 46px;
}
.choices button[aria-pressed='true'] {
  font-weight: 700;
  color: var(--brand-primary);
  background: var(--tint);
}
footer {
  padding-top: 10px;
  border-top: 1px solid var(--brand-line);
  text-align: center;
}
@media (min-width: 721px) and (max-height: 850px) {
  .light-panel {
    padding-block: 9px;
  }
  header {
    margin-bottom: 6px;
  }
  .dim {
    padding: 7px 0;
  }
  .light-row {
    min-height: 37px;
  }
  .choices button {
    height: 28px;
  }
  footer {
    padding-top: 6px;
  }
}
@media (max-width: 720px) {
  .light-panel {
    top: 53px;
    right: 8px;
    max-height: calc(100% - 61px);
    width: min(334px, calc(100% - 16px));
    padding: 10px 12px;
  }
  .light-row {
    min-height: 44px;
  }
  .choices button {
    min-width: 36px;
    height: 32px;
  }
  .dim {
    padding-block: 8px;
  }
  footer {
    display: none;
  }
}
@media (max-width: 355px) {
  small {
    display: none;
  }
}
</style>
