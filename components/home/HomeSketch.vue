<script setup lang="ts">
import type { CustomFloorplanDocument, FurnitureKind, HomePoint } from '~/types'
import type { Sketch } from '~/utils/sketch'
import { computed, onUnmounted, ref, shallowRef, useTemplateRef, watch } from 'vue'
import { FURNITURE_KINDS } from '~/constants/furniture'
import { bounds, canEditPlanInSketch, changeRoom, collision, describeSketch, doorAt, fromPlan, newPiece, place, sizeOf, sketchError, toPlan } from '~/utils/sketch'
import { doorTitle, overlapsDoor, positionDoor, removeOpening, reviewChanges, slidingPanel } from '~/utils/sketch-review'
import { compileCustomFloorplan } from '~/utils/floorplan'
import { MAX_CUSTOM_FLOORPLANS, registerCustomFloorplan } from '~/utils/floorplan-registry'

const props = defineProps<{ plans: CustomFloorplanDocument[], active: string }>()
const emit = defineEmits<{ apply: [id: string, name: string, receipt?: string] }>()
const uid = () => 'draw-' + crypto.randomUUID().slice(0, 12)
const blank = (): Sketch => ({ id: uid(), name: '我的小家', description: '', rooms: [], furniture: [], doors: [] })
const choices = computed(() => props.plans.filter(canEditPlanInSketch))
const storageKey = 'yun-home:drawing:v1:' + props.active
const message = ref('')
function initial() {
  const active = choices.value.find(p => p.id === props.active)
  try {
    const cached = JSON.parse(localStorage.getItem(storageKey) ?? 'null')
    if (cached && Array.isArray(cached.rooms) && Array.isArray(cached.furniture) && Array.isArray(cached.doors))
      return cached as Sketch
    if (active)
      return fromPlan(active)
  }
  catch { message.value = '无法读取本地草稿' }
  return blank()
}
const doc = ref<Sketch>(initial())
doc.value.doors.forEach((d, i) => { d.key ??= 'door-' + i })
// The private desktop preview advertises its own same-origin, loopback-only archive.
const archive = import.meta.client && location.hostname === '127.0.0.1' && !!document.querySelector('meta[name="home-local-review"]')
const saving = ref(false)
const numbered = ref(false)

interface UnderlayImage {
  url: string
  naturalW: number
  naturalH: number
  widthCm: number
  x: number
  y: number
  opacity: number
  visible: boolean
}
const underlay = shallowRef<UnderlayImage | null>(null)
const underlayInput = useTemplateRef<HTMLInputElement>('underlayInput')
const underlayHeightCm = computed(() => underlay.value
  ? Math.round(underlay.value.widthCm * (underlay.value.naturalH / Math.max(1, underlay.value.naturalW)))
  : 0)

function clearUnderlay() {
  if (underlay.value?.url)
    URL.revokeObjectURL(underlay.value.url)
  underlay.value = null
}

onUnmounted(clearUnderlay)

function triggerUnderlay() {
  if (underlay.value) {
    underlay.value = { ...underlay.value, visible: !underlay.value.visible }
    return
  }
  underlayInput.value?.click()
}

function onUnderlayChange(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file)
    return
  if (!file.type.startsWith('image/')) {
    message.value = '请选择 PNG / JPG / WebP 格式的户型底图'
    return
  }
  const url = URL.createObjectURL(file)
  const img = new Image()
  img.onload = () => {
    clearUnderlay()
    const b = doc.value.rooms.length ? bounds(doc.value.rooms) : null
    const widthCm = b ? Math.max(400, Math.min(1800, Math.round(b.width))) : 900
    const cx = b ? b.x + b.width / 2 : 450
    const cy = b ? b.y + b.height / 2 : 300
    underlay.value = {
      url,
      naturalW: img.naturalWidth || 1000,
      naturalH: img.naturalHeight || 750,
      widthCm,
      x: cx,
      y: cy,
      opacity: 0.42,
      visible: true,
    }
    if (!b) {
      const h = Math.round(widthCm * ((img.naturalHeight || 750) / Math.max(1, img.naturalWidth || 1000)))
      board.value = { x: cx - widthCm / 2 - 80, y: cy - h / 2 - 80, width: widthCm + 160, height: h + 160 }
    }
    message.value = '已导入户型底图，可调透明度与底图总宽后对照描边'
  }
  img.onerror = () => {
    URL.revokeObjectURL(url)
    message.value = '无法读取该底图，请更换图片'
  }
  img.src = url
}

function updateUnderlay(patch: Partial<UnderlayImage>) {
  if (underlay.value)
    underlay.value = { ...underlay.value, ...patch }
}

