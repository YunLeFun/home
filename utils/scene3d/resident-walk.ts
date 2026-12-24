import { FURNITURE_KINDS, PHOTO_LABELS } from '~/constants/furniture'
import type { FurnitureSpec, PlanWall } from '~/constants/scene3d'
import type { DeviceKind, HomePoint } from '~/types'
import { getScene3DTemplate } from '~/utils/floorplan-registry'
import { pointInPolygon } from '~/utils/home'
import type { ResolvedHome } from './layout'
import { furnitureFootprint } from './layout'
import type { FloorBounds } from './projection'
import { isPlan, planX, planZ, roomBounds, SCENE3D, worldX } from './projection'

export const RESIDENT_RADIUS = 0.18
export const WALL_HALF_THICKNESS = 0.06
export const WALK_SPEED = 1.45
export const JOG_SPEED = 2.35
export const STRIDE_LENGTH = 0.72
export const JUMP_VELOCITY = 3.35
export const JUMP_GRAVITY = 11.5
export const INTERACT_RANGE = 1.25

export interface WalkPoint {
  x: number
  z: number
}

export interface WallSegment {
  x0: number
  z0: number
  x1: number
  z1: number
  radius: number
}

interface NavGrid {
  cellSize: number
  cols: number
  rows: number
  x0: number
  z0: number
  walkable: Uint8Array
}

export interface WalkSpace {
  home: ResolvedHome
  restrictRoomId: string | null
  plan: boolean
  bounds: FloorBounds
  roomPolygons: HomePoint[][]
  obstacles: FloorBounds[]
  walls: WallSegment[]
  grid: NavGrid | null
}

function pointToSegmentClosest(px: number, pz: number, seg: WallSegment): { x: number, z: number, distSq: number } {
  const dx = seg.x1 - seg.x0
  const dz = seg.z1 - seg.z0
  const lenSq = dx * dx + dz * dz
  let t = 0
  if (lenSq > 1e-12)
    t = Math.max(0, Math.min(1, ((px - seg.x0) * dx + (pz - seg.z0) * dz) / lenSq))
  const x = seg.x0 + t * dx
  const z = seg.z0 + t * dz
  const rx = px - x
  const rz = pz - z
  return { x, z, distSq: rx * rx + rz * rz }
}

function pointToPolygonEdgeDistSq(px: number, pz: number, poly: HomePoint[]): number {
  let minSq = Infinity
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[j]!
    const b = poly[i]!
    const dx = b.x - a.x
    const dz = b.y - a.y
    const lenSq = dx * dx + dz * dz
    let t = 0
    if (lenSq > 1e-12)
      t = Math.max(0, Math.min(1, ((px - a.x) * dx + (pz - a.y) * dz) / lenSq))
    const rx = px - (a.x + t * dx)
    const rz = pz - (a.y + t * dz)
    const dSq = rx * rx + rz * rz
    if (dSq < minSq)
      minSq = dSq
  }
  return minSq
}

function slicePlanWallSegments(wall: PlanWall, width: number, height: number, radius: number): WallSegment[] {
  const segments: WallSegment[] = []
  const openings = (wall.openings ?? []).map(opening => [opening.at / 100, (opening.at + opening.width) / 100] as const)
  const points = wall.points.map(p => ({ x: planX(p.x, width), z: planZ(p.y, height) }))
  let travelled = 0
  for (let index = 1; index < points.length; index++) {
    const start = points[index - 1]!
    const end = points[index]!
    const dx = end.x - start.x
    const dz = end.z - start.z
    const length = Math.hypot(dx, dz)
    if (length < 1e-6)
      continue
    const ux = dx / length
    const uz = dz / length
    const gaps = openings
      .map(([a, b]) => [a - travelled, b - travelled] as const)
      .filter(([a, b]) => b > 0 && a < length)
      .sort((a, b) => a[0] - b[0])
    const first = index === 1 ? -WALL_HALF_THICKNESS : 0
    const last = index === points.length - 1 ? length + WALL_HALF_THICKNESS : length
    let cursor = first
    const solids: Array<[number, number]> = []
    for (const [a, b] of gaps) {
      if (a > cursor)
        solids.push([cursor, a])
      cursor = Math.max(cursor, b)
    }
    if (cursor < last)
      solids.push([cursor, last])
    for (const [from, to] of solids) {
      if (to - from < 0.01)
        continue
      segments.push({
        x0: start.x + ux * from,
        z0: start.z + uz * from,
        x1: start.x + ux * to,
        z1: start.z + uz * to,
        radius,
      })
    }
    travelled += length
  }
  return segments
}

