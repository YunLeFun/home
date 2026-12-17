import type { CustomFloorplanDocument, CustomFloorplanFurnitureInput, CustomFloorplanRoom, FurnitureKind, HomePoint } from '~/types'
import { FURNITURE_KINDS } from '~/constants/furniture'
import { deriveWallsFromRooms } from './floorplan'

type Room = CustomFloorplanRoom
export type Piece = CustomFloorplanFurnitureInput & { planX: number, planY: number, w: number, d: number }
export interface Door extends HomePoint { vertical: boolean, width: number, key?: string }
export interface Sketch {
  id: string
  name: string
  description: string
  rooms: Room[]
  furniture: Piece[]
  doors: Door[]
  defaultRoomId?: string
  sourceId?: string
}

export function canEditPlanInSketch(plan: CustomFloorplanDocument): boolean {
  if (plan.rooms.some(room => Boolean(room.outline?.length)))
    return false
  for (const wall of plan.walls ?? []) {
    const [a, b] = wall.points
    if (!a || !b || wall.points.length !== 2 || (a.x !== b.x && a.y !== b.y))
      return false
  }
  return true
}

export function fromPlan(plan: CustomFloorplanDocument): Sketch {
  const doors: Door[] = []
  for (const wall of plan.walls ?? []) {
    const [a, b] = wall.points
    if (!a || !b || wall.points.length !== 2 || (a.x !== b.x && a.y !== b.y))
      throw new Error('折线墙请在 JSON 编辑器中修改')
    for (const gap of wall.openings ?? []) {
      const mid = gap.at + gap.width / 2
      doors.push({ key: 'door-' + doors.length, x: a.x + Math.sign(b.x - a.x) * mid, y: a.y + Math.sign(b.y - a.y) * mid, vertical: a.x === b.x, width: gap.width })
    }
  }
  return {
    id: plan.id, name: plan.name, description: plan.description ?? '', defaultRoomId: plan.defaultRoomId,
    rooms: plan.rooms.map(r => ({ ...r })), doors,
    furniture: (plan.furniture ?? []).map(({ x, z, planX, planY, ...f }) => ({
      ...f, planX: planX ?? (x ?? 0) * 100 + plan.width / 2, planY: planY ?? (z ?? 0) * 100 + plan.height / 2,
      w: f.w ?? FURNITURE_KINDS[f.kind].size.w, d: f.d ?? FURNITURE_KINDS[f.kind].size.d,
    })),
  }
}

export function bounds(rooms: Room[]) {
  const x = Math.min(...rooms.map(r => r.x))
  const y = Math.min(...rooms.map(r => r.y))
  return { x, y, width: Math.max(...rooms.map(r => r.x + r.width)) - x, height: Math.max(...rooms.map(r => r.y + r.height)) - y }
}

export function collision(a: Room, rooms: Room[]) {
  return rooms.some(b => b.id !== a.id && a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height)
}

export function sketchError(s: Sketch) {
  if (!s.rooms.length)
    return '拖出第一个房间，或点「加开间」'
  if (s.rooms.length > 16)
    return '最多可以画 16 个房间'
  if (!s.name.trim() || s.rooms.some(r => !r.name.trim()))
    return '请补全户型和房间名称'
  if (s.rooms.some(r => collision(r, s.rooms)))
    return '房间重叠了，拖动房间或调整边长'
  if (s.rooms.some(r => r.width < 60 || r.height < 60))
    return '房间每边至少 60 厘米'
  if (s.furniture.some(f => {
    const r = s.rooms.find(r => r.id === f.roomId)
    const { w, d } = sizeOf(f)
    return !r || f.planX - w / 2 < r.x - 0.01 || f.planY - d / 2 < r.y - 0.01 || f.planX + w / 2 > r.x + r.width + 0.01 || f.planY + d / 2 > r.y + r.height + 0.01
  }))
    return '家具超出房间，请缩小、移动或旋转'
  return ''
}

export function sizeOf(f: Piece) {
  return (f.rotation ?? 0) % 180 ? { w: f.d * 100, d: f.w * 100 } : { w: f.w * 100, d: f.d * 100 }
}

export function place(f: Piece, room: Room, x: number, y: number) {
  const { w, d } = sizeOf(f)
  f.roomId = room.id
  f.planX = Math.min(room.x + room.width - w / 2, Math.max(room.x + w / 2, x))
  f.planY = Math.min(room.y + room.height - d / 2, Math.max(room.y + d / 2, y))
}

export function newPiece(id: string, kind: FurnitureKind, room: Room, point: HomePoint): Piece {
  const size = FURNITURE_KINDS[kind].size
  const f: Piece = { id, kind, roomId: room.id, planX: 0, planY: 0, ...size }
  if (kind === 'window') {
    f.y = 0.92
    f.h = 1.4
  }
  if (kind === 'window' || kind === 'sliding-door') {
    const { x, y } = point
    const distances = [y - room.y, x - room.x, room.y + room.height - y, room.x + room.width - x]
    const side = distances.indexOf(Math.min(...distances))
    f.rotation = side * 90
    f.w = Math.min(f.w, ((side % 2 ? room.height : room.width) - 20) / 100)
    place(f, room, [x, room.x, x, room.x + room.width][side]!, [room.y, y, room.y + room.height, y][side]!)
  }
  else {
    place(f, room, point.x, point.y)
  }
  return f
}

