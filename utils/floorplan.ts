import type { FurnitureSpec, PlanWall, RoomAccent, Scene3DTemplate } from '~/constants/scene3d'
import type {
  CompiledCustomFloorplan,
  CustomFloorplanDocument,
  CustomFloorplanFurnitureInput,
  CustomFloorplanRoom,
  DeviceKind,
  DevicePlacement,
  FloorplanAiPromptOptions,
  FloorplanCompileResult,
  FurnitureRotation,
  HomePoint,
  HomeRobotRoute,
  HomeSurface,
  HomeTemplate,
} from '~/types'
import { FURNITURE_KINDS, isFurnitureKind, isFurnitureVariant } from '~/constants/furniture'
import { HOME_DEVICES, HOME_DEVICE_ORDER } from '~/constants/home'
import { floorDepth, PLAN3D, planX, planZ, SCENE3D } from '~/utils/scene3d/projection'

export const FLOORPLAN_SCHEMA_VERSION = 1
const RESERVED_TEMPLATE_IDS = new Set(['cloud-apartment', 'studio', 'my-home', 'comfort-suite'])
const VALID_ACCENTS = new Set<RoomAccent>(['warm', 'sky', 'clay'])
const DEFAULT_ACCENT_CYCLE: RoomAccent[] = ['warm', 'sky', 'clay']
const TOP_INSET_M = 0.06
const ROUND_2 = (value: number) => Math.round(value * 100) / 100
const studyWindow = {
  id: 'loft-window', kind: 'window', roomId: 'loft-study', planX: 660, planY: 10, y: 0.88, w: 1.8, h: 1.4,
} satisfies CustomFloorplanFurnitureInput

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function readPoints(value: unknown): HomePoint[] | null {
  if (!Array.isArray(value) || value.length < 2)
    return null
  const points: HomePoint[] = []
  for (const item of value) {
    if (!isRecord(item) || !isFiniteNumber(item.x) || !isFiniteNumber(item.y))
      return null
    points.push({ x: ROUND_2(item.x), y: ROUND_2(item.y) })
  }
  return points
}

function quarterTurn(rotation: number | undefined): FurnitureRotation {
  return (((Math.round((rotation ?? 0) / 90) % 4) + 4) % 4 * 90) as FurnitureRotation
}

function slugId(raw: string, fallback: string) {
  const cleaned = raw.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48)
  return cleaned || fallback
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

function isBalconyRoom(room: Pick<CustomFloorplanRoom, 'id' | 'name'>) {
  return /balcony|terrace|阳台|露台/i.test(`${room.id} ${room.name}`)
}

export function deriveWallsFromRooms(rooms: CustomFloorplanRoom[]): PlanWall[] {
  const xs = [...new Set(rooms.flatMap(room => [room.x, room.x + room.width]))].sort((a, b) => a - b)
  const ys = [...new Set(rooms.flatMap(room => [room.y, room.y + room.height]))].sort((a, b) => a - b)
  const walls: PlanWall[] = []

  const roomAtCell = (cx: number, cy: number) => rooms.find(room => (
    cx >= room.x && cx <= room.x + room.width && cy >= room.y && cy <= room.y + room.height
  ))

  // Horizontal edges along each grid row.
  for (const y of ys) {
    let runStart: number | null = null
    let runKind: PlanWall['height'] | null = null
    let runRoomsKey = ''

    const flush = (endX: number) => {
      if (runStart === null || runKind === null || endX - runStart < 1)
        return
      const length = endX - runStart
      const [aboveId, belowId] = runRoomsKey.split('|')
      const openings = aboveId && belowId && length >= 150
        ? [{ at: Math.round(length / 2 - 42), width: 84 }]
        : undefined
      walls.push({
        points: [{ x: ROUND_2(runStart), y: ROUND_2(y) }, { x: ROUND_2(endX), y: ROUND_2(y) }],
        height: runKind,
        ...(openings ? { openings } : {}),
      })
      runStart = null
      runKind = null
      runRoomsKey = ''
    }

    for (let i = 0; i < xs.length - 1; i++) {
      const x0 = xs[i]!
      const x1 = xs[i + 1]!
      const mx = (x0 + x1) / 2
      const above = roomAtCell(mx, y - 5)
      const below = roomAtCell(mx, y + 5)
      if (!above && !below) {
        flush(x0)
        continue
      }
      if (above && below && above.id === below.id) {
        flush(x0)
        continue
      }
      const kind: PlanWall['height'] = (!above && below)
        ? (isBalconyRoom(below) ? 'rail' : 'full')
        : (above && !below)
            ? (isBalconyRoom(above) ? 'rail' : 'cut')
            : 'cut'

      const key = `${above?.id ?? ''}|${below?.id ?? ''}`
      if (runStart !== null && runKind === kind && runRoomsKey === key)
        continue
      flush(x0)
      runStart = x0
      runKind = kind
      runRoomsKey = key
    }
    if (xs.length > 0)
      flush(xs.at(-1)!)
  }

  // Vertical edges along each grid column.
  for (const x of xs) {
    let runStart: number | null = null
    let runKind: PlanWall['height'] | null = null
    let runRoomsKey = ''

    const flush = (endY: number) => {
      if (runStart === null || runKind === null || endY - runStart < 1)
        return
      const length = endY - runStart
      const [leftId, rightId] = runRoomsKey.split('|')
      const openings = leftId && rightId && length >= 150
        ? [{ at: Math.round(length / 2 - 42), width: 84 }]
        : undefined
      walls.push({
        points: [{ x: ROUND_2(x), y: ROUND_2(runStart) }, { x: ROUND_2(x), y: ROUND_2(endY) }],
        height: runKind,
        ...(openings ? { openings } : {}),
      })
      runStart = null
      runKind = null
      runRoomsKey = ''
    }

    for (let i = 0; i < ys.length - 1; i++) {
      const y0 = ys[i]!
      const y1 = ys[i + 1]!
      const my = (y0 + y1) / 2
      const left = roomAtCell(x - 5, my)
      const right = roomAtCell(x + 5, my)
      if (!left && !right) {
        flush(y0)
        continue
      }
      if (left && right && left.id === right.id) {
        flush(y0)
        continue
      }
      let kind: PlanWall['height'] = 'full'
      if (left && !right && isBalconyRoom(left))
        kind = 'rail'
      else if (right && !left && isBalconyRoom(right))
        kind = 'rail'

      const key = `${left?.id ?? ''}|${right?.id ?? ''}`
      if (runStart !== null && runKind === kind && runRoomsKey === key)
        continue
      flush(y0)
      runStart = y0
      runKind = kind
      runRoomsKey = key
    }
    if (ys.length > 0)
      flush(ys.at(-1)!)
  }

  return walls
}