export function buildWalkSpace(home: ResolvedHome, restrictRoomId: string | null = null): WalkSpace {
  const { template } = home
  const obstacles: FloorBounds[] = []
  for (const item of home.furniture) {
    if (!FURNITURE_KINDS[item.kind].blocks || item.y || item.on)
      continue
    const fp = furnitureFootprint(item)
    if (fp)
      obstacles.push(fp)
  }

  const walls: WallSegment[] = []
  const roomPolygons: HomePoint[][] = []
  const wallRadius = RESIDENT_RADIUS + WALL_HALF_THICKNESS

  if (isPlan(template)) {
    const plan = getScene3DTemplate(template.id).plan
    const rooms = restrictRoomId
      ? template.rooms.filter(room => room.id === restrictRoomId)
      : template.rooms
    for (const room of rooms) {
      const outline = plan?.outlines?.[room.id] ?? [
        { x: room.x, y: room.y },
        { x: room.x + room.width, y: room.y },
        { x: room.x + room.width, y: room.y + room.height },
        { x: room.x, y: room.y + room.height },
      ]
      roomPolygons.push(outline.map(p => ({ x: planX(p.x, template.width), y: planZ(p.y, template.height) })))
    }
    for (const wall of plan?.walls ?? [])
      walls.push(...slicePlanWallSegments(wall, template.width, template.height, wallRadius))

    let x0 = Infinity
    let x1 = -Infinity
    let z0 = Infinity
    let z1 = -Infinity
    for (const poly of roomPolygons) {
      for (const p of poly) {
        if (p.x < x0) x0 = p.x
        if (p.x > x1) x1 = p.x
        if (p.y < z0) z0 = p.y
        if (p.y > z1) z1 = p.y
      }
    }
    const bounds = Number.isFinite(x0) ? { x0, x1, z0, z1 } : roomBounds(template, restrictRoomId)
    return {
      home,
      restrictRoomId,
      plan: true,
      bounds,
      roomPolygons,
      obstacles,
      walls,
      grid: null,
    }
  }

  // Elevation templates (e.g. cloud-apartment, studio)
  const left = worldX(SCENE3D.outerWallInset, template.width)
  const right = worldX(template.width - SCENE3D.outerWallInset, template.width)
  const bounds: FloorBounds = restrictRoomId
    ? roomBounds(template, restrictRoomId)
    : { x0: left, x1: right, z0: 0, z1: SCENE3D.depth }
  roomPolygons.push([
    { x: bounds.x0, y: bounds.z0 },
    { x: bounds.x1, y: bounds.z0 },
    { x: bounds.x1, y: bounds.z1 },
    { x: bounds.x0, y: bounds.z1 },
  ])

  if (!restrictRoomId) {
    template.rooms.forEach((room, index) => {
      const rx0 = Math.max(left, worldX(room.x, template.width))
      const rx1 = Math.min(right, worldX(room.x + room.width, template.width))
      const roomDepth = roomBounds(template, room.id).z1
      if (index > 0) {
        const prevDepth = roomBounds(template, template.rooms[index - 1]!.id).z1
        const length = Math.min(roomDepth, prevDepth)
        walls.push({ x0: rx0, z0: 0, x1: rx0, z1: length, radius: wallRadius })
      }
      if (room.hallDoor) {
        const start = rx0 + room.hallDoor.at / 100
        const end = start + room.hallDoor.width / 100
        const z = room.hallDoor.depth / 100
        if (start > rx0 + 0.01)
          walls.push({ x0: rx0, z0: z, x1: start, z1: z, radius: wallRadius })
        if (rx1 > end + 0.01)
          walls.push({ x0: end, z0: z, x1: rx1, z1: z, radius: wallRadius })
      }
    })
  }

  return {
    home,
    restrictRoomId,
    plan: false,
    bounds,
    roomPolygons,
    obstacles,
    walls,
    grid: null,
  }
}

