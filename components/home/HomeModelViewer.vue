<script setup lang="ts">
import { computed, onMounted, onUnmounted, shallowRef, useTemplateRef, watch } from 'vue'
import type { ScenePhase } from '~/composables/scene-time'
import { useLocalModels } from '~/composables/local-models'
import type { LocalModelMeta, LocalModelStats } from '~/types'
import { formatFileSize } from '~/utils/local-models'
import { LocalModelScene3D } from '~/utils/scene3d/model-viewer'

const props = defineProps<{
  model: LocalModelMeta
  phase?: ScenePhase
}>()

const emit = defineEmits<{
  openManage: []
  backToHome: []
}>()

const localModels = useLocalModels()
const shell = useTemplateRef<HTMLElement>('shell')
const canvas = useTemplateRef<HTMLCanvasElement>('canvas')
const { phase: clockPhase } = useSceneTime()
const lighting = shallowRef<'day' | 'night' | null>(null)
const activePhase = computed(() => lighting.value ?? (props.phase === 'night' || clockPhase.value === 'night' ? 'night' : 'day'))

const loading = shallowRef(true)
const error = shallowRef('')
const stats = shallowRef<LocalModelStats | null>(null)
const viewMoved = shallowRef(false)
const autoRotate = shallowRef(false)
const showPlinth = shallowRef(true)
const playing = shallowRef(true)
const onScreen = shallowRef(true)
const documentVisibility = useDocumentVisibility()

let scene: LocalModelScene3D | null = null
let resizeObserver: ResizeObserver | null = null
let visibilityObserver: IntersectionObserver | null = null
let motionQuery: MediaQueryList | null = null
let loadVersion = 0

function syncPaused() {
  scene?.setPaused(!onScreen.value || documentVisibility.value === 'hidden')
}

function syncMotion() {
  scene?.setReducedMotion(Boolean(motionQuery?.matches))
}

async function loadActiveModel() {
  if (!scene)
    return
  const version = ++loadVersion
  loading.value = true
  error.value = ''
  stats.value = null

  try {
    const entry = await localModels.loadModelBuffer(props.model.id)
    if (version !== loadVersion)
      return
    if (!entry) {
      error.value = '未找到该本机 3D 模型文件，可能已被清理'
      return
    }
    const result = await scene.loadBuffer(entry.buffer, entry.meta.format)
    if (version !== loadVersion)
      return
    stats.value = result
    scene.setPhase(activePhase.value === 'night' ? 'night' : 'day')
    scene.setShowPlinth(showPlinth.value)
    scene.setAutoRotate(autoRotate.value)
    scene.setPlaying(playing.value)
  }
  catch (cause) {
    if (version === loadVersion)
      error.value = cause instanceof Error ? cause.message : '加载 3D 模型失败，请确认模型文件有效'
  }
  finally {
    if (version === loadVersion)
      loading.value = false
  }
}

function onContextLost(event: Event) {
  event.preventDefault()
  error.value = 'WebGL 渲染上下文中断，请点击重试加载'
}

onMounted(() => {
  const el = canvas.value
  const container = shell.value
  if (!el || !container)
    return

  el.addEventListener('webglcontextlost', onContextLost)
  motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
  motionQuery.addEventListener('change', syncMotion)

  try {
    scene = new LocalModelScene3D({
      canvas: el,
      reducedMotion: motionQuery.matches,
      onCameraMove: moved => (viewMoved.value = moved),
    })
    const rect = container.getBoundingClientRect()
    scene.resize(rect.width, rect.height)
    scene.setPhase(activePhase.value === 'night' ? 'night' : 'day')

    resizeObserver = new ResizeObserver(([entry]) => {
      if (entry && scene)
        scene.resize(entry.contentRect.width, entry.contentRect.height)
    })
    resizeObserver.observe(container)

    visibilityObserver = new IntersectionObserver(([entry]) => {
      onScreen.value = entry?.isIntersecting ?? true
    })
    visibilityObserver.observe(container)
    syncPaused()
    void loadActiveModel()
  }
  catch {
    error.value = '当前浏览器无法初始化 3D WebGL 视图'
    loading.value = false
  }
})