function centerUnderlay() {
  if (!underlay.value)
    return
  const b = doc.value.rooms.length ? bounds(doc.value.rooms) : { x: 0, y: 0, width: 900, height: 600 }
  updateUnderlay({ x: b.x + b.width / 2, y: b.y + b.height / 2 })
}
const baseline = computed(() => {
  const plan = choices.value.find(p => p.id === (doc.value.sourceId ?? doc.value.id))
  return plan ? fromPlan(plan) : null
})
const changes = computed(() => baseline.value ? reviewChanges(baseline.value, doc.value) : [])
const summary = computed(() => doc.value.name + '（厘米）\n' + changes.value.join('\n'))
const roomTypes = ['开间', '客厅', '卧室', '厨房', '卫生间', '阳台', '玄关', '书房', '走廊']
const kinds: FurnitureKind[] = ['bed', 'sofa', 'desk', 'wardrobe', 'coffee-table', 'tv-panel', 'counter', 'fridge', 'toilet', 'shower', 'bathtub', 'vanity', 'washer', 'sliding-door', 'radiator', 'nightstand', 'dining-table', 'console', 'plant', 'moving-box', 'bay-seat', 'rug', 'floor-lamp', 'laundry']
const svg = useTemplateRef<SVGSVGElement>('board')
type Mode = 'move' | 'room' | 'door' | 'window' | 'item'
const tools = [
  ['move', 'i-carbon-cursor-1', '校对'], ['room', 'i-carbon-shape-except', '画房间'],
  ['door', 'i-carbon-exit', '加门'], ['window', 'i-carbon-grid', '窗户'], ['item', 'i-carbon-chair', '家具'],
] as const
const mode = ref<Mode>(doc.value.rooms.length ? 'move' : 'room')
const roomType = ref('开间')
const kind = ref<FurnitureKind>('bed')
const selected = ref('')
const doorIndex = ref(-1)
const door = computed(() => doc.value.doors[doorIndex.value])
const doorFocus = computed(() => !!door.value || mode.value === 'door')
const transfer = ref(false)
function selectDoor(i: number) {
  mode.value = 'move'
  selected.value = ''
  doorIndex.value = i
  transfer.value = false
  message.value = ''
}
function chooseMode(id: Mode) {
  selectDoor(-1)
  mode.value = id
}
function adjustDoor(shift: number, width?: number) {
  const d = door.value
  if (!d)
    return
  if (width !== undefined && (!Number.isFinite(width) || width < 50 || width > 600)) {
    message.value = '门宽可设为 50 至 600 厘米'
    return
  }
  const dest = { x: d.x + (d.vertical ? 0 : shift), y: d.y + (d.vertical ? shift : 0) }
  edit(() => {
    const error = positionDoor(doc.value, doorIndex.value, dest, { width: width && Math.round(width) })
    const next = door.value!
    if (error || (shift && next.x === d.x && next.y === d.y))
      message.value = error || '已到墙角，可向另一侧移动'
  })
}
function eraseDoor() {
  edit(() => removeOpening(doc.value, doorIndex.value))
  selectDoor(-1)
}
const piece = computed(() => doc.value.furniture.find(f => f.id === selected.value))
const room = computed(() => doc.value.rooms.find(r => r.id === selected.value))
const issue = computed(() => sketchError(doc.value))
const total = computed(() => doc.value.rooms.reduce((n, r) => n + r.width * r.height, 0) / 10000)
const exists = computed(() => choices.value.some(p => p.id === doc.value.id))
const history = ref<string[]>([])
const future = ref<string[]>([])
const share = ref('')
const snapshot = () => JSON.stringify(doc.value)
const board = ref({ x: 0, y: 0, width: 800, height: 600 })
const viewBox = computed(() => Object.values(board.value).join(' '))
const unit = computed(() => Math.max(board.value.width / 750, board.value.height / 520))
function fit(margin = 80) {
  const b = doc.value.rooms.length ? bounds(doc.value.rooms) : { x: 0, y: 0, width: 600, height: 400 }
  board.value = { x: b.x - margin, y: b.y - margin, width: b.width + 2 * margin, height: b.height + 2 * margin }
}
fit()
watch(doc, () => { share.value = ''; message.value = '' }, { deep: true, flush: 'sync' })
function remember(before: string) {
  if (snapshot() === before)
    return
  history.value = [...history.value.slice(-39), before]
  future.value = []
  cache()
}
function cache() {
  try { localStorage.setItem(storageKey, snapshot()) }
  catch { message.value = '无法暂存，请下载户型备份' }
}
function edit(fn: () => void) {
  const before = snapshot()
  fn()
  remember(before)
}
function step(undo: boolean) {
  const target = (undo ? history : future).value.pop()
  if (!target)
    return
  ;(undo ? future : history).value.push(snapshot())
  doc.value = JSON.parse(target)
  selectDoor(-1)
  cache()
  fit()
}
function load(id: string) {
  const plan = choices.value.find(p => p.id === id)
  try {
    edit(() => { doc.value = plan ? fromPlan(plan) : blank() })
    chooseMode(plan ? 'move' : 'room')
    fit()
  }
  catch { message.value = '该图含复杂墙线，请使用 JSON 编辑' }
}
function copyDrawing() {
  edit(() => {
    doc.value.sourceId ??= doc.value.id
    doc.value.id = uid()
    doc.value.name = doc.value.name.slice(0, 27) + ' 副本'
  })
  message.value = '已创建副本，改名后保存即可'
}
function startRoom() {
  const b = doc.value.rooms.length ? bounds(doc.value.rooms) : null
  const r = { id: uid(), name: roomType.value, x: b ? b.x + b.width : 0, y: b?.y ?? 0, width: 300, height: 300, tiled: /卫|厨|阳台/.test(roomType.value) }
  edit(() => doc.value.rooms.push(r))
  selected.value = r.id
  mode.value = 'move'
  fit()
}
function point(e: PointerEvent) {
  const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.value!.getScreenCTM()!.inverse())
  return { x: Math.round(p.x / 10) * 10, y: Math.round(p.y / 10) * 10 }
}
function near(n: number, axis: 'x' | 'y', except = '') {
  const lines = doc.value.rooms.filter(r => r.id !== except).flatMap(r => [r[axis], r[axis] + (axis === 'x' ? r.width : r.height)])
  return lines.find(v => Math.abs(v - n) < 9) ?? n
}
const drag = shallowRef<{ before: string, start: HomePoint, action: 'create' | 'move' | 'resize' | 'door', pointer: number, invalid?: string }>()
function down(e: PointerEvent) {
  if (!e.isPrimary || e.button !== 0 || drag.value)
    return
  const p = point(e)
  const r = doc.value.rooms.find(r => p.x >= r.x && p.y >= r.y && p.x <= r.x + r.width && p.y <= r.y + r.height)
  const target = (e.target as Element).closest<SVGElement>('[data-id], [data-door]')?.dataset
  if (transfer.value && door.value) {
    edit(() => {
      const error = positionDoor(doc.value, doorIndex.value, p)
      if (error)
        message.value = error
      else transfer.value = false
    })
    return
  }
  if (mode.value === 'move' || mode.value === 'door') {
    const index = target?.door != null ? Number(target.door) : doc.value.doors.findIndex(d =>
      target?.id && slidingPanel(doc.value, d)?.id === target.id)
    if (index >= 0) {
      selectDoor(index)
      svg.value!.setPointerCapture(e.pointerId)
      drag.value = { before: snapshot(), start: p, action: 'door', pointer: e.pointerId }
      return
    }
    doorIndex.value = -1
  }
  if (mode.value === 'door') {
    const opening = doorAt(doc.value.rooms, p)
    if (!opening || overlapsDoor(doc.value, opening)) {
      message.value = opening ? '这里已有门，请错开位置' : '请点在墙边，避开角落'
      return
    }
    edit(() => doc.value.doors.push({ ...opening, key: uid() }))
    selectDoor(doc.value.doors.length - 1)
    return
  }
  if (mode.value === 'item' || mode.value === 'window') {
    if (!r) {
      message.value = '请点在房间内'
      return
    }
    const f = newPiece(uid(), mode.value === 'window' ? 'window' : kind.value, r, p)
    edit(() => doc.value.furniture.push(f))
    selected.value = f.id
    mode.value = 'move'
    return
  }
  const before = snapshot()
  if (mode.value === 'room') {
    p.x = near(p.x, 'x')
    p.y = near(p.y, 'y')
    selected.value = uid()
    doc.value.rooms.push({ ...p, id: selected.value, name: roomType.value, width: 0, height: 0, tiled: /卫|厨|阳台/.test(roomType.value) })
  }
  else {
    const previous = selected.value
    selected.value = target?.id ?? r?.id ?? ''
    if (!selected.value || (room.value && previous !== selected.value))
      return
  }
  svg.value!.setPointerCapture(e.pointerId)
  drag.value = { before, start: p, action: mode.value === 'room' ? 'create' : target?.resize ? 'resize' : 'move', pointer: e.pointerId }
}
function move(e: PointerEvent) {
  const d = drag.value
  if (!d || e.pointerId !== d.pointer)
    return
  const p = point(e)
  const orig: Sketch = JSON.parse(d.before)
  const dx = p.x - d.start.x
  const dy = p.y - d.start.y
  if (d.action === 'door') {
    const old = orig.doors[doorIndex.value]!
    d.invalid = (dx || dy) ? positionDoor(orig, doorIndex.value, { x: old.x + dx, y: old.y + dy }) : ''
    doc.value = orig
    message.value = d.invalid
    return
  }
  if (d.action === 'create' && room.value) {
    const x = near(p.x, 'x', selected.value)
    const y = near(p.y, 'y', selected.value)
    Object.assign(room.value, { x: Math.min(d.start.x, x), y: Math.min(d.start.y, y), width: Math.abs(x - d.start.x), height: Math.abs(y - d.start.y) })
  }
  else if (piece.value) {
    const f = orig.furniture.find(f => f.id === selected.value)!
    const dest = orig.rooms.find(r => p.x >= r.x && p.y >= r.y && p.x < r.x + r.width && p.y < r.y + r.height) ?? orig.rooms.find(r => r.id === f.roomId)!
    place(piece.value, dest, f.planX + dx, f.planY + dy)
  }
  else if (room.value) {
    const r = orig.rooms.find(r => r.id === selected.value)!
    const next = d.action === 'resize'
      ? { ...r, width: Math.max(60, near(r.x + r.width + dx, 'x', r.id) - r.x), height: Math.max(60, near(r.y + r.height + dy, 'y', r.id) - r.y) }
      : { ...r, x: near(r.x + dx, 'x', r.id), y: near(r.y + dy, 'y', r.id) }
    changeRoom(orig, r, next)
    doc.value = orig
  }
}
function end(e: PointerEvent) {
  const d = drag.value
  if (!d || e.pointerId !== d.pointer)
    return
  drag.value = undefined
  if (d.invalid || e.type === 'pointercancel') {
    doc.value = JSON.parse(d.before)
    message.value = d.invalid || '已取消'
    return
  }
  if (room.value && (room.value.width < 60 || room.value.height < 60 || collision(room.value, doc.value.rooms))) {
    doc.value = JSON.parse(d.before)
    message.value = '房间不能重叠，每边至少 60 厘米'
    return
  }
  remember(d.before)
  mode.value = 'move'
}
function resize(axis: 'width' | 'height', value: number) {
  const r = room.value
  const f = piece.value
  if (!Number.isFinite(value) || value <= 0)
    return
  edit(() => {
    if (r)
      changeRoom(doc.value, r, { ...r, [axis]: Math.min(3000, Math.max(60, Math.round(value))) })
    if (f) {
      f[axis === 'width' ? 'w' : 'd'] = Math.max(10, Math.min(1000, value)) / 100
      place(f, doc.value.rooms.find(r => r.id === f.roomId)!, f.planX, f.planY)
    }
  })
  if (r)
    fit()
}
function rotate() {
  const f = piece.value
  if (!f)
    return
  edit(() => {
    f.rotation = ((f.rotation ?? 0) + 90) % 360
    place(f, doc.value.rooms.find(r => r.id === f.roomId)!, f.planX, f.planY)
  })
}
function remove() {
  const id = selected.value
  edit(() => {
    const r = room.value
    if (r) {
      doc.value.rooms = doc.value.rooms.filter(v => v.id !== id)
      doc.value.doors = doc.value.doors.filter(d => doc.value.rooms.some(a => d.vertical
        ? (d.x === a.x || d.x === a.x + a.width) && d.y >= a.y && d.y <= a.y + a.height
        : (d.y === a.y || d.y === a.y + a.height) && d.x >= a.x && d.x <= a.x + a.width))
    }
    doc.value.furniture = doc.value.furniture.filter(f => f.roomId !== id && f.id !== id && f.on !== id)
    selected.value = ''
  })
}
async function finish(action: 'download' | 'share' | 'delta' | 'apply') {
  if (saving.value)
    return
  if (action === 'delta') {
    const text = summary.value
    try {
      await navigator.clipboard.writeText(text)
      message.value = '已复制本次改动，无需再发整张图'
    }
    catch { share.value = text }
    return
  }
  try {
    if (action === 'share' && !doc.value.rooms.length && doc.value.description.trim()) {
      share.value = doc.value.name + ' · ' + doc.value.description
      try {
        await navigator.clipboard.writeText(share.value)
        message.value = '已复制口述记录'
        share.value = ''
      }
      catch { message.value = '选中记录即可手动复制' }
      return
    }
    const plan = toPlan(doc.value)
    if (action === 'share') {
      const text = describeSketch(doc.value)
      try {
        await navigator.clipboard.writeText(text)
        message.value = '已复制尺寸和位置，可以直接发给我'
      }
      catch { share.value = text }
      return
    }
    if (action === 'download') {
      const a = document.createElement('a')
      a.href = URL.createObjectURL(new Blob([JSON.stringify(plan, null, 2)], { type: 'application/json' }))
      a.download = plan.name + '.json'
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 1000)
      return
    }
    let receipt: string | undefined
    if (archive) {
      const check = compileCustomFloorplan(plan)
      if (!check.ok) {
        message.value = check.errors[0]!
        return
      }
      if (!props.plans.some(p => p.id === plan.id) && props.plans.length >= MAX_CUSTOM_FLOORPLANS) {
        message.value = '最多保存 ' + MAX_CUSTOM_FLOORPLANS + ' 套自定义户型'
        return
      }
      saving.value = true
      try {
        const response = await fetch('/__home/reviews', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ plan, changes: changes.value.length ? summary.value : plan.name }),
        })
        if (!response.ok)
          throw new Error()
        receipt = (await response.json()).id
      }
      catch {
        message.value = '本机存档失败，草稿仍在。请下载图纸备份'
        return
      }
      finally { saving.value = false }
    }
    const result = registerCustomFloorplan(plan)
    if (!result.ok) {
      message.value = result.errors[0]!
      return
    }
    try { localStorage.removeItem(storageKey) }
    catch { /* Private browsing may block storage. */ }
    emit('apply', plan.id, plan.name, receipt)
  }
  catch (error) { message.value = (error as Error).message }
}
const tip = computed(() => ({
  move: transfer.value ? '点目标墙放下门，点「取消换墙」退出' : door.value ? '拖门贴墙，或用箭头每次移 10 厘米' : room.value ? '拖房间移动，拉右下角改变大小' : piece.value ? '拖家具移动，蓝线标记背面' : '拖绿点移门，拖家具摆放。先点选房间再移动',
  room: '按住拖出房间，贴边自动对齐',
  door: '点空墙加门，点已有的门可以微调',
  window: '点房间内靠墙的位置放窗',
  item: '选家具，再点房间放下',
}[mode.value]))
</script>

