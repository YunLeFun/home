<script setup lang="ts">
import { isLocalPanel, ownerHeaders } from '~/utils/local-account'
import { useHaRemoteHub } from '~/composables/ha-remote-hub'
import type { HaHubSlotKey } from '~/utils/ha-hub'
import type { HomeTool } from '~/utils/home-navigation'
import { deviceNames } from '~/constants/home-controls'
import HaStatus from './HaStatus.vue'
import HaQuick from './HaQuick.vue'
import HaConnectPanel from './HaConnectPanel.vue'
import { computed, onMounted, onUnmounted, shallowRef, watch } from 'vue'
import { type SceneWeather, SCENE_WEATHER_OPTIONS, useRainAmbiance } from '~/composables/scene-weather'
import type { HomeThemeId } from '~/composables/home-theme'
import type { BeddingFormId, BeddingSkinId, DeviceKind, DevicePlacement, FurnitureKind, SurfaceTarget, TelevisionState } from '~/types'
import { BEDDING_FORMS, BEDDING_SKINS } from '~/constants/bedding'
import type { ApartmentWallSide, WallMode, WallVisibility } from '~/utils/scene3d/apartment-walls'
import type { DeviceVisual } from '~/utils/scene3d/devices'
import type { HomeResetScope } from '~/composables/home-editor'
import type { FurniturePose, ResolvedHome } from '~/utils/scene3d/layout'
import type { HomeScene3D, ScreenAnchor } from '~/utils/scene3d/scene'
import type { ResidentInteractable } from '~/utils/scene3d/resident-walk'
import { FURNITURE_CATALOGUE, FURNITURE_KINDS, PHOTO_LABELS } from '~/constants/furniture'
import { HOME_DEVICES } from '~/constants/home'
import { apartmentWallKeys, placedDeviceIsVisible, wallIsVisible } from '~/utils/scene3d/apartment-walls'
import { FURNITURE_SNAP } from '~/utils/scene3d/layout'
import HomeSceneWalls from './HomeSceneWalls.vue'
import RoomLights from './RoomLights.vue'
import { ambientLamp, defaultLighting, intensity, normaliseLighting, type RoomLighting, type Zone } from '~/utils/scene3d/home-lights'

const props = defineProps<{
  /** The home as the user furnished it. */
  home: ResolvedHome
  mobile: boolean
  placements: DevicePlacement[]
  selectedDeviceId: DeviceKind | null
  selectedFurnitureId?: string | null
  activeRoomId: string | null
  overviewMode: boolean
  handDrawn?: boolean
  activeDevices: DeviceKind[]
  visuals: Partial<Record<DeviceKind, DeviceVisual>>
  television: TelevisionState
  robotProgress: number
  robotCleaning: boolean
  /** Placing devices: surfaces light up and devices can be dragged. */
  editMode?: boolean
  /** Width of an overlay covering the right side, in CSS pixels. */
  insetRight?: number
  /** Active home theme (`default` or `christmas`). */
  theme?: HomeThemeId
  weather?: SceneWeather
}>()

const emit = defineEmits<{
  select: [deviceId: DeviceKind]
  interactDevice: [deviceId: DeviceKind]
  walkModeChange: [active: boolean]
  roomSelect: [roomId: string]
  place: [deviceId: DeviceKind, target: SurfaceTarget]
  nudge: [deviceId: DeviceKind, deltaU: number, deltaV: number]
  rotate: [deviceId: DeviceKind]
  remove: [deviceId: DeviceKind]
  selectFurniture: [id: string | null]
  moveFurniture: [id: string, pose: FurniturePose]
  nudgeFurniture: [id: string, dx: number, dz: number]
  rotateFurniture: [id: string]
  removeFurniture: [id: string]
  styleFurniture: [id: string, style: { skin?: BeddingSkinId, form?: BeddingFormId }]
  addFurniture: [kind: FurnitureKind]
  reset: [scope: HomeResetScope]
  televisionPause: []
  toggleTheme: []
  cycleWeather: []
  hubTabChange: [tab: 'devices' | 'lights']
  hubClose: []
  ready: []
  failed: []
}>()

const { haptic } = useYunleHost()

const lightingMenu = shallowRef(false)
const bedroomViews = [
  ['plan', '俯瞰'],
  ['door', '门口看床'],
  ['window', '看向飘窗'],
] as const
const bedroomView = shallowRef<'plan' | 'door' | 'window'>('plan')
const quiltState = shallowRef({ available: false, folded: false, occupied: false })
const canToggleQuilt = computed(() => quiltState.value.available && !(quiltState.value.occupied && !quiltState.value.folded))
const showBedroomViews = computed(
  () => !props.editMode && !props.overviewMode && props.home.template.id === 'my-home' && props.activeRoomId === 'home-bedroom-a',
)
function lookFrom(mode: typeof bedroomView.value) {
  haptic('light')
  if (bedroomView.value === mode) scene?.resetView()
  else scene?.setBedroomView(mode)
  bedroomView.value = mode
  viewMoved.value = false
}
watch(showBedroomViews, (visible) => {
  if (!visible && bedroomView.value !== 'plan') lookFrom('plan')
})
const roomSettings = shallowRef<RoomLighting>(defaultLighting)
const settingsKey = 'yun-home:my-home:simulated-lighting:v1'
onMounted(() => {
  try {
    const saved = localStorage.getItem(settingsKey)
    if (saved) roomSettings.value = normaliseLighting(JSON.parse(saved))
  } catch {
    /* Storage may be unavailable in a private window. */
  }
})
watch(roomSettings, (settings) => {
  scene?.setRoomLighting(settings)
  try {
    localStorage.setItem(settingsKey, JSON.stringify(settings))
  } catch {
    /* Session only. */
  }
})
function toggleLightZone(zone: Zone) {
  const lit = intensity(zone, roomSettings.value, ambientLamp(phase.value, props.weather ?? 'clear')) > 0
  roomSettings.value = {
    ...roomSettings.value,
    modes: { ...roomSettings.value.modes, [zone]: lit ? 'off' : 'on' },
  }
  haptic('light')
}
function switchHub(tab: string) {
  const next = tab === 'lights' ? 'lights' : 'devices'
  remoteOpen.value = false
  haConfigOpen.value = false
  lightingMenu.value = next === 'lights'
  emit('hubTabChange', next)
}
function openHubTab(tab: 'devices' | 'lights') {
  remoteOpen.value = false
  haConfigOpen.value = false
  lightingMenu.value = tab === 'lights'
}
function closeHub() {
  if (props.mobile) {
    emit('hubClose')
    return
  }
  switchHub('devices')
  document.querySelector<HTMLButtonElement>('#house-hub .hub-tabs button')?.focus({ preventScroll: true })
}
function revealHub() {
  if (props.mobile) emit('hubTabChange', 'devices')
  else if (window.innerWidth <= 960) document.getElementById('house-hub')?.scrollIntoView({ block: 'nearest' })
}
watch([() => props.home.template.id, () => props.editMode], () => {
  lightingMenu.value = false
  haConfigOpen.value = false
})
const weatherMeta = computed(() => SCENE_WEATHER_OPTIONS.find(option => option.id === props.weather) ?? SCENE_WEATHER_OPTIONS[0])
const rain = useRainAmbiance()
const { phase: clockPhase } = useSceneTime()
const lighting = shallowRef<'night' | 'day' | null>(null)
const phase = computed(() => lighting.value ?? (props.handDrawn ? 'day' : clockPhase.value))
const timeToggleLabel = computed(() =>
  props.home.template.id === 'my-home'
    ? phase.value === 'night'
      ? '切换到白天'
      : '切换到夜晚'
    : phase.value === 'night'
      ? '开灯'
      : '关灯',
)
function toggleLighting() {
  haptic('light')
  lighting.value = phase.value === 'night' ? 'day' : 'night'
  scene?.wakeResident()
}

const isSelectedBed = computed(() => selectedFurniture.value?.kind === 'bed'
  && selectedFurniture.value?.variant !== 'bare'
  && !(props.home.template.id === 'my-home' && selectedFurniture.value?.id === 'home-bedroom-b-bed'))
const selectedBedSkin = computed<BeddingSkinId>(() => selectedFurniture.value?.skin ?? 'default')
const selectedBedForm = computed<BeddingFormId>(() => selectedFurniture.value?.form ?? 'neat')
const bedSkinLabel = computed(() => BEDDING_SKINS.find(item => item.id === selectedBedSkin.value)?.label ?? '跟随主题')
const hasMasterBed = computed(() => props.home.furniture.some(item => item.id === 'home-bedroom-a-bed'))
const masterBedForm = computed<BeddingFormId>(() => {
  if (quiltState.value.folded)
    return 'folded'
  const raw = props.home.furniture.find(item => item.id === 'home-bedroom-a-bed')?.form
  return raw === 'draped' ? 'draped' : 'neat'
})

function cycleBedSkin() {
  const bed = selectedFurniture.value
  if (!bed)
    return
  const idx = BEDDING_SKINS.findIndex(item => item.id === selectedBedSkin.value)
  const next = BEDDING_SKINS[(idx + 1) % BEDDING_SKINS.length]!
  emit('styleFurniture', bed.id, { skin: next.id })
}

function setBedForm(bedId: string, form: BeddingFormId, useRuntimeFold = false) {
  haptic('light')
  if (useRuntimeFold && bedId === 'home-bedroom-a-bed' && quiltState.value.available) {
    if (form === 'folded') {
      scene?.setQuiltFoldTarget(true)
      return
    }
    if (quiltState.value.folded)
      scene?.setQuiltFoldTarget(false)
    const persisted = props.home.furniture.find(item => item.id === bedId)?.form
    if ((persisted ?? 'neat') === form)
      return
  }
  emit('styleFurniture', bedId, { form })
}
const washerInfo = shallowRef<HTMLDialogElement | null>(null)
const resident = shallowRef(false)

interface Reading {
  state: string
  brightness?: number
  kelvin?: number
  pos?: number
  target?: number
  unit?: string
  temp?: number
}
interface Snapshot {
  items: Record<string, Reading>
  actions?: Record<string, string[]>
}
const { ownerAccess, isAuthenticated, login: loginYunle, refresh: refreshAccount } = useYunleSession()
const localBridge = isLocalPanel()
const remoteHub = useHaRemoteHub()
const haConfigOpen = shallowRef(false)
const linkOn = shallowRef(false),
  report = shallowRef<Snapshot | null>(null),
  failed = shallowRef(false)
const live = computed(() =>
  (localBridge
    ? ownerAccess.value && linkOn.value
    : isAuthenticated.value && remoteHub.configured.value && remoteHub.enabled.value)
  && !props.editMode,
)
const activeReport = computed<Snapshot | null>(() => (localBridge ? report.value : remoteHub.report.value))
const activeFailed = computed(() => (localBridge ? failed.value : remoteHub.failed.value))
const activeNotice = computed(() => (localBridge ? notice.value : remoteHub.notice.value))
const activeSending = computed(() => (localBridge ? sending.value : remoteHub.sending.value))
const activeRestoring = computed(() => (localBridge ? restoring.value : remoteHub.status.value === 'connecting'))
const names: Record<string, string> = deviceNames
const known = (r?: Reading): r is Reading => !!r && !['unknown', 'unavailable', 'unbound'].includes(r.state)
function textFor(k: string) {
  const all = activeReport.value?.items,
    r = all?.[k]
  if (!all || !r) return activeFailed.value ? '未连接' : '读取中…'
  const translated: Record<string, string> = {
    off: '关闭',
    on: '开启',
    idle: '待机',
    docked: '已回充',
    cleaning: '清扫中',
    returning: '回充中',
    open: '打开',
    closed: '关闭',
    opening: '打开中',
    closing: '关闭中',
    heat: '制热',
    cool: '制冷',
    auto: '自动',
    dry: '除湿',
    fan_only: '送风',
    playing: '播放中',
    paused: '已暂停',
    standby: '待机',
    unavailable: '离线',
    unbound: '未绑定',
    unknown: '状态未知',
  }
  let s = translated[r.state] || r.state
  if (k === 'night-light' && r.state === 'on') {
    if (Number.isFinite(r.brightness)) s += ' · ' + Math.round(((r.brightness ?? 0) * 100) / 255) + '%'
    if (Number.isFinite(r.kelvin)) s += ' · ' + r.kelvin + ' K'
  }
  if (k === 'curtain' && known(all.left) && known(all.right)) {
    if (all.left.state === all.right.state && ['closed', 'open'].includes(all.left.state))
      return all.left.state === 'closed' ? '两侧已合上' : '两侧已打开'
    return [all.left, all.right]
      .map((v, i) => (i ? '右 ' : '左 ') + (v.pos != null ? v.pos + '%' : translated[v.state] || v.state))
      .join(' · ')
  }
  if (k === 'washer' && known(r) && known(all.remaining) && Number(all.remaining.state) > 0 && r.state !== '已关机')
    s += ' · 剩余 ' + all.remaining.state + (all.remaining.unit === 'min' ? ' 分钟' : all.remaining.unit || '')
  if (r.temp != null) s += ' · ' + r.temp + '°C'
  return s
}
function applyHA() {
  if (!scene || !live.value) return
  const data = activeReport.value?.items
  const visual = { ...props.visuals }
  const deskLamp = data?.['night-light']
  visual['night-light'] = {
    active: deskLamp?.state === 'on',
    tone: deskLamp?.state === 'on' ? 'active' : 'idle',
    brightness: deskLamp?.brightness,
    kelvin: deskLamp?.kelvin,
  }
  for (const k of ['air-conditioner', 'fan', 'television', 'robot-vacuum'] as const) {
    const r = data?.[k]
    const active = !!known(r) && !['off', 'idle', 'standby', 'docked', 'paused'].includes(r.state)
    visual[k] = {
      ...visual[k],
      active,
      tone: !active ? 'idle' : k === 'air-conditioner' ? (r.state === 'heat' ? 'heat' : 'cool') : 'active',
      display: active && r.target != null ? String(r.target) : '',
    }
  }
  scene.setVisuals(visual)
  const running = data?.['robot-vacuum']?.state === 'cleaning'
  if (scene.robotCleaning !== running) scene.setRobot(running, 0)
  const fraction = (r?: Reading) =>
    !known(r) ? null : r.state === 'closed' ? 1 : r.pos != null ? 1 - r.pos / 100 : r.state === 'open' ? 0 : null
  const fallback = fraction(data?.curtain) ?? 0
  scene.setCurtainFraction?.(fraction(data?.left) ?? fallback, fraction(data?.right) ?? fallback)
  scene.invalidate()
}

