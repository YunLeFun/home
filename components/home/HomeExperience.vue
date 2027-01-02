<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onMounted, onUnmounted, shallowRef, useTemplateRef, watch } from 'vue'
import HomeDeviceGlyph from './HomeDeviceGlyph.vue'
import HomeMobileDock from './HomeMobileDock.vue'
import HomeRoomTabs from './HomeRoomTabs.vue'
import HomeSheetGrip from './HomeSheetGrip.vue'
import { SCENE_WEATHER_OPTIONS, useSceneWeather } from '~/composables/scene-weather'
import { useLocalModels } from '~/composables/local-models'
import { useHomeNavigation } from '~/composables/home-navigation'
import { availablePanels, homeNavigation, type HomeMenuAction, type HomeSheet, type HomeTool, type MobilePanel, type NavigationBar } from '~/utils/home-navigation'
import { devicesPanel, footprintsPanel, lightsPanel } from '~/utils/home-panels'
import { quickDevicePanel } from '~/utils/home-device-panel'
import { ambientLamp, type RoomLighting } from '~/utils/scene3d/home-lights'
import type { HaHubSlotKey } from '~/utils/ha-hub'
import type { ScenePhase } from '~/composables/scene-time'
import type { DeviceTone } from '~/devices/types'
import type { BeddingFormId, BeddingSkinId, DeviceKind, FloorplanModalTab, FurnitureKind, HomeTemplateId, SurfaceTarget } from '~/types'
import type { HomeResetScope } from '~/composables/home-editor'
import type { DeviceVisual } from '~/utils/scene3d/devices'
import type { FurniturePose, FurnitureProblem } from '~/utils/scene3d/layout'
import { FURNITURE_KINDS, PHOTO_LABELS } from '~/constants/furniture'
import { exportHomeToFloorplanJson } from '~/utils/floorplan'
import { getHomeTemplate, getScene3DTemplate, isMemoryHome, listCustomFloorplans, listHomeTemplates } from '~/utils/floorplan-registry'
import { canEditPlanInSketch } from '~/utils/sketch'
import { getDevicePlugin } from '~/devices/registry'
import { HOME_DEVICES, HOME_DEVICE_ORDER, MOBILE_HOME_QUERY } from '~/constants/home'
import { getDeviceMotionSpeed, getDeviceTone, isDeviceRunning } from '~/utils/device'
import { consumeHaConnectHashFromLocation, stashPendingHaConnect } from '~/utils/ha-connect-payload'

interface Scene3dApi {
  phase: ScenePhase
  sceneTools: HomeTool[]
  roomSettings: RoomLighting
  localPreview: boolean
  chooseRemote: (key: HaHubSlotKey) => void
  getWorldPoint: (clientX: number, clientY: number, deviceId: DeviceKind) => SurfaceTarget | null
  previewDrop: (deviceId: DeviceKind, clientX: number, clientY: number) => void
  endDrag: () => void
  openHubTab: (tab: 'devices' | 'lights') => void
}

const HomeFloorplanModal = defineAsyncComponent(() => import('./HomeFloorplanModal.vue'))
const HomeModelViewer = defineAsyncComponent(() => import('./HomeModelViewer.vue'))

const editor = useHomeEditor()
const homeTheme = useHomeTheme()
const sceneWeather = useSceneWeather()
const localModels = useLocalModels()
const { haptic, copyText, titleBarVisible, setTitleBarVisible } = useYunleHost()
const phone = useMediaQuery(MOBILE_HOME_QUERY)
const surface = useTemplateRef('surface')
const topbar = useTemplateRef('topbar')
const mobileSheet = shallowRef<HomeSheet>('closed')
const hubOpen = computed(() => mobileSheet.value === 'devices' || mobileSheet.value === 'lights')
const quickOpen = computed(() => phone.value && !editor.editMode.value && !!editor.selectedDeviceId.value)
const walkMode = shallowRef(false)
let hidTitleBarForWalk = false

function handleWalkModeChange(active: boolean) {
  walkMode.value = active
  if (active) {
    mobileSheet.value = 'closed'
    if (titleBarVisible.value) {
      hidTitleBarForWalk = true
      void hideNavigationBar(true)
    }
  }
  else if (hidTitleBarForWalk) {
    hidTitleBarForWalk = false
    void setTitleBarVisible(true)
  }
}

function closeMobileSheet() {
  const opener = surface.value?.querySelector<HTMLButtonElement>('.mobile-dock button[aria-pressed="true"]')
  mobileSheet.value = 'closed'
  opener?.focus({ preventScroll: true })
}

function toggleMobileSheet(target: MobilePanel) {
  if (target === 'lights' && !currentHome.value)
    return
  if (target === 'footprints' && !browsing.value)
    return
  haptic('light')
  if (mobileSheet.value === target) {
    closeMobileSheet()
    return
  }
  mobileSheet.value = target
  if (target === 'devices' || target === 'lights')
    scene3dRef.value?.openHubTab(target)
}

function handleHubTabChange(tab: 'devices' | 'lights') {
  if (phone.value && !walkMode.value)
    mobileSheet.value = tab
}

watch(mobileSheet, (panel) => {
  // RoomLights moves focus to its own close button on mount.
  if (panel === 'devices' || panel === 'footprints')
    surface.value?.querySelector<HTMLButtonElement>('.is-mobile-open .mobile-sheet-title button')?.focus({ preventScroll: true })
}, { flush: 'post' })

// Only the quick control is interactive while its backdrop covers the home.
let returnFocus: HTMLElement | null = null
watch(quickOpen, async (open) => {
  if (open && document.activeElement instanceof HTMLElement)
    returnFocus = document.activeElement
  await nextTick()
  if (open)
    surface.value?.querySelector<HTMLButtonElement>('.home-stage__control .quick-control__close')?.focus({ preventScroll: true })
  else
    returnFocus?.focus({ preventScroll: true })
})

const customFloorplans = computed(() => listCustomFloorplans())
const activeLocalModel = computed(() => localModels.activeModel.value)
const drawings = computed(() => customFloorplans.value.filter(item => item.plan.sketch).map(item => item.plan))
const currentHome = computed(() => editor.state.value.templateId === 'my-home')
const memories = computed(listHomeTemplates)
const isCustomFloorplan = computed(() => customFloorplans.value.some(entry => entry.plan.id === editor.state.value.templateId))
const canSketchCurrent = computed(() => {
  const found = customFloorplans.value.find(entry => entry.plan.id === editor.state.value.templateId)
  return found ? canEditPlanInSketch(found.plan) : false
})
const handDrawn = computed(() => isMemoryHome(editor.state.value.templateId) || drawings.value.some(p => p.id === editor.state.value.templateId))
const browsing = computed(() => Boolean(activeLocalModel.value) || (!editor.editMode.value && (currentHome.value || (handDrawn.value && !editor.placements.value.some(p => p.roomId)))))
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
  'christmas-tree': useDeviceState('christmas-tree'),
}
const scene3dRef = shallowRef<Scene3dApi | null>(null)
const trayDrag = shallowRef<{ deviceId: DeviceKind; x: number; y: number } | null>(null)
const { notice, showNotice } = useNotice()
const ssoNotice = useState<string | null>('sso-notice', () => null)
const overviewMode = shallowRef(false)
const floorplanMounted = shallowRef(false)
const floorplanOpen = shallowRef(false)
const floorplanTab = shallowRef<FloorplanModalTab>('ai')
const floorplanDraftJson = shallowRef('')

