<script setup lang="ts">
import * as THREE from 'three'
import { computed, onMounted, onUnmounted, shallowRef, watch } from 'vue'
import { buildChristmasTree } from '~/utils/scene3d/christmas-tree'
import { Kit } from '~/utils/scene3d/kit'
import { createSnowfield, type ParticleField } from '~/utils/scene3d/props/particles'
import { CHRISTMAS_TREE_LIGHT_MODES, CHRISTMAS_TREE_PALETTES, christmasTreeManifest } from './manifest'
import ChristmasTreeQuickControl from './ChristmasTreeQuickControl.vue'

const props = withDefaults(defineProps<{ deviceId?: string }>(), { deviceId: 'christmas-tree' })

const device = useDeviceState('christmas-tree', props.deviceId)
const homeTheme = useHomeTheme()
const colorMode = useColorMode()

const canvasRef = shallowRef<HTMLCanvasElement | null>(null)
const studioNight = shallowRef(false)
const autoRotate = shallowRef(true)
const musicPlaying = shallowRef(false)
const webglFailed = shallowRef(false)
const reducedMotion = shallowRef(false)

let mediaQuery: MediaQueryList | null = null
let renderer: THREE.WebGLRenderer | null = null
let kit: Kit | null = null
let treeModel: ReturnType<typeof buildChristmasTree> | null = null
let frameId = 0
let lastTime = 0
let resizeObserver: ResizeObserver | null = null
let intersectionObserver: IntersectionObserver | null = null
let inView = true
let yaw = 0.25
let targetYaw = 0.25
let pitch = 0.21
let dragging = false
let lastPointerX = 0
let lastPointerY = 0
let hemiLight: THREE.HemisphereLight | null = null
let keyLight: THREE.DirectionalLight | null = null
let rimLight: THREE.DirectionalLight | null = null
let stageScene: THREE.Scene | null = null
let stageCamera: THREE.PerspectiveCamera | null = null
let snowfield: ParticleField | null = null
let audioCtx: AudioContext | null = null
let musicTimer: ReturnType<typeof setTimeout> | null = null

const state = computed(() => device.state.value)
const isChristmasTheme = computed(() => homeTheme.isChristmas.value)
const tone = computed(() => !state.value.power ? 'idle' : state.value.palette === 'frost' ? 'cool' : 'warm')
const studioSubtitle = computed(() => {
  if (!state.value.power)
    return '节日摆件 · 灯光已熄灭，保留冬季松枝造型'
  const mode = CHRISTMAS_TREE_LIGHT_MODES.find(item => item.id === state.value.lightMode)?.label ?? '闪烁'
  const palette = CHRISTMAS_TREE_PALETTES.find(item => item.id === state.value.palette)?.label ?? '经典红金'
  return `云端节日摆件 · ${mode}灯效 · ${palette}`
})
const syncStatus = computed(() => device.syncStatus.value)
const syncLabel = computed(() => {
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

function applyTreeVisual() {
  const s = device.state.value
  treeModel?.setVisual({
    active: s.power,
    tone: s.power ? (s.palette === 'frost' ? 'cool' : 'warm') : 'idle',
    lightMode: s.lightMode,
    palette: s.palette,
    topper: s.topper,
    snowDust: s.snowDust,
  })
  invalidate()
}

function applyStudioLighting() {
  if (!hemiLight || !keyLight || !rimLight)
    return
  if (studioNight.value) {
    hemiLight.color.set('#9ab6e6')
    hemiLight.groundColor.set('#2a3142')
    hemiLight.intensity = 0.72
    keyLight.color.set('#dce8ff')
    keyLight.intensity = 0.92
    rimLight.color.set('#ffd093')
    rimLight.intensity = 0.65
  }
  else {
    hemiLight.color.set('#f5f9ff')
    hemiLight.groundColor.set('#e2d2be')
    hemiLight.intensity = 1.48
    keyLight.color.set('#fff3e0')
    keyLight.intensity = 2.08
    rimLight.color.set('#cfe2ff')
    rimLight.intensity = 0.56
  }
  invalidate()
}

function renderFrame(now: number) {
  if (!renderer || !stageScene || !stageCamera || !treeModel)
    return
  const dt = lastTime ? Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000)) : 1 / 60
  lastTime = now
  const t = now / 1000

  if (!dragging && autoRotate.value && !reducedMotion.value)
    targetYaw += dt * 0.24
  if (reducedMotion.value && !dragging && Math.abs(targetYaw - yaw) <= 0.001)
    yaw = targetYaw
  else
    yaw += (targetYaw - yaw) * (1 - Math.exp(-dt * 8))

  const radius = 3.72
  const targetY = 0.76
  stageCamera.position.set(
    Math.sin(yaw) * Math.cos(pitch) * radius,
    targetY + Math.sin(pitch) * radius,
    Math.cos(yaw) * Math.cos(pitch) * radius,
  )
  stageCamera.lookAt(0, targetY, 0)

  snowfield?.update(dt, t, reducedMotion.value)
  treeModel.update(dt, t, reducedMotion.value)
  renderer.render(stageScene, stageCamera)
}