const confirmDialog = shallowRef<HTMLDialogElement | null>(null)
const confirmState = shallowRef<{ title: string, message: string, confirmLabel: string, danger?: boolean } | null>(null)
let confirmResolver: ((ok: boolean) => void) | null = null
function askConfirm(options: { title: string, message: string, confirmLabel: string, danger?: boolean }): Promise<boolean> {
  if (confirmResolver) {
    confirmResolver(false)
    confirmResolver = null
  }
  confirmState.value = options
  return new Promise((resolve) => {
    confirmResolver = resolve
    const dialog = confirmDialog.value
    if (!dialog) {
      confirmResolver = null
      resolve(false)
      return
    }
    if (!dialog.open) dialog.showModal()
  })
}
function finishConfirm(ok: boolean) {
  if (ok) haptic('medium')
  const resolve = confirmResolver
  confirmResolver = null
  if (confirmDialog.value?.open) confirmDialog.value.close()
  resolve?.(ok)
}
onUnmounted(() => {
  if (confirmResolver) {
    confirmResolver(false)
    confirmResolver = null
  }
})

const controlSession = shallowRef(''),
  selectedHA = shallowRef('washer'),
  notice = shallowRef(''),
  sending = shallowRef(false)
const remoteOpen = shallowRef(false)
function openHaConfig() {
  lightingMenu.value = false
  remoteOpen.value = false
  revealHub()
  haConfigOpen.value = true
}
function triggerHaLogin() {
  void loginYunle().catch(() => {
    remoteHub.notice.value = '暂时无法发起登录，请稍后重试'
  })
}
function chooseRemote(k: string) {
  const canControl = localBridge ? ownerAccess.value : live.value
  if (!canControl) {
    if (k === 'curtain') cycleCurtain()
    else if (k === 'washer') washerInfo.value?.showModal()
    else if (k === 'main' || k === 'second') emit('roomSelect', k === 'main' ? 'home-bedroom-a' : 'home-bedroom-b')
    else if (k in HOME_DEVICES) emit('select', k as DeviceKind)
    return
  }
  if (activeSending.value) return
  lightingMenu.value = false
  haConfigOpen.value = false
  revealHub()
  selectedHA.value = k
  if (localBridge) notice.value = ''
  else remoteHub.notice.value = ''
  remoteOpen.value = true
}
const activeControls = computed<Record<string, string[]> | undefined>(() =>
  localBridge
    ? (controlSession.value ? report.value?.actions : undefined)
    : (remoteHub.status.value === 'connected' ? remoteHub.report.value?.actions as Record<string, string[]> | undefined : undefined),
)
const actions = computed(() => activeControls.value?.[selectedHA.value] || [])
const rememberKey = 'yunhome.ha.browser.v1'
const remembered = shallowRef(''),
  restoring = shallowRef(false)
function remember(value: string) {
  remembered.value = value
  try {
    if (value) localStorage.setItem(rememberKey, value)
    else localStorage.removeItem(rememberKey)
  } catch {
    notice.value = '浏览器无法保存授权，本次会话可用'
  }
}
onMounted(() => {
  try {
    if (!localBridge || !ownerAccess.value) return
    remembered.value = localStorage.getItem(rememberKey) || ''
    if (remembered.value && localStorage.getItem(rememberKey + '.paused') !== 'yes' && !location.search.includes('filming'))
      linkOn.value = true
  } catch {
    /* Storage can be unavailable in private browsing. */
  }
})
function toggleHA() {
  if (!localBridge) {
    remoteHub.toggleEnabled()
    return
  }
  if (!ownerAccess.value) return
  linkOn.value = !linkOn.value
  try {
    localStorage.setItem(rememberKey + '.paused', linkOn.value ? 'no' : 'yes')
  } catch {
    /* Storage can be unavailable in private browsing. */
  }
}
let rerun = () => {}
async function api(op: string, data = {}) {
  const res = await fetch('/__home/control/' + op, {
    method: 'POST',
    headers: { ...ownerHeaders(), 'Content-Type': 'application/json', 'X-Home-Preview': 'control' },
    body: JSON.stringify({ session: controlSession.value, ...data }),
    signal: AbortSignal.timeout(op === 'send' ? 25000 : 12500),
    keepalive: op === 'release',
  })
  if (res.status === 403) void refreshAccount()
  if (!res.ok) {
    const payload = await res.json().catch(() => null)
    throw Object.assign(Error(String(res.status)), { payload })
  }
  return res.json()
}
function releaseHA() {
  if (controlSession.value) api('release').catch(() => {})
  controlSession.value = ''
  report.value = null
  notice.value = ''
}
onUnmounted(releaseHA)
async function authorizeHA() {
  if (!localBridge || restoring.value) return
  if (remembered.value) {
    const confirmed = await askConfirm({
      title: '解除自动授权',
      message: '解除此浏览器的自动授权？下次控制需要重新授权。',
      confirmLabel: '解除授权',
      danger: true,
    })
    if (!confirmed) return
    restoring.value = true
    try {
      const result = await api('forget', { binding: remembered.value })
      remember('')
      releaseHA()
      notice.value = result.revoked ? '已解除授权' : '已清除本机授权，请在 HA 个人资料中核对令牌撤销情况'
      rerun()
    } catch {
      notice.value = '解除授权失败，请重试'
    } finally {
      restoring.value = false
    }
    return
  }
  if (controlSession.value) {
    releaseHA()
    rerun()
    return
  }
  const popup = window.open('about:blank', '_blank', 'popup,width=550,height=730')
  if (!popup) {
    notice.value = '请允许本机预览打开授权窗口'
    return
  }
  popup.opener = null
  try {
    const result = await api('authorize', { remember: true })
    if (!live.value || popup.closed) {
      popup.close()
      return
    }
    controlSession.value = result.session
    popup.location.href = result.url
    notice.value = '请在 Home Assistant 窗口完成授权'
    rerun()
  } catch {
    popup.close()
    notice.value = '无法打开授权，请检查本机服务'
  }
}
async function sendHA(label: string) {
  const key = selectedHA.value
  if (!live.value || !actions.value.includes(label) || activeSending.value) return
  const isSoakDry = key === 'washer' && label === '浸泡 + 烘干'
  const confirmed = await askConfirm({
    title: isSoakDry ? '一键开启浸泡 + 烘干' : `确认操作${names[key] ?? '设备'}`,
    message: isSoakDry
      ? '将操作真实设备「阳台洗烘机」：一键开启浸泡 + 烘干（智能洗 · 浸泡 20 分钟 · 智能烘干/储藏；若已关机将先自动开机并开始洗涤）。确认执行？'
      : '将操作真实设备「' + names[key] + '」：' + label + '。确认执行？',
    confirmLabel: isSoakDry ? '立即启动' : '确认执行',
  })
  if (!confirmed) return
  if (localBridge) {
    sending.value = true
    notice.value = isSoakDry ? '正在依次设置浸泡 + 烘干并启动…' : '发送中…'
    try {
      await api('send', { key, label })
      notice.value = 'HA 已接收，请查看设备上报状态'
    } catch (e) {
      const payload = e && typeof e === 'object' && 'payload' in e ? (e as { payload?: { completedSteps?: number } }).payload : undefined
      if (e instanceof Error && e.message === '409') notice.value = '状态已变化，本次未执行'
      else if (payload && typeof payload.completedSteps === 'number' && payload.completedSteps > 0)
        notice.value = '部分设置未确认完成，已停止后续启动，请先核对洗衣机状态'
      else notice.value = '未确认执行结果，请先核对设备状态'
    } finally {
      sending.value = false
      rerun()
    }
    return
  }
  remoteHub.notice.value = isSoakDry ? '正在依次设置浸泡 + 烘干并启动…' : '发送中…'
  try {
    await remoteHub.sendCommand(key as HaHubSlotKey, label)
    remoteHub.notice.value = 'HA 已接收，请查看设备上报状态'
  } catch (e) {
    const payload = e && typeof e === 'object' && 'payload' in e ? (e as { payload?: { completedSteps?: number } }).payload : undefined
    if (e instanceof Error && e.message === '409') remoteHub.notice.value = '状态已变化，本次未执行'
    else if (e instanceof Error && e.message === '429') remoteHub.notice.value = '操作过于频繁，请稍后再试'
    else if (payload && typeof payload.completedSteps === 'number' && payload.completedSteps > 0)
      remoteHub.notice.value = '部分设置未确认完成，已停止后续启动，请先核对洗衣机状态'
    else remoteHub.notice.value = '未确认执行结果，请先核对设备状态'
  }
}
watch(live, (on, _, cleanup) => {
  if (!localBridge) {
    if (!on) {
      remoteOpen.value = false
      scene?.setVisuals(props.visuals)
      scene?.setRobot(props.robotCleaning, props.robotProgress)
      scene?.setCurtainFraction?.(scene.curtainFraction ?? 0)
      scene?.invalidate()
    }
    else {
      applyHA()
    }
    return
  }
  report.value = null
  failed.value = false
  if (!on) {
    remoteOpen.value = false
    releaseHA()
    scene?.setVisuals(props.visuals)
    scene?.setRobot(props.robotCleaning, props.robotProgress)
    scene?.setCurtainFraction?.(scene.curtainFraction ?? 0)
    scene?.invalidate()
    return
  }
  let done = false,
    timer: ReturnType<typeof setTimeout> | undefined,
    generation = 0
  cleanup(() => {
    done = true
    clearTimeout(timer)
  })
  async function sync() {
    clearTimeout(timer)
    const version = ++generation
    const sid = controlSession.value
    try {
      if (!sid && remembered.value) {
        const binding = remembered.value
        restoring.value = true
        try {
          const result = await api('resume', { binding })
          if (done || version !== generation || binding !== remembered.value) {
            api('release', { session: result.session }).catch(() => {})
            return
          }
          controlSession.value = result.session
        } finally {
          restoring.value = false
        }
        return sync()
      }
      if (sid) {
        const payload = await api('read')
        if (done || version !== generation || controlSession.value !== sid) return
        if (payload.waiting) {
          timer = setTimeout(sync, 1500)
          return
        }
        if (!activeControls.value) notice.value = payload.binding ? '已自动授权 · 操作前会再次确认' : '仅本次授权 · 未能记住此浏览器'
        if (payload.binding && payload.binding !== remembered.value) remember(payload.binding)
        report.value = payload
        failed.value = false
      } else {
        const response = await fetch('/__home/ha', {
          headers: { ...ownerHeaders(), 'X-Home-Preview': 'state' },
          signal: AbortSignal.timeout(4000),
          cache: 'no-store',
        })
        if (response.status === 403) void refreshAccount()
        if (!response.ok) throw Error()
        const payload = await response.json()
        if (done || version !== generation) return
        report.value = payload
        failed.value = false
      }
    } catch (e) {
      if (done || version !== generation) return
      if (e instanceof Error && e.message === '401') {
        releaseHA()
        if (!sid) remember('')
        notice.value = remembered.value ? '正在恢复授权' : '授权已失效，请重新授权'
        timer = setTimeout(sync, 300)
        return
      }
      if (!sid && remembered.value) notice.value = '自动连接失败，将重试。请检查 HA 和钥匙串。'
      report.value = null
      failed.value = true
    }
    applyHA()
    timer = setTimeout(sync, 5000)
  }
  rerun = sync
  sync()
})
watch(
  () => [live.value, remoteHub.report.value] as const,
  ([on]) => {
    if (!localBridge && on)
      applyHA()
  },
)
const curtain = shallowRef(0)
function cycleCurtain() {
  if (!scene?.setCurtainFraction) return
  haptic('light')
  curtain.value = (curtain.value + 1) % 3
  scene.curtainFraction = [0, 0.66, 1][curtain.value] ?? 0
  scene.setCurtainFraction(scene.curtainFraction)
  scene.invalidate()
}
const loadingGuest = shallowRef(false)
const failedGuest = shallowRef(false)
const walkMode = shallowRef(false)
watch(walkMode, active => emit('walkModeChange', active))
const nearbyInteractable = shallowRef<ResidentInteractable | null>(null)
const joyPad = shallowRef<HTMLElement | null>(null)
const joyKnob = shallowRef({ x: 0, y: 0 })
let joyPointerId: number | null = null
const pressedKeys = new Set<string>()
const WALK_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight'])

