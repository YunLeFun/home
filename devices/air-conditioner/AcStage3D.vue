<script setup lang="ts">
import type { AcTone } from '@yunlefun-home/air-conditioner-core'
import * as THREE from 'three'
import { onBeforeUnmount, onMounted, shallowRef, useTemplateRef, watch } from 'vue'
import { buildDevice } from '~/utils/scene3d/devices'
import type { DeviceModel } from '~/utils/scene3d/devices'
import { Kit } from '~/utils/scene3d/kit'

const props = defineProps<{
  active: boolean
  tone: AcTone
  display: string
}>()

const emit = defineEmits<{
  failed: []
}>()

const hostRef = useTemplateRef<HTMLDivElement>('host')
const dragging = shallowRef(false)

const DEFAULT_YAW = -0.24
const DEFAULT_PITCH = 0.08
const MAX_YAW = 0.59
const MAX_PITCH = 0.28

let renderer: THREE.WebGLRenderer | null = null
let scene: THREE.Scene | null = null
let camera: THREE.PerspectiveCamera | null = null
let kit: Kit | null = null
let model: DeviceModel | null = null
let resizeObserver: ResizeObserver | null = null
let rafId = 0
let lastTime = 0
let elapsed = 0
let targetYaw = DEFAULT_YAW
let targetPitch = DEFAULT_PITCH
let currentYaw = DEFAULT_YAW
let currentPitch = DEFAULT_PITCH
let activePointerId: number | null = null
let lastPointerX = 0
let lastPointerY = 0
let reducedMotion = false

function syncVisual() {
  model?.setVisual({
    active: props.active,
    tone: props.tone,
    display: props.display,
  })
}

function updateSize() {
  const el = hostRef.value
  if (!el || !renderer || !camera)
    return
  const width = Math.max(1, el.clientWidth)
  const height = Math.max(1, el.clientHeight)
  camera.aspect = width / height
  camera.updateProjectionMatrix()
  renderer.setSize(width, height, false)
}

function onPointerDown(event: PointerEvent) {
  const el = hostRef.value
  if (!el)
    return
  activePointerId = event.pointerId
  lastPointerX = event.clientX
  lastPointerY = event.clientY
  dragging.value = true
  el.setPointerCapture?.(event.pointerId)
}

function onPointerMove(event: PointerEvent) {
  if (activePointerId !== event.pointerId)
    return
  const dx = event.clientX - lastPointerX
  const dy = event.clientY - lastPointerY
  lastPointerX = event.clientX
  lastPointerY = event.clientY
  targetYaw = THREE.MathUtils.clamp(targetYaw + dx * 0.0075, -MAX_YAW, MAX_YAW)
  targetPitch = THREE.MathUtils.clamp(targetPitch + dy * 0.005, -MAX_PITCH, MAX_PITCH)
}

function onPointerUp(event: PointerEvent) {
  if (activePointerId !== event.pointerId)
    return
  activePointerId = null
  dragging.value = false
}

function resetAngle() {
  targetYaw = DEFAULT_YAW
  targetPitch = DEFAULT_PITCH
}

onMounted(() => {
  const el = hostRef.value
  if (!el)
    return
  reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches

  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.06
  }
  catch {
    emit('failed')
    return
  }

  scene = new THREE.Scene()
  camera = new THREE.PerspectiveCamera(34, 1, 0.1, 20)
  camera.position.set(0, 0.04, 1.92)

  const hemi = new THREE.HemisphereLight('#f4f8ff', '#cbd5e1', 1.35)
  const key = new THREE.DirectionalLight('#fff6ea', 1.6)
  key.position.set(1.8, 2.6, 2.8)
  const rim = new THREE.DirectionalLight('#b9dcff', 0.8)
  rim.position.set(-2.2, 0.8, 1.4)
  scene.add(hemi, key, rim)

  kit = new Kit()
  model = buildDevice(kit, 'air-conditioner')
  model.object.position.set(0, 0.06, 0)
  model.object.rotation.set(currentPitch, currentYaw, 0)
  scene.add(model.object)
  syncVisual()

  renderer.domElement.className = 'ac-stage3d__canvas'
  el.appendChild(renderer.domElement)
  updateSize()

  resizeObserver = new ResizeObserver(updateSize)
  resizeObserver.observe(el)

  lastTime = performance.now()
  const frame = (now: number) => {
    rafId = requestAnimationFrame(frame)
    const dt = Math.min(0.05, (now - lastTime) / 1000)
    lastTime = now
    elapsed += dt

    if (model && renderer && scene && camera) {
      model.update(dt, elapsed, reducedMotion)
      const settle = 1 - Math.exp(-dt * 10)
      currentYaw += (targetYaw - currentYaw) * settle
      currentPitch += (targetPitch - currentPitch) * settle
      const floatY = reducedMotion ? 0 : Math.sin(elapsed * 1.4) * 0.012
      model.object.position.y = 0.06 + floatY
      model.object.rotation.set(currentPitch, currentYaw, 0)
      renderer.render(scene, camera)
    }
  }
  rafId = requestAnimationFrame(frame)
})

watch(() => [props.active, props.tone, props.display], syncVisual)

onBeforeUnmount(() => {
  cancelAnimationFrame(rafId)
  resizeObserver?.disconnect()
  renderer?.domElement.remove()
  kit?.dispose()
  renderer?.dispose()
  renderer = null
  scene = null
  camera = null
  kit = null
  model = null
})
</script>

<template>
  <div
    ref="host"
    class="ac-stage3d"
    :class="{ 'is-dragging': dragging }"
    role="img"
    aria-label="3D 云端壁挂空调模型，拖动可旋转视角，双击复位"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="onPointerUp"
    @pointercancel="onPointerUp"
    @dblclick="resetAngle"
  >
    <span class="ac-stage3d__hint">拖动旋转视角 · 双击复位</span>
  </div>
</template>

<style scoped>
.ac-stage3d {
  position: relative;
  width: 100%;
  height: 248px;
  cursor: grab;
  touch-action: none;
  user-select: none;
}

.ac-stage3d.is-dragging {
  cursor: grabbing;
}

.ac-stage3d :deep(.ac-stage3d__canvas) {
  display: block;
  width: 100%;
  height: 100%;
}

.ac-stage3d__hint {
  position: absolute;
  bottom: 6px;
  left: 50%;
  padding: 3px 10px;
  border: 1px solid var(--brand-line);
  border-radius: 999px;
  background: var(--brand-glass);
  color: var(--brand-muted);
  font-size: 10px;
  font-weight: 600;
  white-space: nowrap;
  backdrop-filter: blur(8px);
  pointer-events: none;
  transform: translateX(-50%);
}
</style>