<template>
  <div class="drawing" :inert="saving">
    <div class="drawing-tools">
      <button v-for="[id, icon, label] of tools" :key="id" type="button" :aria-pressed="mode === id" @click="chooseMode(id)">
        <i :class="icon" />{{ label }}
      </button>
      <span />
      <button type="button" :aria-pressed="Boolean(underlay?.visible)" title="导入户型底图用于临摹" @click="triggerUnderlay"><i class="i-carbon-image" />底图</button>
      <input ref="underlayInput" type="file" class="sr-only" accept="image/*" aria-label="导入户型底图" @change="onUnderlayChange">
      <button type="button" :aria-pressed="numbered" title="显示校对编号" @click="numbered = !numbered"><i class="i-carbon-hashtag" />编号</button>
      <button type="button" :disabled="!history.length" title="撤销" aria-label="撤销" @click="step(true)"><i class="i-carbon-undo" /></button>
      <button type="button" :disabled="!future.length" title="重做" aria-label="重做" @click="step(false)"><i class="i-carbon-redo" /></button>
    </div>
    <div class="drawing-body">
      <div class="paper">
        <svg ref="board" aria-label="户型画布" :viewBox="viewBox" :class="{ cross: mode !== 'move' }" @pointerdown="down" @pointermove="move" @pointerup="end" @pointercancel="end">
          <defs>
            <pattern id="sketch-grid" width="50" height="50" patternUnits="userSpaceOnUse">
              <path d="M0 50 V0 H50" stroke="#cadde8" stroke-width="1.6" fill="none" />
              <circle r="2" fill="#92afc2" />
            </pattern>
          </defs>
          <rect x="-6000" y="-6000" width="12000" height="12000" fill="url(#sketch-grid)" />
          <image
            v-if="underlay && underlay.visible"
            :href="underlay.url"
            :x="underlay.x - underlay.widthCm / 2"
            :y="underlay.y - underlayHeightCm / 2"
            :width="underlay.widthCm"
            :height="underlayHeightCm"
            :opacity="underlay.opacity"
            preserveAspectRatio="none"
            pointer-events="none"
          />
          <g v-for="r in doc.rooms" :key="r.id" :data-id="r.id">
            <rect
              :x="r.x" :y="r.y" :width="r.width" :height="r.height" :fill="r.tiled ? '#daf2ed' : '#fff4dc'" fill-opacity="0.87"
              :stroke="collision(r, doc.rooms) ? '#e5504b' : selected === r.id ? '#087de0' : '#456478'" stroke-width="5" />
            <text v-if="!doorFocus && !doc.furniture.some(f => f.roomId === r.id)" :x="r.x + r.width / 2" :y="r.y + r.height / 2" :font-size="Math.min(unit * 19, r.width / (r.name.length + 1))">{{ r.name }}</text>
            <text v-if="!doorFocus && !doc.furniture.some(f => f.roomId === r.id)" :x="r.x + r.width / 2" :y="r.y + r.height / 2 + 21 * unit" :font-size="Math.min(14 * unit, r.width / 7)" fill="#4f7386">{{ r.width }} × {{ r.height }}</text>
          </g>
          <g v-for="(d, i) in doc.doors" :key="d.key" :data-door="i" :transform="'translate(' + d.x + ' ' + d.y + ') rotate(' + (d.vertical ? 90 : 0) + ')'">
            <rect :x="-d.width / 2" y="-4" :width="d.width" height="8" fill="#fff" />
            <path v-if="d.width > 110" :d="'M' + (-d.width / 2) + ' -5 h' + d.width + ' m0 10 h-' + d.width" stroke="#19947f" stroke-width="2" fill="none" />
            <path v-else :d="'M' + (-d.width / 2) + ' 0 v-' + d.width + ' a' + d.width + ' ' + d.width + ' 0 0 1 ' + d.width + ' ' + d.width" fill="none" stroke="#19947f" stroke-width="2" />
          </g>
          <g v-for="(f, i) in doc.furniture" :key="f.id" :data-id="f.id" :opacity="doorFocus ? 0.26 : 1" :transform="'translate(' + f.planX + ' ' + f.planY + ')'">
            <g :transform="'rotate(' + -(f.rotation ?? 0) + ')'">
              <rect
                :x="-f.w * 50" :y="-f.d * 50" :width="f.w * 100" :height="f.d * 100" rx="5"
                :fill="f.variant === 'orange' ? '#ffb275' : f.variant === 'navy' ? '#9ab3ea' : f.kind === 'window' ? '#9cdefb' : '#f9fcff'"
                :stroke="selected === f.id ? '#007df0' : '#769ab2'" :stroke-width="selected === f.id ? 5 : 2" />
              <rect :x="-f.w * 37" :y="-f.d * 50 + 3" :width="f.w * 74" :height="Math.min(8, f.d * 10)" rx="3" fill="#a6c6da" />
              <path v-if="f.kind === 'bed'" :d="'M' + (-f.w * 49) + ' -40 h' + (f.w * 98)" stroke="#aec8d6" stroke-width="4" />
            </g>
            <text v-if="!doorFocus" y="5" :font-size="Math.min(15 * unit, sizeOf(f).w / (FURNITURE_KINDS[f.kind].name.length + (numbered ? 1 : 0)), sizeOf(f).d * 0.6)">{{ FURNITURE_KINDS[f.kind].name }}{{ numbered ? i + 1 : '' }}</text>
          </g>
          <g v-if="doorFocus" class="door-rooms">
            <text
              v-for="r in doc.rooms" :key="r.id" :x="r.x + r.width / 2" :y="r.y + r.height / 2"
              dominant-baseline="central" :font-size="Math.min(unit * 17, r.width / (r.name.length + 0.6), r.height / 2)">{{ r.name }}</text>
          </g>
          <g v-if="mode === 'move' || mode === 'door'" class="door-handles">
            <g v-for="(d, i) in doc.doors" :key="d.key" :data-door="i" :transform="'translate(' + d.x + ' ' + d.y + ')'" :class="{ picked: doorIndex === i }">
              <title>门{{ i + 1 }} · {{ doorTitle(doc, d) }}</title>
              <path :d="d.vertical ? 'M0 ' + (-d.width / 2) + 'v' + d.width : 'M' + (-d.width / 2) + ' 0h' + d.width" stroke="currentColor" :stroke-width="5 * unit" />
              <circle :r="23 * unit" fill="transparent" />
              <circle :r="(numbered || doorIndex === i ? 12 : 9) * unit" stroke="white" :stroke-width="2 * unit" fill="currentColor" />
              <text :y="4 * unit" :font-size="12 * unit">{{ numbered || doorIndex === i ? i + 1 : d.vertical ? '↕' : '↔' }}</text>
            </g>
          </g>
          <circle v-if="room" :cx="room.x + room.width" :cy="room.y + room.height" :data-id="room.id" data-resize="yes" :r="11 * unit" fill="#087de0" stroke="white" stroke-width="3" style="cursor: nwse-resize" />
        </svg>
        <div v-if="!doc.rooms.length" class="paper-empty">
          <i class="i-carbon-floorplan" />
          <strong>从记得最清楚的房间开始</strong>
          用鼠标或手指拖出一个长方形
        </div>
        <div class="paper-caption"><span>每格 50 cm</span><button type="button" @click="fit(240 * unit)">扩图</button><button type="button" @click="fit()">居中</button></div>
      </div>
      <aside>
        <div v-if="!door" class="row">
          <select v-if="choices.length" aria-label="切换图纸" :value="exists ? doc.id : ''" @change="load(($event.target as HTMLSelectElement).value)">
            <option value="">新图纸</option>
            <option v-for="p in choices" :key="p.id" :value="p.id">{{ p.name }}</option>
          </select>
          <button type="button" @click="load('')">＋ 新建</button>
          <button v-if="exists" type="button" @click="copyDrawing">另存为</button>
        </div>
        <label v-if="!door">户型名称<input aria-label="户型名称" :value="doc.name" maxlength="30" @change="edit(() => doc.name = ($event.target as HTMLInputElement).value)"></label>
        <div v-if="!door" class="summary">{{ doc.rooms.length }} 个房间 · {{ Number(total.toFixed(2)) }} m²</div>
        <div v-if="!door && doc.rooms.length" class="room-list">
          <button v-for="r in doc.rooms" :key="r.id" type="button" :aria-pressed="selected === r.id" @click="chooseMode('move'); selected = r.id">{{ r.name }}</button>
        </div>
        <div class="panel">
          <template v-if="door">
            <strong>门{{ doorIndex + 1 }} · {{ doorTitle(doc, door) }}</strong>
            <div class="row">
              <button type="button" class="soft" @click="adjustDoor(-10)">{{ door.vertical ? '↑' : '←' }} 10 cm</button>
              <button type="button" class="soft" @click="adjustDoor(10)">{{ door.vertical ? '↓' : '→' }} 10 cm</button>
            </div>
            <label class="row">门宽 cm<input aria-label="门宽" type="number" min="50" max="600" :value="door.width" @change="adjustDoor(0, ($event.target as HTMLInputElement).valueAsNumber); ($event.target as HTMLInputElement).value = String(door.width)"></label>
            <button type="button" class="soft" :aria-pressed="transfer" @click="transfer = !transfer; message = ''">{{ transfer ? '取消换墙' : '点墙换位置' }}</button>
            <div class="row">
              <button type="button" class="danger" @click="eraseDoor">删除门</button>
              <button type="button" class="soft" @click="selectDoor(-1)">完成</button>
            </div>
          </template>
          <strong v-else>{{ piece ? FURNITURE_KINDS[piece.kind].name : room ? '房间' : tip }}</strong>
          <template v-if="mode === 'room'">
            <select v-model="roomType" aria-label="房间类型"><option v-for="name in roomTypes" :key="name">{{ name }}</option></select>
            <button class="soft" type="button" @click="startRoom">＋ 加{{ roomType }}</button>
          </template>
          <div v-else-if="mode === 'item'" class="palette">
            <button v-for="k in kinds" :key="k" :aria-pressed="kind === k" type="button" @click="kind = k">{{ FURNITURE_KINDS[k].name }}</button>
          </div>
          <template v-if="room || piece">
            <input v-if="room" aria-label="房间名" :value="room.name" maxlength="18" @change="edit(() => room!.name = ($event.target as HTMLInputElement).value)">
            <div class="row">
              <label>宽 cm<input type="number" aria-label="宽度" :value="room?.width ?? Math.round(piece!.w * 100)" @change="resize('width', ($event.target as HTMLInputElement).valueAsNumber)"></label>
              <label>深 cm<input type="number" aria-label="进深" :value="room?.height ?? Math.round(piece!.d * 100)" @change="resize('height', ($event.target as HTMLInputElement).valueAsNumber)"></label>
            </div>
            <div class="row">
              <button v-if="room" type="button" class="soft" @click="edit(() => room!.tiled = !room!.tiled)">{{ room.tiled ? '换木地板' : '换地砖' }}</button>
              <button v-else type="button" class="soft" @click="rotate">旋转 90°</button>
              <button type="button" @click="remove">删除</button>
            </div>
          </template>
        </div>
        <div v-if="underlay" class="underlay-box">
          <div class="row">
            <strong>临摹底图</strong>
            <button type="button" class="soft" @click="underlayInput?.click()">换图</button>
            <button type="button" @click="clearUnderlay">清除</button>
          </div>
          <label>透明度 {{ Math.round(underlay.opacity * 100) }}%
            <input type="range" min="0.15" max="0.85" step="0.05" :value="underlay.opacity" @input="updateUnderlay({ opacity: ($event.target as HTMLInputElement).valueAsNumber })">
          </label>
          <div class="row">
            <label>底图宽 cm<input type="number" min="200" max="2500" step="20" :value="underlay.widthCm" @change="updateUnderlay({ widthCm: Math.min(2500, Math.max(200, ($event.target as HTMLInputElement).valueAsNumber || 900)) })"></label>
            <button type="button" class="soft" @click="centerUnderlay">居中</button>
          </div>
          <div class="row underlay-nudge">
            <button type="button" class="soft" aria-label="底图左移" @click="updateUnderlay({ x: underlay.x - 20 })">←</button>
            <button type="button" class="soft" aria-label="底图上移" @click="updateUnderlay({ y: underlay.y - 20 })">↑</button>
            <button type="button" class="soft" aria-label="底图下移" @click="updateUnderlay({ y: underlay.y + 20 })">↓</button>
            <button type="button" class="soft" aria-label="底图右移" @click="updateUnderlay({ x: underlay.x + 20 })">→</button>
          </div>
        </div>
        <div v-if="!door && mode === 'move' && doc.doors.length" class="door-list">
          <button v-for="(d, i) in doc.doors" :key="d.key" type="button" @click="selectDoor(i)">
            <b>{{ i + 1 }}</b>{{ doorTitle(doc, d) }}
          </button>
        </div>
        <div v-if="changes.length" class="changes">
          <strong>本次改动 · {{ changes.length }}</strong>
          <div v-for="(line, i) in changes" :key="i">{{ line }}</div>
        </div>
        <label v-if="!door">记得的细节<textarea :value="doc.description" maxlength="80" placeholder="进门左手是沙发，穿过卧室…" @change="edit(() => doc.description = ($event.target as HTMLTextAreaElement).value)" /></label>
        <textarea v-if="share" aria-label="复制描述" :value="share" readonly @focus="($event.target as HTMLTextAreaElement).select()" />
      </aside>
    </div>
    <div class="drawing-foot">
      <small role="status" :class="{ issue: issue && doc.rooms.length }">{{ message || issue || (door || room || piece || mode !== 'move' ? tip : archive ? '图纸与改动只存本机，保存后可用编号反馈' : exists ? '更新会重置 3D 摆放，另存为可保留原图' : '草稿与户型仅保存在当前浏览器，暂不同步云端') }}</small>
      <button v-if="changes.length" type="button" class="soft" @click="finish('delta')">复制改动</button>
      <button v-else type="button" @click="finish('share')">复制描述</button>
      <button type="button" @click="finish('download')">下载图纸</button>
      <button type="button" class="primary" :disabled="!!issue || saving" @click="finish('apply')">{{ saving ? '正在保存' : archive ? '存到本机看 3D' : exists ? '更新并查看 3D' : '保存并查看 3D' }}</button>
    </div>
  </div>