function clearWalkInput() {
  pressedKeys.clear()
  joyPointerId = null
  joyKnob.value = { x: 0, y: 0 }
  scene?.setWalkInput(0, 0, false)
}

function exitWalkMode() {
  if (!walkMode.value)
    return
  walkMode.value = false
  nearbyInteractable.value = null
  clearWalkInput()
  scene?.setWalkMode(false)
}

function toggleWalkMode() {
  if (!scene || !resident.value || props.editMode)
    return
  haptic('light')
  walkMode.value = !walkMode.value
  if (!walkMode.value) {
    nearbyInteractable.value = null
    clearWalkInput()
  }
  else if (document.activeElement instanceof HTMLElement) {
    // Prevent Space from re-activating the focused toggle button instead of jumping.
    document.activeElement.blur()
  }
  scene.setWalkMode(walkMode.value)
}

function triggerJump() {
  if (!scene || !resident.value || props.editMode)
    return
  haptic('light')
  if (!walkMode.value) {
    walkMode.value = true
    scene.setWalkMode(true)
  }
  scene.jumpResident()
}

function triggerInteract() {
  if (!scene || !resident.value || props.editMode)
    return
  const result = scene.interactResident()
  if (!result)
    return
  haptic('light')
  if (result.kind === 'curtain') {
    if (!live.value)
      cycleCurtain()
  }
  else if (result.kind === 'washer') {
    if (live.value)
      chooseRemote('washer')
    else
      washerInfo.value?.showModal()
  }
  else if (result.kind === 'device' && result.deviceId) {
    if (live.value && names[result.deviceId])
      chooseRemote(result.deviceId)
    else
      emit('interactDevice', result.deviceId)
  }
}

function triggerTidyBed() {
  if (!canToggleQuilt.value)
    return
  if (scene?.tidyMasterBed())
    haptic('light')
}

function syncWalkKeys() {
  let x = 0
  let y = 0
  if (pressedKeys.has('KeyA') || (walkMode.value && pressedKeys.has('ArrowLeft'))) x -= 1
  if (pressedKeys.has('KeyD') || (walkMode.value && pressedKeys.has('ArrowRight'))) x += 1
  if (pressedKeys.has('KeyS') || (walkMode.value && pressedKeys.has('ArrowDown'))) y -= 1
  if (pressedKeys.has('KeyW') || (walkMode.value && pressedKeys.has('ArrowUp'))) y += 1
  const sprint = pressedKeys.has('ShiftLeft') || pressedKeys.has('ShiftRight')
  if ((x !== 0 || y !== 0) && !walkMode.value) {
    walkMode.value = true
    scene?.setWalkMode(true)
  }
  scene?.setWalkInput(x, y, sprint)
}

function isEditableTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement))
    return false
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable
}

function handleWalkKeydown(event: KeyboardEvent) {
  if (!ready.value || !resident.value || props.editMode || event.metaKey || event.ctrlKey || event.altKey)
    return
  if (isEditableTarget(event.target) || document.querySelector('dialog[open]'))
    return
  if (event.code === 'Escape' && walkMode.value) {
    exitWalkMode()
    return
  }
  if (walkMode.value && event.code === 'Space') {
    event.preventDefault()
    if (!event.repeat)
      triggerJump()
    return
  }
  if (walkMode.value && event.code === 'KeyE') {
    event.preventDefault()
    if (!event.repeat)
      triggerInteract()
    return
  }
  if (walkMode.value && event.code === 'KeyF' && nearbyInteractable.value?.id === 'home-bedroom-a-bed' && canToggleQuilt.value) {
    event.preventDefault()
    if (!event.repeat)
      triggerTidyBed()
    return
  }
  if (!WALK_KEYS.has(event.code))
    return
  const isArrow = event.code.startsWith('Arrow')
  if (isArrow && !walkMode.value)
    return
  if (event.code.startsWith('Shift') && !walkMode.value && pressedKeys.size === 0)
    return
  pressedKeys.add(event.code)
  event.preventDefault()
  syncWalkKeys()
}

function handleWalkKeyup(event: KeyboardEvent) {
  if (!pressedKeys.delete(event.code))
    return
  syncWalkKeys()
}

function updateJoystick(event: PointerEvent) {
  const pad = joyPad.value
  if (!pad)
    return
  const rect = pad.getBoundingClientRect()
  const maxTravel = Math.max(20, (rect.width - 40) / 2)
  const dx = event.clientX - (rect.left + rect.width / 2)
  const dy = event.clientY - (rect.top + rect.height / 2)
  const dist = Math.hypot(dx, dy)
  const clamped = Math.min(dist, maxTravel)
  const nx = dist > 0 ? (dx / dist) * (clamped / maxTravel) : 0
  const ny = dist > 0 ? (dy / dist) * (clamped / maxTravel) : 0
  joyKnob.value = { x: nx * maxTravel, y: ny * maxTravel }
  scene?.setWalkInput(nx, -ny, Math.hypot(nx, ny) > 0.85)
}

function handleJoyDown(event: PointerEvent) {
  event.stopPropagation()
  if (joyPointerId !== null)
    return
  joyPointerId = event.pointerId
  joyPad.value?.setPointerCapture(event.pointerId)
  updateJoystick(event)
}

function handleJoyMove(event: PointerEvent) {
  if (joyPointerId !== event.pointerId)
    return
  event.stopPropagation()
  updateJoystick(event)
}

function handleJoyUp(event: PointerEvent) {
  if (joyPointerId !== event.pointerId)
    return
  event.stopPropagation()
  joyPointerId = null
  joyKnob.value = { x: 0, y: 0 }
  scene?.setWalkInput(0, 0, false)
}

async function toggleGuest() {
  if (!scene || loadingGuest.value) return
  failedGuest.value = false
  loadingGuest.value = true
  try {
    const next = !resident.value
    await scene.setResident(next)
    resident.value = next
    if (!next)
      exitWalkMode()
    try {
      localStorage.setItem('home:resident', String(resident.value))
    } catch {
      /* Storage may be blocked. */
    }
  } catch {
    failedGuest.value = true
  } finally {
    loadingGuest.value = false
  }
}
const shell = shallowRef<HTMLElement | null>(null)
const overlayInset = useTemplateRef<HTMLElement>('overlayInset')
const canvas = shallowRef<HTMLCanvasElement | null>(null)
const ready = shallowRef(false)
const hovered = shallowRef<DeviceKind | null>(null)
const draggingId = shallowRef<DeviceKind | null>(null)
const draggingFurniture = shallowRef<string | null>(null)
const overDoor = shallowRef(false)
const hoveredFurniture = shallowRef<string | null>(null)
/** The open menu of the edit bar, and the reset waiting for a second click. */
const barMenu = shallowRef<'catalogue' | 'reset' | null>(null)
const furnitureBar = useTemplateRef<HTMLElement>('furnitureBar')
onClickOutside(furnitureBar, () => {
  barMenu.value = null
})

function closeFurnitureMenu() {
  furnitureBar.value?.querySelector<HTMLButtonElement>('button[aria-expanded="true"]')?.focus()
  barMenu.value = null
}

const pendingReset = shallowRef<HomeResetScope | null>(null)
const RESET_LABELS: Record<HomeResetScope, string> = { furniture: '重置家具', devices: '重置设备', all: '全部重置' }
const RESET_HINTS: Record<HomeResetScope, string> = {
  furniture: '家具回到户型默认位置',
  devices: '设备回到户型默认位置',
  all: '家具和设备都回到默认',
}
const dropValid = shallowRef(true)
const hotspots = new Map<DeviceKind, HTMLElement>()
let scene: HomeScene3D | null = null
let resizeObserver: ResizeObserver | undefined
let motionQuery: MediaQueryList | undefined
let visibilityObserver: IntersectionObserver | undefined
const onScreen = shallowRef(true)
const documentVisibility = useDocumentVisibility()
const wallMode = shallowRef<WallMode>('auto')
const manualWalls = shallowRef<WallVisibility>({})
const wallVisibility = shallowRef<WallVisibility>({})

const placed = computed(() => props.placements.filter((placement) => placement.surfaceId).map((placement) => placement.deviceId))
const selectedPlacement = computed(() =>
  props.placements.find((placement) => placement.deviceId === props.selectedDeviceId && placement.surfaceId),
)
const template = computed(() => props.home.template)
const wallKeys = computed(() => apartmentWallKeys(template.value, props.activeRoomId))
const wallRoomName = computed(() => template.value.rooms.find((room) => room.id === props.activeRoomId)?.name ?? '')
const visibleWalls = computed(() => {
  const keys = wallKeys.value
  if (!keys) return null
  const visibility = wallMode.value === 'auto' ? wallVisibility.value : manualWalls.value
  return {
    back: wallIsVisible(keys.back, visibility),
    left: wallIsVisible(keys.left, visibility),
    right: wallIsVisible(keys.right, visibility),
    front: wallIsVisible(keys.front, visibility),
  }
})
const televisionVisible = computed(() => {
  const placement = props.placements.find((item) => item.deviceId === 'television')
  const surface = template.value.surfaces.find((item) => item.id === placement?.surfaceId)
  return placedDeviceIsVisible(surface, props.overviewMode ? null : props.activeRoomId)
})
const {
  frameSource,
  status: televisionStatus,
  play: retryTelevision,
  loadedFrame,
  mediaError,
} = useSceneTelevision(
  () => props.television,
  () => ready.value && onScreen.value && documentVisibility.value === 'visible' && televisionVisible.value,
  () => emit('televisionPause'),
)
const selectedFurniture = computed(() => props.home.furniture.find((item) => item.id === props.selectedFurnitureId) ?? null)
const showToolbar = computed(() => Boolean(props.editMode && selectedPlacement.value && !draggingId.value))
const showFurnitureToolbar = computed(() =>
  Boolean(props.editMode && !showToolbar.value && selectedFurniture.value && !draggingFurniture.value),
)
const showFurnitureBar = computed(() =>
  Boolean(props.editMode && !showToolbar.value && !showFurnitureToolbar.value && !draggingId.value && !draggingFurniture.value),
)
// Wall devices always face the room, so turning them changes nothing.
const canRotate = computed(
  () => template.value.surfaces.find((surface) => surface.id === selectedPlacement.value?.surfaceId)?.kind !== 'wall',
)

function setHotspot(id: DeviceKind, element: unknown) {
  if (element instanceof HTMLElement) hotspots.set(id, element)
  else hotspots.delete(id)
}

function applyAnchors(anchors: ScreenAnchor[]) {
  for (const anchor of anchors) {
    const element = hotspots.get(anchor.id)
    if (!element) continue
    element.style.transform = `translate3d(${anchor.x.toFixed(1)}px, ${anchor.y.toFixed(1)}px, 0)`
    // Keep the label below high-mounted devices, clear of the scene controls.
    element.toggleAttribute('data-label-below', anchor.y < 126)
    element.dataset.visible = String(anchor.visible)
  }
}

function syncPaused() {
  scene?.setPaused(!onScreen.value || documentVisibility.value === 'hidden')
}

function toggleWall(side: ApartmentWallSide) {
  const key = wallKeys.value?.[side]
  if (key) manualWalls.value = { ...manualWalls.value, [key]: !wallIsVisible(key, manualWalls.value) }
}

function onTelevisionPlaying() {
  loadedFrame()
  scene?.invalidate()
}

// Pointer: a short press picks. A drag slides the view over the home; a
// right-button or Shift drag turns it, the wheel or a pinch zooms. On a phone
// one finger turns the home (vertical swipes still scroll the page) and two
// fingers slide and zoom. While editing, a drag that starts on a device or a
// piece of furniture moves it instead, and one finger slides the view.
let press: {
  id: number
  x: number
  y: number
  lastX: number
  lastY: number
  dragging: boolean
  deviceId: DeviceKind | null
  furnitureId: string | null
  gesture: 'pan' | 'rotate'
} | null = null
const touches = new Map<number, { x: number; y: number }>()
let pinch: { distance: number; x: number; y: number } | null = null
const viewMoved = shallowRef(false)
const gestureLearned = useLocalStorage('yun-home:scene-gesture-learned', false, { writeDefaults: false })
let dropTarget: SurfaceTarget | null = null
let furnitureDrop: FurniturePose | null = null

function localPoint(event: { clientX: number; clientY: number }) {
  const rect = canvas.value!.getBoundingClientRect()
  return { x: event.clientX - rect.left, y: event.clientY - rect.top }
}

