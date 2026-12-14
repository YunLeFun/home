<script setup lang="ts">
import { computed, onMounted, onUnmounted, shallowRef, watch } from 'vue'
import HomeDeviceGlyph from './HomeDeviceGlyph.vue'
import HomeFloorplanModal from './HomeFloorplanModal.vue'
import HomeRoomTabs from './HomeRoomTabs.vue'
import type { DeviceTone } from '~/devices/types'
import type { DeviceKind, FurnitureKind, HomeTemplateId, SurfaceTarget } from '~/types'
import type { HomeResetScope } from '~/composables/home-editor'
import type { DeviceVisual } from '~/utils/scene3d/devices'
import type { FurniturePose, FurnitureProblem } from '~/utils/scene3d/layout'
import { FURNITURE_KINDS } from '~/constants/furniture'
import { listCustomFloorplans } from '~/utils/floorplan-registry'
import { getDevicePlugin } from '~/devices/registry'
import { HOME_DEVICES, HOME_DEVICE_ORDER } from '~/constants/home'
import { getDeviceMotionSpeed, getDeviceTone, isDeviceRunning } from '~/utils/device'

interface Scene3dApi {
  getWorldPoint: (clientX: number, clientY: number, deviceId: DeviceKind) => SurfaceTarget | null
  previewDrop: (deviceId: DeviceKind, clientX: number, clientY: number) => void
  endDrag: () => void
}

const editor = useHomeEditor()
const drawings = computed(() => listCustomFloorplans().filter(item => item.plan.sketch).map(item => item.plan))
const handDrawn = computed(() => drawings.value.some(p => p.id === editor.state.value.templateId))
const browsing = computed(() => handDrawn.value && !editor.editMode.value && !editor.placements.value.some(p => p.roomId))
const strip = shallowRef<HTMLElement | null>(null)
function revealDrawing() {
  const nav = strip.value
  const button = nav?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]')
  if (!nav || !button)
    return
  const target = button.getBoundingClientRect()
  const viewport = nav.getBoundingClientRect()
  if (target.left < viewport.left || target.right > viewport.right)
    nav.scrollLeft += target.left - viewport.left - (viewport.width - target.width) / 2
}
watch([strip, () => editor.state.value.templateId], revealDrawing, { flush: 'post' })
useResizeObserver(strip, revealDrawing)
const robot = useDeviceState('robot-vacuum')
const deviceStates = {
  'air-conditioner': useDeviceState('air-conditioner'),
  'fan': useDeviceState('fan'),
  'robot-vacuum': robot,
  'hand-warmer': useDeviceState('hand-warmer'),
  'night-light': useDeviceState('night-light'),
  'television': useDeviceState('television'),
}
const scene3dRef = shallowRef<Scene3dApi | null>(null)
const trayDrag = shallowRef<{ deviceId: DeviceKind; x: number; y: number } | null>(null)
const { notice, showNotice } = useNotice()
const ssoNotice = useState<string | null>('sso-notice', () => null)
const overviewMode = shallowRef(false)
const floorplanOpen = shallowRef(false)

const library = usePluginLibrary()
// Uninstalled plugins keep their placement and state, but leave the home.
const placements = computed(() => editor.placements.value.filter(placement => library.isInstalled(placement.deviceId)))
const sceneRenderer = useSceneRenderer()
const { phase } = useSceneTime()
const scene3dReady = shallowRef(false)
const mount3d = computed(() => sceneRenderer.renderer.value === '3d')
// The poster stands in until 3D is drawn, and stays where 3D cannot run.
const showPoster = computed(() => !scene3dReady.value)
const use3d = computed(() => mount3d.value && scene3dReady.value)

