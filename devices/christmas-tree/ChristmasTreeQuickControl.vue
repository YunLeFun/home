<script setup lang="ts">
import { computed } from 'vue'
import { CHRISTMAS_TREE_LIGHT_MODES, CHRISTMAS_TREE_PALETTES } from './manifest'

const props = withDefaults(defineProps<{
  deviceId?: string
}>(), {
  deviceId: 'christmas-tree',
})

const device = useDeviceState('christmas-tree', props.deviceId)
const state = computed(() => device.state.value)
const lightModeIndex = computed(() => Math.max(0, CHRISTMAS_TREE_LIGHT_MODES.findIndex(item => item.id === state.value.lightMode)))
const orbTone = computed(() => state.value.palette === 'frost' ? 'cool' : 'warm')
const caption = computed(() => {
  if (!state.value.power)
    return '已熄灯 · 保留冬日摆件'
  const mode = CHRISTMAS_TREE_LIGHT_MODES.find(item => item.id === state.value.lightMode)?.label ?? '闪烁'
  const palette = CHRISTMAS_TREE_PALETTES.find(item => item.id === state.value.palette)?.label ?? '经典红金'
  return `${mode} · ${palette}`
})
</script>

<template>
  <div class="tree-quick" :data-tone="orbTone">
    <div class="ui-hero">
      <button
        class="ui-orb"
        :data-tone="orbTone"
        :class="{ 'is-on': state.power }"
        type="button"
        :aria-pressed="state.power"
        :aria-label="state.power ? '关闭圣诞树灯串' : '点亮圣诞树灯串'"
        @click="device.dispatch({ type: 'toggle' })"
      >
        <span class="i-carbon-star-filled" />
      </button>
      <div>
        <strong>{{ state.power ? '已点亮' : '已熄灯' }}</strong>
        <small>{{ caption }}</small>
      </div>
    </div>

    <div
      class="ui-segments"
      :data-empty="!state.power"
      :style="{ '--count': CHRISTMAS_TREE_LIGHT_MODES.length, '--index': lightModeIndex }"
      role="group"
      aria-label="灯效模式"
    >
      <button
        v-for="mode in CHRISTMAS_TREE_LIGHT_MODES"
        :key="mode.id"
        type="button"
        :aria-pressed="state.power && state.lightMode === mode.id"
        :style="{ '--segment-tone': orbTone === 'cool' ? 'var(--tone-cool-text)' : 'var(--tone-warm-text)' }"
        @click="device.dispatch({ type: 'set-light-mode', lightMode: mode.id })"
      >
        {{ mode.label }}
      </button>
    </div>

    <div class="tree-palettes" role="group" aria-label="装饰配色">
      <button
        v-for="palette in CHRISTMAS_TREE_PALETTES"
        :key="palette.id"
        class="tree-palette"
        :class="{ 'is-selected': state.palette === palette.id }"
        type="button"
        :aria-pressed="state.palette === palette.id"
        @click="device.dispatch({ type: 'set-palette', palette: palette.id })"
      >
        <span class="tree-palette__swatches" aria-hidden="true">
          <i v-for="color in palette.swatches" :key="color" :style="{ backgroundColor: color }" />
        </span>
        <span class="tree-palette__label">{{ palette.label }}</span>
      </button>
    </div>

    <div class="tree-toggles">
      <button
        class="ui-wide tree-toggle"
        type="button"
        :aria-pressed="state.topper"
        @click="device.dispatch({ type: 'toggle-topper' })"
      >
        <span class="i-carbon-star" />
        <span>树顶亮星</span>
        <i class="tree-toggle__dot" aria-hidden="true" />
      </button>
      <button
        class="ui-wide tree-toggle"
        type="button"
        :aria-pressed="state.snowDust"
        @click="device.dispatch({ type: 'toggle-snow-dust' })"
      >
        <span class="i-carbon-snowflake" />
        <span>枝头积雪</span>
        <i class="tree-toggle__dot" aria-hidden="true" />
      </button>
    </div>
  </div>
</template>

<style scoped>
.tree-quick {
  --tree-accent: var(--tone-warm);
  display: grid;
  gap: 12px;
  width: 100%;
}
.tree-quick[data-tone="cool"] { --tree-accent: var(--tone-cool); }

.tree-palettes {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 4px;
  padding: 4px;
  border: 1px solid var(--brand-line);
  border-radius: 15px;
  background: var(--brand-glass-sunken);
}

.tree-palette {
  display: grid;
  justify-items: center;
  gap: 6px;
  padding: 10px 6px;
  border: 1px solid transparent;
  border-radius: 11px;
  background: transparent;
  color: var(--brand-muted);
  font: inherit;
  cursor: pointer;
  transition:
    background var(--dur-2) ease,
    border-color var(--dur-2) ease,
    box-shadow var(--dur-2) ease,
    color var(--dur-2) ease,
    transform var(--dur-2) var(--ease-spring);
}
.tree-palette:hover { color: var(--brand-ink); }
.tree-palette:active { transform: scale(0.96); }
.tree-palette.is-selected {
  border-color: color-mix(in oklab, var(--tree-accent) 46%, var(--brand-line));
  background: var(--brand-glass-strong);
  box-shadow: var(--shadow-sm), inset 0 1px 0 var(--brand-highlight);
  color: var(--brand-ink);
}

.tree-palette__swatches {
  display: inline-flex;
  align-items: center;
  gap: 3px;
}
.tree-palette__swatches i {
  width: 11px;
  height: 11px;
  border: 1px solid rgba(15, 23, 42, 0.14);
  border-radius: 50%;
  box-shadow: inset 0 1px 1px rgba(255, 255, 255, 0.45);
}
html.dark .tree-palette__swatches i {
  border-color: rgba(255, 255, 255, 0.18);
}

.tree-palette__label {
  font-size: 11px;
  font-weight: 650;
  line-height: 1.15;
  white-space: nowrap;
}

.tree-toggles {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}
.tree-toggle {
  justify-content: flex-start;
  padding-inline: 11px;
  min-height: 40px;
  font-size: 11px;
  background: var(--brand-glass-sunken);
  transition:
    background var(--dur-2) ease,
    border-color var(--dur-2) ease,
    color var(--dur-2) ease,
    transform var(--dur-2) var(--ease-spring);
}
.tree-toggle > span:first-child { font-size: 14px; flex: none; }
.tree-toggle__dot {
  width: 6px;
  height: 6px;
  margin-left: auto;
  border-radius: 50%;
  background: var(--brand-line-strong);
  transition: background var(--dur-2) ease, box-shadow var(--dur-2) ease;
}
.tree-toggle[aria-pressed="true"] {
  border-color: color-mix(in oklab, var(--tree-accent) 44%, var(--brand-line));
  background: color-mix(in oklab, var(--tree-accent) 12%, var(--brand-glass-strong));
  color: var(--brand-ink);
}
.tree-toggle[aria-pressed="true"] > span:first-child { color: var(--tree-accent); }
.tree-toggle[aria-pressed="true"] .tree-toggle__dot {
  background: var(--tree-accent);
  box-shadow: 0 0 0 3px color-mix(in oklab, var(--tree-accent) 22%, transparent);
}
</style>