function pinchState() {
  const [a, b] = [...touches.values()]
  return a && b ? { distance: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : null
}

function handlePointerDown(event: PointerEvent, deviceId: DeviceKind | null = null) {
  if (event.pointerType === 'touch') {
    touches.set(event.pointerId, { x: event.clientX, y: event.clientY })
    if (touches.size === 2) {
      // A second finger turns the gesture into a slide and pinch.
      handlePointerCancel()
      pinch = pinchState()
      for (const id of touches.keys()) canvas.value?.setPointerCapture(id)
      return
    }
    if (touches.size > 2) return
  }
  const rotating = event.button === 2 || (event.button === 0 && (event.shiftKey || event.altKey))
  if (event.button !== 0 && !rotating) return
  const gesture = rotating || (event.pointerType === 'touch' && !props.editMode) ? 'rotate' : 'pan'
  let device = deviceId
  let furniture: string | null = null
  if (props.editMode && !device && !rotating && scene) {
    const point = localPoint(event)
    const hit = scene.pick(point.x, point.y)
    device = hit.deviceId
    furniture = device ? null : hit.furnitureId
  }
  barMenu.value = null
  press = {
    id: event.pointerId,
    x: event.clientX,
    y: event.clientY,
    lastX: event.clientX,
    lastY: event.clientY,
    dragging: false,
    deviceId: props.editMode && !rotating ? device : null,
    furnitureId: props.editMode ? furniture : null,
    gesture,
  }
  if ((press.deviceId || press.furnitureId) && event.currentTarget instanceof Element)
    event.currentTarget.setPointerCapture(event.pointerId)
}

function handlePointerMove(event: PointerEvent) {
  if (touches.has(event.pointerId)) {
    touches.set(event.pointerId, { x: event.clientX, y: event.clientY })
    const next = pinch && pinchState()
    if (pinch && next && scene) {
      scene.panBy(next.x - pinch.x, next.y - pinch.y)
      if (next.distance > 0) scene.zoomBy(pinch.distance / next.distance)
      pinch = next
      if (!props.editMode) gestureLearned.value = true
      viewMoved.value = true
      return
    }
  }
  if (press && press.id === event.pointerId) {
    const dx = event.clientX - press.lastX
    const dy = event.clientY - press.lastY
    if (!press.dragging && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 6) {
      press.dragging = true
      if (!props.editMode && scene) gestureLearned.value = true
      if (!press.deviceId) canvas.value?.setPointerCapture(event.pointerId)
    }
    if (press.dragging && press.deviceId) previewDrop(press.deviceId, event.clientX, event.clientY)
    else if (press.dragging && press.furnitureId) previewFurniture(press.furnitureId, event.clientX, event.clientY)
    else if (press.dragging && press.gesture === 'pan') scene?.panBy(dx, dy)
    else if (press.dragging) scene?.rotateBy(dx, dy)
    if (press.dragging && !press.deviceId && !press.furnitureId) viewMoved.value = true
    press.lastX = event.clientX
    press.lastY = event.clientY
    return
  }
  if (event.pointerType !== 'mouse' || !scene) return
  const point = localPoint(event)
  const hit = scene.pick(point.x, point.y)
  if (hit.deviceId !== hovered.value) {
    hovered.value = hit.deviceId
    scene.setSelection(props.selectedDeviceId, hit.deviceId)
  }
  overDoor.value = !props.editMode && !!(hit.doorId || hit.lightZone)
  hoveredFurniture.value = props.editMode && !hit.deviceId ? hit.furnitureId : null
}

function releaseTouch(event: PointerEvent) {
  touches.delete(event.pointerId)
  if (touches.size < 2) pinch = null
}

function handlePointerUp(event: PointerEvent) {
  const pinching = Boolean(pinch)
  releaseTouch(event)
  if (!press || press.id !== event.pointerId || pinching) return
  const { dragging, deviceId, furnitureId, gesture } = press
  press = null
  if (furnitureId) {
    const pose = furnitureDrop
    endFurnitureDrag()
    emit('selectFurniture', furnitureId)
    if (dragging && pose) emit('moveFurniture', furnitureId, pose)
    return
  }
  if (deviceId) {
    if (!dragging) {
      emit('select', deviceId)
      return
    }
    const target = dropTarget
    endDrag()
    // Select first, so a turned-down drop still leaves the dragged device in hand.
    emit('select', deviceId)
    if (target) emit('place', deviceId, target)
    return
  }
  if (dragging || (gesture === 'rotate' && event.button === 2) || !scene) return
  const point = localPoint(event)
  // A tap on a surface places the selected device when it has no spot yet.
  if (props.editMode && props.selectedDeviceId && !selectedPlacement.value) {
    const target = scene.surfacePointAt(props.selectedDeviceId, point.x, point.y)
    if (target) emit('place', props.selectedDeviceId, target)
    return
  }
  const hit = scene.pick(point.x, point.y)
  if (!props.editMode && hit.doorId) {
    scene.toggleDoor(hit.doorId)
    return
  }
  if (!props.editMode && hit.lightZone) {
    toggleLightZone(hit.lightZone)
    return
  }
  if (!props.editMode && resident.value && walkMode.value && !hit.deviceId) {
    if (scene.walkToCanvasPoint(point.x, point.y)) {
      haptic('light')
      return
    }
  }
  if (!props.editMode && resident.value && !walkMode.value && hit.resident && !hit.deviceId) {
    toggleWalkMode()
    return
  }
  if (!props.editMode && !hit.deviceId && hit.furnitureId === 'home-glass-cabinet' && scene?.setOfficeDoors) {
    scene.officeDoorsOpen = !scene.officeDoorsOpen
    scene.setOfficeDoors(scene.officeDoorsOpen ? 1 : 0)
    scene.invalidate()
    return
  }
  if (!props.editMode && !hit.deviceId && hit.furnitureId === 'home-bedroom-a-bed' && scene?.setSmartBedFraction) {
    scene.toggleSmartBed()
    return
  }
  if (!props.editMode && !hit.deviceId && hit.furnitureId === 'home-balcony-laundry') {
    if (live.value) chooseRemote('washer')
    else washerInfo.value?.showModal()
    return
  }
  if (props.editMode && props.selectedFurnitureId) emit('selectFurniture', null)
  if (live.value && hit.deviceId && names[hit.deviceId]) {
    chooseRemote(hit.deviceId)
    return
  }
  if (hit.deviceId) emit('select', hit.deviceId)
  else if (hit.roomId) emit('roomSelect', hit.roomId)
}

function handleWheel(event: WheelEvent) {
  if (!scene) return
  // Trackpad pinches arrive as wheel events with Ctrl held, in finer steps.
  scene.zoomBy(Math.exp(event.deltaY * (event.ctrlKey ? 0.01 : 0.0015)))
  viewMoved.value = true
  if (!props.editMode) gestureLearned.value = true
}

function resetView() {
  scene?.resetView()
  viewMoved.value = false
}

function cancelPointer(event: PointerEvent) {
  releaseTouch(event)
  if (press?.id === event.pointerId) handlePointerCancel()
}

function handlePointerCancel() {
  if (press?.deviceId) endDrag()
  if (press?.furnitureId) endFurnitureDrag()
  press = null
}

function previewFurniture(id: string, clientX: number, clientY: number) {
  if (!scene) return
  draggingFurniture.value = id
  const point = localPoint({ clientX, clientY })
  const result = scene.dragFurniture(id, point.x, point.y)
  furnitureDrop = result.pose
  dropValid.value = !result.problem
}

function endFurnitureDrag() {
  scene?.endFurnitureDrag()
  draggingFurniture.value = null
  furnitureDrop = null
  dropValid.value = true
}

function handleFurnitureKeydown(event: KeyboardEvent) {
  const id = selectedFurniture.value?.id
  if (!id) return
  const step = FURNITURE_SNAP * (event.shiftKey ? 4 : 1)
  if (event.key === 'ArrowLeft') emit('nudgeFurniture', id, -step, 0)
  else if (event.key === 'ArrowRight') emit('nudgeFurniture', id, step, 0)
  else if (event.key === 'ArrowUp') emit('nudgeFurniture', id, 0, -step)
  else if (event.key === 'ArrowDown') emit('nudgeFurniture', id, 0, step)
  else if (event.key.toLowerCase() === 'r') emit('rotateFurniture', id)
  else if (event.key === 'Delete' || event.key === 'Backspace') emit('removeFurniture', id)
  else if (event.key === 'Escape') emit('selectFurniture', null)
  else return
  event.preventDefault()
}

function chooseFurniture(kind: FurnitureKind) {
  barMenu.value = null
  emit('addFurniture', kind)
}

function toggleMenu(menu: 'catalogue' | 'reset') {
  barMenu.value = barMenu.value === menu ? null : menu
  pendingReset.value = null
}

function chooseReset(scope: HomeResetScope) {
  // A first click asks; the second resets. Either way it can be undone.
  if (pendingReset.value !== scope) {
    pendingReset.value = scope
    return
  }
  pendingReset.value = null
  barMenu.value = null
  emit('reset', scope)
}

function insideCanvas(clientX: number, clientY: number) {
  const rect = canvas.value?.getBoundingClientRect()
  return Boolean(rect && clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom)
}

/**
 * Preview a device dragged to a point of the page, such as from the device
 * tray. Outside the canvas the device stays where it was.
 */
function previewDrop(deviceId: DeviceKind, clientX: number, clientY: number) {
  if (!scene) return
  draggingId.value = deviceId
  if (!insideCanvas(clientX, clientY)) {
    scene.endDrag()
    dropTarget = null
    dropValid.value = true
    return
  }
  const point = localPoint({ clientX, clientY })
  const result = scene.dragDevice(deviceId, point.x, point.y)
  dropTarget = result.target
  dropValid.value = result.valid
}

function endDrag() {
  scene?.endDrag()
  draggingId.value = null
  dropTarget = null
  dropValid.value = true
}

/** The surface point under a point of the page, for dropping a device there. */
function getWorldPoint(clientX: number, clientY: number, deviceId: DeviceKind): SurfaceTarget | null {
  if (!scene || !insideCanvas(clientX, clientY)) return null
  const point = localPoint({ clientX, clientY })
  return scene.surfacePointAt(deviceId, point.x, point.y)
}

function handleHotspotClick(id: DeviceKind, event: MouseEvent) {
  // While editing, pointer presses are handled on pointer up; keyboard clicks still select.
  if (live.value && names[id]) {
    chooseRemote(id)
    return
  }
  if (!props.editMode || event.detail === 0) emit('select', id)
}

function handleHotspotKeydown(id: DeviceKind, event: KeyboardEvent) {
  if (!props.editMode) return
  const step = event.shiftKey ? 0.05 : 0.018
  if (event.key === 'ArrowLeft') emit('nudge', id, -step, 0)
  else if (event.key === 'ArrowRight') emit('nudge', id, step, 0)
  else if (event.key === 'ArrowUp') emit('nudge', id, 0, -step)
  else if (event.key === 'ArrowDown') emit('nudge', id, 0, step)
  else if (event.key.toLowerCase() === 'r') emit('rotate', id)
  else if (event.key === 'Delete' || event.key === 'Backspace') emit('remove', id)
  else return
  event.preventDefault()
}

// Live HA controls and authorization keep their existing confirmation flow in the WebView.
const localPreview = computed(() => !localBridge && !remoteHub.configured.value && !remoteOpen.value && !haConfigOpen.value)
const sceneTools = computed(() => {
  const tools: HomeTool[] = []
  function add(id: string, title: string, icon: string, perform: () => void, selected = false, disabled = false) {
    tools.push({ id, title, icon, perform, selected, disabled })
  }
  if (viewMoved.value)
    add('reset', '重置视角', 'scope', resetView)
  if (!live.value && props.home.template.id === 'my-home')
    add('curtain', `模拟窗帘 · ${['全开', '半开', '合上'][curtain.value]}`, curtain.value === 2 ? 'curtains.closed' : 'curtains.open', cycleCurtain)
  add('festive', '节日装扮', 'snowflake', () => emit('toggleTheme'), props.theme === 'christmas')
  add('resident', loadingGuest.value ? '小云搬家中' : failedGuest.value ? '重试加载小云' : '小云入住', 'cloud', toggleGuest, resident.value, loadingGuest.value)
  if (resident.value)
    add('walk', '带小云散步', 'figure.walk', toggleWalkMode)
  const night = phase.value === 'night'
  const weather = weatherMeta.value
  const icons = { clear: night ? 'moon' : 'sun.max', cloudy: 'cloud.sun', rain: 'cloud.rain', snow: 'cloud.snow' }
  add('weather', `天气 · ${weather.label}`, icons[weather.id], () => emit('cycleWeather'), weather.id !== 'clear')
  if (weather.id === 'rain')
    add('rain', '雨声', rain.playing.value ? 'speaker.wave.2' : 'speaker.slash', rain.toggle, rain.playing.value)
  add('time', timeToggleLabel.value, night ? 'sun.max' : 'moon', toggleLighting)
  return tools
})
defineExpose({ getWorldPoint, previewDrop, endDrag, openHubTab, phase, localPreview, roomSettings, chooseRemote, sceneTools })

function handlePointerLeave() {
  overDoor.value = false
  if (hovered.value) {
    hovered.value = null
    scene?.setSelection(props.selectedDeviceId, null)
  }
}

function hoverHotspot(id: DeviceKind | null) {
  hovered.value = id
  scene?.setSelection(props.selectedDeviceId, id)
}

function syncInsets() {
  const inset = overlayInset.value
  scene?.setInsets(props.mobile ? (inset?.offsetWidth ?? 0) : (props.insetRight ?? 0), inset?.offsetHeight ?? 0)
}

// Remove the listener before dispose() deliberately releases the WebGL context.
useEventListener(canvas, 'webglcontextlost', (event) => {
  event.preventDefault()
  emit('failed')
})

onMounted(async () => {
  window.addEventListener('keydown', handleWalkKeydown)
  window.addEventListener('keyup', handleWalkKeyup)
  window.addEventListener('blur', clearWalkInput)
  const element = canvas.value
  if (!element) return
  try {
    const { HomeScene3D } = await import('~/utils/scene3d/scene')
    if (!canvas.value) return
    const mobile = props.mobile
    motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
    motionQuery.addEventListener('change', syncMotion)
    scene = new HomeScene3D({
      canvas: element,
      mobile,
      reducedMotion: motionQuery.matches,
      onProject: applyAnchors,
      onWallVisibilityChange: (visibility) => {
        wallVisibility.value = visibility
      },
      onInteractableChange: (target) => {
        nearbyInteractable.value = target
      },
      onQuiltStateChange: (state) => {
        quiltState.value = state
      },
    })
    const rect = shell.value!.getBoundingClientRect()
    scene.resize(rect.width, rect.height)
    scene.setRoomLighting(roomSettings.value)
    scene.setPhase(phase.value, true)
    scene.setPlacements(props.placements)
    scene.setHome(props.home)
    scene.setTheme(props.theme ?? 'default')
    scene.setWeather(props.weather ?? 'clear')
    scene.setWallVisibility(wallMode.value, manualWalls.value)
    scene.setFurnitureSelection(props.selectedFurnitureId ?? null)
    scene.setVisuals(props.visuals)
    scene.setRobot(props.robotCleaning, props.robotProgress)
    scene.setFocus(props.activeRoomId, props.overviewMode && (props.home.template.id === 'my-home' || props.handDrawn || !mobile))
    scene.setSelection(props.selectedDeviceId)
    scene.setEditing(Boolean(props.editMode))
    syncInsets()
    try {
      if (!location.search.includes('filming') && localStorage.getItem('home:resident') !== 'false') void toggleGuest()
    } catch {
      /* The button remains available without storage. */
    }
    resizeObserver = new ResizeObserver((entries) => {
      if (!scene) return
      syncInsets()
      const entry = entries.find(entry => entry.target === shell.value)
      if (!entry) return
      const phone = props.mobile
      scene.setMobile(phone)
      scene.setFocus(
        props.activeRoomId,
        props.overviewMode && (props.home.template.id === 'my-home' || props.handDrawn || !phone),
      )
      scene.resize(entry.contentRect.width, entry.contentRect.height)
    })
    resizeObserver.observe(shell.value!)
    resizeObserver.observe(overlayInset.value!)
    visibilityObserver = new IntersectionObserver(([entry]) => {
      onScreen.value = entry?.isIntersecting ?? true
    })
    visibilityObserver.observe(shell.value!)
    syncPaused()
    requestAnimationFrame(() => {
      if (!scene) return
      ready.value = true
      emit('ready')
    })
  } catch (error) {
    console.error('[home] 3D scene failed to start', error)
    emit('failed')
  }
})

function syncMotion() {
  scene?.setReducedMotion(Boolean(motionQuery?.matches))
}

onUnmounted(() => {
  window.removeEventListener('keydown', handleWalkKeydown)
  window.removeEventListener('keyup', handleWalkKeyup)
  window.removeEventListener('blur', clearWalkInput)
  motionQuery?.removeEventListener('change', syncMotion)
  resizeObserver?.disconnect()
  visibilityObserver?.disconnect()
  scene?.dispose()
  scene = null
})

watch(
  () => props.home,
  (home, previous) => {
    if (previous && home.template.id !== previous.template.id)
      exitWalkMode()
    scene?.setHome(home)
    applyHA()
  },
)
watch([wallMode, manualWalls], ([mode, visibility]) => scene?.setWallVisibility(mode, visibility))
watch(frameSource, (video) => scene?.setTelevisionVideo(video))
watch([onScreen, documentVisibility], () => {
  if (documentVisibility.value === 'hidden')
    clearWalkInput()
  syncPaused()
})
watch(
  () => props.selectedFurnitureId,
  (id) => scene?.setFurnitureSelection(id ?? null),
)
watch(
  () => props.placements,
  (placements) => scene?.setPlacements(placements),
  { deep: true },
)
watch(
  () => props.visuals,
  (visuals) => (live.value ? applyHA() : scene?.setVisuals(visuals)),
  { deep: true },
)
watch(
  () => [props.robotCleaning, props.robotProgress] as const,
  ([cleaning, progress], previous) => {
    // Progress ticks while cleaning; the scene extrapolates between ticks, so
    // only resync on a state change or a large jump.
    if (!previous || cleaning !== previous[0] || Math.abs(progress - previous[1]) > 0.05 || !cleaning)
      if (live.value) applyHA()
      else scene?.setRobot(cleaning, progress)
  },
)
watch(
  () => [props.activeRoomId, props.overviewMode] as const,
  ([roomId, overview]) => {
    scene?.setFocus(roomId, overview && (props.home.template.id === 'my-home' || props.handDrawn || !props.mobile))
    viewMoved.value = false
    barMenu.value = null
  },
)
watch(
  () => props.selectedDeviceId,
  (selected) => scene?.setSelection(selected),
)
watch(
  () => props.editMode,
  (editing) => {
    if (editing) exitWalkMode()
    if (!editing && (press?.deviceId || press?.furnitureId)) handlePointerCancel()
    if (!editing) barMenu.value = null
    scene?.setEditing(Boolean(editing))
  },
)
watch(
  () => props.insetRight,
  syncInsets,
)
watch(
  () => props.weather,
  (weather) => {
    if (weather !== 'rain')
      rain.stop()
    scene?.setWeather(weather ?? 'clear')
  },
)
watch(phase, (value) => scene?.setPhase(value))
watch(
  () => props.theme,
  (value) => scene?.setTheme(value ?? 'default'),
)
</script>

<template>
  <section
    ref="shell"
    class="home-scene3d home-sky"
    :class="{
      'is-ready': ready,
      'is-drawing': handDrawn,
      'is-editing': editMode,
      'is-dragging': draggingId || draggingFurniture,
      'is-over-furniture': hoveredFurniture,
      'is-over-door': overDoor && !editMode,
      'is-walking': walkMode && resident && !editMode,
    }"
    :data-phase="phase"
    :data-weather="weather ?? 'clear'"
    aria-label="云之彼端 3D 家园"
  >
    <Teleport v-if="ready && !editMode" to="#house-hub">
      <HaStatus
        :local="ownerAccess"
        :bridge="localBridge"
        :remote="!localBridge"
        :logged-in="isAuthenticated"
        :remote-configured="remoteHub.configured.value"
        :connecting="remoteHub.status.value === 'connecting'"
        :configuring="haConfigOpen && !localBridge"
        :live="live"
        :lights="lightingMenu"
        :show-lights="home.template.id === 'my-home'"
        :phase="phase"
        :theme="theme"
        :weather="props.weather ?? 'clear'"
        :names="names"
        :report="activeReport ?? undefined"
        :failed="activeFailed"
        :selected="remoteOpen ? selectedHA : undefined"
        :pending="activeSending"
        :restoring="activeRestoring"
        :remembered="localBridge && !!remembered"
        :session="localBridge ? controlSession : (remoteHub.status.value === 'connected' ? 'remote' : '')"
        :controls="activeControls"
        :notice="activeNotice"
        :text-for="textFor"
        @toggle="toggleHA"
        @choose="chooseRemote"
        @authorize="authorizeHA"
        @login="triggerHaLogin"
        @configure="openHaConfig"
        @tab="switchHub"
        @close="closeHub"
      >
        <RoomLights v-if="lightingMenu" v-model="roomSettings" :phase="phase" :weather="props.weather ?? 'clear'" @close="closeHub" />
        <HaConnectPanel
          v-else-if="haConfigOpen && !localBridge"
          :logged-in="isAuthenticated"
          :secure-page="remoteHub.securePage.value"
          :config="remoteHub.config.value"
          :has-saved-token="remoteHub.hasSavedToken"
          :read-saved-token="remoteHub.readSavedToken"
          :on-test="remoteHub.testAndDiscover"
          :on-save="remoteHub.saveAndConnect"
          :on-forget="remoteHub.forgetCredentials"
          @login="triggerHaLogin"
          @close="haConfigOpen = false"
        />
        <HaQuick
          v-else-if="remoteOpen"
          :key="selectedHA"
          :name="names[selectedHA]"
          :target="selectedHA"
          :report="activeReport ?? undefined"
          :summary="live ? textFor(selectedHA) : '未同步'"
          :remembered="localBridge && !!remembered"
          :pending="activeSending || activeRestoring"
          :authorized="!!activeControls"
          :connecting="localBridge ? !!controlSession : remoteHub.status.value === 'connecting'"
          :live="live"
          @choose="chooseRemote"
          @close="remoteOpen = false"
          @send="sendHA"
        />
      </HaStatus>
    </Teleport>
    <dialog ref="confirmDialog" class="ha-confirm" @cancel.prevent="finishConfirm(false)" @click.self="finishConfirm(false)">
      <section v-if="confirmState">
        <h3>{{ confirmState.title }}</h3>
        <p>{{ confirmState.message }}</p>
        <div class="ha-confirm__actions">
          <button type="button" class="ui-btn" @click="finishConfirm(false)">
            取消
          </button>
          <button
            type="button"
            class="ui-btn"
            :class="confirmState.danger ? 'ha-confirm__danger' : 'ui-btn--primary'"
            @click="finishConfirm(true)"
          >
            {{ confirmState.confirmLabel }}
          </button>
        </div>
      </section>
    </dialog>
    <dialog ref="washerInfo" class="washer-card" @click.self="washerInfo?.close()">
      <section>
        <small>阳台 / Home Assistant 设备记录</small>
        <h2>米家洗衣机 Pro</h2>
        <p>蓝氧洗烘 10 kg · mibx5.washer.f56</p>
        <p class="offline">{{ live ? textFor('washer') : '模拟模式' }}</p>
        <p>
          支持工作状态、剩余时间、洗涤结束提醒，以及一键浸泡 + 烘干、开始、暂停和停止洗涤。可在手机 / 云乐坊 App 中通过 HTTPS 直连 Home Assistant，或使用本机授权网关。<button
            v-if="live"
            type="button"
            class="ha-action"
            @click="washerInfo?.close(); chooseRemote('washer')"
          >
            洗衣机控制
          </button>
          <button
            v-else-if="!localBridge && !isAuthenticated"
            type="button"
            class="ha-action"
            @click="washerInfo?.close(); triggerHaLogin()"
          >
            登录云乐连接 HA
          </button>
          <button
            v-else-if="!localBridge && isAuthenticated"
            type="button"
            class="ha-action"
            @click="washerInfo?.close(); openHaConfig()"
          >
            连接我的 HA
          </button>
        </p>
        <form method="dialog"><button class="ui-btn ui-btn--primary">关闭</button></form>
      </section>
    </dialog>
    <!-- Measure the space reserved by mobile controls without resizing the drawing buffer. -->
    <div ref="overlayInset" class="home-scene3d__inset" aria-hidden="true" />
    <canvas
      ref="canvas"
      class="home-scene3d__canvas"
      aria-hidden="true"
      @pointerdown="handlePointerDown($event)"
      @pointermove="handlePointerMove"
      @pointerup="handlePointerUp"
      @pointercancel="cancelPointer"
      @pointerleave="handlePointerLeave"
      @wheel.prevent="handleWheel"
      @contextmenu.prevent
    />
    <video
      ref="sceneVideo"
      class="home-scene3d__video"
      crossorigin="anonymous"
      playsinline
      preload="none"
      aria-hidden="true"
      @loadeddata="loadedFrame"
      @playing="onTelevisionPlaying"
      @ended="emit('televisionPause')"
      @error="mediaError"
    />
    <div v-if="ready && showBedroomViews" class="bedroom-angles" role="group" aria-label="主卧视角">
      <button v-for="[id, name] in bedroomViews" :key="id" type="button" :aria-pressed="bedroomView === id" @click="lookFrom(id)">
        {{ name }}
      </button>
      <template v-if="hasMasterBed">
        <span class="bedroom-angles__sep" aria-hidden="true" />
        <span class="bedroom-angles__forms" role="group" aria-label="被子状态">
          <button
            v-for="form in BEDDING_FORMS"
            :key="form.id"
            type="button"
            :disabled="form.id === 'folded' && quiltState.occupied && masterBedForm !== 'folded'"
            :aria-pressed="masterBedForm === form.id"
            :title="form.id === 'folded' && quiltState.occupied && masterBedForm !== 'folded' ? '小云正在被窝里休息' : `切换被子为${form.label}`"
            @click="setBedForm('home-bedroom-a-bed', form.id, true)"
          >
            {{ form.label }}
          </button>
        </span>
      </template>
    </div>

    <div v-if="ready" class="scene-life" role="group" aria-label="场景操作">
      <Transition name="toolbar">
        <button
          v-if="viewMoved"
          type="button"
          class="home-scene3d__reset-view"
          aria-label="重置视角"
          title="回到默认视角"
          @click="resetView"
        >
          <span class="i-carbon-center-to-fit" /><span>重置视角</span>
        </button>
      </Transition>
      <button v-if="!editMode" class="hub-jump" type="button" @click="revealHub">
        <i class="i-carbon-settings-adjust" aria-hidden="true" /><span class="scene-life__label">控制</span>
      </button>
      <button
        v-if="!live && !editMode && home.template.id === 'my-home'"
        type="button"
        :aria-label="`模拟电动窗帘：${['全开', '半开', '合上'][curtain]}`"
        title="仅切换模型，不会操作真机"
        @click="cycleCurtain"
      >
        <i class="i-carbon-column" aria-hidden="true" />
        <svg class="scene-life__curtain" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" aria-hidden="true">
          <path d="M3 21V3h18v18h-5l2-6c-3-2-4-7-4-12M3 21h5l-2-6c3-2 4-7 4-12M3 15h3m12 0h3" />
        </svg>
        <span class="scene-life__label">窗帘 · {{ ['全开', '半开', '合上'][curtain] }}</span>
      </button>
      <button
        v-if="!editMode"
        type="button"
        class="scene-life__theme"
        :class="{ 'is-christmas': theme === 'christmas' }"
        :aria-pressed="theme === 'christmas'"
        :aria-label="theme === 'christmas' ? '关闭圣诞家园装扮' : '开启圣诞家园装扮'"
        :title="theme === 'christmas' ? '关闭圣诞家园装扮' : '开启圣诞家园装扮'"
        @click="emit('toggleTheme')"
      >
        <i class="i-carbon-snowflake" aria-hidden="true" /><span class="scene-life__label">{{ theme === 'christmas' ? '圣诞装扮' : '圣诞' }}</span>
      </button>
      <button
        v-if="!editMode"
        type="button"
        :aria-label="loadingGuest ? '小云搬家中' : failedGuest ? '重试加载小云' : '小云入住'"
        :aria-busy="loadingGuest"
        :aria-pressed="resident"
        :disabled="loadingGuest"
        title="开空调钻被窝，关灯睡觉，扫地时搭便车"
        @click="toggleGuest"
      >
        <i class="i-carbon-cloud" aria-hidden="true" /><span class="scene-life__label">{{ loadingGuest ? '搬家中' : failedGuest ? '重试' : resident ? '小云' : '小云入住' }}</span>
      </button>
      <button
        v-if="!editMode && resident"
        type="button"
        :aria-pressed="walkMode"
        :aria-label="walkMode ? '退出散步模式' : '带小云散步'"
        title="WASD / 摇杆 / 点击地面操作小云走路（Shift 小跑）"
        @click="toggleWalkMode"
      >
        <i class="i-carbon-pedestrian" aria-hidden="true" /><span class="scene-life__label">{{ walkMode ? '散步中' : '散步' }}</span>
      </button>
      <button
        v-if="!editMode"
        type="button"
        :aria-pressed="(weather ?? 'clear') !== 'clear'"
        :aria-label="`天气氛围：${weatherMeta.label}`"
        title="切换天气氛围：晴朗 / 多云 / 细雨 / 飘雪"
        @click="emit('cycleWeather')"
      >
        <i :class="mobile && phase === 'night' && weatherMeta.id === 'clear' ? 'i-ri-moon-clear-line' : weatherMeta.icon" aria-hidden="true" /><span class="scene-life__label">{{ weatherMeta.label }}</span>
      </button>
      <button
        v-if="!editMode && weather === 'rain'"
        type="button"
        aria-label="雨声"
        :title="rain.playing.value ? '关闭雨声' : '开启雨声'"
        :aria-pressed="rain.playing.value"
        @click="rain.toggle"
      >
        <i :class="rain.playing.value ? 'i-carbon-volume-up-filled' : 'i-carbon-volume-mute'" />
      </button>
      <button v-if="!editMode" type="button" class="scene-life__time" :aria-label="timeToggleLabel" :title="timeToggleLabel" @click="toggleLighting">
        <i :class="phase === 'night' ? 'i-carbon-asleep' : 'i-carbon-sun'" />
        <i :key="phase" class="scene-life__target" :class="phase === 'night' ? 'i-carbon-sun' : 'i-ri-moon-line'" aria-hidden="true" />
        <span v-if="home.template.id === 'my-home'" class="scene-life__label">{{ phase === 'night' ? '夜景' : '日景' }}</span>
      </button>
    </div>
    <HomeSceneWalls
      v-if="visibleWalls"
      v-model:mode="wallMode"
      :room-name="wallRoomName"
      :visible="visibleWalls"
      @toggle="toggleWall"
    />
    <div v-if="televisionVisible && televisionStatus !== 'idle'" class="home-scene3d__tv-status">
      <button v-if="televisionStatus === 'blocked'" class="ui-chip" type="button" @click="retryTelevision">确认播放电视</button>
      <span v-else class="ui-chip" role="status">这个片源无法在场景中播放，可在完整控制中打开</span>
    </div>
    <div class="home-scene3d__hotspots">
      <button
        v-for="id in placed"
        :key="id"
        :ref="(element) => setHotspot(id, element)"
        type="button"
        class="home-scene3d__hotspot"
        :data-selected="selectedDeviceId === id"
        :data-hovered="hovered === id"
        :data-active="activeDevices.includes(id)"
        :data-dragging="draggingId === id"
        :data-invalid="draggingId === id && !dropValid"
        :aria-pressed="selectedDeviceId === id"
        :aria-label="
          editMode
            ? `${id === 'night-light' && home.template.id === 'my-home' ? names[id] : HOME_DEVICES[id].name}，可拖动摆放，方向键微调，R 旋转，Delete 移出房间`
            : `${id === 'night-light' && home.template.id === 'my-home' ? names[id] : HOME_DEVICES[id].name}${live && names[id] ? '，' + textFor(id) : activeDevices.includes(id) ? '，运行中' : '，已关闭'}`
        "
        @click="handleHotspotClick(id, $event)"
        @keydown="handleHotspotKeydown(id, $event)"
        @pointerdown="editMode && handlePointerDown($event, id)"
        @pointermove="handlePointerMove"
        @pointerup="handlePointerUp"
        @pointercancel="cancelPointer"
        @pointerenter="hoverHotspot(id)"
        @pointerleave="hoverHotspot(null)"
      >
        <span class="home-scene3d__label">
          <i />{{ id === 'night-light' && home.template.id === 'my-home' ? names[id] : HOME_DEVICES[id].name }}
        </span>
      </button>
    </div>
    <Transition name="toolbar">
      <div
        v-if="showToolbar && selectedPlacement"
        class="home-scene3d__toolbar"
        role="toolbar"
        :aria-label="`${HOME_DEVICES[selectedPlacement.deviceId].name}摆放操作`"
      >
        <strong>{{ HOME_DEVICES[selectedPlacement.deviceId].name }}</strong>
        <button v-if="canRotate" type="button" title="旋转 (R)" @click="emit('rotate', selectedPlacement.deviceId)">
          <span class="i-carbon-rotate-clockwise" />旋转
        </button>
        <button type="button" title="移出房间 (Delete)" @click="emit('remove', selectedPlacement.deviceId)">
          <span class="i-carbon-logout" />移出房间
        </button>
      </div>
    </Transition>
    <Transition name="toolbar">
      <div
        v-if="showFurnitureToolbar && selectedFurniture"
        class="home-scene3d__toolbar"
        role="toolbar"
        :aria-label="`${PHOTO_LABELS[selectedFurniture.id] ?? FURNITURE_KINDS[selectedFurniture.kind].name}摆放操作，方向键移动，R 旋转，Delete 移除`"
        @keydown="handleFurnitureKeydown"
      >
        <strong>{{ PHOTO_LABELS[selectedFurniture.id] ?? FURNITURE_KINDS[selectedFurniture.kind].name }}</strong>
        <template v-if="isSelectedBed">
          <button type="button" title="切换床品皮肤" @click="cycleBedSkin">
            <span class="i-carbon-color-palette" />床品 · {{ bedSkinLabel }}
          </button>
          <span class="home-scene3d__form-group" role="group" aria-label="被子状态">
            <button
              v-for="form in BEDDING_FORMS"
              :key="form.id"
              type="button"
              :aria-pressed="selectedBedForm === form.id"
              :title="`切换被子为${form.label}`"
              @click="setBedForm(selectedFurniture.id, form.id)"
            >
              {{ form.label }}
            </button>
          </span>
        </template>
        <button type="button" title="旋转 (R)" @click="emit('rotateFurniture', selectedFurniture.id)">
          <span class="i-carbon-rotate-clockwise" />旋转
        </button>
        <button type="button" title="移除 (Delete)" @click="emit('removeFurniture', selectedFurniture.id)">
          <span class="i-carbon-trash-can" />移除
        </button>
        <button type="button" title="完成 (Esc)" aria-label="取消选择" @click="emit('selectFurniture', null)">
          <span class="i-carbon-close" />
        </button>
      </div>
    </Transition>
    <Transition name="toolbar">
      <div
        v-if="showFurnitureBar"
        ref="furnitureBar"
        class="home-scene3d__toolbar is-furniture"
        role="toolbar"
        aria-label="家具"
        @keydown.esc.stop="closeFurnitureMenu"
      >
        <button type="button" :aria-expanded="barMenu === 'catalogue'" aria-haspopup="menu" @click="toggleMenu('catalogue')">
          <span class="i-carbon-add" />添加家具
        </button>
        <button type="button" :aria-expanded="barMenu === 'reset'" aria-haspopup="menu" @click="toggleMenu('reset')">
          <span class="i-carbon-reset" />重置
        </button>
        <div v-if="barMenu === 'catalogue'" class="home-scene3d__catalogue" role="menu" aria-label="添加到当前房间">
          <button v-for="kind in FURNITURE_CATALOGUE" :key="kind" type="button" role="menuitem" @click="chooseFurniture(kind)">
            {{ FURNITURE_KINDS[kind].name }}
          </button>
        </div>
        <div v-if="barMenu === 'reset'" class="home-scene3d__catalogue is-list" role="menu" aria-label="重置">
          <button
            v-for="scope in ['furniture', 'devices', 'all'] as const"
            :key="scope"
            type="button"
            role="menuitem"
            :class="{ 'is-confirm': pendingReset === scope }"
            @click="chooseReset(scope)"
          >
            <strong>{{ pendingReset === scope ? `确定${RESET_LABELS[scope]}？` : RESET_LABELS[scope] }}</strong>
            <small>{{ pendingReset === scope ? '再点一次确认，之后可以撤销' : RESET_HINTS[scope] }}</small>
          </button>
        </div>
      </div>
    </Transition>
    <p v-if="editMode && !showToolbar && !showFurnitureToolbar" class="home-scene3d__hint is-edit">
      <span class="i-carbon-move" />
      拖动设备或家具 · 空白处拖动平移 · 右键旋转
    </p>
    <Transition name="gesture-hint">
      <p v-if="!editMode && !gestureLearned && !walkMode && (!mobile || overviewMode)" class="home-scene3d__hint">
        <span class="i-carbon-touch-interaction" aria-hidden="true" />
        <svg class="is-phone" width="26" height="26" viewBox="0 0 28 28" aria-hidden="true" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linecap="round" stroke-linejoin="round">
          <path d="M2 8a18 18 0 0 1 24-3M3 4 2 8l4 1m16-4 4 .1L25 1.5M11 18V9a1.6 1.6 0 0 1 3.2 0v6-2a1.6 1.6 0 0 1 3.2 0v3-1.7a1.6 1.6 0 0 1 3.2 0v2.8-1.2a1.6 1.6 0 0 1 3.2 0V20a6 6 0 0 1-6 6h-2c-2.5 0-4.2-1-5.5-2.5l-4.1-5a1.7 1.7 0 0 1 2.3-2.4L11 18Z" />
        </svg>
        <span class="is-desktop">拖动平移 · 右键旋转 · 滚轮缩放 · 点击设备操控</span>
        <span class="is-phone">拖动旋转 · 双指缩放 · 轻点设备操控</span>
      </p>
    </Transition>
    <Transition name="toolbar">
      <button
        v-if="ready && walkMode && resident && !editMode"
        type="button"
        class="walk-exit-btn"
        aria-label="退出散步模式"
        @pointerdown.stop
        @click="exitWalkMode"
      >
        <i class="i-carbon-close" aria-hidden="true" />
        <span>退出</span>
      </button>
    </Transition>
    <Transition name="toolbar">
      <div v-if="ready && walkMode && resident && !editMode" class="walk-hud">
        <div class="walk-controls">
          <div
            ref="joyPad"
            class="walk-joy"
            role="application"
            aria-label="拖动摇杆控制小云方向"
            @pointerdown="handleJoyDown"
            @pointermove="handleJoyMove"
            @pointerup="handleJoyUp"
            @pointercancel="handleJoyUp"
          >
            <span class="walk-joy__arrow is-up" aria-hidden="true" />
            <span class="walk-joy__arrow is-down" aria-hidden="true" />
            <span class="walk-joy__arrow is-left" aria-hidden="true" />
            <span class="walk-joy__arrow is-right" aria-hidden="true" />
            <span
              class="walk-joy__knob"
              :style="{ transform: `translate3d(${joyKnob.x.toFixed(1)}px, ${joyKnob.y.toFixed(1)}px, 0)` }"
            />
          </div>
          <div class="walk-actions">
            <button
              v-if="nearbyInteractable"
              type="button"
              class="walk-action-btn is-interact"
              :aria-label="nearbyInteractable.actionLabel"
              @pointerdown.stop
              @click="triggerInteract"
            >
              <i class="i-carbon-touch-1" aria-hidden="true" />
              <span>{{ nearbyInteractable.actionLabel }}</span>
              <kbd class="is-desktop">E</kbd>
            </button>
            <button
              v-if="nearbyInteractable?.id === 'home-bedroom-a-bed' && canToggleQuilt"
              type="button"
              class="walk-action-btn"
              :aria-label="quiltState.folded ? '铺开被子' : '自动叠被子'"
              @pointerdown.stop
              @click="triggerTidyBed"
            >
              <i class="i-carbon-layers" aria-hidden="true" />
              <span>{{ quiltState.folded ? '铺被子' : '叠被子' }}</span>
              <kbd class="is-desktop">F</kbd>
            </button>
            <button
              type="button"
              class="walk-action-btn"
              aria-label="让小云跳跃"
              @pointerdown.stop
              @click="triggerJump"
            >
              <i class="i-carbon-arrow-up" aria-hidden="true" />
              <span>跳</span>
              <kbd class="is-desktop">Space</kbd>
            </button>
          </div>
        </div>
        <p class="walk-hud__hint">
          <span class="is-desktop">WASD 走 · Space 跳 · E 互动 · Esc 退</span>
          <span class="is-phone">拖摇杆或点地面 · 点按钮跳/互动</span>
        </p>
      </div>
    </Transition>
  </section>