export function isInsideFloor(space: WalkSpace, x: number, z: number, margin = 0): boolean {
  const { bounds } = space
  if (!space.plan) {
    return x >= bounds.x0 + margin
      && x <= bounds.x1 - margin
      && z >= bounds.z0 + margin
      && z <= bounds.z1 - margin
  }
  const pt = { x, y: z }
  for (const poly of space.roomPolygons) {
    if (pointInPolygon(pt, poly))
      return true
  }
  if (!space.restrictRoomId) {
    const seamSq = 0.06 * 0.06
    for (const poly of space.roomPolygons) {
      if (pointToPolygonEdgeDistSq(x, z, poly) <= seamSq)
        return true
    }
  }
  return false
}

export function isWalkable(space: WalkSpace, x: number, z: number, radius = RESIDENT_RADIUS): boolean {
  const edgeMargin = space.plan ? 0 : radius
  if (!isInsideFloor(space, x, z, edgeMargin))
    return false
  const rSq = radius * radius
  for (const o of space.obstacles) {
    const cx = Math.max(o.x0, Math.min(o.x1, x))
    const cz = Math.max(o.z0, Math.min(o.z1, z))
    const dx = x - cx
    const dz = z - cz
    if (dx * dx + dz * dz < rSq)
      return false
  }
  const wallDelta = radius - RESIDENT_RADIUS
  for (const seg of space.walls) {
    const effective = Math.max(0.01, seg.radius + wallDelta)
    if (pointToSegmentClosest(x, z, seg).distSq < effective * effective)
      return false
  }
  return true
}

function pushOut(space: WalkSpace, x: number, z: number): WalkPoint {
  for (let iter = 0; iter < 3; iter++) {
    for (const o of space.obstacles) {
      const cx = Math.max(o.x0, Math.min(o.x1, x))
      const cz = Math.max(o.z0, Math.min(o.z1, z))
      const dx = x - cx
      const dz = z - cz
      const distSq = dx * dx + dz * dz
      if (distSq === 0) {
        // Inside the AABB: push out through the nearest face.
        const toLeft = x - o.x0
        const toRight = o.x1 - x
        const toTop = z - o.z0
        const toBottom = o.z1 - z
        const minD = Math.min(toLeft, toRight, toTop, toBottom)
        if (minD === toLeft) x = o.x0 - RESIDENT_RADIUS
        else if (minD === toRight) x = o.x1 + RESIDENT_RADIUS
        else if (minD === toTop) z = o.z0 - RESIDENT_RADIUS
        else z = o.z1 + RESIDENT_RADIUS
      }
      else if (distSq < RESIDENT_RADIUS * RESIDENT_RADIUS) {
        const dist = Math.sqrt(distSq)
        const push = RESIDENT_RADIUS - dist
        x += (dx / dist) * push
        z += (dz / dist) * push
      }
    }
    for (const seg of space.walls) {
      const hit = pointToSegmentClosest(x, z, seg)
      if (hit.distSq < seg.radius * seg.radius) {
        if (hit.distSq > 1e-12) {
          const dist = Math.sqrt(hit.distSq)
          const push = seg.radius - dist
          x += ((x - hit.x) / dist) * push
          z += ((z - hit.z) / dist) * push
        }
        else {
          const sdx = seg.x1 - seg.x0
          const sdz = seg.z1 - seg.z0
          const len = Math.hypot(sdx, sdz) || 1
          x += (-sdz / len) * seg.radius
          z += (sdx / len) * seg.radius
        }
      }
    }
    const margin = space.plan ? 0 : RESIDENT_RADIUS
    x = Math.max(space.bounds.x0 + margin, Math.min(space.bounds.x1 - margin, x))
    z = Math.max(space.bounds.z0 + margin, Math.min(space.bounds.z1 - margin, z))
  }
  return { x, z }
}