const robotState = computed(() => robot.state.value)
const currentRoom = computed(() => editor.template.value.rooms.find(room => room.id === editor.activeRoomId.value) ?? editor.template.value.rooms[0])
const trayRoomId = computed(() => overviewMode.value ? null : editor.activeRoomId.value)
const trayRoomName = computed(() => overviewMode.value ? '全屋设备' : currentRoom.value?.name ?? '我的设备')
const activeDevices = computed<DeviceKind[]>(() => library.installed.value.filter(kind => isDeviceRunning(kind, deviceStates[kind].state.value)))
const deviceTones = computed(() => Object.fromEntries(
  HOME_DEVICE_ORDER.map(kind => [kind, getDeviceTone(kind, deviceStates[kind].state.value)]),
) as Record<DeviceKind, DeviceTone>)
const acStatus = computed(() => {
  const ac = deviceStates['air-conditioner']
  if (ac.binding.value && !ac.linkReady.value)
    return ac.linkLabel.value || '正在连接'
  if (!ac.state.value.status)
    return '已关闭'
  const temperature = ac.targetTemperature.value
  return temperature === null ? ac.acModeLabel.value : `${ac.acModeLabel.value} · ${temperature}°C`
})
const deviceStatuses = computed(() => Object.fromEntries(HOME_DEVICE_ORDER.map((kind) => {
  if (kind === 'air-conditioner')
    return [kind, acStatus.value]
  const state = deviceStates[kind].state.value
  const label = getDevicePlugin(kind)?.state.statusText?.(state) ?? (isDeviceRunning(kind, state) ? '运行中' : '已关闭')
  return [kind, label]
})) as Record<DeviceKind, string>)
const deviceStateMap = computed(() => Object.fromEntries(
  HOME_DEVICE_ORDER.map(kind => [kind, deviceStates[kind].state.value]),
) as Record<DeviceKind, unknown>)
const deviceMotionSpeeds = computed(() => Object.fromEntries(
  HOME_DEVICE_ORDER.map(kind => [kind, getDeviceMotionSpeed(kind, deviceStates[kind].state.value)]),
) as Record<DeviceKind, number>)
const deviceVisuals = computed(() => {
  const fan = deviceStates.fan.state.value
  const ac = deviceStates['air-conditioner']
  const visuals = Object.fromEntries(HOME_DEVICE_ORDER.map(kind => [kind, {
    active: activeDevices.value.includes(kind),
    tone: deviceTones.value[kind],
  }])) as Record<DeviceKind, DeviceVisual>
  visuals.fan = { ...visuals.fan, speed: fan.speed, oscillating: fan.oscillating }
  const temperature = ac.targetTemperature.value
  visuals['air-conditioner'] = { ...visuals['air-conditioner'], display: temperature === null ? '' : `${temperature}°` }
  return visuals
})

function selectDevice(deviceId: DeviceKind) {
  editor.selectedFurnitureId.value = null
  editor.selectedDeviceId.value = deviceId
  const placement = editor.placements.value.find(item => item.deviceId === deviceId)
  if (placement?.roomId) {
    editor.activeRoomId.value = placement.roomId
  }
  else {
    editor.editMode.value = true
    showNotice(`为${HOME_DEVICES[deviceId].name}选择房间，或拖到高亮区域`)
  }
}

onKeyStroke('Escape', (event) => {
  if (!event.defaultPrevented && !floorplanOpen.value && !editor.editMode.value && editor.selectedDeviceId.value)
    editor.selectedDeviceId.value = null
})

function pauseTelevision() {
  const television = deviceStates.television
  if (television.state.value.playing)
    television.dispatch({ type: 'pause' })
}

function placeDevice(deviceId: DeviceKind, target: SurfaceTarget) {
  const placed = editor.placeDevice(deviceId, target)
  showNotice(placed ? `${HOME_DEVICES[deviceId].name}已吸附到合适位置` : '这里不能摆放，设备已回到原位')
}

const FURNITURE_PROBLEMS: Record<FurnitureProblem, string> = {
  fixed: '这件家具固定在户型里，不能移动',
  outside: '家具要留在原来的房间里',
  overlap: '这里已经有家具了',
  device: '这里有设备，先把设备挪开',
}

function furnitureName(id: string) {
  const spec = editor.home.value.furniture.find(item => item.id === id)
  return spec ? FURNITURE_KINDS[spec.kind].name : '家具'
}

function selectFurniture(id: string | null) {
  editor.selectedFurnitureId.value = id
  if (id)
    editor.selectedDeviceId.value = null
}