</template>

<style scoped>
.home-scene3d__inset {
  position: absolute;
  bottom: 0;
  width: var(--scene-right, 0px);
  height: var(--scene-inset, 0px);
  pointer-events: none;
}
.scene-life__curtain, .scene-life__target { display: none; }
.home-scene3d {
  position: relative;
  overflow: clip;
  width: 100%;
  margin-inline: auto;
  aspect-ratio: 2 / 1;
  border: 1px solid var(--brand-line);
  border-radius: var(--ylf-radius-xl);
  box-shadow:
    var(--shadow-lg),
    inset 0 1px var(--brand-highlight);
  opacity: 0;
  transition:
    opacity 700ms var(--ease-out),
    background 1.6s ease;
}

.home-scene3d.is-ready {
  opacity: 1;
}
.ha-dock {
  position: absolute;
  right: 22px;
  top: 50%;
  transform: translateY(-50%);
  z-index: 17;
  max-height: calc(100% - 80px);
  overflow: auto;
  border-radius: 24px;
  box-shadow: 0 14px 50px #25477622;
}
@media (max-width: 720px), (max-width: 960px) and (pointer: coarse) {
  .ha-dock {
    inset: auto 0 0;
    transform: none;
    z-index: 50;
    max-height: 85%;
    border-radius: 24px 24px 0 0;
  }
}
.washer-card {
  margin: auto;
  border: 0;
  padding: 0;
  border-radius: 22px;
  max-width: min(90vw, 410px);
  color: #213b51;
  background: #fff;
}
.washer-card section {
  padding: 26px;
  line-height: 1.6;
  font-size: 14px;
}
.washer-card h2 {
  margin: 14px 0 0;
  font-size: 24px;
}
.washer-card p {
  margin: 6px 0 16px;
}
.washer-card::backdrop {
  background: #192e4855;
}
.washer-card .offline {
  color: #8d5822;
  background: #fff3df;
  padding: 8px 12px;
  border-radius: 10px;
}
.ha-confirm {
  margin: auto;
  border: 1px solid var(--brand-line);
  padding: 0;
  border-radius: 20px;
  width: min(92vw, 390px);
  color: var(--brand-ink);
  background: var(--brand-surface-raised, #fff);
  box-shadow: 0 24px 60px rgba(15, 23, 42, 0.28);
}
.ha-confirm::backdrop {
  background: rgba(15, 23, 42, 0.45);
  backdrop-filter: blur(4px);
}
.ha-confirm section {
  display: grid;
  gap: 12px;
  padding: 20px;
}
.ha-confirm h3 {
  margin: 0;
  font-size: 16px;
  font-weight: 700;
}
.ha-confirm p {
  margin: 0;
  color: var(--brand-muted);
  font-size: 13px;
  line-height: 1.6;
}
.ha-confirm__actions {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
  margin-top: 4px;
}
.ha-confirm__actions .ui-btn {
  min-height: 44px;
  justify-content: center;
  touch-action: manipulation;
}
.ha-confirm__danger {
  border-color: var(--tone-danger);
  background: var(--tone-danger);
  color: #fff;
}
.home-scene3d__canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  cursor: grab;
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
}