function buildWallSurface(room: CustomFloorplanRoom, preferNorth: boolean): HomeSurface {
  const from = preferNorth ? { x: room.x, y: room.y } : { x: room.x + room.width, y: room.y }
  const to = preferNorth ? { x: room.x + room.width, y: room.y } : { x: room.x + room.width, y: room.y + room.height }
  const length = Math.max(80, Math.hypot(to.x - from.x, to.y - from.y))
  const margin = Math.min(20, Math.round(length * 0.08))
  return {
    id: `${room.id}-wall`,
    roomId: room.id,
    name: `${room.name}墙面`,
    kind: 'wall',
    run: [from, to],
    polygon: [
      { x: margin, y: 28 },
      { x: Math.round(length - margin), y: 28 },
      { x: Math.round(length - margin), y: 158 },
      { x: margin, y: 158 },
    ],
    accepts: ['air-conditioner', 'television'],
  }
}

function buildFloorSurface(room: CustomFloorplanRoom): HomeSurface {
  const insetX = Math.min(18, Math.round(room.width * 0.08))
  const insetY = Math.min(18, Math.round(room.height * 0.08))
  return {
    id: `${room.id}-floor`,
    roomId: room.id,
    name: `${room.name}地面`,
    kind: 'floor',
    polygon: [
      { x: ROUND_2(room.x + insetX), y: ROUND_2(room.y + insetY) },
      { x: ROUND_2(room.x + room.width - insetX), y: ROUND_2(room.y + insetY) },
      { x: ROUND_2(room.x + room.width - insetX), y: ROUND_2(room.y + room.height - insetY) },
      { x: ROUND_2(room.x + insetX), y: ROUND_2(room.y + room.height - insetY) },
    ],
    accepts: ['fan', 'robot-vacuum', 'christmas-tree'],
  }
}

function buildDefaultRobotRoute(room: CustomFloorplanRoom): HomeRobotRoute {
  const mx = Math.min(38, Math.round(room.width * 0.16))
  const my = Math.min(38, Math.round(room.height * 0.16))
  const x0 = ROUND_2(room.x + mx)
  const x1 = ROUND_2(room.x + room.width - mx)
  const y0 = ROUND_2(room.y + my)
  const y1 = ROUND_2(room.y + room.height - my)
  const ym = ROUND_2((y0 + y1) / 2)
  return {
    roomId: room.id,
    points: [
      { x: x0, y: y0 },
      { x: x1, y: y0 },
      { x: x1, y: ym },
      { x: x0, y: ym },
      { x: x0, y: y1 },
      { x: x1, y: y1 },
    ],
  }
}

function inOutline(point: HomePoint, polygon: HomePoint[]) {
  if (polygon.length < 3)
    return false
  let inside = false
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i]!
    const b = polygon[j]!
    const intersects = (a.y > point.y) !== (b.y > point.y)
      && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x
    if (intersects)
      inside = !inside
  }
  return inside
}