export function changeRoom(s: Sketch, before: Room, after: Room) {
  const index = s.rooms.findIndex(r => r.id === after.id)
  s.rooms[index] = after
  const dx = after.x - before.x
  const dy = after.y - before.y
  for (const f of s.furniture) {
    if (f.roomId === after.id)
      place(f, after, f.planX + dx, f.planY + dy)
  }
  for (const door of s.doors) {
    if (door.x < before.x || door.y < before.y || door.x > before.x + before.width || door.y > before.y + before.height)
      continue
    if (door.vertical && (door.x === before.x || door.x === before.x + before.width)) {
      door.x = after.x + (door.x === before.x ? 0 : after.width)
      door.y += dy
    }
    if (!door.vertical && (door.y === before.y || door.y === before.y + before.height)) {
      door.y = after.y + (door.y === before.y ? 0 : after.height)
      door.x += dx
    }
  }
}

/** One door per tap. Snap to a wall, retaining its absolute position along shared runs. */
export function doorAt(rooms: Room[], p: HomePoint, fixedWidth?: number, stayOn?: Door): Door | undefined {
  const edges = deriveWallsFromRooms(rooms).flatMap(({ points }) => {
    const [a, b] = points
    if (!a || !b)
      return []
    const vertical = a.x === b.x
    // Arrow nudges and width edits stay on this run, even next to a corner or junction.
    if (stayOn && (vertical !== stayOn.vertical || (vertical
      ? stayOn.x !== a.x || stayOn.y < a.y || stayOn.y > b.y
      : stayOn.y !== a.y || stayOn.x < a.x || stayOn.x > b.x)))
      return []
    const len = vertical ? b.y - a.y : b.x - a.x
    if (len < 64 && !fixedWidth)
      return []
    const width = fixedWidth ?? Math.min(86, len - 8)
    if (len < width)
      return []
    const inset = stayOn ? 0 : Math.min(4, (len - width) / 2)
    const mid = Math.min(len - width / 2 - inset, Math.max(width / 2 + inset, vertical ? p.y - a.y : p.x - a.x))
    const door = { x: a.x + (vertical ? 0 : mid), y: a.y + (vertical ? mid : 0), vertical, width }
    return [{ door, distance: Math.hypot(p.x - door.x, p.y - door.y) }]
  }).sort((a, b) => a.distance - b.distance)
  return edges[0] && (stayOn || edges[0].distance < 55) ? edges[0].door : undefined
}

export function toPlan(s: Sketch): CustomFloorplanDocument {
  const error = sketchError(s)
  if (error)
    throw new Error(error)
  const { x, y, width, height } = bounds(s.rooms)
  const rooms = s.rooms.map(r => ({ ...r, shortName: r.name.slice(0, 6), x: r.x - x, y: r.y - y }))
  const walls = deriveWallsFromRooms(rooms)
  for (const wall of walls) {
    delete wall.openings
    const [a, b] = wall.points
    if (!a || !b)
      continue
    const vertical = a.x === b.x
    // Cut the near wall and partitions for the default camera from the southwest.
    if (vertical && a.x !== width && wall.height === 'full')
      wall.height = 'cut'
    for (const door of s.doors) {
      if (door.vertical !== vertical || (vertical ? door.x - x !== a.x : door.y - y !== a.y))
        continue
      const at = (vertical ? door.y - y - a.y : door.x - x - a.x) - door.width / 2
      if (at < 0 || at + door.width > (vertical ? b.y - a.y : b.x - a.x))
        continue
      ;(wall.openings ??= []).push({ at, width: door.width })
    }
    wall.openings?.sort((a, b) => a.at - b.at)
    if (wall.openings?.some((gap, i, all) => i && all[i - 1]!.at + all[i - 1]!.width > gap.at))
      throw new Error('门洞重叠，拖开一点或删除多余的门')
  }
  if (walls.reduce((n, w) => n + (w.openings?.length ?? 0), 0) !== s.doors.length)
    throw new Error('有门洞跨过墙角，请把门拖回墙内')
  return {
    schemaVersion: 1, sketch: true, id: s.id, name: s.name.trim(), description: s.description,
    width: Math.max(160, width), height: Math.max(160, height), defaultRoomId: s.defaultRoomId,
    rooms, walls,
    furniture: s.furniture.map(f => ({ ...f, planX: f.planX - x, planY: f.planY - y })),
  }
}

export function describeSketch(s: Sketch) {
  const plan = toPlan(s)
  return [
    plan.name + ' · ' + plan.width + ' × ' + plan.height + ' cm（左上为原点，向右、向下）',
    s.description,
    ...plan.rooms.map(r => {
      const furniture = plan.furniture!.filter(f => f.roomId === r.id).map(f =>
        FURNITURE_KINDS[f.kind].name + '中心(' + f.planX + ',' + f.planY + ') 朝' + ['下', '右', '上', '左'][(f.rotation ?? 0) / 90])
      return r.name + ' 左上(' + r.x + ',' + r.y + ') ' + r.width + '×' + r.height + ' cm　' + furniture.join('、')
    }),
    ...fromPlan(plan).doors.map(d => (d.vertical ? '竖墙' : '横墙') + '门中心(' + d.x + ',' + d.y + ') 宽' + d.width + ' cm'),
  ].filter(Boolean).join('\n')
}