export function resolveWalkMove(space: WalkSpace, from: WalkPoint, dx: number, dz: number): WalkPoint {
  const total = Math.hypot(dx, dz)
  if (total < 1e-7)
    return { x: from.x, z: from.z }
  const steps = Math.max(1, Math.ceil(total / 0.06))
  const sx = dx / steps
  const sz = dz / steps
  let cur = { x: from.x, z: from.z }
  for (let i = 0; i < steps; i++) {
    const candidate = pushOut(space, cur.x + sx, cur.z + sz)
    if (isInsideFloor(space, candidate.x, candidate.z, space.plan ? 0 : RESIDENT_RADIUS)) {
      cur = candidate
      continue
    }
    const slideX = pushOut(space, cur.x + sx, cur.z)
    if (isInsideFloor(space, slideX.x, slideX.z, space.plan ? 0 : RESIDENT_RADIUS)) {
      cur = slideX
      continue
    }
    const slideZ = pushOut(space, cur.x, cur.z + sz)
    if (isInsideFloor(space, slideZ.x, slideZ.z, space.plan ? 0 : RESIDENT_RADIUS)) {
      cur = slideZ
      continue
    }
    break
  }
  return cur
}

export function nearestWalkable(space: WalkSpace, target: WalkPoint, maxRadius = 0.85): WalkPoint | null {
  if (isWalkable(space, target.x, target.z))
    return { x: target.x, z: target.z }
  const step = 0.08
  const angles = 16
  for (let r = step; r <= maxRadius + 1e-6; r += step) {
    let best: WalkPoint | null = null
    let bestDist = Infinity
    for (let i = 0; i < angles; i++) {
      const a = (i / angles) * Math.PI * 2
      const x = target.x + Math.cos(a) * r
      const z = target.z + Math.sin(a) * r
      if (!isWalkable(space, x, z))
        continue
      const d = Math.hypot(x - target.x, z - target.z)
      if (d < bestDist) {
        bestDist = d
        best = { x, z }
      }
    }
    if (best)
      return best
  }
  return null
}

function hasLineOfSight(space: WalkSpace, a: WalkPoint, b: WalkPoint): boolean {
  const dist = Math.hypot(b.x - a.x, b.z - a.z)
  if (dist < 1e-6)
    return true
  const steps = Math.max(1, Math.ceil(dist / 0.08))
  for (let i = 1; i < steps; i++) {
    const t = i / steps
    if (!isWalkable(space, a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t))
      return false
  }
  return true
}

function ensureGrid(space: WalkSpace): NavGrid {
  if (space.grid)
    return space.grid
  const cellSize = 0.14
  const { x0, x1, z0, z1 } = space.bounds
  const cols = Math.max(1, Math.ceil((x1 - x0) / cellSize) + 1)
  const rows = Math.max(1, Math.ceil((z1 - z0) / cellSize) + 1)
  const walkable = new Uint8Array(cols * rows)
  for (let r = 0; r < rows; r++) {
    const z = z0 + r * cellSize
    for (let c = 0; c < cols; c++) {
      const x = x0 + c * cellSize
      if (isWalkable(space, x, z))
        walkable[r * cols + c] = 1
    }
  }
  space.grid = { cellSize, cols, rows, x0, z0, walkable }
  return space.grid
}