function pickInitialPlacements(template: HomeTemplate, furniture: FurnitureSpec[], outlines: Record<string, HomePoint[]> = {}): DevicePlacement[] {
  const livingRoom = template.rooms.find(room => room.id === template.defaultRoomId) ?? template.rooms[0]!
  const bedroomRoom = template.rooms.find(room => room.id !== livingRoom.id && /bed|睡|卧/i.test(`${room.id} ${room.name}`))
    ?? template.rooms.find(room => room.id !== livingRoom.id)
    ?? livingRoom

  const usedTables = new Set<string>()
  const pickSurface = (kind: DeviceKind, preferredRoomId: string) => {
    const matching = template.surfaces.filter(surface => surface.accepts.includes(kind))
    if (kind === 'hand-warmer' || kind === 'night-light') {
      const preferredUnused = matching.find(s => s.roomId === preferredRoomId && !usedTables.has(s.id))
      const anyUnused = matching.find(s => !usedTables.has(s.id))
      const picked = preferredUnused ?? anyUnused ?? matching.find(s => s.roomId === preferredRoomId) ?? matching[0]
      if (picked)
        usedTables.add(picked.id)
      return picked
    }
    return matching.find(s => s.roomId === preferredRoomId) ?? matching[0]
  }

  const placementPoint = (placement: DevicePlacement): HomePoint | null => {
    if (!placement.surfaceId)
      return null
    const surface = template.surfaces.find(item => item.id === placement.surfaceId)
    if (!surface)
      return null
    const [topLeft, topRight, bottomRight, bottomLeft] = surface.polygon
    const u = clamp(placement.u, 0, 1)
    const v = clamp(placement.v, 0, 1)
    const lx = topLeft.x + (bottomLeft.x - topLeft.x) * v
    const ly = topLeft.y + (bottomLeft.y - topLeft.y) * v
    const rx = topRight.x + (bottomRight.x - topRight.x) * v
    const ry = topRight.y + (bottomRight.y - topRight.y) * v
    return { x: lx + (rx - lx) * u, y: ly + (ry - ly) * u }
  }

  const treeObstacles = furniture
    .filter((item) => {
      const info = FURNITURE_KINDS[item.kind]
      return info.mount === 'floor' && info.blocks
    })
    .map((item) => {
      const info = FURNITURE_KINDS[item.kind]
      const w = (item.w ?? info.size.w) / PLAN3D.scale
      const d = (item.d ?? info.size.d) / PLAN3D.scale
      const across = quarterTurn(item.rotation) % 180 === 0
      const hx = (across ? w : d) / 2
      const hy = (across ? d : w) / 2
      const cx = item.x / PLAN3D.scale + template.width / 2
      const cy = (item.z ?? 0) / PLAN3D.scale + template.height / 2
      return { roomId: item.roomId, x0: cx - hx, x1: cx + hx, y0: cy - hy, y1: cy + hy }
    })

  const treeCandidates: Array<{ u: number, v: number }> = [
    { u: 0.22, v: 0.72 },
    { u: 0.16, v: 0.68 },
    { u: 0.82, v: 0.72 },
    { u: 0.18, v: 0.22 },
    { u: 0.82, v: 0.22 },
    { u: 0.5, v: 0.5 },
  ]
  for (const v of [0.14, 0.32, 0.5, 0.68, 0.86]) {
    for (const u of [0.14, 0.32, 0.5, 0.68, 0.86])
      treeCandidates.push({ u, v })
  }

  const isTreeFree = (candidate: DevicePlacement, placed: DevicePlacement[]) => {
    const point = placementPoint(candidate)
    if (!point)
      return false
    const surface = template.surfaces.find(item => item.id === candidate.surfaceId)
    if (!surface || surface.kind !== 'floor')
      return false
    const outline = outlines[surface.roomId]
    if (outline && !inOutline(point, outline))
      return false
    const treeSize = HOME_DEVICES['christmas-tree']
    const treeRadius = Math.min(treeSize.width, treeSize.height) * 0.34
    if (treeObstacles.some(obs => obs.roomId === surface.roomId
      && point.x > obs.x0 - treeRadius && point.x < obs.x1 + treeRadius
      && point.y > obs.y0 - treeRadius && point.y < obs.y1 + treeRadius)) {
      return false
    }
    return !placed.some((other) => {
      if (!other.surfaceId || other.roomId !== candidate.roomId)
        return false
      const otherSurface = template.surfaces.find(item => item.id === other.surfaceId)
      if (!otherSurface || otherSurface.kind !== 'floor')
        return false
      const otherPoint = placementPoint(other)
      if (!otherPoint)
        return false
      const otherSize = HOME_DEVICES[other.deviceId]
      const otherRadius = Math.min(otherSize.width, otherSize.height) * 0.34
      return Math.hypot(otherPoint.x - point.x, otherPoint.y - point.y) < treeRadius + otherRadius
    })
  }

  const result: DevicePlacement[] = []
  for (const deviceId of HOME_DEVICE_ORDER) {
    if (deviceId === 'television') {
      const s = pickSurface(deviceId, livingRoom.id)
      // On reimport, centre the television on its north-wall console,
      // clear of the window, instead of using the generic wall offset.
      const mediaConsole = furniture.find(item => item.roomId === s?.roomId && item.kind === 'console'
        && Math.abs((item.z ?? 0) - planZ(livingRoom.y, template.height)) < 0.45)
      let u = 0.42
      if (mediaConsole && s?.run && s.run[0].y === livingRoom.y && s.run[1].y === livingRoom.y && s.run[1].x > s.run[0].x) {
        const left = s.run[0].x + s.polygon[0].x
        const width = s.polygon[1].x - s.polygon[0].x
        const centre = mediaConsole.x * 100 + template.width / 2
        if (width > 0)
          u = clamp((centre - left) / width, 0.12, 0.88)
      }
      result.push(s
        ? { deviceId, roomId: s.roomId, surfaceId: s.id, u, v: 0.64, rotation: 0 }
        : { deviceId, roomId: null, surfaceId: null, u: 0.5, v: 0.5, rotation: 0 })
      continue
    }
    if (deviceId === 'air-conditioner') {
      const s = pickSurface(deviceId, livingRoom.id)
      result.push(s
        ? { deviceId, roomId: s.roomId, surfaceId: s.id, u: 0.72, v: 0.08, rotation: 0 }
        : { deviceId, roomId: null, surfaceId: null, u: 0.5, v: 0.5, rotation: 0 })
      continue
    }
    if (deviceId === 'fan') {
      const s = pickSurface(deviceId, bedroomRoom.id)
      result.push(s
        ? { deviceId, roomId: s.roomId, surfaceId: s.id, u: 0.22, v: 0.78, rotation: 0 }
        : { deviceId, roomId: null, surfaceId: null, u: 0.5, v: 0.5, rotation: 0 })
      continue
    }
    if (deviceId === 'robot-vacuum') {
      const s = pickSurface(deviceId, livingRoom.id)
      result.push(s
        ? { deviceId, roomId: s.roomId, surfaceId: s.id, u: 0.68, v: 0.78, rotation: 0 }
        : { deviceId, roomId: null, surfaceId: null, u: 0.5, v: 0.5, rotation: 0 })
      continue
    }
    if (deviceId === 'christmas-tree') {
      const matching = template.surfaces.filter(surface => surface.kind === 'floor' && surface.accepts.includes(deviceId))
      const ordered = [
        ...matching.filter(surface => surface.roomId === livingRoom.id),
        ...matching.filter(surface => surface.roomId !== livingRoom.id),
      ]
      let placed: DevicePlacement | null = null
      for (const surface of ordered) {
        for (const candidate of treeCandidates) {
          const attempt: DevicePlacement = { deviceId, roomId: surface.roomId, surfaceId: surface.id, u: candidate.u, v: candidate.v, rotation: 0 }
          if (isTreeFree(attempt, result)) {
            placed = attempt
            break
          }
        }
        if (placed)
          break
      }
      result.push(placed ?? { deviceId, roomId: null, surfaceId: null, u: 0.5, v: 0.5, rotation: 0 })
      continue
    }
    const targetRoom = deviceId === 'night-light' ? bedroomRoom.id : livingRoom.id
    const s = pickSurface(deviceId, targetRoom)
    result.push(s
      ? { deviceId, roomId: s.roomId, surfaceId: s.id, u: 0.5, v: 0.5, rotation: 0 }
      : { deviceId, roomId: null, surfaceId: null, u: 0.5, v: 0.5, rotation: 0 })
  }
  return result
}

/**
 * Extract a single JSON object string from raw text, a single fenced Markdown
 * block, or prose wrapping one balanced JSON object. Multiple fenced blocks or
 * multiple top-level objects are left untouched so callers reject ambiguity.
 */