onUnmounted(() => {
  loadVersion += 1
  canvas.value?.removeEventListener('webglcontextlost', onContextLost)
  motionQuery?.removeEventListener('change', syncMotion)
  resizeObserver?.disconnect()
  visibilityObserver?.disconnect()
  scene?.dispose()
  scene = null
})

watch(() => props.model.id, () => {
  void loadActiveModel()
})

watch(activePhase, value => scene?.setPhase(value))
watch([onScreen, documentVisibility], syncPaused)

function toggleRotate() {
  autoRotate.value = !autoRotate.value
  scene?.setAutoRotate(autoRotate.value)
}

function togglePlinth() {
  showPlinth.value = !showPlinth.value
  scene?.setShowPlinth(showPlinth.value)
}

function togglePlaying() {
  playing.value = !playing.value
  scene?.setPlaying(playing.value)
}

function toggleLighting() {
  lighting.value = activePhase.value === 'night' ? 'day' : 'night'
}
</script>

<template>
  <section
    ref="shell"
    class="home-scene3d home-model-viewer"
    :data-phase="activePhase"
    :aria-label="`${model.name} 本机 3D 预览`"
  >
    <canvas ref="canvas" class="home-model-viewer__canvas" aria-hidden="true" />

    <div class="home-model-viewer__info">
      <strong>{{ model.name }}</strong>
      <span>仅存本机 · {{ model.format.toUpperCase() }} · {{ formatFileSize(model.sizeBytes) }}</span>
      <small v-if="stats">{{ stats.meshes }} 网格 · {{ stats.triangles.toLocaleString() }} 面</small>
    </div>

    <div v-if="loading" class="home-model-viewer__overlay" role="status">
      <span class="i-carbon-cube" />
      <p>正在从本机加载「{{ model.name }}」…</p>
    </div>
    <div v-else-if="error" class="home-model-viewer__overlay is-error" role="alert">
      <span class="i-carbon-warning-alt" />
      <p>{{ error }}</p>
      <div class="home-model-viewer__overlay-actions">
        <button type="button" class="ui-btn ui-btn--sm ui-btn--primary" @click="loadActiveModel">重试加载</button>
        <button type="button" class="ui-btn ui-btn--sm" @click="emit('backToHome')">返回自己的小家</button>
      </div>
    </div>

    <div class="scene-life" role="group" aria-label="模型操作">
      <button v-if="viewMoved" type="button" title="重置视角" @click="scene?.resetView()">
        <span class="i-carbon-center-to-fit" /><span>重置视角</span>
      </button>
      <button type="button" :aria-pressed="autoRotate" title="自动旋转" @click="toggleRotate">
        <span class="i-carbon-rotate-360" /><span>旋转</span>
      </button>
      <button type="button" :aria-pressed="showPlinth" title="显示或隐藏展示底座" @click="togglePlinth">
        <span class="i-carbon-layers" /><span>底座</span>
      </button>
      <button v-if="stats && stats.animations > 0" type="button" :aria-pressed="playing" @click="togglePlaying">
        <span :class="playing ? 'i-carbon-pause' : 'i-carbon-play'" /><span>{{ playing ? '暂停' : '动画' }}</span>
      </button>
      <button type="button" :aria-label="activePhase === 'night' ? '切换到日景' : '切换到夜景'" @click="toggleLighting">
        <i :class="activePhase === 'night' ? 'i-carbon-asleep' : 'i-carbon-sun'" />
        <span>{{ activePhase === 'night' ? '夜景' : '日景' }}</span>
      </button>
      <button type="button" @click="emit('openManage')">
        <span class="i-carbon-folder" /><span>管理</span>
      </button>
    </div>

    <p class="home-scene3d__hint">拖动旋转 · 滚轮缩放 · 右键平移 · 仅本机浏览</p>
  </section>