function moveFurniture(id: string, pose: FurniturePose) {
  const problem = editor.moveFurniture(id, pose)
  if (problem)
    showNotice(`${FURNITURE_PROBLEMS[problem]}，${furnitureName(id)}已回到原位`)
}

function nudgeFurniture(id: string, dx: number, dz: number) {
  const problem = editor.nudgeFurniture(id, dx, dz)
  if (problem)
    showNotice(FURNITURE_PROBLEMS[problem])
}

function rotateFurniture(id: string) {
  const problem = editor.rotateFurniture(id)
  if (problem)
    showNotice(`${FURNITURE_PROBLEMS[problem]}，没有地方转动${furnitureName(id)}`)
}

function removeFurniture(id: string) {
  const name = furnitureName(id)
  editor.removeFurniture(id)
  showNotice(`${name}已移除，可以撤销`)
}

function addFurniture(kind: FurnitureKind) {
  const room = currentRoom.value
  if (!room)
    return
  const added = editor.addFurniture(kind, room.id)
  showNotice(added ? `${FURNITURE_KINDS[kind].name}已放进${room.shortName}，拖动调整位置` : `${room.shortName}放不下${FURNITURE_KINDS[kind].name}了`)
}

const RESET_NOTICES: Record<HomeResetScope, string> = {
  furniture: '家具已回到户型默认位置，可以撤销',
  devices: '设备已回到户型默认位置，可以撤销',
  all: '家具和设备都已恢复默认，可以撤销',
}

function resetHome(scope: HomeResetScope) {
  editor.reset(scope)
  showNotice(RESET_NOTICES[scope])
}

function handleTrayDragStart(deviceId: DeviceKind, event: PointerEvent) {
  editor.editMode.value = true
  editor.selectedDeviceId.value = deviceId
  trayDrag.value = { deviceId, x: event.clientX, y: event.clientY }
}

function handleTrayDragMove(deviceId: DeviceKind, event: PointerEvent) {
  if (trayDrag.value?.deviceId !== deviceId)
    return
  trayDrag.value = { deviceId, x: event.clientX, y: event.clientY }
  if (use3d.value)
    scene3dRef.value?.previewDrop(deviceId, event.clientX, event.clientY)
}

function handleTrayDragEnd(deviceId: DeviceKind, event: PointerEvent) {
  const target = use3d.value ? scene3dRef.value?.getWorldPoint(event.clientX, event.clientY, deviceId) : null
  scene3dRef.value?.endDrag()
  trayDrag.value = null
  if (target)
    placeDevice(deviceId, target)
  else if (!use3d.value)
    showNotice('在设备卡片上选择房间即可完成摆放')
  else
    showNotice('拖到房间里的高亮区域即可完成摆放')
}

function layoutName(id: string) {
  return editor.layouts.value.find(layout => layout.id === id)?.name ?? '布局'
}

function saveLayout(name: string) {
  const id = editor.saveLayout(name)
  showNotice(id ? `已保存布局「${layoutName(id)}」` : '布局已满，先删掉一套再保存')
}

function applyLayout(id: string) {
  const name = layoutName(id)
  if (editor.applyLayout(id)) {
    overviewMode.value = handDrawn.value || window.innerWidth > 720
    showNotice(`已切换到布局「${name}」，可以撤销`)
  }
}

function overwriteLayout(id: string) {
  editor.overwriteLayout(id)
  showNotice(`已用当前摆放更新「${layoutName(id)}」`)
}

function removeLayout(id: string) {
  const name = layoutName(id)
  editor.deleteLayout(id)
  showNotice(`已删除布局「${name}」`)
}

function changeTemplate(templateId: HomeTemplateId) {
  editor.changeTemplate(templateId)
  overviewMode.value = handDrawn.value || window.innerWidth > 720
  showNotice(`已切换到${editor.template.value.name}`)
}