export function extractJsonFromText(input: string): string {
  const trimmed = input.trim()
  if (!trimmed)
    return ''

  if (trimmed.includes('```')) {
    const parts = trimmed.split('```')
    if (parts.length !== 3)
      return trimmed
    const match = parts[1]?.match(/^(?:json\b)?[ \t]*\r?\n?([\s\S]+)$/i)
    return match?.[1]?.trim() ?? trimmed
  }

  if (!trimmed.startsWith('{')) {
    const segments: string[] = []
    let depth = 0
    let start = -1
    let inString = false
    let escaped = false
    for (let index = 0; index < trimmed.length; index += 1) {
      const char = trimmed[index]!
      if (inString) {
        if (escaped) {
          escaped = false
        }
        else if (char === '\\') {
          escaped = true
        }
        else if (char === '"') {
          inString = false
        }
        continue
      }
      if (char === '"') {
        if (depth > 0)
          inString = true
        continue
      }
      if (char === '{') {
        if (depth === 0)
          start = index
        depth += 1
      }
      else if (char === '}' && depth > 0) {
        depth -= 1
        if (depth === 0 && start >= 0) {
          segments.push(trimmed.slice(start, index + 1))
          start = -1
        }
      }
    }
    if (depth === 0 && segments.length === 1)
      return segments[0]!
  }

  return trimmed
}

/**
 * Validate and compile a declarative YunHome Floorplan JSON v1 document
 * (object or JSON string) into a runtime `HomeTemplate`, `Scene3DTemplate`,
 * and non-overlapping `DevicePlacement[]`.
 */