</template>

<style scoped>
.drawing { display: grid; grid-template-rows: auto minmax(0, 1fr) auto; gap: 12px; min-height: 0; font-size: 13px; }
.drawing-tools, .drawing-foot, .row, .paper-caption, button { display: flex; align-items: center; gap: 6px; }
.drawing-tools { padding: 4px; border-radius: 14px; background: var(--brand-glass-sunken); }
.drawing-tools > span, small { flex: 1; }
.drawing button { padding: 8px 11px; border: none; background: transparent; font: inherit; font-weight: 600; white-space: nowrap; cursor: pointer; color: inherit; border-radius: 10px; justify-content: center; }
button i { font-size: 17px; }
.drawing button:hover, .drawing button.soft { background: var(--brand-glass-sunken); }
.drawing button:disabled { opacity: 0.45; cursor: default; }
.drawing button[aria-pressed=true], .drawing button.primary { background: #126cc7; color: white; box-shadow: 0 3px 9px #246dd52b; }
.drawing-body { min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr) 232px; gap: 16px; }
.paper { position: relative; border-radius: 18px; overflow: hidden; background: #eef6fa; color: #31546e; box-shadow: inset 0 0 0 1px #d5e2ea; }
svg { position: absolute; inset: 0; width: 100%; height: 100%; touch-action: none; user-select: none; }
svg [data-id] { cursor: grab; }
svg.cross, svg.cross [data-id] { cursor: crosshair; }
text { fill: #244563; pointer-events: none; font-weight: 620; text-anchor: middle; }
.paper-caption { pointer-events: none; }
.paper-caption button { pointer-events: auto; }
.paper-caption { position: absolute; left: 10px; bottom: 9px; border-radius: 10px; background: #fffffff2; font-size: 12px; padding-left: 10px; }
.paper-caption button { padding: 6px; }
.paper-empty { position: absolute; inset: 0; pointer-events: none; display: grid; place-content: center; justify-items: center; gap: 6px; }
.paper-empty i { font-size: 36px; color: #408ac2; }
.paper-empty strong { font-size: 17px; }
aside { overflow: auto; display: flex; flex-direction: column; gap: 12px; padding: 2px; }
label, .panel { display: grid; gap: 7px; color: var(--brand-muted); font-size: 12px; }
.panel { padding: 14px 0; border-block: 1px solid var(--brand-line); color: var(--brand-ink); font-size: 13px; gap: 10px; }
input, textarea, select { width: 100%; min-width: 0; padding: 8px; border-radius: 9px; border: 1px solid var(--brand-line); background: var(--brand-glass); font: inherit; font-size: 14px; color: var(--brand-ink); }
textarea { resize: vertical; min-height: 74px; }
.room-list { display: flex; flex-wrap: wrap; gap: 4px; }
.room-list button { padding: 4px 7px; border-radius: 7px; background: var(--brand-glass-sunken); font-size: 12px; }
.palette { display: grid; grid-template-columns: repeat(3, 1fr); gap: 3px; }
.palette button { padding: 6px 3px; }
.row > label { min-width: 0; flex: 1; }
.summary, small { font-size: 12px; color: var(--brand-muted); }
.issue { color: var(--tone-danger); }
.door-rooms text { paint-order: stroke; stroke: white; stroke-width: 6; stroke-linejoin: round; }
.door-handles g { color: #008875; cursor: grab; }
.door-handles g.picked { color: #126cc7; }
.door-handles text { fill: white; }
.door-list { display: grid; gap: 2px; }
.door-list button { justify-content: flex-start; text-align: left; white-space: normal; font-size: 12px; padding: 5px; }
.door-list b { color: #007665; background: #d6f5ee; width: 20px; line-height: 20px; border-radius: 50%; text-align: center; }
.changes { padding: 10px 12px; background: var(--brand-glass-sunken); border-radius: 12px; font-size: 12px; line-height: 1.8; overflow-wrap: anywhere; }
.panel .row > button { flex: 1; }
.panel label.row { white-space: nowrap; }
.panel button.danger { color: var(--tone-danger); }
.underlay-box { display: grid; gap: 7px; padding: 10px; border-radius: 12px; background: var(--brand-glass-sunken); font-size: 12px; }
.underlay-box strong { flex: 1; color: var(--brand-ink); }
.underlay-box button { padding: 5px 8px; }
.underlay-nudge button { flex: 1; }
@media (max-width: 720px) {
  .door-list, .changes { grid-column: 1 / -1; }
  .door-list { grid-template-columns: 1fr 1fr; }
  .drawing { gap: 7px; font-size: 12px; }
  .drawing-body { grid-template-columns: 1fr; grid-template-rows: minmax(0, 1.6fr) minmax(0, 1fr); gap: 8px; }
  aside { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; align-content: start; }
  .panel { grid-column: 1 / -1; grid-row: 1; padding: 4px 0; grid-template-columns: repeat(2, minmax(0, 1fr)); align-items: center; }
  .room-list, .panel strong, .palette { grid-column: 1 / -1; }
  .palette { grid-template-columns: repeat(5, 1fr); }
  .drawing button { padding: 8px 9px; min-height: 40px; }
  .drawing-tools { gap: 4px; overflow-x: auto; scrollbar-width: none; justify-content: flex-start; -webkit-overflow-scrolling: touch; }
  .drawing-tools button { flex: none; flex-direction: column; min-width: 48px; gap: 2px; }
  .drawing-tools > span { display: none; }
  .drawing-foot { gap: 6px; justify-content: flex-end; flex-wrap: wrap; }
  small { flex-basis: 100%; }
}
</style>