function tick(now: number) {
  frameId = 0
  if (!inView || document.hidden) {
    lastTime = 0
    return
  }
  renderFrame(now)
  const settling = dragging || Math.abs(targetYaw - yaw) > 0.001
  if (!reducedMotion.value || settling)
    frameId = requestAnimationFrame(tick)
  else
    lastTime = 0
}

function invalidate() {
  if (!renderer || !inView || document.hidden)
    return
  if (!frameId)
    frameId = requestAnimationFrame(tick)
}

function onVisibilityChange() {
  if (document.hidden) {
    cancelAnimationFrame(frameId)
    frameId = 0
    lastTime = 0
  }
  else {
    invalidate()
  }
}

function initScene() {
  const canvas = canvasRef.value
  if (!canvas)
    return
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' })
  }
  catch {
    webglFailed.value = true
    return
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.NeutralToneMapping
  renderer.toneMappingExposure = 1.04
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap

  kit = new Kit()
  stageScene = new THREE.Scene()
  stageCamera = new THREE.PerspectiveCamera(31, 1, 0.1, 30)

  hemiLight = new THREE.HemisphereLight('#f5f9ff', '#e2d2be', 1.48)
  keyLight = new THREE.DirectionalLight('#fff3e0', 2.08)
  keyLight.position.set(-2.5, 4.2, 3.2)
  keyLight.castShadow = true
  keyLight.shadow.mapSize.set(1024, 1024)
  Object.assign(keyLight.shadow.camera, { left: -2.2, right: 2.2, top: 2.4, bottom: -1.4, near: 0.5, far: 12 })
  keyLight.shadow.bias = -0.0005
  rimLight = new THREE.DirectionalLight('#cfe2ff', 0.56)
  rimLight.position.set(2.4, 2.2, -2.5)
  stageScene.add(hemiLight, keyLight, rimLight)

  // Soft snowy oak turntable pedestal matching Home's warm clay diorama
  const baseMat = kit.material('#c99a6b', { roughness: 0.68 })
  const rimMat = kit.material('#f2f6fb', { roughness: 0.85 })
  const pedestal = kit.mesh(kit.cylinder(0.84, 0.9, 0.085, 48), baseMat, 0, -0.043, 0)
  const snowCap = kit.mesh(kit.cylinder(0.8, 0.82, 0.018, 48), rimMat, 0, 0.002, 0)
  stageScene.add(pedestal, snowCap)

  treeModel = buildChristmasTree(kit)
  stageScene.add(treeModel.object)
  applyTreeVisual()
  applyStudioLighting()

  // Gentle studio snowfall via shared particle helper
  snowfield = createSnowfield(kit, {
    radial: { minRadius: 0.28, maxRadius: 1.48 },
    height: 2.65,
    count: 88,
    size: 0.062,
    opacity: 0.84,
    minSpeed: 0.16,
    maxSpeed: 0.38,
    sway: 0.1,
  })
  stageScene.add(snowfield.object)

  const handleResize = () => {
    if (!canvas || !renderer || !stageCamera)
      return
    const w = Math.max(1, canvas.clientWidth)
    const h = Math.max(1, canvas.clientHeight)
    renderer.setSize(w, h, false)
    stageCamera.aspect = w / h
    stageCamera.updateProjectionMatrix()
    invalidate()
  }
  resizeObserver = new ResizeObserver(handleResize)
  resizeObserver.observe(canvas)
  if (typeof IntersectionObserver === 'function') {
    intersectionObserver = new IntersectionObserver((entries) => {
      const entry = entries[0]
      if (!entry)
        return
      inView = entry.isIntersecting
      if (inView) {
        invalidate()
      }
      else if (frameId) {
        cancelAnimationFrame(frameId)
        frameId = 0
        lastTime = 0
      }
    })
    intersectionObserver.observe(canvas)
  }
  document.addEventListener('visibilitychange', onVisibilityChange)
  handleResize()
  invalidate()
}