const receipts = shallowRef<Record<string, string>>({})
const receiptKey = 'yun-home:local-reviews:v1'
const receiptLabel = computed(() => {
  const id = receipts.value[editor.state.value.templateId]
  return id ? '校对 ' + id : ''
})
async function copyReceipt() {
  const label = receiptLabel.value
  try {
    await navigator.clipboard.writeText(label)
    showNotice('已复制「' + label + '」，发编号就够了')
  }
  catch { showNotice('请手动记下「' + label + '」') }
}
function applyCustomFloorplan(templateId: HomeTemplateId, name: string, receipt?: string) {
  editor.changeTemplate(templateId, true)
  overviewMode.value = handDrawn.value || window.innerWidth > 720
  if (receipt) {
    receipts.value = { ...receipts.value, [templateId]: receipt }
    try { localStorage.setItem(receiptKey, JSON.stringify(receipts.value)) }
    catch { /* The local file is already saved. */ }
    showNotice('已存到本机，反馈时只需发「校对 ' + receipt + '」')
  }
  else showNotice(`已生成 3D 自定义户型「${name}」`)
}

function handleRemovedCustomFloorplan(templateId: string) {
  const pruned = editor.pruneLayoutsForTemplate(templateId)
  if (editor.state.value.templateId === templateId)
    changeTemplate('cloud-apartment')
  showNotice(pruned > 0 ? `已删除自定义户型，并清理 ${pruned} 套关联布局` : '已删除自定义户型')
}

function selectRoom(roomId: string) {
  editor.activeRoomId.value = roomId
  editor.selectedDeviceId.value = null
  overviewMode.value = false
}

function selectOverview() {
  editor.selectedDeviceId.value = null
  overviewMode.value = true
}

function toggleEditMode() {
  editor.editMode.value = !editor.editMode.value
  editor.selectedFurnitureId.value = null
  if (!editor.editMode.value)
    editor.selectedDeviceId.value = null
}

function requestEditMode() {
  editor.editMode.value = true
  const unplaced = placements.value.find(placement => !placement.surfaceId)
  if (unplaced)
    editor.selectedDeviceId.value = unplaced.deviceId
  showNotice(unplaced ? '选择房间即可自动安置，也可以拖到高亮区域' : '选择设备后，可直接在场景中拖动调整')
}

function moveDeviceToRoom(deviceId: DeviceKind, roomId: string) {
  const moved = editor.moveDeviceToRoom(deviceId, roomId)
  if (!moved) {
    showNotice('目标房间没有合适位置，请先移动其他设备')
    return
  }
  overviewMode.value = false
  showNotice(`${HOME_DEVICES[deviceId].name}已移动到${currentRoom.value?.shortName ?? '目标房间'}`)
}

function removeDevice(deviceId: DeviceKind) {
  editor.removeDevice(deviceId)
  showNotice(`${HOME_DEVICES[deviceId].name}已移出房间，可在待安置中重新摆放`)
}

function handle3dFailed() {
  sceneRenderer.disable3d()
  scene3dReady.value = false
}

watch(mount3d, (mounted) => {
  if (!mounted)
    scene3dReady.value = false
})

function handleViewportResize() {
  if (!handDrawn.value && window.innerWidth <= 720)
    overviewMode.value = false
}

onMounted(() => {
  try { receipts.value = JSON.parse(localStorage.getItem(receiptKey) ?? '{}') ?? {} }
  catch { receipts.value = {} }
  if (ssoNotice.value) {
    showNotice(ssoNotice.value)
    ssoNotice.value = null
  }
  overviewMode.value = handDrawn.value || window.innerWidth > 720
  editor.selectedDeviceId.value = null
  window.addEventListener('resize', handleViewportResize)
})

onUnmounted(() => {
  window.removeEventListener('resize', handleViewportResize)
})
</script>