function cellFor(grid: NavGrid, p: WalkPoint): { c: number, r: number } {
  const c = Math.max(0, Math.min(grid.cols - 1, Math.round((p.x - grid.x0) / grid.cellSize)))
  const r = Math.max(0, Math.min(grid.rows - 1, Math.round((p.z - grid.z0) / grid.cellSize)))
  return { c, r }
}

function nearestWalkableCell(grid: NavGrid, p: WalkPoint): { c: number, r: number } | null {
  const base = cellFor(grid, p)
  if (grid.walkable[base.r * grid.cols + base.c])
    return base
  for (let radius = 1; radius <= 5; radius++) {
    let best: { c: number, r: number } | null = null
    let bestSq = Infinity
    for (let dr = -radius; dr <= radius; dr++) {
      for (let dc = -radius; dc <= radius; dc++) {
        if (Math.abs(dr) !== radius && Math.abs(dc) !== radius)
          continue
        const c = base.c + dc
        const r = base.r + dr
        if (c < 0 || c >= grid.cols || r < 0 || r >= grid.rows)
          continue
        if (!grid.walkable[r * grid.cols + c])
          continue
        const x = grid.x0 + c * grid.cellSize
        const z = grid.z0 + r * grid.cellSize
        const dSq = (x - p.x) ** 2 + (z - p.z) ** 2
        if (dSq < bestSq) {
          bestSq = dSq
          best = { c, r }
        }
      }
    }
    if (best)
      return best
  }
  return null
}

const NEIGHBORS = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, Math.SQRT2],
  [1, -1, Math.SQRT2],
  [-1, 1, Math.SQRT2],
  [-1, -1, Math.SQRT2],
] as const