</template>

<style scoped>
.home-model-viewer {
  position: relative;
  overflow: hidden;
  width: 100%;
  aspect-ratio: 2 / 1;
  min-height: 440px;
  max-height: max(440px, calc(100dvh - 202px));
  border: 1px solid var(--brand-line);
  border-radius: 22px;
  box-shadow: var(--panel-shadow, var(--shadow-lg));
}

.home-model-viewer__canvas {
  display: block;
  width: 100%;
  height: 100%;
  cursor: grab;
  touch-action: none;
}

.home-model-viewer__canvas:active {
  cursor: grabbing;
}

.home-model-viewer__info {
  position: absolute;
  top: 16px;
  left: 16px;
  z-index: 6;
  display: grid;
  gap: 2px;
  max-width: calc(100% - 32px);
  padding: 9px 13px;
  border: 1px solid color-mix(in srgb, var(--hair, var(--brand-line)) 80%, transparent);
  border-radius: 14px;
  background: color-mix(in srgb, var(--sheet, var(--brand-glass-strong)) 88%, transparent);
  backdrop-filter: blur(12px);
}

.home-model-viewer__info strong {
  font-size: 13px;
}

.home-model-viewer__info span,
.home-model-viewer__info small {
  color: var(--brand-muted);
  font-size: 11px;
}

.home-model-viewer__overlay {
  position: absolute;
  inset: 0;
  z-index: 8;
  display: grid;
  place-content: center;
  justify-items: center;
  gap: 10px;
  padding: 24px;
  background: color-mix(in srgb, var(--paper, var(--brand-surface)) 76%, transparent);
  backdrop-filter: blur(8px);
  text-align: center;
}

.home-model-viewer__overlay > span {
  font-size: 36px;
  color: var(--brand-primary);
}

.home-model-viewer__overlay.is-error > span {
  color: var(--tone-danger);
}

.home-model-viewer__overlay p {
  margin: 0;
  max-width: 340px;
  font-size: 13px;
}

.home-model-viewer__overlay-actions {
  display: flex;
  gap: 8px;
}

.scene-life {
  position: absolute;
  z-index: 9;
  right: 16px;
  bottom: 16px;
  display: flex;
  flex-wrap: wrap;
  gap: 3px;
  padding: 4px;
  border: 1px solid color-mix(in srgb, var(--hair, var(--brand-line)) 80%, transparent);
  border-radius: 16px;
  background: color-mix(in srgb, var(--sheet, var(--brand-glass-strong)) 92%, transparent);
  backdrop-filter: blur(12px);
}

.scene-life button {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 36px;
  padding: 0 10px;
  border: 0;
  border-radius: 12px;
  background: transparent;
  color: var(--brand-muted);
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}

.scene-life button:hover {
  background: var(--wash, var(--brand-glass-sunken));
  color: var(--brand-primary);
}

.scene-life button[aria-pressed="true"] {
  background: var(--tint, var(--brand-primary-soft));
  color: var(--brand-primary);
}

.home-scene3d__hint {
  position: absolute;
  bottom: 20px;
  left: 50%;
  transform: translateX(-50%);
  margin: 0;
  color: var(--brand-muted);
  font-size: 12px;
  white-space: nowrap;
  pointer-events: none;
}

@media (max-width: 720px) {
  .home-model-viewer {
    aspect-ratio: auto;
    height: max(340px, calc(100dvh - 300px));
    min-height: 340px;
  }

  .scene-life {
    top: 10px;
    bottom: auto;
    right: 10px;
    flex-wrap: nowrap;
    overflow-x: auto;
    scrollbar-width: none;
    max-width: calc(100% - 20px);
  }
  .scene-life button {
    flex: none;
  }

  .home-model-viewer__info {
    top: auto;
    bottom: 36px;
    left: 12px;
  }

  .home-scene3d__hint {
    bottom: 10px;
    font-size: 11px;
  }
}
</style>