function onPointerDown(event: PointerEvent) {
  dragging = true
  lastPointerX = event.clientX
  lastPointerY = event.clientY
  ;(event.currentTarget as HTMLElement)?.setPointerCapture(event.pointerId)
  invalidate()
}

function onPointerMove(event: PointerEvent) {
  if (!dragging)
    return
  const dx = event.clientX - lastPointerX
  const dy = event.clientY - lastPointerY
  lastPointerX = event.clientX
  lastPointerY = event.clientY
  targetYaw -= dx * 0.0085
  pitch = THREE.MathUtils.clamp(pitch + dy * 0.005, 0.02, 0.6)
  invalidate()
}

function onPointerUp(event: PointerEvent) {
  dragging = false
  if ((event.currentTarget as HTMLElement)?.hasPointerCapture?.(event.pointerId))
    (event.currentTarget as HTMLElement).releasePointerCapture(event.pointerId)
  invalidate()
}

// Gentle Web Audio celesta music box playing "We Wish You a Merry Christmas" motif
const MELODY: Array<[number, number]> = [
  [392, 0.34], [523.25, 0.34], [523.25, 0.17], [587.33, 0.17], [523.25, 0.17], [493.88, 0.17],
  [440, 0.34], [440, 0.34], [440, 0.34], [587.33, 0.34], [587.33, 0.17], [659.25, 0.17],
  [587.33, 0.17], [523.25, 0.17], [493.88, 0.34], [392, 0.34], [392, 0.34], [659.25, 0.34],
  [659.25, 0.17], [698.46, 0.17], [659.25, 0.17], [587.33, 0.17], [523.25, 0.34], [440, 0.34],
  [392, 0.17], [392, 0.17], [440, 0.34], [587.33, 0.34], [493.88, 0.34], [523.25, 0.68],
]
let melodyIndex = 0

function playNextNote() {
  if (!musicPlaying.value || !audioCtx)
    return
  const [freq, dur] = MELODY[melodyIndex % MELODY.length]!
  melodyIndex = (melodyIndex + 1) % MELODY.length
  const now = audioCtx.currentTime
  const osc = audioCtx.createOscillator()
  const overtone = audioCtx.createOscillator()
  const gain = audioCtx.createGain()
  osc.type = 'sine'
  osc.frequency.setValueAtTime(freq, now)
  overtone.type = 'triangle'
  overtone.frequency.setValueAtTime(freq * 2, now)
  const overGain = audioCtx.createGain()
  overGain.gain.setValueAtTime(0.08, now)
  gain.gain.setValueAtTime(0.0001, now)
  gain.gain.exponentialRampToValueAtTime(0.09, now + 0.015)
  gain.gain.exponentialRampToValueAtTime(0.0001, now + dur * 1.4)
  osc.connect(gain)
  overtone.connect(overGain)
  overGain.connect(gain)
  gain.connect(audioCtx.destination)
  osc.start(now)
  overtone.start(now)
  osc.stop(now + dur * 1.5)
  overtone.stop(now + dur * 1.5)
  musicTimer = setTimeout(playNextNote, dur * 1000)
}