export function compileCustomFloorplan(input: unknown): FloorplanCompileResult {
  let raw: unknown = input
  if (typeof input === 'string') {
    const trimmed = input.trim()
    if (!trimmed)
      return { ok: false, errors: ['请先粘贴或输入户型 JSON 内容'] }
    try {
      raw = JSON.parse(extractJsonFromText(trimmed))
    }
    catch (error) {
      return { ok: false, errors: [`JSON 语法有误：${error instanceof Error ? error.message : String(error)}`] }
    }
  }

  if (!isRecord(raw))
    return { ok: false, errors: ['户型 JSON 顶层必须是一个对象'] }

  const errors: string[] = []
  const version = raw.schemaVersion ?? FLOORPLAN_SCHEMA_VERSION
  if (version !== FLOORPLAN_SCHEMA_VERSION)
    errors.push(`schemaVersion 必须为 ${FLOORPLAN_SCHEMA_VERSION}`)

  const rawId = typeof raw.id === 'string' ? raw.id.trim() : ''
  if (!rawId || !/^[a-z0-9][a-z0-9-]{1,47}$/.test(rawId))
    errors.push('id 需为 2-48 位小写字母、数字或短横线')
  if (RESERVED_TEMPLATE_IDS.has(rawId))
    errors.push(`id「${rawId}」为系统保留模板名称，请更换一个自定义 id`)

  const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, 30) : ''
  if (!name)
    errors.push('name 户型名称不能为空')

  const width = isFiniteNumber(raw.width) ? ROUND_2(raw.width) : Number.NaN
  const height = isFiniteNumber(raw.height) ? ROUND_2(raw.height) : Number.NaN
  if (!Number.isFinite(width) || width < 160 || width > 3000)
    errors.push('width 总宽需在 160-3000 cm 之间')
  if (!Number.isFinite(height) || height < 160 || height > 3000)
    errors.push('height 总深需在 160-3000 cm 之间')

  if (!Array.isArray(raw.rooms) || raw.rooms.length === 0 || raw.rooms.length > 16)
    errors.push('rooms 需包含 1-16 个房间')

  if (errors.length > 0)
    return { ok: false, errors }

  const rooms: CustomFloorplanRoom[] = []
  const roomIds = new Set<string>()
  for (let i = 0; i < (raw.rooms as unknown[]).length; i++) {
    const item = (raw.rooms as unknown[])[i]
    if (!isRecord(item)) {
      errors.push(`rooms[${i}] 必须是对象`)
      continue
    }
    const roomId = typeof item.id === 'string' ? slugId(item.id, `room-${i + 1}`) : ''
    const roomName = typeof item.name === 'string' ? item.name.trim().slice(0, 20) : ''
    if (!roomId || roomIds.has(roomId)) {
      errors.push(`rooms[${i}].id 无效或重复`)
      continue
    }
    if (!roomName) {
      errors.push(`rooms[${i}].name 不能为空`)
      continue
    }
    if (!isFiniteNumber(item.x) || !isFiniteNumber(item.y) || !isFiniteNumber(item.width) || !isFiniteNumber(item.height)) {
      errors.push(`房间「${roomName}」缺少有效的 x / y / width / height 厘米坐标`)
      continue
    }
    if (item.width < 60 || item.height < 60 || item.x < -1 || item.y < -1 || item.x + item.width > width + 2 || item.y + item.height > height + 2) {
      errors.push(`房间「${roomName}」尺寸超出了总户型范围 (${width}×${height} cm)`)
      continue
    }
    roomIds.add(roomId)
    const accent = typeof item.accent === 'string' && VALID_ACCENTS.has(item.accent as RoomAccent)
      ? (item.accent as RoomAccent)
      : DEFAULT_ACCENT_CYCLE[rooms.length % DEFAULT_ACCENT_CYCLE.length]!
    const outline = item.outline ? readPoints(item.outline) : null
    rooms.push({
      id: roomId,
      name: roomName,
      shortName: typeof item.shortName === 'string' && item.shortName.trim()
        ? item.shortName.trim().slice(0, 8)
        : roomName.slice(0, 6),
      x: ROUND_2(clamp(item.x, 0, width)),
      y: ROUND_2(clamp(item.y, 0, height)),
      width: ROUND_2(item.width),
      height: ROUND_2(item.height),
      accent,
      ...(item.tiled === true ? { tiled: true } : {}),
      ...(outline && outline.length >= 3 ? { outline } : {}),
    })
  }

  if (errors.length > 0)
    return { ok: false, errors }

  // Walls: use explicit walls when valid, else derive smart dollhouse walls automatically.
  const walls: PlanWall[] = []
  if (Array.isArray(raw.walls) && raw.walls.length > 0) {
    for (let i = 0; i < raw.walls.length; i++) {
      const w = raw.walls[i]
      if (!isRecord(w)) {
        errors.push(`walls[${i}] 必须是对象`)
        continue
      }
      const points = readPoints(w.points)
      if (!points) {
        errors.push(`walls[${i}].points 至少需要 2 个点`)
        continue
      }
      const wallHeight = w.height === 'full' || w.height === 'cut' || w.height === 'rail' ? w.height : undefined
      const openings = Array.isArray(w.openings)
        ? w.openings
            .filter(o => isRecord(o) && isFiniteNumber(o.at) && isFiniteNumber(o.width) && o.width > 0)
            .map(o => ({ at: ROUND_2((o as { at: number }).at), width: ROUND_2((o as { width: number }).width) }))
        : undefined
      walls.push({
        points,
        ...(wallHeight ? { height: wallHeight } : {}),
        ...(openings && openings.length > 0 ? { openings } : {}),
      })
    }
  }
  else {
    walls.push(...deriveWallsFromRooms(rooms))
  }

  // Furniture + auto tabletop surfaces.
  const furniture: FurnitureSpec[] = []
  const tabletopSpecs: Scene3DTemplate['tabletops'] = {}
  const derivedTabletopSurfaces: HomeSurface[] = []
  const usedFurnitureIds = new Set<string>()
  if (Array.isArray(raw.furniture)) {
    for (let i = 0; i < raw.furniture.length; i++) {
      const item = raw.furniture[i] as CustomFloorplanFurnitureInput
      if (!isRecord(item) || !isFurnitureKind(item.kind)) {
        errors.push(`furniture[${i}] 的 kind 无效`)
        continue
      }
      const fRoomId = typeof item.roomId === 'string' && roomIds.has(item.roomId) ? item.roomId : null
      if (!fRoomId) {
        errors.push(`furniture[${i}].roomId 未匹配到任何房间`)
        continue
      }
      const info = FURNITURE_KINDS[item.kind]
      const fid = typeof item.id === 'string' && item.id.trim() && !usedFurnitureIds.has(item.id.trim())
        ? item.id.trim().slice(0, 64)
        : `item-${i + 1}`
      usedFurnitureIds.add(fid)

      const room = rooms.find(r => r.id === fRoomId)!
      const fx = isFiniteNumber(item.x)
        ? ROUND_2(item.x)
        : isFiniteNumber(item.planX)
          ? ROUND_2(planX(item.planX, width))
          : ROUND_2(planX(room.x + room.width / 2, width))
      const fz = isFiniteNumber(item.z)
        ? ROUND_2(item.z)
        : isFiniteNumber(item.planY)
          ? ROUND_2(planZ(item.planY, height))
          : ROUND_2(planZ(room.y + room.height / 2, height))
      const rotation = quarterTurn(isFiniteNumber(item.rotation) ? item.rotation : 0)
      const w = isFiniteNumber(item.w) && item.w > 0 ? ROUND_2(item.w) : info.size.w
      const d = isFiniteNumber(item.d) && item.d > 0 ? ROUND_2(item.d) : info.size.d
      const h = isFiniteNumber(item.h) && item.h > 0 ? ROUND_2(item.h) : info.size.h
      const tabletopId = typeof item.tabletop === 'string' && item.tabletop.trim()
        ? item.tabletop.trim()
        : info.top ? `${fid}-top` : undefined

      const spec: FurnitureSpec = {
        id: fid,
        kind: item.kind,
        roomId: fRoomId,
        x: fx,
        z: fz,
        rotation,
        ...(isFiniteNumber(item.y) ? { y: ROUND_2(item.y) } : {}),
        ...(w !== info.size.w || isFiniteNumber(item.w) ? { w } : {}),
        ...(d !== info.size.d || isFiniteNumber(item.d) ? { d } : {}),
        ...(h !== undefined ? { h } : {}),
        ...(isFurnitureVariant(item.variant) ? { variant: item.variant } : {}),
        ...(item.light === true || info.light ? { light: true } : {}),
        ...(tabletopId ? { tabletop: tabletopId } : {}),
        ...(typeof item.on === 'string' && item.on.trim() ? { on: item.on.trim() } : {}),
      }
      furniture.push(spec)

      if (tabletopId) {
        const topHeight = h ?? info.size.h ?? 0.5
        tabletopSpecs[tabletopId] = { height: topHeight }
        const across = rotation % 180 === 0
        const hx = Math.max(0.08, (across ? w : d) / 2 - TOP_INSET_M)
        const hz = Math.max(0.08, (across ? d : w) / 2 - TOP_INSET_M)
        const cmX0 = ROUND_2(width / 2 + (fx - hx) * 100)
        const cmX1 = ROUND_2(width / 2 + (fx + hx) * 100)
        const cmY0 = ROUND_2(height / 2 + (fz - hz) * 100)
        const cmY1 = ROUND_2(height / 2 + (fz + hz) * 100)
        derivedTabletopSurfaces.push({
          id: tabletopId,
          roomId: fRoomId,
          name: `${room.shortName}${info.name}`,
          kind: 'tabletop',
          polygon: [
            { x: cmX0, y: cmY0 },
            { x: cmX1, y: cmY0 },
            { x: cmX1, y: cmY1 },
            { x: cmX0, y: cmY1 },
          ],
          accepts: ['hand-warmer', 'night-light'],
        })
      }
    }
  }

  if (errors.length > 0)
    return { ok: false, errors }

  // Surfaces: explicit if given, else combine auto walls/floors with tabletop surfaces.
  const surfaces: HomeSurface[] = []
  if (Array.isArray(raw.surfaces) && raw.surfaces.length > 0) {
    for (let i = 0; i < raw.surfaces.length; i++) {
      const s = raw.surfaces[i]
      if (!isRecord(s) || typeof s.id !== 'string' || typeof s.roomId !== 'string' || !roomIds.has(s.roomId))
        continue
      const poly = readPoints(s.polygon)
      if (!poly || poly.length !== 4)
        continue
      const run = s.run ? readPoints(s.run) : null
      const kind = s.kind === 'wall' || s.kind === 'floor' || s.kind === 'tabletop' ? s.kind : 'floor'
      const accepts = Array.isArray(s.accepts)
        ? s.accepts.filter((a): a is DeviceKind => typeof a === 'string')
        : kind === 'wall' ? ['air-conditioner', 'television'] as DeviceKind[] : kind === 'tabletop' ? ['hand-warmer', 'night-light'] as DeviceKind[] : ['fan', 'robot-vacuum', 'christmas-tree'] as DeviceKind[]
      // Migrate legacy generated floor surfaces in saved sketches and compiled plans
      // only when their geometry still matches the generated floor rectangle.
      const room = rooms.find(item => item.id === s.roomId)
      const expected = room ? buildFloorSurface(room).polygon : null
      const matchesGeneratedPolygon = Boolean(
        expected && poly.every((pt, idx) => Math.abs(pt.x - expected[idx]!.x) < 0.01 && Math.abs(pt.y - expected[idx]!.y) < 0.01),
      )
      if (
        kind === 'floor'
        && s.id === `${s.roomId}-floor`
        && room
        && s.name === `${room.name}地面`
        && matchesGeneratedPolygon
        && accepts.length === 2
        && accepts.includes('fan')
        && accepts.includes('robot-vacuum')
      ) {
        accepts.push('christmas-tree')
      }
      surfaces.push({
        id: s.id,
        roomId: s.roomId,
        name: typeof s.name === 'string' && s.name.trim() ? s.name.trim() : s.id,
        kind,
        polygon: poly as [HomePoint, HomePoint, HomePoint, HomePoint],
        accepts,
        ...(run && run.length === 2 ? { run: run as [HomePoint, HomePoint] } : {}),
      })
    }
  }
  else {
    for (const room of rooms) {
      if (!isBalconyRoom(room)) {
        const preferNorth = room.y <= 1
        surfaces.push(buildWallSurface(room, preferNorth))
      }
      surfaces.push(buildFloorSurface(room))
    }
    surfaces.push(...derivedTabletopSurfaces)
  }

  const robotRoutes: HomeRobotRoute[] = Array.isArray(raw.robotRoutes) && raw.robotRoutes.length > 0
    ? raw.robotRoutes
        .filter((r): r is HomeRobotRoute => isRecord(r) && typeof r.roomId === 'string' && roomIds.has(r.roomId) && Boolean(readPoints(r.points)))
        .map(r => ({ roomId: r.roomId, points: readPoints(r.points)! }))
    : rooms.map(buildDefaultRobotRoute)

  const defaultRoomId = typeof raw.defaultRoomId === 'string' && roomIds.has(raw.defaultRoomId)
    ? raw.defaultRoomId
    : (rooms.find(room => /living|客/i.test(`${room.id} ${room.name}`))?.id ?? rooms[0]!.id)

  const description = typeof raw.description === 'string' && raw.description.trim()
    ? raw.description.trim().slice(0, 80)
    : `自定义 3D 户型 · ${rooms.length} 个房间`

  const plan: CustomFloorplanDocument = {
    schemaVersion: 1,
    ...(raw.sketch === true ? { sketch: true } : {}),
    id: rawId,
    name,
    description,
    width,
    height,
    defaultRoomId,
    rooms,
    walls,
    furniture,
    surfaces,
    robotRoutes,
  }

  const template: HomeTemplate = {
    id: rawId,
    name,
    description,
    layout: 'plan',
    width,
    height,
    defaultRoomId,
    rooms: rooms.map(room => ({
      id: room.id,
      name: room.name,
      shortName: room.shortName ?? room.name.slice(0, 6),
      x: room.x,
      y: room.y,
      width: room.width,
      height: room.height,
    })),
    surfaces,
    robotRoutes,
  }

  const outlines: Record<string, HomePoint[]> = {}
  const tiled: string[] = []
  const roomAccents: Record<string, RoomAccent> = {}
  for (const room of rooms) {
    roomAccents[room.id] = room.accent ?? 'warm'
    if (room.tiled)
      tiled.push(room.id)
    if (room.outline)
      outlines[room.id] = room.outline
  }

  // Historical samples store the old window directly behind the TV. Correct
  // the display geometry only, keeping imported documents and custom edits intact.
  let sceneFurniture = furniture
  if (rawId === 'seaview-loft' && width === 1120 && height === 700
    && rooms.some(room => room.id === studyWindow.roomId && room.x === 520 && room.y === 0 && room.width === 280)) {
    sceneFurniture = furniture.map((item) => {
      if (item.id !== studyWindow.id || item.kind !== 'window' || item.roomId !== 'loft-living'
        || item.x !== -3.4 || item.z !== -3.4 || item.y !== undefined || item.w !== 2.2 || item.h !== 1.5 || item.rotation)
        return item
      return { ...item, roomId: studyWindow.roomId, x: planX(studyWindow.planX, width), y: studyWindow.y, w: studyWindow.w, h: studyWindow.h }
    })
  }
  const scene3d: Scene3DTemplate = {
    rooms: roomAccents,
    tabletops: tabletopSpecs,
    furniture: sceneFurniture,
    plan: {
      walls,
      ...(Object.keys(outlines).length > 0 ? { outlines } : {}),
      ...(tiled.length > 0 ? { tiled } : {}),
    },
  }

  const compiled: CompiledCustomFloorplan = {
    plan,
    template,
    scene3d,
    defaultPlacements: plan.sketch
      ? HOME_DEVICE_ORDER.map(deviceId => ({ deviceId, roomId: null, surfaceId: null, u: 0.5, v: 0.5, rotation: 0 }))
      : pickInitialPlacements(template, sceneFurniture, outlines),
  }
  return { ok: true, ...compiled }
}

