<script setup>
import { computed, provide } from 'vue'
import { HOME_DEVICES } from '~/constants/home'
import { resolveDevicePluginComponent } from '~/devices/registry'
const props = defineProps({
  live: Boolean,
  name: { type: String, default: null },
  target: { type: String, default: null },
  report: { type: Object, default: null },
  summary: { type: String, default: null },
  pending: Boolean,
  notice: { type: String, default: null },
  authorized: Boolean,
  connecting: Boolean,
  remembered: Boolean,
})
const emit = defineEmits(['close', 'send', 'authorize', 'choose'])
const id = computed(() => (['main', 'second'].includes(props.target) ? 'air-conditioner' : props.target))
const definition = computed(() => HOME_DEVICES[id.value])
const panel = computed(() => (definition.value ? resolveDevicePluginComponent(id.value, 'quickControl') : null))
const row = computed(() => props.report?.items?.[props.target] ?? {})
const actions = computed(() => props.report?.actions?.[props.target] ?? [])
const available = computed(() => row.value.state && !['unknown', 'unbound', 'unavailable'].includes(row.value.state))
const WASHER_SOAK_DRY_LABEL = '浸泡 + 烘干'
const DRYING_DEGREE_LABELS = {
  Store: '储藏',
  'Wear Immediately': '即穿',
  Ironing: '熨烫',
  Close: '关闭',
}
function knownState(entry) {
  return !!entry?.state && !['unknown', 'unbound', 'unavailable'].includes(entry.state)
}
const running = computed(
  () =>
    !!available.value &&
    !['off', 'standby', 'docked', 'closed', 'idle', 'paused', '已关机', '待机', '待机中', '暂停中', '洗涤完成'].includes(
      row.value.state,
    ),
)
const tone = computed(() =>
  !running.value ? 'idle' : row.value.state === 'heat' ? 'heat' : id.value === 'air-conditioner' ? 'cool' : 'active',
)
const state = computed(() => ({
  status: id.value === 'air-conditioner' ? running.value : row.value.state,
  mode: row.value.state === 'heat' ? 'hot' : 'cold',
  temperature: row.value.target,
  power: !!available.value && !['off', 'standby'].includes(row.value.state),
  volume: row.value.volume,
  muted: row.value.muted,
  playing: row.value.state === 'playing',
  speed: row.value.speed,
  oscillating: row.value.oscillating,
}))
const isAC = computed(() => id.value === 'air-conditioner')
function label(a) {
  const map = {
    start: '开始清扫',
    pause: id.value === 'television' ? '暂停' : '暂停清扫',
    return: '回充',
    play: '播放',
    'toggle-power': state.value.power ? '关机' : '开机',
    toggle: state.value.power ? '关闭' : '打开',
    toggleStatus: running.value ? '关机' : actions.value.includes('制冷') ? '制冷' : '制热',
    mode: a.mode === 'hot' ? '制热' : '制冷',
    increment: '设为 ' + (row.value.target + 1) + '°C',
    decrement: '设为 ' + (row.value.target - 1) + '°C',
    'toggle-muted': row.value.muted ? '取消静音' : '静音',
    'set-volume': '音量 ' + a.volume + '%',
    'toggle-oscillation': row.value.oscillating ? '关闭摇头' : '开启摇头',
    'set-speed': '风速 ' + a.speed + ' 档',
  }
  return map[a.type]
}
function allows(a) {
  return !props.pending && actions.value.includes(typeof a === 'string' ? a : label(a))
}
function dispatch(a) {
  if (allows(a)) emit('send', typeof a === 'string' ? a : label(a))
}
const device = {
  state,
  allows,
  dispatch,
  capabilities: computed(() => ({
    minTemperature: row.value.min ?? 16,
    maxTemperature: row.value.max ?? 30,
    temperatureStep: 1,
    hvacModes: [...(allows('制冷') ? ['cool'] : []), ...(allows('制热') ? ['heat'] : [])],
  })),
  acMode: computed(() => row.value.state),
  acModeLabel: computed(() => ({ cool: '制冷', heat: '制热', auto: '自动', dry: '除湿' })[row.value.state] || ''),
  linkReady: computed(() => !!actions.value.length && !props.pending),
  binding: computed(() => true),
  linkError: computed(() => null),
  targetTemperature: computed(() => row.value.target ?? null),
  temperatureAvailable: computed(() => allows({ type: 'increment' }) || allows({ type: 'decrement' })),
  visualProgress: computed(() => 0),
}
provide('home-ha-quick', device)
const others = computed(() => (id.value === 'washer' ? ['开始洗涤', '暂停洗涤', '停止洗涤'] : ['打开', '停止', '合上']))
const washerMeta = computed(() => {
  if (id.value !== 'washer') return ''
  const items = props.report?.items ?? {}
  const parts = []
  if (knownState(items.washerMode)) parts.push(items.washerMode.state)
  if (knownState(items.washerSoak)) {
    const soak = Number(items.washerSoak.state)
    if (Number.isFinite(soak)) parts.push(soak > 0 ? `浸泡 ${soak} 分钟` : '不浸泡')
  }
  if (knownState(items.washerDryLevel)) {
    const level = items.washerDryLevel.state
    if (level === '不烘干') {
      parts.push('不烘干')
    } else if (knownState(items.washerDryDegree) && items.washerDryDegree.state !== 'Close') {
      const degree = items.washerDryDegree.state
      parts.push(`${level}（${DRYING_DEGREE_LABELS[degree] || degree}）`)
    } else {
      parts.push(level)
    }
  }
  return parts.join(' · ')
})
const washerHint = computed(() => {
  if (id.value !== 'washer') return null
  if (!props.authorized) return '授权后可一键开启浸泡 + 烘干或控制洗涤'
  const items = props.report?.items ?? {}
  if (items.remote?.state !== 'on' && !actions.value.length) return '请先确认机身允许远程控制。'
  if (items.washerDoor?.state === '舱门已开') return '舱门未关好，请先关门后再一键启动。'
  if (/工作中|洗涤中|运行中|暂停中|预约中/.test(row.value.state)) return '当前洗涤尚未结束，停止后可再次一键开启浸泡 + 烘干。'
  return null
})
</script>
<template>
  <aside class="quick-control ui-card ha-remote" :data-tone="tone" :aria-label="name + '快捷控制'">
    <span class="quick-control__glow" aria-hidden="true" />
    <header class="quick-control__header">
      <div class="quick-control__device">
        <span class="quick-control__thumb" :class="{ 'is-running': running }">
          <svg
            v-if="id === 'night-light'"
            width="50"
            height="50"
            viewBox="0 0 32 32"
            stroke="currentColor"
            stroke-width="2"
            fill="none"
            stroke-linecap="round"
            aria-hidden="true"
          >
            <path d="M6 27h13M12 27V6l15 4" />
            <path v-if="running" d="M17 12l-2 6m7-5v6m4-5 2 6" stroke="#f9ba52" />
          </svg>
          <PluginIcon v-else-if="definition" :icon="definition.appIcon" :size="50" :active="running" :tone="tone" :speed="1" />
          <svg
            v-else
            viewBox="0 0 52 52"
            width="48"
            height="48"
            fill="none"
            stroke="currentColor"
            stroke-width="2.4"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <g v-if="id === 'washer'">
              <rect x="7" y="3" width="38" height="46" rx="7" />
              <path d="M7 15h38M14 9h6m13 0h4" />
              <circle cx="26" cy="31" r="11" />
              <path d="M15 31q6-5 11 0t11 0" />
            </g>
            <path v-else d="M3 7h46M7 8v37h14l-5-20Q26 17 24 8m21 0v37H31l5-20Q26 17 28 8M7 26h9m20 0h9" />
          </svg>
        </span>
        <span
          ><small>HOME ASSISTANT</small><strong>{{ name }}</strong></span
        >
      </div>
      <button type="button" class="quick-control__close" aria-label="关闭快捷控制" @click="emit('close')">
        <span class="i-carbon-close" />
      </button>
    </header>
    <div
      v-if="isAC"
      class="ui-segments"
      :style="{ '--count': 3, '--index': ['air-conditioner', 'main', 'second'].indexOf(target) }"
    >
      <button
        v-for="(room, i) in ['客厅', '主卧', '次卧']"
        :key="room"
        :aria-pressed="target === ['air-conditioner', 'main', 'second'][i]"
        :disabled="pending"
        @click="emit('choose', ['air-conditioner', 'main', 'second'][i])"
      >
        {{ room }}
      </button>
    </div>
    <span class="ui-chip" role="status" :data-status="available ? 'synced' : 'error'"><i />{{ summary }}</span>
    <section v-if="available" class="quick-control__body">
      <div v-if="id === 'night-light'" class="lamp-settings">
        <button
          type="button"
          class="ui-wide"
          :disabled="!allows(running ? '关灯' : '开灯')"
          @click="dispatch(running ? '关灯' : '开灯')"
        >
          {{ running ? '关灯' : '开灯' }}
        </button>
        <template v-if="running">
          <section v-for="setting in ['亮度', '色温']" :key="setting">
            <template v-if="actions.some((a) => a.startsWith(setting))">
              <strong>{{ setting }}</strong>
              <div class="lamp-steps">
                <button
                  v-for="cmd in actions.filter((a) => a.startsWith(setting))"
                  :key="cmd"
                  type="button"
                  :aria-label="cmd"
                  :disabled="!allows(cmd)"
                  @click="dispatch(cmd)"
                >
                  {{ cmd.slice(3) }}
                </button>
              </div>
            </template>
          </section>
        </template>
        <small>{{ !authorized ? '授权后可控制真实台灯' : running ? '调整前会请求确认' : '开灯后可调亮度和色温' }}</small>
      </div>
      <component :is="panel" v-else-if="panel" />
      <template v-else>
        <div class="ha-symbol">
          <strong>{{ id === 'washer' ? row.state : summary }}</strong>
          <small>{{ id === 'washer' ? '米家洗衣机 Pro · 蓝氧洗烘 10 kg' : '米家智能窗帘 3 Pro' }}</small>
          <small v-if="id === 'washer' && washerMeta" class="ha-washer-meta">{{ washerMeta }}</small>
        </div>
        <button
          v-if="id === 'washer'"
          type="button"
          class="ui-wide ha-preset"
          :disabled="!allows(WASHER_SOAK_DRY_LABEL)"
          @click="dispatch(WASHER_SOAK_DRY_LABEL)"
        >
          <span class="ha-preset__title">
            <span class="i-carbon-rain-drop" aria-hidden="true" />
            <span>一键浸泡 + 烘干</span>
          </span>
          <small class="ha-preset__sub">智能洗 · 浸泡 20 分钟 · 智能烘干（储藏）</small>
        </button>
        <div class="ha-pad">
          <button v-for="cmd in others" :key="cmd" type="button" class="ui-wide" :disabled="!allows(cmd)" @click="dispatch(cmd)">
            {{ cmd }}
          </button>
        </div>
        <small v-if="id === 'washer' && washerHint" class="ha-washer-hint">{{ washerHint }}</small>
      </template>
    </section>
    <small v-else>{{ live ? '设备状态不可用，已暂停操作。' : '打开下方 HA 同步，查看这台设备的实时状态。' }}</small>
  </aside>