function stopMusic() {
  musicPlaying.value = false
  if (musicTimer) {
    clearTimeout(musicTimer)
    musicTimer = null
  }
  if (audioCtx) {
    void audioCtx.close()
    audioCtx = null
  }
}

async function toggleMusic() {
  if (musicPlaying.value || audioCtx) {
    stopMusic()
    return
  }
  let ctx: AudioContext | undefined
  try {
    const AudioCtor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    if (!AudioCtor)
      return
    ctx = new AudioCtor()
    audioCtx = ctx
    if (ctx.state === 'suspended')
      await ctx.resume()
    if (audioCtx !== ctx)
      return
    if (ctx.state !== 'running') {
      stopMusic()
      return
    }
    melodyIndex = 0
    musicPlaying.value = true
    playNextNote()
  }
  catch {
    if (!ctx || audioCtx === ctx)
      stopMusic()
  }
}

watch(() => device.state.value, applyTreeVisual, { deep: true })
watch(studioNight, applyStudioLighting)
watch(autoRotate, invalidate)
watch(reducedMotion, () => {
  lastTime = 0
  invalidate()
})
watch(() => colorMode.value, (mode) => {
  studioNight.value = mode === 'dark'
})

onMounted(() => {
  studioNight.value = colorMode.value === 'dark'
  if (typeof window.matchMedia === 'function') {
    mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
    reducedMotion.value = mediaQuery.matches
    mediaQuery.addEventListener('change', onMotionChange)
  }
  initScene()
})

function onMotionChange(event: MediaQueryListEvent) {
  reducedMotion.value = event.matches
}

onUnmounted(() => {
  stopMusic()
  cancelAnimationFrame(frameId)
  resizeObserver?.disconnect()
  intersectionObserver?.disconnect()
  document.removeEventListener('visibilitychange', onVisibilityChange)
  mediaQuery?.removeEventListener('change', onMotionChange)
  kit?.dispose()
  renderer?.dispose()
  if (renderer && !renderer.getContext().isContextLost())
    renderer.forceContextLoss()
  renderer = null
})
</script>