.home-scene3d__canvas:active {
  cursor: grabbing;
}
.home-scene3d__video {
  position: absolute;
  width: 1px;
  height: 1px;
  opacity: 0;
  pointer-events: none;
}
.home-scene3d__tv-status {
  position: absolute;
  z-index: 4;
  bottom: 45px;
  left: 12px;
  right: 12px;
  display: flex;
  justify-content: flex-start;
}
.home-scene3d__tv-status button {
  cursor: pointer;
}

.home-scene3d__hotspots {
  position: absolute;
  inset: 0;
  pointer-events: none;
}

.home-scene3d__hotspot {
  position: absolute;
  top: 0;
  left: 0;
  width: 0;
  height: 0;
  padding: 0;
  border: 0;
  background: none;
  pointer-events: auto;
  cursor: pointer;
}

.home-scene3d__hotspot[data-visible='false'] {
  visibility: hidden;
}

/* Dragging a device needs every touch move, so nothing pans the page while editing. */
.is-editing .home-scene3d__canvas {
  touch-action: none;
}
.is-editing .home-scene3d__hotspot {
  cursor: grab;
  touch-action: none;
}
.is-editing .home-scene3d__hotspot::before {
  top: -32px;
  left: -32px;
  width: 64px;
  height: 64px;
}
.is-dragging .home-scene3d__canvas,
.is-dragging .home-scene3d__hotspot {
  cursor: grabbing;
}
.is-over-door .home-scene3d__canvas {
  cursor: pointer;
}
.is-over-furniture .home-scene3d__canvas {
  cursor: move;
}