function openFloorplanModal(tab: FloorplanModalTab = 'ai', draftJson = '') {
  floorplanMounted.value = true
  floorplanTab.value = tab
  floorplanDraftJson.value = draftJson
  floorplanOpen.value = true
}

function openCurrentInAi() {
  const template = getHomeTemplate(editor.state.value.templateId)
  const scene3d = getScene3DTemplate(editor.state.value.templateId)
  const doc = exportHomeToFloorplanJson(template, scene3d)
  openFloorplanModal('ai', JSON.stringify(doc, null, 2))
}

const library = usePluginLibrary()
// Uninstalled plugins keep their placement and state, but leave the home.
const placements = computed(() => editor.placements.value.filter(placement => library.isInstalled(placement.deviceId)))
const sceneRenderer = useSceneRenderer()
const { phase } = useSceneTime()
const scene3dReady = shallowRef(false)
const hasHub = computed(() => !activeLocalModel.value && !editor.editMode.value && scene3dReady.value)
const mount3d = computed(() => sceneRenderer.renderer.value === '3d')
const loadingScene = computed(() => !activeLocalModel.value && !editor.editMode.value && !scene3dReady.value && (!sceneRenderer.resolved.value || mount3d.value))
watch([phone, hasHub, () => editor.state.value.templateId], () => {
  mobileSheet.value = 'closed'
})
// The poster stands in until 3D is drawn, and stays where 3D cannot run.
const showPoster = computed(() => !scene3dReady.value)
const use3d = computed(() => mount3d.value && scene3dReady.value)

const hidingNavigation = shallowRef(false)
const showConnection = shallowRef(false)
const topbarOpen = shallowRef(false)
watch(mobileSheet, () => showConnection.value = false)
const { native: nativeNavigation, nativeHeader, nativeSegments, nativeTools, nativePanel, panelHeight, clear: clearNavigation } = useHomeNavigation({
  surface,
  navigation(frames) {
    if (!phone.value || !hasHub.value || walkMode.value || hidingNavigation.value || floorplanOpen.value)
      return null
    const bars: NavigationBar[] = []
    const rooms = editor.template.value.rooms
    if (!topbarOpen.value) {
      if (frames.header && topbar.value && browsing.value && !isCustomFloorplan.value) {
        bars.push({
          kind: 'header', frame: frames.header, items: [
            { id: 'plans', title: editor.template.value.name, icon: 'chevron.down', selected: false, disabled: false },
            { id: 'layouts', title: '我的布局', icon: 'bookmark', selected: false, disabled: false },
            { id: 'edit', title: '编辑家园', icon: 'pencil', selected: false, disabled: false },
            { id: 'account', title: topbar.value.signedIn ? '我的账号' : '登录云乐坊', icon: 'person.crop.circle', selected: topbar.value.signedIn, disabled: topbar.value.pending },
          ],
        })
      }
      if (frames.segments && !isCustomFloorplan.value && rooms.length > 0 && rooms.length < 10) {
        const items = rooms.map((room, index) => ({
          id: `room${index}`, title: room.shortName, selected: !overviewMode.value && editor.activeRoomId.value === room.id,
        }))
        items.unshift({ id: 'overview', title: '全屋', selected: !items.some(item => item.selected) })
        bars.push({ kind: 'segments', frame: frames.segments, items })
      }
      if (frames.tools && !quickOpen.value && mobileSheet.value === 'closed' && scene3dRef.value) {
        const items = scene3dRef.value.sceneTools.map(({ perform: _, ...item }) => item)
        bars.push({ kind: 'tools', frame: frames.tools, items })
      }
    }
    return homeNavigation({
      panels: availablePanels(currentHome.value, browsing.value),
      selected: quickOpen.value ? 'devices' : mobileSheet.value,
      night: scene3dRef.value?.phase === 'night',
      christmas: homeTheme.isChristmas.value,
      bars,
    })
  },
  panel() {
    const scene = scene3dRef.value
    if (!scene || topbarOpen.value)
      return null
    const device = editor.selectedDeviceId.value
    if (device) {
      if (deviceStates[device].binding.value)
        return null
      return quickDevicePanel(device, deviceStates, deviceStatuses.value[device],
        () => void navigateTo(HOME_DEVICES[device].route), () => editor.selectedDeviceId.value = null)
    }
    switch (mobileSheet.value) {
      case 'devices':
        return scene.localPreview && !showConnection.value
          ? devicesPanel(scene.chooseRemote, () => showConnection.value = true, closeMobileSheet)
          : null
      case 'lights':
        return lightsPanel(scene.roomSettings, ambientLamp(scene.phase, sceneWeather.weather.value),
          next => scene.roomSettings = next, closeMobileSheet)
      case 'footprints':
        // Imported models, private plan names and editing actions stay inside the page.
        return !customFloorplans.value.length && !localModels.models.value.length
          ? footprintsPanel(memories.value, editor.state.value.templateId, changeTemplate, closeMobileSheet)
          : null
      default: return null
    }
  },
  selectTab(tab) {
    const returning = quickOpen.value && tab === 'devices'
    editor.selectedDeviceId.value = null
    if (tab === 'home')
      closeMobileSheet()
    else if (!returning || mobileSheet.value !== 'devices')
      toggleMobileSheet(tab)
  },
  selectMenu: handleNativeMenu,
  selectBar(kind, id) {
    if (kind === 'header') {
      editor.selectedDeviceId.value = null
      if (id === 'plans') toggleMobileSheet('footprints')
      if (id === 'edit') toggleEditMode()
      if (id === 'layouts') topbar.value?.showLayouts()
      if (id === 'account') topbar.value?.showAccount()
    }
    else if (kind === 'tools')
      scene3dRef.value?.sceneTools.find(tool => tool.id === id && !tool.disabled)?.perform()
    else if (id === 'overview')
      selectOverview()
    else {
      const room = editor.template.value.rooms.find((_, index) => id === `room${index}`)
      if (room)
        selectRoom(room.id)
    }
  },
})
const visibleSheet = computed(() => nativePanel.value && quickOpen.value ? 'devices' : mobileSheet.value)

async function hideNavigationBar(forWalk = false) {
  if (hidingNavigation.value)
    return
  hidingNavigation.value = true
  // JSAPI refuses to hide its title bar while app navigation is installed.
  await nextTick()
  await clearNavigation()
  if (!forWalk || walkMode.value)
    await setTitleBarVisible(false)
  if (forWalk && !walkMode.value)
    await setTitleBarVisible(true)
  hidingNavigation.value = false
}

function handleNativeMenu(action: HomeMenuAction) {
  switch (action) {
    case 'ha': void navigateTo('/ha'); break
    case 'market': void navigateTo('/market'); break
    case 'privacy': void navigateTo('/privacy'); break
    case 'manage': openFloorplanModal('ai'); break
    case 'theme': toggleHomeTheme(); break
    case 'immersive': void hideNavigationBar(); break
  }
}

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
  const tree = deviceStates['christmas-tree'].state.value
  visuals['christmas-tree'] = {
    ...visuals['christmas-tree'],
    lightMode: tree.lightMode,
    palette: tree.palette,
    topper: tree.topper,
    snowDust: tree.snowDust,
  }
  const temperature = ac.targetTemperature.value
  visuals['air-conditioner'] = { ...visuals['air-conditioner'], display: temperature === null ? '' : `${temperature}°` }
  return visuals
})