<template>
  <div class="home-experience">
    <div class="home-ambient" aria-hidden="true">
      <span /><span /><span />
    </div>
    <HomeTopbar
      :template-id="editor.state.value.templateId"
      :sync-status="editor.syncStatus.value"
      :sync-enabled="editor.syncEnabled.value"
      :edit-mode="editor.editMode.value"
      :can-undo="editor.canUndo.value"
      :can-redo="editor.canRedo.value"
      :layouts="editor.layouts.value"
      :active-layout-id="editor.activeLayoutId.value"
      @change-template="changeTemplate"
      @open-floorplan="floorplanOpen = true"
      @toggle-edit="toggleEditMode"
      @undo="editor.undo"
      @redo="editor.redo"
      @save-layout="saveLayout"
      @apply-layout="applyLayout"
      @overwrite-layout="overwriteLayout"
      @rename-layout="editor.renameLayout"
      @remove-layout="removeLayout"
    />

    <main class="home-stage">
      <HomeRoomTabs
        :hand-drawn="handDrawn"
        :rooms="editor.template.value.rooms"
        :placements="placements"
        :active-room-id="editor.activeRoomId.value"
        :overview="overviewMode"
        @select-overview="selectOverview"
        @select-room="selectRoom"
      />

      <div class="home-scene-stack" :data-mode="sceneRenderer.renderer.value">
      <Transition name="poster">
        <HomeScenePoster
          v-if="showPoster"
          :template="editor.template.value"
          :phase="phase"
          :active-room-id="overviewMode ? null : editor.activeRoomId.value"
          :fallback="sceneRenderer.resolved.value && !mount3d"
          :can-retry="sceneRenderer.canRetry.value"
          @retry="sceneRenderer.retry3d"
        />
      </Transition>
      <ClientOnly>
        <HomeScene3D
          v-if="mount3d"
          ref="scene3dRef"
          :home="editor.home.value"
          :hand-drawn="handDrawn"
          :placements="placements"
          :selected-device-id="editor.selectedDeviceId.value"
          :selected-furniture-id="editor.editMode.value ? editor.selectedFurnitureId.value : null"
          :active-room-id="editor.activeRoomId.value"
          :overview-mode="overviewMode"
          :active-devices="activeDevices"
          :visuals="deviceVisuals"
          :television="deviceStates.television.state.value"
          :robot-progress="robot.visualProgress.value"
          :robot-cleaning="robotState.status === 'cleaning'"
          :edit-mode="editor.editMode.value"
          :inset-right="editor.selectedDeviceId.value && !editor.editMode.value ? 380 : 0"
          @select="selectDevice"
          @room-select="selectRoom"
          @place="placeDevice"
          @nudge="editor.moveDeviceByKeyboard"
          @rotate="editor.rotateDevice"
          @remove="removeDevice"
          @select-furniture="selectFurniture"
          @move-furniture="moveFurniture"
          @nudge-furniture="nudgeFurniture"
          @rotate-furniture="rotateFurniture"
          @remove-furniture="removeFurniture"
          @add-furniture="addFurniture"
          @reset="resetHome"
          @ready="scene3dReady = true"
          @television-pause="pauseTelevision"
          @failed="handle3dFailed"
        />
      </ClientOnly>
      </div>

      <Transition name="control-panel">
        <div v-if="editor.selectedDeviceId.value && !editor.editMode.value" class="home-stage__control">
          <HomeDeviceQuickControl :device-id="editor.selectedDeviceId.value" @close="editor.selectedDeviceId.value = null" />
        </div>
      </Transition>

      <Transition name="notice">
        <div v-if="notice" class="ui-notice home-notice" role="status">
          {{ notice }}
        </div>
      </Transition>
    </main>

    <section v-if="browsing" class="drawing-strip">
      <nav ref="strip" aria-label="我的图纸">
        <button v-for="plan in drawings" :key="plan.id" type="button" :aria-pressed="editor.state.value.templateId === plan.id" @click="changeTemplate(plan.id)">
          <svg :viewBox="'-6 -6 ' + (plan.width + 12) + ' ' + (plan.height + 12)" aria-hidden="true">
            <rect v-for="r in plan.rooms" :key="r.id" :x="r.x" :y="r.y" :width="r.width" :height="r.height" :fill="r.tiled ? '#cae8ed' : '#fce0b0'" stroke="#4e7391" stroke-width="11" />
          </svg>
          <span><strong>{{ plan.name }}</strong><small>{{ plan.rooms.length }} 个房间 · {{ Number((plan.rooms.reduce((a, r) => a + r.height * r.width, 0) / 10000).toFixed(2)) }} m²</small></span>
        </button>
      </nav>
      <button v-if="receiptLabel" class="ui-btn" type="button" title="复制校对编号" @click="copyReceipt"><span class="i-carbon-copy" aria-hidden="true" />{{ receiptLabel }}</button>
      <button type="button" class="ui-btn" @click="floorplanOpen = true">改图纸</button>
      <button type="button" class="ui-btn ui-btn--primary" @click="requestEditMode">安置设备</button>
    </section>
    <HomeDeviceTray
      v-else
      :placements="placements"
      :selected-device-id="editor.selectedDeviceId.value"
      :rooms="editor.template.value.rooms"
      :active-room-id="trayRoomId"
      :active-room-name="trayRoomName"
      :edit-mode="editor.editMode.value"
      :active-devices="activeDevices"
      :device-tones="deviceTones"
      :device-statuses="deviceStatuses"
      :device-ids="library.installed.value"
      :device-motion-speeds="deviceMotionSpeeds"
      @select="selectDevice"
      @drag-start="handleTrayDragStart"
      @drag-move="handleTrayDragMove"
      @drag-end="handleTrayDragEnd"
      @move-room="moveDeviceToRoom"
      @request-edit="requestEditMode"
    />

    <div
      v-if="trayDrag"
      class="device-drag-ghost"
      :style="{ left: `${trayDrag.x}px`, top: `${trayDrag.y}px` }"
      aria-hidden="true"
    >
      <HomeDeviceGlyph :device-id="trayDrag.deviceId" :tone="deviceTones[trayDrag.deviceId]" :state="deviceStateMap[trayDrag.deviceId]" />
    </div>

    <HomeFloorplanModal
      :open="floorplanOpen"
      :active-template-id="editor.state.value.templateId"
      @close="floorplanOpen = false"
      @applied="applyCustomFloorplan"
      @removed="handleRemovedCustomFloorplan"
    />
  </div>