export function findWalkPath(space: WalkSpace, from: WalkPoint, to: WalkPoint): WalkPoint[] | null {
  const start = nearestWalkable(space, from, 0.6)
  const goal = nearestWalkable(space, to, 0.85)
  if (!start || !goal)
    return null
  if (Math.hypot(goal.x - start.x, goal.z - start.z) < 0.04)
    return [goal]
  if (hasLineOfSight(space, start, goal))
    return [goal]

  const grid = ensureGrid(space)
  const sCell = nearestWalkableCell(grid, start)
  const gCell = nearestWalkableCell(grid, goal)
  if (!sCell || !gCell)
    return null

  const { cols, rows, walkable } = grid
  const total = cols * rows
  const startIdx = sCell.r * cols + sCell.c
  const goalIdx = gCell.r * cols + gCell.c
  const gScore = new Float32Array(total).fill(Infinity)
  const fScore = new Float32Array(total).fill(Infinity)
  const cameFrom = new Int32Array(total).fill(-1)
  const closed = new Uint8Array(total)

  // Simple binary min-heap on fScore
  const heap: number[] = []
  const heapPush = (idx: number) => {
    heap.push(idx)
    let i = heap.length - 1
    while (i > 0) {
      const p = (i - 1) >> 1
      if (fScore[heap[p]!]! <= fScore[heap[i]!]!)
        break
      const tmp = heap[p]!
      heap[p] = heap[i]!
      heap[i] = tmp
      i = p
    }
  }
  const heapPop = () => {
    const top = heap[0]!
    const last = heap.pop()!
    if (heap.length > 0) {
      heap[0] = last
      let i = 0
      while (true) {
        const l = i * 2 + 1
        const r = l + 1
        let smallest = i
        if (l < heap.length && fScore[heap[l]!]! < fScore[heap[smallest]!]!)
          smallest = l
        if (r < heap.length && fScore[heap[r]!]! < fScore[heap[smallest]!]!)
          smallest = r
        if (smallest === i)
          break
        const tmp = heap[i]!
        heap[i] = heap[smallest]!
        heap[smallest] = tmp
        i = smallest
      }
    }
    return top
  }

  gScore[startIdx] = 0
  fScore[startIdx] = Math.hypot(gCell.c - sCell.c, gCell.r - sCell.r)
  heapPush(startIdx)

  let found = false
  while (heap.length > 0) {
    const current = heapPop()
    if (current === goalIdx) {
      found = true
      break
    }
    if (closed[current])
      continue
    closed[current] = 1
    const cr = Math.floor(current / cols)
    const cc = current - cr * cols
    for (const [dc, dr, cost] of NEIGHBORS) {
      const nc = cc + dc
      const nr = cr + dr
      if (nc < 0 || nc >= cols || nr < 0 || nr >= rows)
        continue
      const nIdx = nr * cols + nc
      if (closed[nIdx] || !walkable[nIdx])
        continue
      // Prevent diagonal corner clipping
      if (dc !== 0 && dr !== 0) {
        if (!walkable[cr * cols + nc] || !walkable[nr * cols + cc])
          continue
      }
      const tentative = gScore[current]! + cost
      if (tentative < gScore[nIdx]!) {
        cameFrom[nIdx] = current
        gScore[nIdx] = tentative
        fScore[nIdx] = tentative + Math.hypot(gCell.c - nc, gCell.r - nr)
        heapPush(nIdx)
      }
    }
  }

  if (!found)
    return null

  const raw: WalkPoint[] = []
  for (let idx = goalIdx; idx !== -1 && idx !== startIdx; idx = cameFrom[idx]!) {
    const r = Math.floor(idx / cols)
    const c = idx - r * cols
    raw.push({ x: grid.x0 + c * grid.cellSize, z: grid.z0 + r * grid.cellSize })
  }
  raw.reverse()
  if (raw.length > 0)
    raw[raw.length - 1] = goal
  else
    raw.push(goal)

  // Greedy line-of-sight string-pulling
  const smoothed: WalkPoint[] = []
  let anchor: WalkPoint = start
  let i = 0
  while (i < raw.length) {
    let farthest = i
    for (let j = raw.length - 1; j > i; j--) {
      if (hasLineOfSight(space, anchor, raw[j]!)) {
        farthest = j
        break
      }
    }
    const next = raw[farthest]!
    smoothed.push(next)
    anchor = next
    i = farthest + 1
  }
  return smoothed
}

export type InteractableKind = 'seat' | 'bed' | 'door' | 'cabinet' | 'curtain' | 'washer' | 'device'

export interface ResidentInteractable {
  id: string
  kind: InteractableKind
  label: string
  actionLabel: string
  x: number
  z: number
  deviceId?: DeviceKind
}

export interface SeatPose {
  x: number
  y: number
  z: number
  yaw: number
}

export interface InteractableDeviceCandidate {
  deviceId: DeviceKind
  name: string
  x: number
  z: number
  active: boolean
}

export interface FindInteractableOptions {
  home: ResolvedHome
  pos: WalkPoint
  yaw: number
  restrictRoomId?: string | null
  doors?: ReadonlySet<string>
  hasOfficeDoors?: boolean
  officeDoorsOpen?: boolean
  hasCurtain?: boolean
  curtainPos?: WalkPoint | null
  devices?: ReadonlyArray<InteractableDeviceCandidate>
  range?: number
}

export function computeSeatPose(spec: FurnitureSpec): SeatPose {
  const rad = ((spec.rotation ?? 0) * Math.PI) / 180
  const isBay = spec.kind === 'bay-seat'
  const seatHeight = isBay ? (spec.h ?? 0.45) + 0.08 : 0.5
  const localZ = (spec.d ?? (isBay ? 0.5 : 0.95)) * (isBay ? 0.1 : 0.14)
  return {
    x: spec.x + Math.sin(rad) * localZ,
    y: Math.max(0.05, seatHeight - 0.31),
    z: (spec.z ?? 0) + Math.cos(rad) * localZ,
    yaw: rad,
  }
}