function selectDevice(deviceId: DeviceKind) {
  haptic('light')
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
  if (event.defaultPrevented || floorplanOpen.value || editor.editMode.value || document.querySelector('dialog[open]'))
    return
  if (editor.selectedDeviceId.value)
    editor.selectedDeviceId.value = null
  else if (mobileSheet.value !== 'closed')
    closeMobileSheet()
})

function pauseTelevision() {
  const television = deviceStates.television
  if (television.state.value.playing)
    television.dispatch({ type: 'pause' })
}

function interactDeviceByResident(deviceId: DeviceKind) {
  haptic('light')
  const name = HOME_DEVICES[deviceId].name
  if (deviceId === 'robot-vacuum') {
    const cleaning = isDeviceRunning('robot-vacuum', deviceStates['robot-vacuum'].state.value)
    deviceStates['robot-vacuum'].dispatch({ type: cleaning ? 'pause' : 'start' })
    showNotice(cleaning ? `小云暂停了${name}` : `小云启动了${name}`)
    return
  }
  const wasRunning = isDeviceRunning(deviceId, deviceStates[deviceId].state.value)
  switch (deviceId) {
    case 'air-conditioner':
      deviceStates['air-conditioner'].dispatch({ type: 'toggleStatus' })
      break
    case 'television':
      deviceStates.television.dispatch({ type: 'toggle-power' })
      break
    case 'night-light':
      deviceStates['night-light'].dispatch({ type: 'set-power', power: !deviceStates['night-light'].state.value.power })
      break
    case 'fan':
      deviceStates.fan.dispatch({ type: 'toggle' })
      break
    case 'hand-warmer':
      deviceStates['hand-warmer'].dispatch({ type: 'toggle' })
      break
    case 'christmas-tree':
      deviceStates['christmas-tree'].dispatch({ type: 'toggle' })
      break
  }
  showNotice(`小云${wasRunning ? '关闭了' : '打开了'}${name}`)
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
  return spec ? (PHOTO_LABELS[id] ?? FURNITURE_KINDS[spec.kind].name) : '家具'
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

function styleFurniture(id: string, style: { skin?: BeddingSkinId, form?: BeddingFormId }) {
  editor.styleFurniture(id, style)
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
  localModels.selectModel(null)
  const name = layoutName(id)
  if (editor.applyLayout(id)) {
    overviewMode.value = currentHome.value || handDrawn.value || !phone.value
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
  haptic('light')
  localModels.selectModel(null)
  editor.changeTemplate(templateId)
  overviewMode.value = currentHome.value || handDrawn.value || !phone.value
  mobileSheet.value = 'closed'
  showNotice(`已切换到${editor.template.value.name}`)
}

function selectLocalModel(modelId: string) {
  haptic('light')
  localModels.selectModel(modelId)
  editor.editMode.value = false
  editor.selectedDeviceId.value = null
  editor.selectedFurnitureId.value = null
  mobileSheet.value = 'closed'
  const model = localModels.models.value.find(item => item.id === modelId)
  if (model)
    showNotice(`已打开本机 3D 小家「${model.name}」`)
}

function handleRemovedLocalModel(modelId: string) {
  if (localModels.activeModelId.value === modelId)
    localModels.selectModel(null)
  showNotice('已从本机移除 3D 模型')
}

const receipts = shallowRef<Record<string, string>>({})
const receiptKey = 'yun-home:local-reviews:v1'
const receiptLabel = computed(() => {
  const id = receipts.value[editor.state.value.templateId]
  return id ? '校对 ' + id : ''
})
async function copyReceipt() {
  const label = receiptLabel.value
  const ok = await copyText(label)
  showNotice(ok ? '已复制「' + label + '」，发编号就够了' : '请手动记下「' + label + '」')
}
function applyCustomFloorplan(templateId: HomeTemplateId, name: string, receipt?: string) {
  localModels.selectModel(null)
  editor.changeTemplate(templateId, true)
  overviewMode.value = currentHome.value || handDrawn.value || !phone.value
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
    changeTemplate('my-home')
  showNotice(pruned > 0 ? `已删除自定义户型，并清理 ${pruned} 套关联布局` : '已删除自定义户型')
}

function selectRoom(roomId: string) {
  haptic('light')
  editor.activeRoomId.value = roomId
  editor.selectedDeviceId.value = null
  overviewMode.value = false
}

function selectOverview() {
  haptic('light')
  editor.selectedDeviceId.value = null
  overviewMode.value = true
}

function cycleWeather() {
  haptic('light')
  sceneWeather.cycleWeather()
  const current = SCENE_WEATHER_OPTIONS.find(option => option.id === sceneWeather.weather.value)!
  showNotice(`已切换天气氛围：${current.label}`)
}

function toggleHomeTheme() {
  haptic('light')
  homeTheme.toggleChristmas()
  showNotice(homeTheme.isChristmas.value ? '已开启圣诞家园装扮' : '已切回默认家园主题')
}

function toggleEditMode() {
  haptic('medium')
  editor.editMode.value = !editor.editMode.value
  editor.selectedFurnitureId.value = null
  mobileSheet.value = 'closed'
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

watch([mount3d, activeLocalModel, () => editor.editMode.value], ([mounted, local, editing]) => {
  if (!mounted || local)
    scene3dReady.value = false
  if ((!mounted || local || editing) && walkMode.value)
    handleWalkModeChange(false)
})

function handleViewportResize() {
  if (!currentHome.value && !handDrawn.value && phone.value)
    overviewMode.value = false
}

onMounted(() => {
  const pairing = consumeHaConnectHashFromLocation()
  if (pairing) {
    stashPendingHaConnect(sessionStorage, pairing)
    void navigateTo('/ha')
    return
  }
  void localModels.hydrate()
  try { receipts.value = JSON.parse(localStorage.getItem(receiptKey) ?? '{}') ?? {} }
  catch { receipts.value = {} }
  if (ssoNotice.value) {
    showNotice(ssoNotice.value)
    ssoNotice.value = null
  }
  overviewMode.value = currentHome.value || handDrawn.value || !phone.value
  editor.selectedDeviceId.value = null
  window.addEventListener('resize', handleViewportResize)
})

onUnmounted(() => {
  window.removeEventListener('resize', handleViewportResize)
  if (hidTitleBarForWalk) {
    hidTitleBarForWalk = false
    walkMode.value = false
    void setTitleBarVisible(true)
  }
})
</script>

<template>
  <div
    ref="surface"
    class="home-experience atlas"
    :class="{
      'with-hub': hasHub,
      'has-native-navigation': nativeNavigation,
      'has-native-header': nativeHeader,
      'has-native-segments': nativeSegments,
      'has-native-tools': nativeTools,
      'has-native-panel': nativePanel,
      'is-loading-scene': loadingScene,
      'has-mobile-sheet': visibleSheet !== 'closed',
      'is-walk-active': walkMode && !editor.editMode.value && !activeLocalModel,
    }"
    :data-mobile-sheet="visibleSheet"
    :style="panelHeight ? { '--native-panel-height': `${panelHeight}px` } : undefined"
  >
    <div class="home-ambient" aria-hidden="true">
      <span /><span /><span />
    </div>
    <HomeTopbar
      ref="topbar"
      :inert="quickOpen"
      :template-id="editor.state.value.templateId"
      :theme="homeTheme.theme.value"
      :active-model-id="localModels.activeModelId.value"
      :custom-plans="customFloorplans"
      :local-models="localModels.models.value"
      :sync-status="editor.syncStatus.value"
      :sync-enabled="editor.syncEnabled.value"
      :edit-mode="editor.editMode.value"
      :can-undo="editor.canUndo.value"
      :can-redo="editor.canRedo.value"
      :layouts="editor.layouts.value"
      :active-layout-id="editor.activeLayoutId.value"
      @overlay-change="topbarOpen = $event"
      @toggle-immersive="titleBarVisible ? hideNavigationBar() : setTitleBarVisible(true)"
      @change-template="changeTemplate"
      @select-model="selectLocalModel"
      @open-floorplan="openFloorplanModal('ai')"
      @toggle-theme="toggleHomeTheme"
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
      <ClientOnly v-if="activeLocalModel">
        <HomeModelViewer
          :model="activeLocalModel"
          :phase="phase"
          @open-manage="openFloorplanModal('model')"
          @back-to-home="changeTemplate('my-home')"
        />
      </ClientOnly>
      <template v-else>
        <div id="house-hub" :class="{ 'is-mobile-open': hubOpen && !nativePanel }" :inert="quickOpen || nativePanel || (hasHub && phone && !hubOpen)">
          <HomeSheetGrip v-if="hasHub" :active="hubOpen" @dismiss="closeMobileSheet" />
        </div>
        <HomeRoomTabs
          :inert="quickOpen"
          :navigation-only="currentHome && !editor.editMode.value"
          :class="{ 'has-light-controls': hasHub }"
          :hand-drawn="handDrawn"
          :rooms="editor.template.value.rooms"
          :placements="placements"
          :active-room-id="editor.activeRoomId.value"
          :overview="overviewMode"
          @select-overview="selectOverview"
          @select-room="selectRoom"
        />

        <div class="home-scene-stack" :inert="quickOpen" :data-mode="sceneRenderer.renderer.value">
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
              :mobile="phone"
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
              :theme="homeTheme.theme.value"
              :weather="sceneWeather.weather.value"
              :inset-right="editor.selectedDeviceId.value && !editor.editMode.value ? 380 : 0"
              @select="selectDevice"
              @interact-device="interactDeviceByResident"
              @walk-mode-change="handleWalkModeChange"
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
              @style-furniture="styleFurniture"
              @add-furniture="addFurniture"
              @reset="resetHome"
              @ready="scene3dReady = true"
              @television-pause="pauseTelevision"
              @toggle-theme="toggleHomeTheme"
              @cycle-weather="cycleWeather"
              @hub-tab-change="handleHubTabChange"
              @hub-close="closeMobileSheet"
              @failed="handle3dFailed"
            />
          </ClientOnly>
        </div>

        <Transition name="backdrop-fade">
          <div
            v-if="editor.selectedDeviceId.value && !editor.editMode.value && !nativePanel"
            class="home-stage__backdrop"
            aria-hidden="true"
            @click="editor.selectedDeviceId.value = null"
          />
        </Transition>
        <Transition name="control-panel">
          <div
            v-if="editor.selectedDeviceId.value && !editor.editMode.value && !nativePanel"
            class="home-stage__control"
            :role="quickOpen ? 'dialog' : undefined"
            :aria-modal="quickOpen || undefined"
            :aria-label="quickOpen ? '快捷控制' : undefined"
          >
            <HomeSheetGrip active @dismiss="editor.selectedDeviceId.value = null" />
            <HomeDeviceQuickControl :device-id="editor.selectedDeviceId.value" @close="editor.selectedDeviceId.value = null" />
          </div>
        </Transition>
      </template>

      <Transition name="notice">
        <div v-if="notice" class="ui-notice home-notice" role="status">
          {{ notice }}
        </div>
      </Transition>
    </main>

    <section
      v-if="browsing"
      id="home-footprints"
      class="drawing-strip"
      :class="{ 'is-mobile-open': mobileSheet === 'footprints' && !nativePanel }"
      :inert="quickOpen || nativePanel || (phone && hasHub && mobileSheet !== 'footprints')"
    >
      <HomeSheetGrip v-if="hasHub" :active="mobileSheet === 'footprints'" @dismiss="closeMobileSheet" />
      <header v-if="hasHub" class="mobile-sheet-title">
        <strong>家的足迹</strong>
        <button type="button" aria-label="关闭足迹面板" @click="closeMobileSheet">
          <span class="i-carbon-close" aria-hidden="true" />
        </button>
      </header>
      <div class="atlas-history"><i class="i-carbon-time" aria-hidden="true" />家的足迹</div><nav ref="strip" aria-label="我的图纸">
        <button v-for="plan in memories" :key="plan.id" type="button" :aria-pressed="!activeLocalModel && editor.state.value.templateId === plan.id" @click="changeTemplate(plan.id)">
          <svg :viewBox="'-6 -6 ' + (plan.width + 12) + ' ' + (plan.height + 12)" aria-hidden="true">
            <rect v-for="r in plan.rooms" :key="r.id" :x="r.x" :y="r.y" :width="r.width" :height="r.height" fill="currentColor" :fill-opacity="r.id.includes('bath') || r.id.includes('kitchen') ? .42 : .14" stroke="currentColor" stroke-width="11" />
          </svg>
          <span><strong>{{ plan.name }}</strong><small v-if="plan.id === 'my-home'">两室一厅</small><small v-else>{{ plan.rooms.length }} 个房间 · {{ Number((plan.rooms.reduce((a, r) => a + r.height * r.width, 0) / 10000).toFixed(2)) }} m²</small></span>
        </button>
        <button v-for="entry in customFloorplans" :key="entry.plan.id" type="button" :aria-pressed="!activeLocalModel && editor.state.value.templateId === entry.plan.id" @click="changeTemplate(entry.plan.id)">
          <svg :viewBox="'-6 -6 ' + (entry.plan.width + 12) + ' ' + (entry.plan.height + 12)" aria-hidden="true">
            <rect v-for="r in entry.plan.rooms" :key="r.id" :x="r.x" :y="r.y" :width="r.width" :height="r.height" fill="currentColor" :fill-opacity="r.tiled ? .42 : .14" stroke="currentColor" stroke-width="11" />
          </svg>
          <span><strong>{{ entry.plan.name }}</strong><small>本机 · {{ entry.plan.rooms.length }} 室</small></span>
        </button>
        <button v-for="model in localModels.models.value" :key="model.id" type="button" :aria-pressed="localModels.activeModelId.value === model.id" @click="selectLocalModel(model.id)">
          <span class="i-carbon-cube strip-cube-icon" aria-hidden="true" />
          <span><strong>{{ model.name }}</strong><small>本机 3D · {{ model.format.toUpperCase() }}</small></span>
        </button>
      </nav>
      <template v-if="activeLocalModel">
        <button type="button" class="ui-btn" @click="openFloorplanModal('model')">管理模型</button>
        <button type="button" class="ui-btn ui-btn--primary" @click="openFloorplanModal('ai')">制作 / 上传</button>
      </template>
      <template v-else>
        <button v-if="receiptLabel" class="ui-btn" type="button" title="复制校对编号" @click="copyReceipt"><span class="i-carbon-copy" aria-hidden="true" />{{ receiptLabel }}</button>
        <button v-if="isCustomFloorplan" type="button" class="ui-btn" @click="openCurrentInAi">AI / JSON</button>
        <button v-if="isCustomFloorplan && canSketchCurrent" type="button" class="ui-btn" @click="openFloorplanModal('sketch')">改图纸</button>
        <button type="button" class="ui-btn ui-btn--primary" @click="requestEditMode">{{ currentHome ? '编辑家园' : '安置设备' }}</button>
      </template>
    </section>
    <HomeDeviceTray
      v-else
      :inert="quickOpen"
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

    <HomeMobileDock
      v-if="hasHub && !nativeNavigation"
      :inert="quickOpen"
      :active="mobileSheet"
      :lights="currentHome"
      :footprints="browsing"
      @toggle="toggleMobileSheet"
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
      v-if="floorplanMounted"
      :open="floorplanOpen"
      :active-template-id="editor.state.value.templateId"
      :active-model-id="localModels.activeModelId.value"
      :initial-tab="floorplanTab"
      :initial-draft-json="floorplanDraftJson"
      @close="floorplanOpen = false"
      @applied="applyCustomFloorplan"
      @removed="handleRemovedCustomFloorplan"
      @select-model="selectLocalModel"
      @removed-model="handleRemovedLocalModel"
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
@media (max-width: 720px), (max-width: 960px) and (pointer: coarse) {
  .home-scene-stack > * { min-height: min(118vw, 100dvh - 382px); }
}
.poster-leave-active { transition: opacity 700ms var(--ease-out); }
.poster-leave-to { opacity: 0; }
.home-stage__backdrop { display: none; }
.home-stage__control { position: absolute; z-index: 12; top: 50%; right: 42px; transform: translateY(-50%); }
.backdrop-fade-enter-active, .backdrop-fade-leave-active { transition: opacity var(--dur-2) ease; }
.backdrop-fade-enter-from, .backdrop-fade-leave-to { opacity: 0; }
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

@media (max-width: 720px), (max-width: 960px) and (pointer: coarse) {
  .home-experience { display: block; overflow-y: auto; padding-bottom: var(--safe-bottom, env(safe-area-inset-bottom)); }
  .home-stage { display: block; padding: 0 10px 12px; }
  .home-stage__backdrop { display: block; position: fixed; z-index: 38; inset: 0; background: rgba(15, 23, 42, 0.36); backdrop-filter: blur(3px); }
  .home-stage__control { position: fixed; z-index: 40; top: auto; right: 0; bottom: 0; left: 0; max-height: 82dvh; overflow-y: auto; overscroll-behavior: contain; transform: none; }
  .home-notice { position: fixed; bottom: calc(76px + var(--safe-bottom, env(safe-area-inset-bottom))); width: max-content; max-width: calc(100vw - 32px); text-align: center; white-space: normal; }
  .control-panel-enter-from, .control-panel-leave-to { filter: none; transform: translateY(100%); }
  .control-panel-enter-active { transition: transform var(--dur-3) var(--ease-out), opacity var(--dur-2) ease; }
}
.drawing-strip { margin: 0 22px 18px; padding: 12px; border-radius: 22px; background: var(--brand-glass-strong); box-shadow: var(--shadow-sm); display: flex; gap: 10px; align-items: center; min-width: 0; }
.drawing-strip nav { display: flex; flex: 1; overflow-x: auto; gap: 9px; }
.drawing-strip nav button { flex: none; display: flex; align-items: center; gap: 10px; min-width: 160px; padding: 9px 12px; border: 1px solid var(--brand-line); border-radius: 14px; font: inherit; text-align: left; background: var(--brand-glass); color: var(--brand-ink); cursor: pointer; }
.drawing-strip nav button[aria-pressed=true] { background: color-mix(in srgb, var(--brand-primary) 9%, var(--brand-glass)); border-color: var(--brand-primary); color: var(--brand-primary); }
.drawing-strip svg { width: 36px; height: 45px; flex: none; }
.drawing-strip .strip-cube-icon { width: 34px; height: 34px; display: grid; place-items: center; font-size: 24px; color: var(--brand-primary); flex: none; }
.drawing-strip span { display: grid; gap: 4px; font-size: 13px; white-space: nowrap; }
.drawing-strip strong { max-width: 14em; overflow: hidden; text-overflow: ellipsis; }
.drawing-strip small { color: var(--brand-muted); }
@media (max-width: 720px), (max-width: 960px) and (pointer: coarse) {
  .drawing-strip { margin: 0 10px 12px; padding: 8px; flex-wrap: wrap; justify-content: flex-end; gap: 6px; }
  .drawing-strip nav { flex-basis: 100%; }
  .home-experience:has(.drawing-strip) :deep(.home-scene3d) { height: max(325px, calc(100dvh - 299px)); aspect-ratio: auto; }
}
</style>
<style>
/* The canvas and the control rail share a common baseline. */
.home-experience.atlas {
  color-scheme: light;
  --paper:#edf2f8; --sheet:#fff; --wash:#f1f5fb; --text:#192b44; --muted:#4b6078;
  --accent:#2563eb; --hair:#d4dfec; --tint:#e6efff; --good:#0a745f; --warn:#9a4d12;
  --panel-shadow:0 4px 12px #2e52740a,0 1px 2px #2e52740f;
  --rail:clamp(324px,24vw,390px);
  --brand-ink:var(--text); --brand-muted:var(--muted); --brand-faint:#60748b;
  --brand-primary:var(--accent); --brand-primary-soft:var(--tint);
  --brand-surface:var(--paper); --brand-surface-raised:var(--sheet);
  --brand-line:var(--hair); --brand-line-strong:rgba(25,43,68,0.22); --brand-outline:#c7d5e6;
  --brand-glass:rgba(255,255,255,0.88); --brand-glass-sunken:var(--wash); --brand-glass-strong:var(--sheet);
  --brand-highlight:rgba(255,255,255,0.92);
  --ylf-c-text-on-accent:#ffffff;
  --tone-active-text:#166534; --tone-cool-text:#155e75; --tone-heat-text:#9a3412; --tone-warm-text:#854d0e;
  --shadow-sm:0 2px 8px -2px rgba(15,23,42,0.1);
  --shadow-md:0 10px 26px -8px rgba(15,23,42,0.14);
  --shadow-lg:0 20px 48px -14px rgba(15,23,42,0.2);
  font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',sans-serif;
  color:var(--text);background:var(--paper);grid-template-columns:minmax(0,1fr);
}
.atlas:has(.home-scene3d[data-phase=night]),
.atlas:has(.home-poster[data-phase=night]):not(:has(.home-scene3d)) {
  color-scheme: dark;
  --paper:#101926; --sheet:#192639; --wash:#233449; --text:#e8f1ff; --muted:#a6b8d1;
  --accent:#88baff; --hair:#2c3e58; --tint:#233e63; --good:#69dfbb; --warn:#ffc179;
  --brand-faint:#8da3c0; --brand-outline:#374c6b; --brand-line-strong:rgba(168,197,238,0.34);
  --brand-surface:#101926; --brand-surface-raised:#1e2f47;
  --ylf-c-text-on-accent:#0f1d33; --brand-glass:rgba(25,38,57,0.92); --brand-highlight:rgba(255,255,255,0.06);
  --tone-active-text:#86efac; --tone-cool-text:#67e8f9; --tone-heat-text:#fda48c; --tone-warm-text:#fde047;
  --shadow-sm:0 2px 10px -2px rgba(2,6,15,0.5);
  --shadow-md:0 12px 30px -8px rgba(2,6,15,0.58);
  --shadow-lg:0 22px 54px -14px rgba(2,6,15,0.65);
}
.atlas .home-ambient { display:none; }
.atlas .home-topbar { min-height:72px; padding:12px 24px; gap:22px; }
.atlas .home-brand__mark { width:38px; height:38px; }
.atlas .home-brand strong { font-size:18px; letter-spacing:.02em; }
.atlas .home-brand small {color:var(--muted)}
.atlas .home-topbar .ui-btn,.atlas .home-template-select,.atlas .home-layout-menu>button {
  font-size:13px; font-weight:600; min-height:36px; border-radius:11px; box-shadow:none;
  color:var(--text);background:transparent;border-color:transparent;
}
.atlas .home-topbar .home-template-select {background:var(--sheet);border:1px solid var(--hair)}
.atlas .home-topbar .home-floorplan-btn {
  background:var(--sheet);border:1px solid var(--hair);color:var(--text);
}
.atlas .home-topbar .ui-btn:hover {background:var(--tint);color:var(--accent);border-color:color-mix(in srgb, var(--accent) 26%, transparent)}
.atlas .home-topbar .home-edit-button,.atlas .home-topbar .home-edit-button:hover {color:#fff;background:#2563eb;border-color:#2563eb;padding-inline:16px}
.atlas .home-avatar {color:var(--accent);background:var(--tint);border:1px solid color-mix(in srgb, var(--accent) 30%, var(--hair));box-shadow:none}
.atlas #house-hub { display:none }
.atlas .home-stage { padding:0 22px 16px; }
.atlas .home-scene3d { border-radius:22px;box-shadow:var(--panel-shadow);border-color:var(--hair) }
.atlas .home-scene3d[data-phase=day] {background:radial-gradient(ellipse at 50% 26%,#fff 0%,#e9f2fb 64%,#deeaf6)}
.atlas .home-scene3d[data-phase=night] {background:radial-gradient(ellipse at 50% 36%,#354d70,#1c2e47 78%)}
.atlas .home-scene3d[data-weather="cloudy"] {
  --weather-sky: #c7d6e5;
  --weather-night: #202f47;
}
.atlas .home-scene3d[data-weather="rain"] {
  --weather-sky: #a6bed6;
  --weather-night: #132238;
}
.atlas .home-scene3d[data-weather="snow"] {
  --weather-sky: #dde9f6;
  --weather-night: #1e3655;
}
.atlas .home-scene3d[data-weather]:not([data-weather="clear"]) {
  --weather-backdrop: radial-gradient(ellipse at 50% 28%, color-mix(in srgb, var(--weather-sky) 24%, white), var(--weather-sky));
  background: var(--weather-backdrop);
}
.atlas .home-scene3d[data-phase="night"][data-weather]:not([data-weather="clear"]) {
  --weather-backdrop: radial-gradient(ellipse at 50% 36%, color-mix(in srgb, var(--weather-night) 78%, #83abda), var(--weather-night) 80%);
}
.atlas .home-scene3d:not(.is-editing)::before {
  content:''; position:absolute;inset:0;pointer-events:none;
  background-image:radial-gradient(circle, #86a4c269 .75px, transparent .9px);background-size:19px 19px;
  mask-image:radial-gradient(ellipse,transparent 30%,black 95%);
}
.atlas .room-tabs,.atlas .scene-life,.atlas .bedroom-angles {
  border:1px solid color-mix(in srgb,var(--hair) 88%,transparent);
  background:color-mix(in srgb,var(--sheet) 94%,transparent);box-shadow:0 3px 12px #1831540f;
  border-radius:16px;gap:3px;padding:4px;color:var(--text)
}
.atlas .room-tabs button,.atlas .scene-life button,.atlas .bedroom-angles button {
  color:var(--muted);font-weight:600;font-size:13px;height:36px;border-radius:12px;
}
.atlas .room-tabs button[aria-pressed=true],.atlas .bedroom-angles button[aria-pressed=true] {color:#ffffff}
.atlas .room-tabs .room-tabs__indicator,.atlas .bedroom-angles button[aria-pressed=true] {background:#2563eb;box-shadow:none;border-radius:12px}
.atlas .scene-life button[aria-pressed=true] {background:var(--tint);color:var(--accent)}
.atlas .scene-life button:hover,.atlas .room-tabs button[aria-pressed=false]:hover {background:var(--wash);color:var(--accent)}
.atlas .scene-life .hub-jump { display:none }
.atlas .scene-life {top:auto;right:16px;bottom:16px}
.atlas .home-scene3d__hint {background:color-mix(in srgb,var(--sheet) 84%,transparent);border:1px solid color-mix(in srgb,var(--hair) 76%,transparent);color:var(--muted);font-size:12px;bottom:16px;backdrop-filter:blur(10px)}
.atlas .bedroom-angles {bottom:16px}
.atlas .drawing-strip {border:1px solid var(--hair);background:var(--sheet);padding:10px 14px;gap:16px;border-radius:20px;box-shadow:var(--panel-shadow);margin:0 22px 16px;min-width:0;align-items:center}
.atlas .drawing-strip nav {scrollbar-width:thin;scrollbar-color:var(--hair) transparent;gap:5px}
.atlas .drawing-strip .atlas-history {display:flex;align-items:center;gap:7px;font-size:14px;font-weight:650;white-space:nowrap;padding:0 15px 0 5px;border-right:1px solid var(--hair);height:38px}
.atlas .atlas-history i {font-size:18px;color:var(--muted)}
.atlas .drawing-strip nav button {background:none;flex:1 0 auto;border:1px solid transparent;min-width:0;gap:12px;padding:8px 14px;border-radius:13px;color:var(--text)}
.atlas .drawing-strip nav button:hover {background:var(--wash)}
.atlas .drawing-strip nav button[aria-pressed=true] {background:var(--tint);border-color:transparent;color:var(--accent)}
.atlas .drawing-strip nav strong {font-size:14px;font-weight:610}
.atlas .drawing-strip nav small {font-size:11px;color:var(--muted)}
.atlas .drawing-strip svg {color:var(--muted);height:40px}
.atlas .drawing-strip [aria-pressed=true] svg {color:var(--accent)}
.atlas.with-hub .drawing-strip>.ui-btn--primary {display:none}
.atlas.with-hub #house-hub {display:block;min-width:0;min-height:0;position:relative;z-index:10}
@media(min-width:961px){
  .atlas.with-hub .home-stage {grid-template-columns:minmax(0,1fr) var(--rail);gap:16px;align-items:stretch;grid-template-rows:max(525px,calc(100dvh - 202px))}
  .atlas.with-hub .home-scene-stack {grid-column:1; grid-row:1}
  .atlas.with-hub #house-hub {grid-column:2;grid-row:1}
  .atlas.with-hub .home-scene3d {aspect-ratio:auto;height:100%;min-height:0}
  .atlas.with-hub .room-tabs.has-light-controls {top:16px;left:calc((100% - var(--rail) - 16px)/2);max-width:calc(100% - var(--rail) - 90px)}
  .atlas.with-hub .home-stage__control {right:calc(var(--rail) + 54px)}
  .atlas.with-hub .home-notice { left:calc((100% - var(--rail) - 16px)/2);bottom:86px }
  .atlas:not(.with-hub) .room-tabs {max-width:calc(100% - 86px)}
  .atlas.with-hub .home-scene3d:has(.bedroom-angles) .scene-life {left:16px;right:auto;max-width:calc(100% - 340px)}
  .atlas.with-hub .bedroom-angles {left:auto;right:16px;transform:none}
}
@media(min-width:961px) and (max-width:1360px) {
  .atlas.with-hub .home-scene3d:has(.bedroom-angles) .scene-life {bottom:66px;left:16px;right:auto;max-width:calc(100% - 32px)}
}
@media(min-width:961px) and (max-width:1170px) {
  .atlas .home-scene3d__hint {display:none}
  .atlas .drawing-strip .atlas-history {display:none}
  .atlas .drawing-strip nav button {padding:7px 9px}
}
.atlas .ha-preview {
  position:absolute;inset:0;display:flex;flex-direction:column;min-height:0;
  border:1px solid var(--hair);border-radius:22px;overflow:hidden;background:var(--sheet);
  color:var(--text);box-shadow:var(--panel-shadow);font-size:14px;font-variant-numeric:tabular-nums;
}
:where(.hub-tabs,.ha-list,.ha-top) button {font:inherit;color:inherit;cursor:pointer;border:none;background:none;padding:0}
.ha-preview button:disabled {cursor:default;opacity:.55}
.atlas button:focus-visible,.atlas input:focus-visible {outline:2px solid var(--accent);outline-offset:-2px}
.vista {position:relative;isolation:isolate;padding:16px 21px;display:grid;gap:2px;flex:none;color:#143d68;
 --sky:#a4d3ff;--haze:#ecf7ff;--far:#a9d2f3;--building:#6698d3;--lit:#e4f4ff}
.vista[data-scene=night] {--sky:#1f3861;--haze:#5274ae;--far:#3d6092;--building:#243e68;--lit:#ffdf97;color:#fff}
.vista:is([data-scene=dawn],[data-scene=dusk]) {--sky:#ffdabe;--haze:#ffeae0;--far:#f3bba7;--building:#ab7791;--lit:#fff4c5;color:#50334d}
.vista svg {position:absolute;inset:0;width:100%;height:100%;z-index:-1}
.vista time {font-size:34px;line-height:1.15;letter-spacing:-.035em;font-weight:600}
.vista span {font-size:13px;font-weight:550}
.hub-tabs {display:flex;flex:none;margin:14px 16px 5px;padding:4px;gap:4px;background:var(--wash);border-radius:13px}
.hub-tabs button {min-height:34px;flex:1;display:flex;align-items:center;justify-content:center;gap:7px;font-weight:600;font-size:13px;border-radius:10px;color:var(--muted)}
.hub-tabs i {font-size:17px}
.hub-tabs button[aria-pressed=true] {background:var(--sheet);color:var(--accent);box-shadow:0 1px 4px #15294d14}
.hub-scroll {flex:1;min-height:0;overflow:auto;scrollbar-width:thin;scrollbar-color:var(--hair) transparent;overscroll-behavior:contain}
.ha-list {padding:2px 12px 10px}
.ha-list h3 {display:flex;align-items:center;gap:12px;color:var(--muted);font-size:12px;letter-spacing:.05em;font-weight:550;margin:0 9px;height:31px}
.ha-list h3:after {content:'';height:1px;flex:1;background:var(--hair)}
.ha-list .ha-row {display:flex;align-items:center;gap:10px;width:100%;padding:6px 8px;min-height:clamp(40px,5vh,56px);border-radius:12px;text-align:left;font-size:14px;font-weight:550}
.ha-row svg {flex:none;box-sizing:content-box;color:var(--muted);padding:6px;border-radius:10px;background:var(--wash)}
.ha-row small {color:var(--muted);font-weight:450;text-align:right;margin-left:auto;font-size:12px;max-width:44%}
.ha-row i {color:var(--muted);font-size:12px;opacity:.78}
.ha-row.running svg {color:var(--accent);background:var(--tint)}
.ha-row.running small {color:var(--good);font-weight:600}
.ha-row.missing small {color:var(--warn)}
.ha-row:hover,.ha-row:focus-visible {background:var(--wash)}
.ha-top {border-top:1px solid var(--hair);padding:11px 19px 14px;flex:none}
.ha-top p {font-size:12px;color:var(--muted);margin:0 0 8px}
.hub-link,.hub-auth {display:flex;align-items:center;justify-content:space-between;gap:5px}
.hub-link span,.hub-auth span {font-size:12px;color:var(--muted)}
.hub-link button {display:flex;gap:9px;align-items:center;font-weight:620;font-size:13px;min-height:32px}
.hub-link i {width:34px;padding:3px;background:#8797ac;border-radius:12px}
.hub-link i:before {content:'';display:block;width:14px;height:14px;background:white;border-radius:50%}
.hub-link [aria-checked=true] i {background:#2773e9}
.hub-link [aria-checked=true] i:before {transform:translateX(14px)}
.hub-auth {margin-top:6px}
.hub-auth .ha-action {background:var(--tint);color:var(--accent);padding:8px 12px;border-radius:10px;font-size:13px;font-weight:600}
.hub-auth .ha-action:hover {background:#316ddd;color:white}
@media(prefers-reduced-motion:no-preference){.hub-link i:before{transition:transform .2s ease}.ha-preview button{transition:background-color .16s,color .16s}}
.atlas .ha-preview .light-panel,.atlas .ha-preview .quick-control.ha-remote {
 position:static;inset:auto;transform:none;width:100%;max-width:none;max-height:none;overflow:visible;
 border:0;box-shadow:none;border-radius:0;padding:14px 16px;background:none;backdrop-filter:none;
}
.atlas .ha-preview .light-row {min-height:44px;border-bottom:1px solid var(--hair)}
.atlas .ha-preview .light-row:last-child {border:none}
.atlas .ha-preview .choices {background:var(--wash)}
.atlas .ha-preview .choices button[aria-pressed=true] {background:var(--sheet);box-shadow:0 1px 4px #17335c21}
.atlas .ha-preview .ha-row i {margin-left:auto}
.atlas .ha-preview .ha-row small+i {margin-left:0}
@media(max-width:960px){
 .atlas.with-hub .home-stage {display:flex;flex-direction:column;align-items:stretch;gap:10px;padding:0 12px 12px}
 .atlas.with-hub #house-hub {order:3}
 .atlas.with-hub .ha-preview {position:relative;inset:auto;height:clamp(440px,76dvh,720px)}
 .atlas .hub-scroll {overscroll-behavior:auto}
 .atlas.with-hub .room-tabs.has-light-controls {position:relative;top:auto;left:auto;transform:none;max-width:100%;width:max-content;margin:0 auto}
 .home-experience.atlas.with-hub:has(.drawing-strip) .home-scene-stack .home-scene3d {height:clamp(350px,52dvh,610px);min-height:0;aspect-ratio:auto}
 .atlas.with-hub .scene-life {top:10px;bottom:auto;right:10px}
 .atlas.with-hub .scene-life .hub-jump {display:inline-flex}
 .atlas .drawing-strip {margin:0 12px 12px;padding:6px;gap:5px}
 .atlas .drawing-strip .atlas-history {display:none}
 .atlas .home-topbar {padding:10px 14px;gap:10px}
 .atlas .room-tabs button {min-width:38px}
 .atlas .room-tabs button.is-empty small {display:none}
}
.atlas.with-hub .room-tabs button {min-width:62px}
@media(min-width:961px) and (max-height:970px) {
 .vista {padding-block:10px}
 .hub-tabs {margin-block:9px 3px}
 .ha-list .ha-row {min-height:clamp(36px,calc((100dvh - 497px)/9),48px);padding-block:1px}
 .ha-row svg {padding:4px}
 .ha-list h3 {height:24px}
 .ha-top {padding-block:6px}
 .hub-auth {margin-top:2px}
 .atlas .ha-preview .light-row {min-height:clamp(34px,calc((100dvh - 585px)/8),44px)}
}
/* Winter atmosphere for the Atlas shell — keeps brand blue & glass grammar intact */
html[data-home-theme="christmas"] .atlas .home-scene3d[data-phase=day] {
  background:
    radial-gradient(circle at 16% 12%, rgba(255, 234, 184, 0.24), transparent 34%),
    var(--weather-backdrop, radial-gradient(ellipse at 50% 24%, #ffffff 0%, #ebf4fc 64%, #dfeaf6 100%));
}
html[data-home-theme="christmas"] .atlas .home-scene3d[data-phase=night] {
  background:
    radial-gradient(circle at 20% 14%, rgba(255, 212, 130, 0.12), transparent 34%),
    radial-gradient(circle at 82% 16%, rgba(162, 204, 255, 0.14), transparent 30%),
    var(--weather-backdrop, radial-gradient(ellipse at 50% 34%, #223c63 0%, #142642 68%, #0e1b31 100%));
}
html[data-home-theme="christmas"] .atlas .home-topbar .home-theme-toggle.is-christmas {
  border:1px solid color-mix(in srgb, var(--accent) 26%, transparent);
  background:var(--tint);
  color:var(--accent);
}
html[data-home-theme="christmas"] .atlas .home-topbar .home-theme-toggle.is-christmas > span:first-child {
  color:#d99326;
}
html[data-home-theme="christmas"] .atlas:has(.home-scene3d[data-phase=night]) .home-topbar .home-theme-toggle.is-christmas > span:first-child {
  color:#ffd07a;
}
html[data-home-theme="christmas"] .atlas .scene-life button.is-christmas[aria-pressed=true] {
  background:var(--tint);
  color:var(--accent);
}
html[data-home-theme="christmas"] .atlas .scene-life button.is-christmas[aria-pressed=true] > i {
  color:#d99326;
}
html[data-home-theme="christmas"] .atlas:has(.home-scene3d[data-phase=night]) .scene-life button.is-christmas[aria-pressed=true] > i {
  color:#ffd07a;
}

/* Fullscreen immersive walk mode (mobile web and YunLeFun native App containers) */
@media (max-width: 720px), (max-width: 960px) and (pointer: coarse) {
  .home-experience.atlas.is-walk-active {
    overflow: hidden;
  }
  .home-experience.atlas.is-walk-active .home-topbar,
  .home-experience.atlas.is-walk-active .room-tabs,
  .home-experience.atlas.is-walk-active .drawing-strip,
  .home-experience.atlas.is-walk-active .mobile-dock,
  .home-experience.atlas.is-walk-active #house-hub,
  .home-experience.atlas.is-walk-active .scene-life .hub-jump,
  .home-experience.atlas.is-walk-active .home-scene3d__hint {
    display: none;
  }
  .home-experience.atlas.is-walk-active .home-scene3d,
  .home-experience.atlas.with-hub.is-walk-active .home-scene-stack .home-scene3d {
    position: fixed;
    inset: 0;
    z-index: 30;
    width: 100dvw;
    height: 100dvh;
    max-height: none;
    aspect-ratio: auto;
    border: 0;
    border-radius: 0;
    box-shadow: none;
  }
  .home-experience.atlas.is-walk-active .scene-life,
  .home-experience.atlas.with-hub.is-walk-active .scene-life {
    top: calc(10px + var(--safe-top, env(safe-area-inset-top, 0px)));
    right: max(12px, var(--safe-right, env(safe-area-inset-right, 0px)), var(--app-capsule-right, 0px));
    bottom: auto;
    left: auto;
    max-width: calc(100dvw - max(12px, var(--safe-left, env(safe-area-inset-left, 0px))) - max(12px, var(--safe-right, env(safe-area-inset-right, 0px)), var(--app-capsule-right, 0px)) - 96px);
    flex-wrap: nowrap;
    overflow-x: auto;
    scrollbar-width: none;
  }
  .home-experience.atlas.is-walk-active .home-notice {
    position: fixed;
    top: calc(58px + var(--safe-top, env(safe-area-inset-top, 0px)));
    bottom: auto;
    left: 50%;
    z-index: 35;
    transform: translateX(-50%);
  }
  .home-experience.atlas.is-walk-active:has(.bedroom-angles) .home-notice {
    top: calc(104px + var(--safe-top, env(safe-area-inset-top, 0px)));
  }
}

html[data-yunle-app] .home-experience.atlas.is-walk-active {
  --safe-top: max(var(--app-safe-top, env(safe-area-inset-top, 0px)), var(--app-floating-bottom, 0px));
  overflow: hidden;
}
html[data-yunle-app] .home-experience.atlas.is-walk-active .home-topbar,
html[data-yunle-app] .home-experience.atlas.is-walk-active .room-tabs,
html[data-yunle-app] .home-experience.atlas.is-walk-active .drawing-strip,
html[data-yunle-app] .home-experience.atlas.is-walk-active .mobile-dock,
html[data-yunle-app] .home-experience.atlas.is-walk-active #house-hub,
html[data-yunle-app] .home-experience.atlas.is-walk-active .scene-life .hub-jump,
html[data-yunle-app] .home-experience.atlas.is-walk-active .home-scene3d__hint {
  display: none;
}
html[data-yunle-app] .home-experience.atlas.is-walk-active .home-scene3d,
html[data-yunle-app] .home-experience.atlas.with-hub.is-walk-active .home-scene-stack .home-scene3d {
  position: fixed;
  inset: 0;
  z-index: 30;
  width: 100dvw;
  height: 100dvh;
  max-height: none;
  aspect-ratio: auto;
  border: 0;
  border-radius: 0;
  box-shadow: none;
}
html[data-yunle-app] .home-experience.atlas.is-walk-active .scene-life,
html[data-yunle-app] .home-experience.atlas.with-hub.is-walk-active .scene-life {
  top: calc(10px + var(--safe-top, env(safe-area-inset-top, 0px)));
  right: max(12px, var(--safe-right, env(safe-area-inset-right, 0px)), var(--app-capsule-right, 0px));
  bottom: auto;
  left: auto;
  max-width: calc(100dvw - max(12px, var(--safe-left, env(safe-area-inset-left, 0px))) - max(12px, var(--safe-right, env(safe-area-inset-right, 0px)), var(--app-capsule-right, 0px)) - 96px);
  flex-wrap: nowrap;
  overflow-x: auto;
  scrollbar-width: none;
}
html[data-yunle-app] .home-experience.atlas.is-walk-active .bedroom-angles {
  top: calc(58px + var(--safe-top, env(safe-area-inset-top, 0px)));
  bottom: auto;
  left: 50%;
  right: auto;
  transform: translateX(-50%);
}
html[data-yunle-app] .home-experience.atlas.is-walk-active .home-notice {
  position: fixed;
  top: calc(58px + var(--safe-top, env(safe-area-inset-top, 0px)));
  bottom: auto;
  left: 50%;
  z-index: 35;
  transform: translateX(-50%);
}
html[data-yunle-app] .home-experience.atlas.is-walk-active:has(.bedroom-angles) .home-notice {
  top: calc(104px + var(--safe-top, env(safe-area-inset-top, 0px)));
}
</style>


<style lang="scss" src="~/styles/home-mobile.scss"></style>