</template>
<style scoped>
.quick-control {
  --qc-tone: var(--brand-secondary);
  position: relative;
  display: grid;
  gap: 14px;
  width: 316px;
  overflow: hidden;
  padding: 18px;
}

.quick-control[data-tone='cool'] {
  --qc-tone: var(--tone-cool);
}
.quick-control[data-tone='heat'] {
  --qc-tone: var(--tone-heat);
}
.quick-control[data-tone='warm'] {
  --qc-tone: var(--tone-warm);
}
.quick-control.is-standalone {
  width: min(100%, 420px);
}

/* Tinted light that follows the device state */
.quick-control__glow {
  position: absolute;
  z-index: -1;
  top: -40%;
  left: -20%;
  width: 140%;
  height: 80%;
  background: radial-gradient(closest-side, color-mix(in oklab, var(--qc-tone) 22%, transparent), transparent);
  opacity: 0.5;
  pointer-events: none;
  transition:
    background var(--dur-4) ease,
    opacity var(--dur-4) ease;
}

.quick-control:not([data-tone='idle']) .quick-control__glow {
  opacity: 1;
}
.quick-control__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.quick-control__close {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border: 0;
  border-radius: 11px;
  background: var(--brand-glass-sunken);
  color: var(--brand-muted);
  cursor: pointer;
  transition:
    transform var(--dur-2) var(--ease-spring),
    background var(--dur-1) ease;
}
.quick-control__close:hover {
  transform: rotate(90deg);
}
.quick-control__device {
  display: flex;
  align-items: center;
  gap: 11px;
  min-width: 0;
}
.quick-control__device > span:last-child {
  display: grid;
  gap: 2px;
}
.quick-control__device small {
  color: var(--brand-faint);
  font-size: 9px;
  font-weight: 650;
  letter-spacing: 0.1em;
}
.quick-control__device strong {
  font-size: 15px;
  letter-spacing: -0.01em;
}
.quick-control__thumb {
  display: grid;
  place-items: center;
  width: 50px;
  height: 50px;
  border-radius: 27%;
}
.quick-control:not(.is-standalone) .quick-control__thumb {
  view-transition-name: device-hero;
}
.quick-control__thumb.is-running {
  animation: float-y 3.2s ease-in-out infinite;
}
.quick-control__body {
  display: grid;
  gap: 14px;
}
.body-swap-enter-active,
.body-swap-leave-active {
  transition:
    opacity var(--dur-2) var(--ease-out),
    transform var(--dur-2) var(--ease-out);
}
.body-swap-enter-from {
  opacity: 0;
  transform: translateY(8px);
}
.body-swap-leave-to {
  opacity: 0;
  transform: translateY(-6px);
}