<template>
  <section class="tree-studio" :data-tone="tone" aria-labelledby="tree-studio-title">
    <header class="tree-studio__header">
      <div class="tree-studio__heading">
        <p>设备插件 · v{{ christmasTreeManifest.version }}</p>
        <h1 id="tree-studio-title">
          圣诞树
        </h1>
        <span class="tree-studio__subtitle">{{ studioSubtitle }}</span>
      </div>

      <div class="tree-studio__actions">
        <span class="ui-chip" :data-status="syncStatus" aria-live="polite">
          <i />{{ syncLabel }}
        </span>
        <button
          class="ui-chip tree-studio__theme-chip"
          :class="{ 'is-active': isChristmasTheme }"
          type="button"
          :aria-pressed="isChristmasTheme"
          @click="homeTheme.toggleChristmas()"
        >
          <span class="i-carbon-snowflake" />
          {{ isChristmasTheme ? '家园圣诞装扮 · 已开启' : '开启家园圣诞装扮' }}
        </button>
      </div>
    </header>

    <div class="tree-studio__grid">
      <div class="tree-stage" :class="{ 'is-night': studioNight }" :data-active="state.power" :data-tone="tone">
        <span class="tree-stage__wash" aria-hidden="true" />

        <div class="tree-stage__topbar">
          <span class="tree-stage__identity">
            <span class="tree-stage__dot" :class="{ 'is-on': state.power }" />
            圣诞树 · 3D 展示台
          </span>

          <div class="tree-stage__controls">
            <div
              class="ui-segments tree-stage__light-switch"
              :style="{ '--count': 2, '--index': studioNight ? 1 : 0 }"
              role="group"
              aria-label="展示光照"
            >
              <button type="button" :aria-pressed="!studioNight" @click="studioNight = false">
                晴日
              </button>
              <button type="button" :aria-pressed="studioNight" @click="studioNight = true">
                冬夜
              </button>
            </div>
            <button
              class="tree-stage__spin-btn"
              :class="{ 'is-active': autoRotate }"
              type="button"
              :aria-pressed="autoRotate"
              :aria-label="autoRotate ? '暂停自动旋转' : '开启自动旋转'"
              :title="autoRotate ? '暂停自动旋转' : '开启自动旋转'"
              @click="autoRotate = !autoRotate"
            >
              <span :class="autoRotate ? 'i-carbon-pause' : 'i-carbon-rotate-360'" />
            </button>
          </div>
        </div>

        <div class="tree-stage__showcase">
          <canvas
            v-if="!webglFailed"
            ref="canvasRef"
            class="tree-stage__canvas"
            aria-label="可拖拽旋转的 3D 圣诞树展示"
            @pointerdown="onPointerDown"
            @pointermove="onPointerMove"
            @pointerup="onPointerUp"
            @pointercancel="onPointerUp"
          />
          <div v-else class="tree-stage__fallback">
            <p>当前浏览器无法开启 WebGL，请在右侧控制圣诞树灯光。</p>
          </div>
        </div>

        <footer class="tree-stage__footer">
          <span class="tree-stage__hint">
            <span class="i-carbon-rotate-360" />拖动 360° 旋转观赏 · 状态实时同步至家园
          </span>
          <button
            class="tree-stage__music-btn"
            :class="{ 'is-playing': musicPlaying }"
            type="button"
            :aria-pressed="musicPlaying"
            @click="toggleMusic"
          >
            <span :class="musicPlaying ? 'i-carbon-volume-up-filled' : 'i-carbon-music'" />
            {{ musicPlaying ? '停止八音盒' : '圣诞八音盒' }}
          </button>
        </footer>
      </div>

      <aside class="tree-console">
        <ChristmasTreeQuickControl :device-id="deviceId" />

        <div class="tree-console__note">
          <span class="i-carbon-cube" />
          <span>节后可在家园「编辑家园」中收进收纳箱，灯光和配色配置会自动保留。</span>
        </div>

        <footer class="tree-console__footer">
          <span><span class="i-carbon-snowflake" />{{ isChristmasTheme ? '家园圣诞装扮已同步开启' : '可随时在右上角开启家园圣诞装扮' }}</span>
          <span>{{ musicPlaying ? '八音盒演奏中' : '轻触舞台可旋转' }}</span>
        </footer>
      </aside>
    </div>
  </section>
</template>

<style scoped>
.tree-studio {
  --panel-tone: var(--brand-secondary);
  --panel-tone-text: var(--brand-primary);
  display: grid;
  gap: 20px;
  width: 100%;
  color: var(--brand-ink);
}
.tree-studio[data-tone="cool"] { --panel-tone: var(--tone-cool); --panel-tone-text: var(--tone-cool-text); }
.tree-studio[data-tone="warm"] { --panel-tone: var(--tone-warm); --panel-tone-text: var(--tone-warm-text); }