/* A generous invisible hit target around the device. */
.home-scene3d__hotspot::before {
  position: absolute;
  top: -26px;
  left: -26px;
  width: 52px;
  height: 52px;
  border-radius: 50%;
  content: '';
}

/* Selection ring. */
.home-scene3d__hotspot::after {
  position: absolute;
  top: -30px;
  left: -30px;
  width: 60px;
  height: 60px;
  border: 2px solid var(--brand-primary);
  border-radius: 50%;
  box-shadow: 0 0 0 6px rgba(var(--brand-focus-rgb), 0.16);
  content: '';
  opacity: 0;
  transform: scale(0.6);
  transition:
    opacity var(--dur-2) ease,
    transform var(--dur-3) var(--ease-spring);
}

.home-scene3d__hotspot[data-selected='true']::after,
.home-scene3d__hotspot:focus-visible::after {
  opacity: 1;
  transform: scale(1);
}
.home-scene3d__hotspot[data-selected='true']::after {
  animation: hotspot-pulse 2.4s ease-in-out infinite;
}
.home-scene3d__hotspot:focus-visible {
  outline: none;
}

.home-scene3d__label {
  position: absolute;
  bottom: 38px;
  left: 0;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 10px;
  border: 1px solid var(--brand-line);
  border-radius: 999px;
  background: var(--brand-glass-strong);
  box-shadow: var(--shadow-sm);
  color: var(--brand-ink);
  font-size: 11px;
  font-weight: 650;
  white-space: nowrap;
  opacity: 0;
  pointer-events: none;
  transform: translate(-50%, 6px) scale(0.92);
  transition:
    opacity var(--dur-2) ease,
    transform var(--dur-3) var(--ease-spring);
  backdrop-filter: blur(12px);
}

.home-scene3d__label > i {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--brand-faint);
}

.home-scene3d__hotspot[data-active='true'] .home-scene3d__label > i {
  background: var(--tone-active);
  box-shadow: 0 0 0 3px var(--tone-active-soft);
}

.is-editing .home-scene3d__label,
.home-scene3d__hotspot[data-hovered='true'] .home-scene3d__label,
.home-scene3d__hotspot[data-selected='true'] .home-scene3d__label,
.home-scene3d__hotspot:focus-visible .home-scene3d__label {
  opacity: 1;
  transform: translate(-50%, 0) scale(1);
}

.home-scene3d__hotspot[data-label-below] .home-scene3d__label {
  top: 30px;
  bottom: auto;
}

.home-scene3d__hotspot[data-invalid='true'] .home-scene3d__label {
  border-color: color-mix(in oklab, var(--tone-danger) 60%, transparent);
  color: var(--tone-danger);
}

.home-scene3d__toolbar {
  position: absolute;
  right: 12px;
  bottom: 10px;
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 4px 4px 4px 12px;
  border: 1px solid var(--brand-line);
  border-radius: 999px;
  background: var(--brand-glass-strong);
  box-shadow: var(--shadow-md);
  color: var(--brand-ink);
  font-size: 11px;
  backdrop-filter: blur(12px);
}

.home-scene3d__toolbar strong {
  margin-right: 6px;
  font-weight: 700;
}

.home-scene3d__toolbar button {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 32px;
  padding: 0 11px;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: inherit;
  font: inherit;
  font-weight: 650;
  cursor: pointer;
  transition: background var(--dur-1) ease;
}

.home-scene3d__toolbar button > span {
  font-size: 14px;
}
.home-scene3d__toolbar button:hover,
.home-scene3d__toolbar button:focus-visible {
  background: var(--brand-glass-sunken);
  outline: none;
}

.home-scene3d__toolbar.is-furniture {
  padding-left: 4px;
}
.home-scene3d__toolbar button[aria-expanded='true'] {
  color: var(--brand-primary);
  background: var(--brand-glass-sunken);
}

.home-scene3d__hint .is-phone {
  display: none;
}

.home-scene3d__catalogue {
  position: absolute;
  right: 0;
  bottom: calc(100% + 8px);
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 2px;
  width: max-content;
  max-width: calc(100vw - 48px);
  max-height: min(max(200px, 36dvh), 100vw - 152px);
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 6px;
  border: 1px solid var(--brand-line);
  border-radius: 16px;
  background: var(--brand-surface-raised);
  box-shadow: var(--shadow-md);
}

.home-scene3d__catalogue button {
  justify-content: center;
  min-width: 72px;
  min-height: 36px;
  font-size: 12px;
}
.home-scene3d__catalogue.is-list {
  grid-template-columns: 1fr;
  min-width: 200px;
}
.home-scene3d__catalogue.is-list button {
  display: grid;
  justify-content: start;
  gap: 1px;
  min-height: 44px;
  padding: 6px 12px;
  border-radius: 12px;
  text-align: left;
}
.home-scene3d__catalogue.is-list small {
  color: var(--brand-muted);
  font-size: 10px;
  font-weight: 500;
}
.home-scene3d__catalogue.is-list button.is-confirm {
  background: color-mix(in oklab, var(--tone-danger) 12%, transparent);
  color: var(--tone-danger);
}

.toolbar-enter-active {
  transition:
    opacity var(--dur-2) ease,
    translate var(--dur-3) var(--ease-spring);
}
.toolbar-leave-active {
  transition:
    opacity var(--dur-1) ease,
    translate var(--dur-2) ease;
}
.toolbar-enter-from,
.toolbar-leave-to {
  opacity: 0;
  translate: 0 8px;
}

.home-scene3d__hint {
  position: absolute;
  bottom: 12px;
  left: 16px;
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  padding: 6px 11px;
  border-radius: 999px;
  background: var(--brand-glass);
  color: var(--brand-muted);
  font-size: 11px;
  font-weight: 600;
  pointer-events: none;
  backdrop-filter: blur(10px);
}

@keyframes hotspot-pulse {
  50% {
    box-shadow: 0 0 0 11px rgba(var(--brand-focus-rgb), 0.06);
  }
}

.gesture-hint-leave-active {
  transition: opacity 220ms ease-out;
}
.gesture-hint-leave-to {
  opacity: 0;
}

.home-scene3d__hint.is-edit {
  background: var(--brand-glass-strong);
  box-shadow: var(--shadow-sm);
  color: var(--brand-ink);
  font-size: 11px;
  animation: none;
}