/** Export an existing template + scene3d definition into YunHome Floorplan JSON v1 format. */
export function exportHomeToFloorplanJson(template: HomeTemplate, scene3d: Scene3DTemplate): CustomFloorplanDocument {
  const isPlanTemplate = template.layout === 'plan'
  const id = isPlanTemplate && !RESERVED_TEMPLATE_IDS.has(template.id) ? template.id : `${template.id}-custom`
  const name = isPlanTemplate && !RESERVED_TEMPLATE_IDS.has(template.id) ? template.name : `${template.name}（副本）`

  if (!isPlanTemplate) {
    // Convert front-elevation built-in templates into an equivalent top-down centimetre floor plan.
    const width = template.width
    const height = Math.round(SCENE3D.depth * 100)
    const walls: PlanWall[] = []
    if (template.rooms.some(room => room.hallDoor)) {
      walls.push(
        { points: [{ x: 0, y: height }, { x: 0, y: 0 }, { x: width, y: 0 }, { x: width, y: height }] },
        { points: [{ x: 0, y: height }, { x: width, y: height }], height: 'cut', openings: [{ at: 100, width: 94 }] },
      )
      for (const [index, room] of template.rooms.entries()) {
        const x = room.x
        const door = room.hallDoor
        const y = door?.depth ?? height
        if (index > 0) {
          const previous = template.rooms[index - 1]!
          const length = Math.min(y, previous.hallDoor?.depth ?? height)
          walls.push({
            points: [{ x, y: 0 }, { x, y: length }],
            ...(room.tiled ? { height: 'cut' as const } : {}),
          })
        }
        if (door)
          walls.push({ points: [{ x, y }, { x: x + room.width, y }], height: 'cut', openings: [{ at: door.at, width: door.width }] })
      }
    }
    return {
      schemaVersion: 1,
      id,
      name,
      description: template.description,
      width,
      height,
      defaultRoomId: template.defaultRoomId ?? template.rooms[0]?.id,
      ...(walls.length ? {
        walls,
        robotRoutes: template.robotRoutes.map(route => ({
          roomId: route.roomId,
          points: route.points.map(({ x, y }) => ({ x, y: ROUND_2(floorDepth(y) * 100) })),
        })),
      } : {}),
      rooms: template.rooms.map((room, index) => ({
        id: room.id,
        name: room.name,
        shortName: room.shortName,
        x: room.x,
        y: 0,
        width: room.width,
        height: room.hallDoor?.depth ?? height,
        ...(room.tiled ? { tiled: true } : {}),
        accent: scene3d.rooms[room.id] ?? DEFAULT_ACCENT_CYCLE[index % DEFAULT_ACCENT_CYCLE.length],
      })),
      furniture: scene3d.furniture.map((item) => {
        const { x, z, tabletop: _tabletop, ...rest } = item
        return {
          ...rest,
          planX: ROUND_2(clamp(width / 2 + x * 100, 8, width - 8)),
          planY: ROUND_2(clamp((z ?? 0.08) * 100, 8, height - 8)),
        }
      }),
    }
  }

  return {
    schemaVersion: 1,
    id,
    name,
    description: template.description,
    width: template.width,
    height: template.height,
    defaultRoomId: template.defaultRoomId ?? template.rooms[0]?.id,
    rooms: template.rooms.map((room, index) => ({
      id: room.id,
      name: room.name,
      shortName: room.shortName,
      x: room.x,
      y: room.y,
      width: room.width,
      height: room.height,
      accent: scene3d.rooms[room.id] ?? DEFAULT_ACCENT_CYCLE[index % DEFAULT_ACCENT_CYCLE.length],
      ...(scene3d.plan?.tiled?.includes(room.id) ? { tiled: true } : {}),
      ...(scene3d.plan?.outlines?.[room.id] ? { outline: scene3d.plan.outlines[room.id] } : {}),
    })),
    ...(scene3d.plan?.walls ? { walls: scene3d.plan.walls } : {}),
    furniture: scene3d.furniture.map(item => ({ ...item })),
    surfaces: template.surfaces.map(surface => ({ ...surface })),
    robotRoutes: template.robotRoutes.map(route => ({ ...route })),
  }
}