</template>

<style scoped>
.home-experience {
  position: relative; isolation: isolate; display: grid; grid-template-columns: minmax(0, 1fr); min-height: 100dvh; align-content: start; overflow: hidden; background: var(--brand-page-background); color: var(--brand-ink);
}
@media (min-width: 961px) {
  .home-experience {
    /* Fit the 2:1 room between the header and the device tray. */
    --chrome-height: 222px;
    grid-template-columns: minmax(0, max(1004px, (100dvh - var(--chrome-height)) * 2 + 44px));
    justify-content: center;
  }
  .home-experience:has(.device-tray.is-editing) {
    --chrome-height: 260px;
  }
}
.home-experience > :deep(.home-topbar) { animation: rise-in var(--dur-3) var(--ease-out) backwards; }
.home-stage { position: relative; display: grid; align-items: center; min-height: 0; padding: 0 22px 14px; animation: rise-in var(--dur-4) var(--ease-out) 90ms backwards; }
.home-experience > :deep(.device-tray) { animation: rise-in var(--dur-3) var(--ease-out) 200ms backwards; }

/* Slow drifting light behind the glass, like clouds over a garden */
.home-ambient { position: absolute; z-index: -1; inset: 0; overflow: hidden; pointer-events: none; }
.home-ambient span { position: absolute; width: 46vmax; height: 46vmax; border-radius: 50%; filter: blur(60px); animation: ambient-drift 28s ease-in-out infinite; }
.home-ambient span:nth-child(1) { top: -18vmax; left: -10vmax; background: var(--ambient-a); }
.home-ambient span:nth-child(2) { top: -12vmax; right: -14vmax; background: var(--ambient-b); animation-duration: 34s; animation-delay: -9s; }
.home-ambient span:nth-child(3) { bottom: -24vmax; left: 30%; background: var(--ambient-c); animation-duration: 40s; animation-delay: -17s; }