@media (max-width: 720px), (max-width: 960px) and (pointer: coarse) {
  .home-scene3d {
    max-height: max(320px, 100dvh - 280px);
    aspect-ratio: 1 / 1;
    border-radius: 22px;
  }
  .home-scene3d__toolbar {
    left: 8px;
    right: 8px;
    bottom: 8px;
    width: fit-content;
    max-width: calc(100% - 16px);
    margin-inline: auto;
    overflow-x: auto;
    scrollbar-width: none;
    padding: 4px;
  }
  .home-scene3d__toolbar button {
    flex: none;
    min-height: 36px;
    padding: 0 10px;
    white-space: nowrap;
  }
  .home-scene3d__toolbar strong {
    display: none;
  }
  /* Avoid 7 giant overlapping pills on small screens while editing; keep compact pins and expand the active one. */
  .is-editing .home-scene3d__hotspot:not([data-selected='true']):not([data-dragging='true']):not(:focus-visible) .home-scene3d__label {
    opacity: 0;
    transform: translate(-50%, 6px) scale(0.85);
  }
  .is-editing .home-scene3d__hotspot:not([data-selected='true'])::after {
    top: -10px;
    left: -10px;
    width: 20px;
    height: 20px;
    border-width: 2px;
    background: color-mix(in srgb, var(--brand-primary) 26%, var(--brand-glass-strong));
    box-shadow: 0 2px 8px rgba(15, 23, 42, 0.22);
    opacity: 0.92;
    transform: scale(1);
    animation: none;
  }
  .is-editing .home-scene3d__hotspot[data-active='true']:not([data-selected='true'])::after {
    border-color: var(--tone-active);
    background: color-mix(in srgb, var(--tone-active) 28%, var(--brand-glass-strong));
  }
  .scene-life .scene-life__label {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
  .scene-life {
    inset: 8px 8px auto auto;
    flex-wrap: nowrap;
    max-width: calc(100% - 16px);
    overflow-x: auto;
    scrollbar-width: none;
    gap: 2px;
    padding: 3px;
  }
  .scene-life button {
    flex: none;
    min-width: 36px;
    min-height: 36px;
    padding: 0 8px;
  }
  .home-scene3d__hint {
    left: 50%;
    translate: -50% 0;
    white-space: nowrap;
  }
  /* The furniture bar takes the bottom edge on phones. */
  .home-scene3d__hint.is-edit {
    display: none;
  }
  .home-scene3d__hint .is-desktop {
    display: none;
  }
  .home-scene3d__hint .is-phone {
    display: inline;
  }
  .is-drawing .home-scene3d__hint {
    display: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  .home-scene3d__hotspot[data-selected='true']::after,
  .home-scene3d {
    transition: none;
  }
  .toolbar-enter-active,
  .toolbar-leave-active {
    transition: none;
  }
}
.scene-life {
  position: absolute;
  z-index: 4;
  inset: 12px 12px auto auto;
  display: flex;
  max-width: calc(100% - 32px);
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 4px;
  padding: 4px;
  border: 1px solid var(--brand-line);
  border-radius: 24px;
  background: var(--brand-glass-strong);
  box-shadow: var(--shadow-sm);
  backdrop-filter: blur(16px);
}
.scene-life:not(:has(button)) {
  display: none;
}
.scene-life button {
  white-space: nowrap;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  min-height: 34px;
  min-width: 34px;
  padding: 0 10px;
  font: inherit;
  font-size: 12px;
  font-weight: 650;
  background: transparent;
  color: var(--brand-ink);
  border-radius: 20px;
  border: 0;
  cursor: pointer;
}
.bedroom-angles {
  position: absolute;
  z-index: 4;
  bottom: 12px;
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  gap: 3px;
  max-width: calc(100% - 24px);
  overflow-x: auto;
  scrollbar-width: none;
  padding: 4px;
  border: 1px solid var(--brand-line);
  border-radius: 24px;
  background: var(--brand-glass-strong);
  box-shadow: var(--shadow-sm);
  backdrop-filter: blur(16px);
}
.bedroom-angles::-webkit-scrollbar {
  display: none;
}
@media (max-width: 520px) {
  .bedroom-angles button {
    padding: 0 9px;
    font-size: 11px;
  }
}
.bedroom-angles button {
  color: var(--brand-ink);
  font-size: 12px;
  font-weight: 650;
  line-height: 1;
  padding: 0 14px;
  height: 32px;
  background: transparent;
  cursor: pointer;
  border: 0;
  border-radius: 18px;
  white-space: nowrap;
}
.bedroom-angles button:hover {
  background: var(--brand-glass-sunken);
}
.bedroom-angles button[aria-pressed='true'] {
  color: var(--ylf-c-text-on-accent);
  background: var(--brand-primary);
}
.bedroom-angles button:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.bedroom-angles__sep {
  width: 1px;
  height: 16px;
  align-self: center;
  margin: 0 2px;
  background: var(--brand-line);
}
.bedroom-angles__forms,
.home-scene3d__form-group {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}
.home-scene3d__form-group button {
  padding-inline: 10px;
}
.home-scene3d__form-group button[aria-pressed='true'] {
  color: var(--ylf-c-text-on-accent);
  background: var(--brand-primary);
}
.bedroom-angles ~ .home-scene3d__hint {
  display: none;
}
.scene-life:has(.light-switch) .home-scene3d__reset-view span:last-child {
  display: none;
}
.scene-life .light-switch[aria-expanded='true'] {
  color: var(--brand-primary);
  background: var(--brand-glass-sunken);
}
@media (max-width: 1200px) {
  .scene-life:has(.light-switch) {
    gap: 2px;
  }
  .scene-life:has(.light-switch) button {
    padding: 0 7px;
  }
}
@media (max-width: 390px) {
  .scene-life:has(.light-switch) button {
    padding: 0 4px;
  }
  .scene-life:has(.home-scene3d__reset-view) .light-switch span {
    display: none;
  }
}
.scene-life button:hover {
  background: var(--brand-glass-sunken);
}
.scene-life button[aria-pressed='true'] {
  background: var(--brand-primary);
  color: var(--ylf-c-text-on-accent);
}
.scene-life button:focus-visible {
  outline-offset: -2px;
}
.scene-life i,
.home-scene3d__reset-view span:first-child {
  font-size: 16px;
}
@media (max-width: 1120px) {
  .home-scene3d__reset-view span:last-child {
    display: none;
  }
}
@media (max-width: 600px) {
  .scene-life .scene-life__label {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
}
.is-walking .home-scene3d__canvas {
  cursor: pointer;
}
.walk-hud {
  position: absolute;
  z-index: 5;
  left: 16px;
  bottom: 16px;
  display: flex;
  flex-direction: column-reverse;
  align-items: flex-start;
  gap: 6px;
  pointer-events: none;
}
.walk-controls {
  display: flex;
  align-items: flex-end;
  gap: 8px;
}
.walk-actions {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
  pointer-events: auto;
}
.walk-action-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 36px;
  padding: 0 12px;
  border: 1px solid var(--brand-line);
  border-radius: 999px;
  background: color-mix(in srgb, var(--brand-glass-strong) 92%, transparent);
  box-shadow: var(--shadow-sm);
  color: var(--brand-ink);
  font: inherit;
  font-size: 12px;
  font-weight: 650;
  white-space: nowrap;
  cursor: pointer;
  backdrop-filter: blur(12px);
  transition: transform 120ms ease, background 120ms ease;
}
.walk-action-btn:hover {
  background: var(--brand-glass-sunken);
}
.walk-action-btn:active {
  transform: scale(0.95);
}
.walk-action-btn.is-interact {
  border-color: color-mix(in srgb, var(--brand-primary) 55%, var(--brand-line));
  background: color-mix(in srgb, var(--brand-primary) 16%, var(--brand-glass-strong));
  color: var(--brand-primary);
}
.walk-action-btn kbd {
  padding: 1px 5px;
  border-radius: 5px;
  background: color-mix(in srgb, var(--brand-ink) 10%, transparent);
  font-family: inherit;
  font-size: 10px;
  font-weight: 600;
  line-height: 1.3;
  opacity: 0.78;
}
.walk-joy {
  position: relative;
  width: 104px;
  height: 104px;
  border-radius: 50%;
  border: 1px solid var(--brand-line);
  background: color-mix(in srgb, var(--brand-glass-strong) 84%, transparent);
  box-shadow: var(--shadow-md);
  backdrop-filter: blur(14px);
  pointer-events: auto;
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
  cursor: grab;
}
.walk-joy:active {
  cursor: grabbing;
}
.walk-joy__knob {
  position: absolute;
  top: 50%;
  left: 50%;
  width: 40px;
  height: 40px;
  margin: -20px 0 0 -20px;
  border-radius: 50%;
  border: 1.5px solid color-mix(in srgb, var(--brand-primary) 55%, #fff);
  background: color-mix(in srgb, var(--brand-primary) 82%, #fff);
  box-shadow: 0 4px 14px rgba(var(--brand-focus-rgb), 0.35);
  pointer-events: none;
  will-change: transform;
}
.walk-joy__arrow {
  position: absolute;
  width: 6px;
  height: 6px;
  border-top: 1.5px solid var(--brand-muted);
  border-left: 1.5px solid var(--brand-muted);
  opacity: 0.6;
  pointer-events: none;
}
.walk-joy__arrow.is-up {
  top: 10px;
  left: 50%;
  transform: translateX(-50%) rotate(45deg);
}
.walk-joy__arrow.is-down {
  bottom: 10px;
  left: 50%;
  transform: translateX(-50%) rotate(-135deg);
}
.walk-joy__arrow.is-left {
  left: 10px;
  top: 50%;
  transform: translateY(-50%) rotate(-45deg);
}
.walk-joy__arrow.is-right {
  right: 10px;
  top: 50%;
  transform: translateY(-50%) rotate(135deg);
}
.walk-hud__hint {
  margin: 0;
  padding: 5px 10px;
  border: 1px solid var(--brand-line);
  border-radius: 999px;
  background: var(--brand-glass-strong);
  box-shadow: var(--shadow-sm);
  color: var(--brand-muted);
  font-size: 11px;
  font-weight: 600;
  white-space: nowrap;
  backdrop-filter: blur(12px);
}
.walk-hud__hint .is-phone {
  display: none;
}
.walk-exit-btn {
  display: none;
  position: absolute;
  z-index: 6;
  top: calc(10px + var(--safe-top, env(safe-area-inset-top, 0px)));
  left: max(12px, var(--safe-left, env(safe-area-inset-left, 0px)));
  align-items: center;
  gap: 4px;
  min-height: 44px;
  padding: 0 12px 0 10px;
  border: 1px solid var(--brand-line);
  border-radius: 999px;
  background: color-mix(in srgb, var(--brand-glass-strong) 92%, transparent);
  box-shadow: var(--shadow-sm);
  color: var(--brand-ink);
  font: inherit;
  font-size: 13px;
  font-weight: 650;
  cursor: pointer;
  backdrop-filter: blur(14px);
  touch-action: manipulation;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
}
.walk-exit-btn i {
  font-size: 16px;
}
.walk-action-btn {
  touch-action: manipulation;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
}
.walk-joy {
  -webkit-touch-callout: none;
}
@media (min-width: 961px) {
  .home-scene3d.is-walking:has(.bedroom-angles) .walk-hud {
    bottom: 72px;
  }
}
@media (min-width: 961px) and (max-width: 1260px) {
  .home-scene3d.is-walking:has(.bedroom-angles) .walk-hud {
    bottom: 122px;
  }
}
@media (max-width: 720px), (max-width: 960px) and (pointer: coarse) {
  .walk-exit-btn {
    display: inline-flex;
  }
  .walk-hud {
    inset: 0;
    display: block;
    pointer-events: none;
  }
  .walk-controls {
    position: absolute;
    inset: 0;
    display: block;
    pointer-events: none;
  }
  .walk-joy {
    position: absolute;
    left: max(14px, var(--safe-left, env(safe-area-inset-left, 0px)));
    bottom: calc(16px + var(--safe-bottom, env(safe-area-inset-bottom, 0px)));
    width: 92px;
    height: 92px;
  }
  .walk-joy__knob {
    width: 36px;
    height: 36px;
    margin: -18px 0 0 -18px;
  }
  .walk-actions {
    position: absolute;
    right: max(14px, var(--safe-right, env(safe-area-inset-right, 0px)));
    bottom: calc(16px + var(--safe-bottom, env(safe-area-inset-bottom, 0px)));
    align-items: flex-end;
    gap: 8px;
  }
  .walk-action-btn {
    min-width: 44px;
    min-height: 44px;
    height: 44px;
    padding: 0 15px;
    font-size: 13px;
  }
  .walk-action-btn .is-desktop {
    display: none;
  }
  .walk-hud__hint {
    display: none;
  }
  .is-walking .bedroom-angles {
    top: calc(58px + var(--safe-top, env(safe-area-inset-top, 0px)));
    bottom: auto;
    left: 50%;
    right: auto;
    transform: translateX(-50%);
  }
}
</style>

<style>
/* Unscoped to prevent Vite/Vue scoped CSS from stripping descendants after :global(...) */
html[data-yunle-app] .home-scene3d .walk-exit-btn {
  display: inline-flex;
}
html[data-yunle-app] .home-scene3d .walk-hud,
html[data-yunle-app] .home-scene3d.is-walking:has(.bedroom-angles) .walk-hud {
  inset: 0;
  bottom: 0;
  display: block;
  pointer-events: none;
}
html[data-yunle-app] .home-scene3d .walk-controls {
  position: absolute;
  inset: 0;
  display: block;
  pointer-events: none;
}
html[data-yunle-app] .home-scene3d .walk-joy {
  position: absolute;
  left: max(14px, var(--safe-left, env(safe-area-inset-left, 0px)));
  bottom: calc(16px + var(--safe-bottom, env(safe-area-inset-bottom, 0px)));
}
html[data-yunle-app] .home-scene3d .walk-actions {
  position: absolute;
  right: max(14px, var(--safe-right, env(safe-area-inset-right, 0px)));
  bottom: calc(16px + var(--safe-bottom, env(safe-area-inset-bottom, 0px)));
  align-items: flex-end;
  gap: 8px;
}
html[data-yunle-app] .home-scene3d .walk-action-btn {
  min-width: 44px;
  min-height: 44px;
  height: 44px;
  padding: 0 15px;
  font-size: 13px;
}
html[data-yunle-app] .home-scene3d .walk-action-btn .is-desktop {
  display: none;
}
html[data-yunle-app] .home-scene3d .walk-hud__hint {
  display: none;
}
html[data-yunle-app] .home-scene3d.is-walking .bedroom-angles {
  top: calc(58px + var(--safe-top, env(safe-area-inset-top, 0px)));
  bottom: auto;
  left: 50%;
  right: auto;
  transform: translateX(-50%);
}
</style>