export const SAMPLE_CUSTOM_FLOORPLANS: CustomFloorplanDocument[] = [
  {
    schemaVersion: 1,
    id: 'seaview-loft',
    name: '海景大平层',
    description: '全景客厅、海景书房、主卧与阳光露台，AI 一键生成样板间',
    width: 1120,
    height: 700,
    defaultRoomId: 'loft-living',
    rooms: [
      { id: 'loft-living', name: '全景客厅', shortName: '客厅', x: 0, y: 0, width: 520, height: 480, accent: 'warm' },
      { id: 'loft-study', name: '极客书房', shortName: '书房', x: 520, y: 0, width: 280, height: 480, accent: 'sky' },
      { id: 'loft-bedroom', name: '海景主卧', shortName: '主卧', x: 800, y: 0, width: 320, height: 480, accent: 'clay' },
      { id: 'loft-balcony', name: '观海阳台', shortName: '阳台', x: 0, y: 480, width: 1120, height: 220, accent: 'warm', tiled: true },
    ],
    furniture: [
      studyWindow,
      { id: 'loft-sofa', kind: 'sofa', roomId: 'loft-living', planX: 190, planY: 310, w: 2.4, d: 0.95, rotation: 0 },
      { id: 'loft-table', kind: 'coffee-table', roomId: 'loft-living', planX: 190, planY: 195, w: 1.3, d: 0.68, h: 0.44 },
      { id: 'loft-rug', kind: 'rug', roomId: 'loft-living', planX: 190, planY: 225, w: 2.6, d: 1.8 },
      { id: 'loft-dining', kind: 'dining-table', roomId: 'loft-living', planX: 410, planY: 140, w: 1.2, d: 0.9, h: 0.75 },
      { id: 'loft-plant-1', kind: 'plant', roomId: 'loft-living', planX: 45, planY: 420, variant: 'tall' },
      { id: 'loft-desk', kind: 'desk', roomId: 'loft-study', planX: 660, planY: 120, w: 1.6, d: 0.72, h: 0.76 },
      { id: 'loft-study-lamp', kind: 'floor-lamp', roomId: 'loft-study', planX: 560, planY: 390, light: true },
      { id: 'loft-bed', kind: 'bed', roomId: 'loft-bedroom', planX: 950, planY: 165, w: 1.8, d: 2.1, rotation: 0 },
      { id: 'loft-nightstand', kind: 'nightstand', roomId: 'loft-bedroom', planX: 1075, planY: 110, w: 0.52, d: 0.46, h: 0.56 },
      { id: 'loft-bedroom-rug', kind: 'rug', roomId: 'loft-bedroom', planX: 950, planY: 350, w: 1.8, d: 1.1 },
      { id: 'loft-balcony-laundry', kind: 'laundry', roomId: 'loft-balcony', planX: 140, planY: 590, w: 1.5, d: 0.62, h: 0.9, rotation: 180 },
      { id: 'loft-balcony-plant', kind: 'plant', roomId: 'loft-balcony', planX: 1030, planY: 560, variant: 'tall' },
    ],
  },
  {
    schemaVersion: 1,
    id: 'cyber-studio-pro',
    name: '赛博程序员小屋',
    description: '超大电竞工作台 + 懒人床铺 + 扫地机专属通道',
    width: 720,
    height: 520,
    defaultRoomId: 'geek-zone',
    rooms: [
      { id: 'geek-zone', name: '工作区', shortName: '工作区', x: 0, y: 0, width: 420, height: 520, accent: 'sky' },
      { id: 'sleep-zone', name: '充电睡眠舱', shortName: '睡眠区', x: 420, y: 0, width: 300, height: 520, accent: 'warm' },
    ],
    furniture: [
      { id: 'geek-desk', kind: 'desk', roomId: 'geek-zone', planX: 210, planY: 115, w: 2.1, d: 0.78, h: 0.76 },
      { id: 'geek-sofa', kind: 'sofa', roomId: 'geek-zone', planX: 145, planY: 380, w: 1.9, d: 0.88, rotation: 180 },
      { id: 'geek-table', kind: 'coffee-table', roomId: 'geek-zone', planX: 145, planY: 265, w: 1.0, d: 0.56, h: 0.42 },
      { id: 'geek-lamp', kind: 'floor-lamp', roomId: 'geek-zone', planX: 355, planY: 440, light: true },
      { id: 'sleep-bed', kind: 'bed', roomId: 'sleep-zone', planX: 575, planY: 165, w: 1.5, d: 2.0, rotation: 0 },
      { id: 'sleep-stand', kind: 'nightstand', roomId: 'sleep-zone', planX: 465, planY: 100, w: 0.48, d: 0.44, h: 0.55 },
      { id: 'sleep-rug', kind: 'rug', roomId: 'sleep-zone', planX: 575, planY: 380, w: 1.6, d: 1.2 },
    ],
  },
]