function distanceToFootprint(px: number, pz: number, fp: FloorBounds | null, cx: number, cz: number): number {
  if (!fp)
    return Math.hypot(px - cx, pz - cz)
  const qx = Math.max(fp.x0, Math.min(fp.x1, px))
  const qz = Math.max(fp.z0, Math.min(fp.z1, pz))
  return Math.hypot(px - qx, pz - qz)
}

export function findNearestInteractable(options: FindInteractableOptions): ResidentInteractable | null {
  const {
    home,
    pos,
    yaw,
    restrictRoomId = null,
    doors,
    hasOfficeDoors = false,
    officeDoorsOpen = false,
    hasCurtain = false,
    curtainPos = null,
    devices = [],
    range = INTERACT_RANGE,
  } = options

  const fwdX = Math.sin(yaw)
  const fwdZ = Math.cos(yaw)
  let best: ResidentInteractable | null = null
  let bestScore = Infinity

  function consider(candidate: ResidentInteractable, dist: number) {
    if (dist > range)
      return
    const dx = candidate.x - pos.x
    const dz = candidate.z - pos.z
    const len = Math.hypot(dx, dz)
    const dot = len > 1e-4 ? (dx * fwdX + dz * fwdZ) / len : 0
    const facingBonus = dot > 0.35 ? -0.2 : 0
    const score = dist + facingBonus
    if (score < bestScore) {
      bestScore = score
      best = candidate
    }
  }

  for (const spec of home.furniture) {
    if (restrictRoomId && spec.roomId !== restrictRoomId)
      continue
    const fz = spec.z ?? 0
    const fp = furnitureFootprint(spec)
    const dist = distanceToFootprint(pos.x, pos.z, fp, spec.x, fz)
    if (dist > range)
      continue
    const label = PHOTO_LABELS[spec.id] ?? FURNITURE_KINDS[spec.kind].name
    if (doors?.has(spec.id)) {
      consider({ id: spec.id, kind: 'door', label, actionLabel: '开关门', x: spec.x, z: fz }, dist)
    }
    else if (spec.id === 'home-glass-cabinet' && hasOfficeDoors) {
      consider({
        id: spec.id,
        kind: 'cabinet',
        label,
        actionLabel: officeDoorsOpen ? '关柜门' : '开柜门',
        x: spec.x,
        z: fz,
      }, dist)
    }
    else if (spec.kind === 'sofa' || spec.kind === 'bay-seat') {
      consider({
        id: spec.id,
        kind: 'seat',
        label,
        actionLabel: spec.kind === 'bay-seat' ? '坐飘窗' : '坐沙发',
        x: spec.x,
        z: fz,
      }, dist)
    }
    else if (spec.kind === 'bed') {
      consider({ id: spec.id, kind: 'bed', label, actionLabel: '躺下休息', x: spec.x, z: fz }, dist)
    }
    else if (spec.id === 'home-balcony-laundry' || spec.kind === 'washer') {
      consider({ id: spec.id, kind: 'washer', label, actionLabel: '看洗衣机', x: spec.x, z: fz }, dist)
    }
  }

  if (hasCurtain && curtainPos && (!restrictRoomId || restrictRoomId === 'home-living')) {
    const dist = Math.hypot(pos.x - curtainPos.x, pos.z - curtainPos.z)
    consider({
      id: 'motorized-curtains',
      kind: 'curtain',
      label: '电动窗帘',
      actionLabel: '拉窗帘',
      x: curtainPos.x,
      z: curtainPos.z,
    }, dist)
  }

  for (const d of devices) {
    const dist = Math.hypot(pos.x - d.x, pos.z - d.z)
    consider({
      id: `device:${d.deviceId}`,
      kind: 'device',
      label: d.name,
      actionLabel: `${d.active ? '关' : '开'}${d.name}`,
      x: d.x,
      z: d.z,
      deviceId: d.deviceId,
    }, dist)
  }

  return best
}