@media (max-width: 720px) {
  .quick-control {
    width: 100%;
    padding: 16px 16px calc(16px + var(--safe-bottom, env(safe-area-inset-bottom)));
    border-radius: 26px 26px 0 0;
  }
  .quick-control:not(.is-standalone)::before {
    justify-self: center;
    width: 38px;
    height: 4px;
    margin: -6px 0 2px;
    border-radius: 999px;
    background: var(--brand-line-strong);
    content: '';
  }
}
</style>

<style scoped>
.lamp-settings {
  display: grid;
  gap: 10px;
  width: 100%;
}
.lamp-settings strong,
.lamp-settings small {
  font-size: 12px;
  color: var(--brand-muted);
}
.lamp-steps {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 4px;
  margin-top: 5px;
}
.lamp-steps button {
  padding: 9px 1px;
  font-size: 12px;
  cursor: pointer;
  background: var(--brand-glass-sunken);
  color: var(--brand-ink);
  border: 1px solid var(--brand-line);
  border-radius: 9px;
}
.lamp-steps button:hover {
  color: var(--brand-primary);
}
.ha-remote {
  pointer-events: auto;
  color: var(--brand-ink);
  max-height: 100%;
  overflow-y: auto;
}
.ha-remote :deep(button:disabled) {
  cursor: not-allowed;
  opacity: 0.45;
}
.ha-remote > small,
.ha-symbol small {
  font-size: 12px;
  color: var(--brand-muted);
}
.ha-symbol {
  display: grid;
  justify-items: center;
  gap: 8px;
  padding: 12px;
}
.ha-symbol strong {
  font-size: 24px;
}
.ha-pad {
  display: flex;
  gap: 6px;
}
.ha-pad .ui-wide {
  padding: 9px 4px;
  flex: 1;
  font-size: 13px;
}
.ha-preset {
  flex-direction: column;
  gap: 3px;
  width: 100%;
  padding: 11px 12px;
  border-color: var(--brand-primary);
  background: var(--brand-primary-soft);
  color: var(--brand-primary);
}
.ha-preset:hover:not(:disabled) {
  background: var(--brand-primary);
  color: var(--ylf-c-text-on-accent);
}
.ha-preset__title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  font-weight: 700;
}
.ha-preset__sub {
  font-size: 11px;
  font-weight: 500;
  opacity: 0.85;
}
.ha-washer-meta {
  font-size: 11px;
  color: var(--brand-muted);
  text-align: center;
}
.ha-washer-hint {
  font-size: 12px;
  color: var(--brand-muted);
}
.ha-remote .quick-control__thumb {
  color: var(--brand-primary);
}
</style>