export function buildFloorplanAiPrompt(options: FloorplanAiPromptOptions = {}): string {
  const sections: string[] = [
    '请根据提供的户型需求或平面图，生成一个符合 YunHome Floorplan JSON v1 规范的纯 JSON 对象（只输出合法 JSON，不要附加任何解释或多余代码块）。',
    '',
    '规范要点：',
    '1. 顶层必填：schemaVersion 固定为 1；id 为 2-48 位小写字母、数字和短横线（如 "sunny-two-bed"，禁止使用 cloud-apartment / studio / my-home / comfort-suite）；name 为 1-30 字中文名称；width 与 height 为全屋总宽与总深（单位：厘米 cm，范围 160-3000，常见住宅约 600-1300 cm）。',
    '2. 坐标系：全屋左上角（西北角）为 (0, 0)，向右（东）x 增大，向下（南/镜头方向）y 增大。',
    '3. rooms 数组（1-16 个）：每项 { id, name, shortName?, x, y, width, height, accent?: "warm" | "sky" | "clay", tiled?: boolean, outline?: [{x, y}...] }。单房间至少 60×60 cm 且须落在 (0..width, 0..height) 内；房间之间不要重叠，尽量边线对齐无缝拼接。厨卫/阳台设 tiled: true，阳台房间 id/name 含“阳台”或“balcony”会自动生成玻璃护栏。',
    '4. walls、surfaces、robotRoutes 可省略，编译器会自动生成内外墙、门洞（拼接长度 ≥ 150 cm 自动开 84 cm 门）、可摆放平面与扫地机路线；如需精确门洞可显式传入 walls。',
    `5. furniture 数组（可选）：每项 { id, kind, roomId, planX, planY, w?, d?, h?, y?, rotation?: 0|90|180|270, variant?, light?: boolean }。注意：planX / planY 单位是厘米（cm，相对全屋左上角的家具中心）；w / d / h 单位是米（m，如双人床 w: 1.8, d: 2.0）；rotation 0=朝南/镜头、90=朝东、180=朝北、270=朝西；确保家具外框留在所属房间内并在门前留出通道。`,
    `   可用 kind（共 ${Object.keys(FURNITURE_KINDS).length} 种）：${Object.keys(FURNITURE_KINDS).join(', ')}。`,
    '   可用 variant：arch, bush, tall, denim, bare, ink, mint, orange, navy, dual, plain, red, handheld, grey, fitted（如 window 用 arch，plant 用 bush/tall）。',
    '',
    '最小示例结构：',
    JSON.stringify({
      schemaVersion: 1,
      id: 'sunny-home',
      name: '向阳一居室',
      width: 760,
      height: 520,
      defaultRoomId: 'living',
      rooms: [
        { id: 'living', name: '客厅', shortName: '客厅', x: 0, y: 0, width: 440, height: 520, accent: 'warm' },
        { id: 'bedroom', name: '卧室', shortName: '卧室', x: 440, y: 0, width: 320, height: 520, accent: 'sky' },
      ],
      furniture: [
        { id: 'sofa-1', kind: 'sofa', roomId: 'living', planX: 200, planY: 320, rotation: 0 },
        { id: 'bed-1', kind: 'bed', roomId: 'bedroom', planX: 600, planY: 180, rotation: 0 },
      ],
    }, null, 2),
  ]

  if (options.hasReferenceImage) {
    sections.push(
      '',
      '参考户型图识别要求：',
      '- 请仔细阅读附带的户型平面图，还原各房间相对方位（上北下南左西右东）、大致长宽比例、门洞连通关系与阳台/厨卫位置。',
      '- 根据图中的洁具与家具摆放 sofa、bed、dining-table、desk、wardrobe、counter、fridge、vanity、toilet、shower、window 等。',
    )
  }

  if (options.basePlan) {
    sections.push(
      '',
      '请基于以下现有户型 JSON 进行修改（保留合理结构并按需求调整坐标与家具）：',
      JSON.stringify(options.basePlan, null, 2),
    )
  }

  if (options.description?.trim()) {
    sections.push(
      '',
      '用户户型需求：',
      options.description.trim(),
    )
  }

  if (options.previousErrors?.length) {
    sections.push(
      '',
      '上一版生成的 JSON 存在以下校验错误，请逐条修正后重新输出完整合法的 JSON：',
      ...options.previousErrors.map(error => `- ${error}`),
    )
    if (options.previousDraft?.trim()) {
      sections.push(
        '',
        '上一版草稿：',
        options.previousDraft.trim().slice(0, 6000),
      )
    }
  }

  return sections.join('\n')
}

export const FLOORPLAN_AI_PROMPT = buildFloorplanAiPrompt()