.home-scene-stack { display: grid; grid-template-columns: minmax(0, 1fr); min-width: 0; }
.home-scene-stack > * { grid-area: 1 / 1; min-width: 0; }
/* Keep the poster and live canvas aligned when a portrait screen has spare height. */
@media (min-width: 721px) and (max-width: 960px) and (orientation: portrait) {
  .home-scene-stack > * { min-height: min(68vw, 100dvh - 280px); }
}
@media (max-width: 720px) {
  .home-scene-stack > * { min-height: min(118vw, 100dvh - 382px); }
}
.poster-leave-active { transition: opacity 700ms var(--ease-out); }
.poster-leave-to { opacity: 0; }
.home-stage__control { position: absolute; z-index: 12; top: 50%; right: 42px; transform: translateY(-50%); }
.home-notice { position: absolute; z-index: 16; bottom: 28px; left: 50%; transform: translateX(-50%); }
.device-drag-ghost { position: fixed; z-index: 100; display: grid; place-items: center; width: 92px; height: 92px; border: 1px solid var(--brand-line-strong); border-radius: 50%; background: var(--brand-glass-strong); box-shadow: var(--shadow-lg); pointer-events: none; transform: translate(-50%, -50%) rotate(-4deg) scale(1.04); backdrop-filter: blur(12px); animation: ghost-in var(--dur-2) var(--ease-spring); }
.device-drag-ghost :deep(.device-glyph) { width: 76%; height: 76%; }
.control-panel-enter-active { transition: opacity var(--dur-2) var(--ease-out), transform var(--dur-3) var(--ease-spring), filter var(--dur-2) ease; }
.control-panel-leave-active { transition: opacity var(--dur-1) ease, transform var(--dur-2) var(--ease-out), filter var(--dur-1) ease; }
.control-panel-enter-from, .control-panel-leave-to { opacity: 0; filter: blur(6px); transform: translate(24px, -50%) scale(0.96); }
.notice-enter-active { transition: opacity var(--dur-2) ease, transform var(--dur-3) var(--ease-spring); }
.notice-leave-active { transition: opacity var(--dur-1) ease, transform var(--dur-2) ease; }
.notice-enter-from, .notice-leave-to { opacity: 0; transform: translate(-50%, 14px) scale(0.92); }
@media (prefers-reduced-motion: reduce) { .poster-leave-active { transition: none; } }
@keyframes ghost-in { from { opacity: 0; transform: translate(-50%, -50%) scale(0.6); } }

@media (max-width: 720px) {
  .home-experience { display: block; overflow-y: auto; padding-bottom: env(safe-area-inset-bottom); }
  .home-stage { display: block; padding: 0 10px 12px; }
  .home-stage__control { position: fixed; z-index: 40; top: auto; right: 0; bottom: 0; left: 0; max-height: 80vh; overflow-y: auto; transform: none; }
  .home-notice { position: fixed; bottom: 84px; width: max-content; max-width: calc(100vw - 32px); text-align: center; white-space: normal; }
  .control-panel-enter-from, .control-panel-leave-to { filter: none; transform: translateY(100%); }
  .control-panel-enter-active { transition: transform var(--dur-3) var(--ease-out), opacity var(--dur-2) ease; }
}
.drawing-strip { margin: 0 22px 18px; padding: 12px; border-radius: 22px; background: var(--brand-glass-strong); box-shadow: var(--shadow-sm); display: flex; gap: 10px; align-items: center; min-width: 0; }
.drawing-strip nav { display: flex; flex: 1; overflow-x: auto; gap: 9px; }
.drawing-strip nav button { flex: none; display: flex; align-items: center; gap: 10px; min-width: 160px; padding: 9px 12px; border: 1px solid var(--brand-line); border-radius: 14px; font: inherit; text-align: left; background: var(--brand-glass); color: var(--brand-ink); cursor: pointer; }
.drawing-strip nav button[aria-pressed=true] { background: color-mix(in srgb, var(--brand-primary) 9%, var(--brand-glass)); border-color: var(--brand-primary); color: var(--brand-primary); }
.drawing-strip svg { width: 36px; height: 45px; flex: none; }
.drawing-strip span { display: grid; gap: 4px; font-size: 13px; white-space: nowrap; }
.drawing-strip strong { max-width: 14em; overflow: hidden; text-overflow: ellipsis; }
.drawing-strip small { color: var(--brand-muted); }
@media(max-width: 720px) {
  .drawing-strip { margin: 0 10px 12px; padding: 8px; flex-wrap: wrap; justify-content: flex-end; gap: 6px; }
  .drawing-strip nav { flex-basis: 100%; }
  .home-experience:has(.drawing-strip) :deep(.home-scene3d) { height: max(325px, calc(100dvh - 299px)); aspect-ratio: auto; }
}
</style>