.tree-studio__header {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
}
.tree-studio__heading { display: grid; gap: 4px; }
.tree-studio__heading p {
  margin: 0;
  color: var(--panel-tone-text);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.06em;
  transition: color var(--dur-3) ease;
}
.tree-studio__heading h1 {
  margin: 0;
  font-size: clamp(28px, 3.6vw, 40px);
  letter-spacing: -0.04em;
  line-height: 1.08;
}
.tree-studio__subtitle {
  color: var(--brand-muted);
  font-size: 13px;
}
.tree-studio__actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.tree-studio__theme-chip {
  color: var(--brand-ink);
  cursor: pointer;
  transition: border-color var(--dur-2) ease, background var(--dur-2) ease, transform var(--dur-2) var(--ease-spring);
}
.tree-studio__theme-chip:hover { transform: translateY(-1px); }
.tree-studio__theme-chip.is-active {
  border-color: color-mix(in oklab, var(--brand-primary) 34%, var(--brand-line));
  background: var(--brand-primary-soft);
  color: var(--brand-primary);
}
.tree-studio__theme-chip.is-active > span:first-child { color: #d99326; }
html.dark .tree-studio__theme-chip.is-active > span:first-child { color: #ffd07a; }

.tree-studio__grid {
  display: grid;
  grid-template-columns: minmax(0, 1.18fr) minmax(340px, 420px);
  align-items: stretch;
  gap: 20px;
}

.tree-stage {
  --stage-tone: var(--brand-secondary);
  position: relative;
  display: grid;
  grid-template-rows: auto minmax(380px, 1fr) auto;
  gap: 14px;
  overflow: hidden;
  padding: clamp(18px, 2.8vw, 24px);
  border: 1px solid var(--brand-line);
  border-radius: 30px;
  background: var(--brand-glass-strong);
  box-shadow: var(--shadow-lg), inset 0 1px 0 var(--brand-highlight);
  transition: background var(--dur-4) ease, border-color var(--dur-4) ease;
}
.tree-stage[data-tone="cool"] { --stage-tone: var(--tone-cool); }
.tree-stage[data-tone="warm"] { --stage-tone: var(--tone-warm); }
.tree-stage.is-night {
  --brand-ink: #edf4ff;
  --brand-muted: #9eb4d2;
  --brand-line: rgba(148, 179, 224, 0.18);
  --brand-glass: rgba(24, 38, 62, 0.72);
  --brand-glass-sunken: rgba(14, 24, 42, 0.56);
  --brand-glass-strong: rgba(30, 46, 74, 0.85);
  border-color: rgba(148, 179, 224, 0.22);
  background:
    radial-gradient(circle at 18% 12%, rgba(255, 212, 130, 0.1), transparent 38%),
    radial-gradient(ellipse at 50% 34%, #1f3558 0%, #13233d 68%, #0d192e 100%);
  color: #edf4ff;
}

.tree-stage__wash {
  position: absolute;
  inset: 0;
  background:
    radial-gradient(95% 58% at 50% 0%, color-mix(in oklab, var(--stage-tone) 16%, transparent), transparent 64%),
    linear-gradient(180deg, rgba(227, 238, 251, 0.48), rgba(247, 242, 234, 0.22));
  opacity: 0.82;
  pointer-events: none;
  transition: background var(--dur-4) ease, opacity var(--dur-4) ease;
}
.tree-stage[data-active="true"] .tree-stage__wash { opacity: 1; }
.tree-stage.is-night .tree-stage__wash {
  background: radial-gradient(85% 55% at 50% 0%, color-mix(in oklab, var(--stage-tone) 18%, transparent), transparent 65%);
}
html.dark .tree-stage:not(.is-night) .tree-stage__wash {
  background:
    radial-gradient(95% 58% at 50% 0%, color-mix(in oklab, var(--stage-tone) 18%, transparent), transparent 64%),
    linear-gradient(180deg, rgba(168, 200, 240, 0.12), rgba(255, 244, 220, 0.04));
}

.tree-stage__topbar,
.tree-stage__showcase,
.tree-stage__footer {
  position: relative;
  z-index: 1;
}

.tree-stage__topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}
.tree-stage__identity {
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
.tree-stage__dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--brand-faint);
  transition: background var(--dur-2) ease, box-shadow var(--dur-2) ease;
}
.tree-stage__dot.is-on {
  background: var(--stage-tone);
  box-shadow: 0 0 0 4px color-mix(in oklab, var(--stage-tone) 24%, transparent);
}

.tree-stage__controls {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}
.tree-stage__light-switch { min-width: 128px; }
.tree-stage__light-switch > button {
  min-height: 30px;
  padding: 0 10px;
  font-size: 11px;
}
.tree-stage__light-switch > button[aria-pressed="true"] { color: var(--brand-ink); }
.tree-stage__spin-btn {
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  border: 1px solid var(--brand-line);
  border-radius: 12px;
  background: var(--brand-glass);
  color: var(--brand-muted);
  font-size: 15px;
  cursor: pointer;
  transition: color var(--dur-2) ease, border-color var(--dur-2) ease, transform var(--dur-2) var(--ease-spring);
}
.tree-stage__spin-btn:hover { color: var(--brand-ink); transform: translateY(-1px); }
.tree-stage__spin-btn.is-active { color: var(--brand-ink); }

.tree-stage__showcase {
  display: grid;
  place-items: center;
  min-height: 380px;
  border-radius: 20px;
  overflow: hidden;
}
.tree-stage__canvas {
  display: block;
  width: 100%;
  height: 100%;
  cursor: grab;
  touch-action: none;
}
.tree-stage__canvas:active { cursor: grabbing; }
.tree-stage__fallback {
  display: grid;
  place-items: center;
  height: 100%;
  padding: 24px;
  color: var(--brand-muted);
  font-size: 13px;
  text-align: center;
}

.tree-stage__footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px;
  padding-top: 12px;
  border-top: 1px solid var(--brand-line);
}
.tree-stage__hint {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--brand-muted);
  font-size: 11px;
  font-weight: 600;
}
.tree-stage__music-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 32px;
  padding: 0 12px;
  border: 1px solid var(--brand-line);
  border-radius: 999px;
  background: var(--brand-glass);
  color: var(--brand-ink);
  font: inherit;
  font-size: 11px;
  font-weight: 650;
  cursor: pointer;
  transition: border-color var(--dur-2) ease, background var(--dur-2) ease, transform var(--dur-2) var(--ease-spring);
}
.tree-stage__music-btn:hover { transform: translateY(-1px); }
.tree-stage__music-btn.is-playing {
  border-color: color-mix(in oklab, var(--stage-tone) 46%, var(--brand-line));
  background: color-mix(in oklab, var(--stage-tone) 18%, var(--brand-glass-strong));
}

