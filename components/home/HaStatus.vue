<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { deviceGroups as groups } from '~/constants/home-controls'
const props = defineProps({
  local: Boolean,
  bridge: Boolean,
  remote: Boolean,
  loggedIn: Boolean,
  remoteConfigured: Boolean,
  connecting: Boolean,
  configuring: Boolean,
  live: Boolean,
  lights: Boolean,
  showLights: { type: Boolean, default: true },
  phase: { type: String, default: null },
  theme: { type: String, default: 'default' },
  weather: { type: String, default: 'clear' },
  names: { type: Object, default: null },
  report: { type: Object, default: null },
  failed: Boolean,
  selected: { type: String, default: null },
  pending: Boolean,
  restoring: Boolean,
  remembered: Boolean,
  session: { type: String, default: null },
  controls: { type: Object, default: null },
  notice: { type: String, default: null },
  textFor: { type: Function, default: null },
})
const emit = defineEmits(['toggle', 'authorize', 'choose', 'tab', 'login', 'configure', 'close'])
const icons = {
  'night-light': 'M4 21h11M9 21V3l12 4M13 10l-2 6m5-5v6m3-5 2 5',
  television: 'M3 4h18v13H3z M8 21h8M12 17v4',
  fan: 'M12 11c-7-4-3-11 2-8 3 2 0 5-1 8m0 1c6-5 12 1 7 5-3 2-5-2-7-4m-2 0c0 9-9 9-9 3 0-3 4-3 9-4 M13.3 12a1.3 1.3 0 1 1-2.6 0 1.3 1.3 0 1 1 2.6 0',
  curtain: 'M2 4h20M4 5v16h6L8 14q3-3 3-9m9 0v16h-6l2-7q-3-3-3-9M4 14h4m8 0h4',
  washer: 'M4 3h16v18H4zM4 8h16M7 5.5h.5m3 0h.5M16 14.5a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
  'robot-vacuum': 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M14 9a2 2 0 1 1-4 0 2 2 0 1 1 4 0 M9 16h6',
  ac: 'M4 4h16q2 0 2 2v6q0 2-2 2H4q-2 0-2-2V6q0-2 2-2M5 14v-3h14v3m-3-7h2M8 17q0 3-3 3m7-3v4m4-4q0 3 3 3',
}
const rows = computed(() =>
  Object.fromEntries(
    Object.keys(props.names).map((key) => {
      const r = props.report?.items?.[key]
      const missing =
        props.live && (props.failed || (!!props.report && (!r || ['unknown', 'unbound', 'unavailable'].includes(r.state))))
      const running =
        props.live &&
        r &&
        !missing &&
        !['off', 'standby', 'docked', 'closed', 'idle', 'paused', '已关机', '待机', '关机'].includes(r.state)
      return [key, { missing, running, label: props.live ? props.textFor(key) : '未同步' }]
    }),
  ),
)
const online = computed(() => Object.values(rows.value).filter((r) => !r.missing).length)
const action = computed(() =>
  props.restoring
    ? '连接中…'
    : props.remembered
      ? '解除授权'
      : props.session
        ? props.controls
          ? '断开控制'
          : '取消授权'
        : '授权并记住',
)
const now = ref(new Date())
let timer
onMounted(() => {
  timer = setInterval(() => (now.value = new Date()), 10000)
})
onUnmounted(() => clearInterval(timer))
const time = computed(() => now.value.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false }))
const day = computed(() => now.value.toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', weekday: 'short' }))
const body = ref(null)
watch(
  () => [props.lights, props.selected, props.configuring],
  () => {
    if (body.value) body.value.scrollTop = 0
  },
)
const overcast = computed(() => props.weather === 'cloudy' || props.weather === 'rain')
const night = computed(() => props.phase === 'night')
</script>
<template>
  <aside class="ha-preview" aria-label="智能家居控制中心" @keydown.esc.stop="selected || configuring ? emit('tab', 'devices') : emit('close')">
    <header class="vista" :data-scene="phase">
      <svg aria-hidden="true" viewBox="0 0 360 98" preserveAspectRatio="xMaxYMax slice">
        <defs>
          <linearGradient id="horizon" x1="0" x2="0" y1="0" y2="1">
            <stop stop-color="var(--sky)" />
            <stop offset="1" stop-color="var(--haze)" />
          </linearGradient>
          <pattern id="windows" patternUnits="userSpaceOnUse" width="11" height="10">
            <rect x="3" y="3" width="4" height="4" rx=".6" fill="var(--lit)" opacity=".74" />
          </pattern>
        </defs>
        <rect width="360" height="98" fill="url(#horizon)" />
        <circle cx="285" cy="33" r="27" fill="#fff" :opacity="overcast ? 0.06 : 0.14" />
        <circle cx="285" cy="33" r="17" :opacity="overcast ? 0.68 : 1" :fill="night ? '#fff4d0' : '#ffdd8f'" />
        <path
          v-if="overcast"
          d="M148 38q3-10 17-10 12-24 32-8 17-4 22 10 11 0 15 8Z M247 43q3-10 17-10 9-18 27-9 19-21 37 2 16-2 24 17Z"
          fill="#fff"
          :opacity="night ? 0.32 : 0.78"
        />
        <path
          v-else-if="night"
          d="M212 20v7m-3-3.5h6m108-6v4m-2-2h4m-75 12v4m-2-2h4m-83-21v4m-2-2h4"
          stroke="#fff"
          stroke-linecap="round"
        />
        <path v-else d="M167 44q1-7 10-7 10-16 22 0 9 0 12 7m96-18q4-6 11-6 9-13 21 0 10 0 12 6" fill="#fff" opacity=".8" />
        <path d="M83 98q93-12 123-35t52 0q33 14 64-16t53-12v70" fill="var(--far)" />
        <path
          d="M115 98h40V87h24V69h19v14h15V51h16v23h10v-8h19v12h9V57h12v24h18V46h22v20h11V55h32v44"
          fill="var(--building)"
          opacity=".66"
        />
        <path d="M167 99l26-10h15V76h20v21h8V64l13-6 12 6v34h15V75h22v23h17V54l16-8 15 8v44h14v10" fill="var(--building)" />
        <path d="M238 66h20v30h-20zm80-11h26v41h-26zm-40 24h17v15h-17z" fill="url(#windows)" />
        <path d="M0 98q64-9 138-4t112-2 113-5v12" fill="var(--building)" opacity=".7" />
        <path
          v-if="weather === 'rain'"
          d="M160 44l-3 8m19-6-2 6m16-9-3 9m19-6-2 6m17-9-3 8m20 3-3 9m25-15-3 8m17-10-2 6m17-4-3 9m20-10-3 8m20-7-2 6m18-8-3 8m13 6-2 6"
          stroke="#eaf6ff"
          stroke-width="1.6"
          stroke-linecap="round"
        />
        <g v-if="weather === 'snow'" fill="#fff" :opacity="night ? 0.72 : 0.85">
          <circle cx="152" cy="18" r="1.4" />
          <circle cx="176" cy="31" r="1.1" opacity="0.65" />
          <circle cx="204" cy="14" r="1.6" />
          <circle cx="232" cy="28" r="1.2" opacity="0.7" />
          <circle cx="248" cy="48" r="1.1" opacity="0.6" />
          <circle cx="268" cy="16" r="1.4" />
          <circle cx="312" cy="24" r="1.7" />
          <circle cx="330" cy="42" r="1.2" opacity="0.7" />
          <circle cx="344" cy="19" r="1.1" opacity="0.6" />
          <circle cx="192" cy="54" r="1" opacity="0.55" />
          <circle cx="222" cy="60" r="1.3" opacity="0.65" />
          <circle cx="298" cy="56" r="1.1" opacity="0.58" />
        </g>
      </svg>
      <time>{{ time }}</time><span>{{ day }}</span>
    </header>
    <nav class="hub-tabs" aria-label="家居面板">
      <button type="button" :aria-pressed="!lights" @click="emit('tab', 'devices')"><i class="i-carbon-devices" />设备</button>
      <button
        v-if="showLights"
        type="button"
        aria-label="分区灯光"
        :aria-expanded="!!lights"
        :aria-pressed="!!lights"
        @click="emit('tab', 'lights')"
      >
        <i class="i-carbon-light" />分区灯光
      </button>
    </nav>
    <header v-if="!lights && !selected && !configuring" class="mobile-sheet-title">
      <strong>设备</strong>
      <button type="button" aria-label="关闭设备面板" @click="emit('close')">
        <i class="i-carbon-close" aria-hidden="true" />
      </button>
    </header>
    <div ref="body" class="hub-scroll" :class="{ 'shows-lights': lights }">
      <slot v-if="lights || selected || configuring" />
      <div v-else class="ha-list">
        <div v-for="group in groups" :key="group.name" role="group" :aria-label="group.name">
          <h3>{{ group.name }}</h3>
          <button
            v-for="key in group.keys"
            :key="key"
            type="button"
            class="ha-row"
            :disabled="pending"
            :class="{ running: rows[key].running, missing: rows[key].missing }"
            @click="emit('choose', key)"
          >
            <svg
              width="21"
              height="21"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.65"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path :d="icons[key] || icons.ac" />
            </svg>
            <span>{{ names[key] }}</span><small v-if="live">{{ rows[key].label }}</small
            ><i class="i-carbon-chevron-right" />
          </button>
        </div>
      </div>
    </div>
    <footer v-if="!local && bridge" class="ha-top">
      <div class="hub-link"><span>模拟模式</span><span>屋主登录后可连接 HA</span></div>
    </footer>
    <footer v-else-if="!local && !bridge" class="ha-top">
      <p v-if="notice" role="status">{{ notice }}</p>
      <div v-if="!loggedIn" class="hub-link">
        <span>模拟模式</span>
        <button type="button" class="ha-action" @click="emit('login')">登录连接 HA</button>
      </div>
      <div v-else-if="!remoteConfigured" class="hub-link">
        <span>Home Assistant</span>
        <button type="button" class="ha-action" @click="emit('configure')">连接我的 HA</button>
      </div>
      <template v-else>
        <div class="hub-link">
          <button type="button" role="switch" aria-label="HA 状态同步" :aria-checked="live" @click="emit('toggle')">
            <i />HA 同步
          </button>
          <span v-if="live">
            {{ failed ? '连接异常' : connecting || !report ? '连接中…' : `直连控制 · ${online} 台在线` }}
          </span>
          <span v-else>已暂停</span>
        </div>
        <div class="hub-auth">
          <span>令牌仅存本机</span>
          <button type="button" class="ha-action" @click="emit('configure')">连接设置</button>
        </div>
      </template>
    </footer>
    <footer v-else class="ha-top">
      <p v-if="notice" role="status">{{ notice }}</p>
      <div class="hub-link">
        <button type="button" role="switch" aria-label="HA 状态同步" :aria-checked="live" @click="emit('toggle')">
          <i />HA 同步
        </button>
        <span v-if="live"
          >{{ failed ? '离线' : !report ? '连接中…' : controls ? '真机控制' : '只读同步'
          }}<template v-if="report"> · {{ online }} 台在线</template></span
        >
        <span v-else>Home Assistant</span>
      </div>
      <div v-if="live" class="hub-auth">
        <span>{{ remembered ? '全屋已记住授权' : session ? '全屋共用授权' : '一次授权，全屋共用' }}</span>
        <button type="button" class="ha-action" :disabled="pending || restoring" @click="emit('authorize')">{{ action }}</button>
      </div>
    </footer>
  </aside>
</template>