.tree-console {
  position: relative;
  display: grid;
  align-content: space-between;
  gap: 16px;
  padding: clamp(18px, 2.8vw, 24px);
  border: 1px solid var(--brand-line);
  border-radius: 30px;
  background:
    radial-gradient(110% 60% at 50% 0%, color-mix(in oklab, var(--panel-tone) 14%, transparent), transparent 64%),
    var(--brand-glass-strong);
  box-shadow: var(--shadow-lg), inset 0 1px 0 var(--brand-highlight);
  transition: background var(--dur-4) ease;
}

.tree-console__note {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 12px 14px;
  border: 1px solid var(--brand-line);
  border-radius: 16px;
  background: var(--brand-glass-sunken);
  color: var(--brand-muted);
  font-size: 12px;
  line-height: 1.55;
}
.tree-console__note > span:first-child {
  flex: none;
  margin-top: 2px;
  color: var(--panel-tone);
}

.tree-console__footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px 12px;
  padding-top: 10px;
  border-top: 1px solid var(--brand-line);
  color: var(--brand-muted);
  font-size: 11px;
}
.tree-console__footer > span {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

@media (max-width: 960px) {
  .tree-studio__grid { grid-template-columns: 1fr; }
}
@media (max-width: 560px) {
  .tree-stage,
  .tree-console {
    border-radius: 24px;
    padding: 16px;
  }
  .tree-stage__showcase { min-height: 320px; }
}
</style>
