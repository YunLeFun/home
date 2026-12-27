import { FURNITURE_KINDS, PHOTO_LABELS } from '~/constants/furniture'
import type { FurnitureSpec, PlanWall } from '~/constants/scene3d'
import type { DeviceKind, DevicePlacement, HomePoint } from '~/types'
import { getScene3DTemplate } from '~/utils/floorplan-registry'
import { pointInPolygon } from '~/utils/home'
import {
  buildHeadlessColliders,
  type ColliderBox3D,
  type ColliderWallOBB,
} from './colliders'
import type { ResolvedHome } from './layout'
import { furnitureFootprint } from './layout'
import type { FloorBounds } from './projection'
import { isPlan, PLAN3D, planX, planZ, roomAt, roomBounds, SCENE3D, worldX } from './projection'

export const RESIDENT_RADIUS = 0.175
export const RESIDENT_HEIGHT = 1.05
export const STEP_HEIGHT = 0.12
export const WALL_HALF_THICKNESS = 0.06
export const WALK_SPEED = 1.45
export const JOG_SPEED = 2.35
export const STRIDE_LENGTH = 0.72
export const JUMP_VELOCITY = 3.55
export const JUMP_GRAVITY = 11.5
export const INTERACT_RANGE = 1.25

const SUBSTEP_DISTANCE = 0.04
const WALKABLE_EPSILON = 0.004
const PLAN_DOOR_LINTEL_HEIGHT = 2.1
const ELEVATION_HALL_LINTEL_HEIGHT = 2.12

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

interface GridComponents {
  ids: Int32Array
  sizes: number[]
  mainCompId: number
  roomMainComp: Map<string, number>
}

interface NavGrid {
  cellSize: number
  cols: number
  rows: number
  x0: number
  z0: number
  walkable: Uint8Array
  components?: GridComponents
}

export interface BuildWalkSpaceOptions {
  sceneColliders?: ColliderBox3D[]
  placements?: readonly DevicePlacement[]
  openDoors?: ReadonlySet<string>
  robotCleaning?: boolean
}

export interface WalkSpace {
  home: ResolvedHome
  restrictRoomId: string | null
  plan: boolean
  bounds: FloorBounds
  roomPolygons: HomePoint[][]
  colliders: ColliderBox3D[]
  dynamicColliders: ColliderBox3D[]
  wallBoxes: ColliderWallOBB[]
  obstacles: FloorBounds[]
  walls: WallSegment[]
  grid: NavGrid | null
}

export interface CharacterState3D {
  x: number
  y: number
  z: number
  vy: number
  grounded: boolean
}

export interface CharacterStepInput {
  dx: number
  dz: number
  dt: number
  jump?: boolean
  includeDynamic?: boolean
}

export interface CharacterStepResult {
  state: CharacterState3D
  moved: number
  landed: boolean
  hitCeiling: boolean
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v))
}

function closestPointOnWallOBB(px: number, pz: number, wall: ColliderWallOBB) {
  const nx = -wall.tz
  const nz = wall.tx
  const dx = px - wall.cx
  const dz = pz - wall.cz
  const u = dx * wall.tx + dz * wall.tz
  const v = dx * nx + dz * nz
  const cu = clamp(u, -wall.halfLen, wall.halfLen)
  const cv = clamp(v, -wall.halfThick, wall.halfThick)
  const qx = wall.cx + cu * wall.tx + cv * nx
  const qz = wall.cz + cu * wall.tz + cv * nz
  const rx = px - qx
  const rz = pz - qz
  return { u, v, nx, nz, qx, qz, rx, rz, distSq: rx * rx + rz * rz }
}

function segmentToWallOBB(x0: number, z0: number, x1: number, z1: number, halfThick: number, y0: number, y1: number): ColliderWallOBB | null {
  const dx = x1 - x0
  const dz = z1 - z0
  const len = Math.hypot(dx, dz)
  if (len < 1e-4)
    return null
  return {
    cx: (x0 + x1) / 2,
    cz: (z0 + z1) / 2,
    tx: dx / len,
    tz: dz / len,
    halfLen: len / 2,
    halfThick,
    y0,
    y1,
  }
}

function pointToPolygonEdgeDistSq(px: number, pz: number, poly: HomePoint[]): number {
  let minSq = Infinity
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[j]!
    const b = poly[i]!
    const dx = b.x - a.x
    const dz = b.y - a.y
    const lenSq = dx * dx + dz * dz
    const t = lenSq > 1e-12 ? clamp(((px - a.x) * dx + (pz - a.y) * dz) / lenSq, 0, 1) : 0
    const rx = px - (a.x + t * dx)
    const rz = pz - (a.y + t * dz)
    const dSq = rx * rx + rz * rz
    if (dSq < minSq)
      minSq = dSq
  }
  return minSq
}

function slicePlanWallGeometry(wall: PlanWall, width: number, height: number, wallRadius: number): { segments: WallSegment[], boxes: ColliderWallOBB[] } {
  const segments: WallSegment[] = []
  const boxes: ColliderWallOBB[] = []
  const isRail = (wall.height ?? 'full') === 'rail'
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
      if (!isRail) {
        const lintelFrom = Math.max(0, a)
        const lintelTo = Math.min(length, b)
        if (lintelTo - lintelFrom >= 0.01) {
          const lx0 = start.x + ux * lintelFrom
          const lz0 = start.z + uz * lintelFrom
          const lx1 = start.x + ux * lintelTo
          const lz1 = start.z + uz * lintelTo
          const lintelObb = segmentToWallOBB(lx0, lz0, lx1, lz1, WALL_HALF_THICKNESS, PLAN_DOOR_LINTEL_HEIGHT, PLAN3D.height)
          if (lintelObb)
            boxes.push(lintelObb)
        }
      }
      cursor = Math.max(cursor, b)
    }
    if (cursor < last)
      solids.push([cursor, last])
    for (const [from, to] of solids) {
      if (to - from < 0.01)
        continue
      const x0 = start.x + ux * from
      const z0 = start.z + uz * from
      const x1 = start.x + ux * to
      const z1 = start.z + uz * to
      segments.push({ x0, z0, x1, z1, radius: wallRadius })
      const obb = segmentToWallOBB(x0, z0, x1, z1, WALL_HALF_THICKNESS, 0, PLAN3D.height)
      if (obb)
        boxes.push(obb)
    }
    travelled += length
  }
  return { segments, boxes }
}

function verticalOverlaps(y0: number, y1: number, charBottom: number, charTop: number): boolean {
  return y1 > charBottom && y0 < charTop
}

function forEachActiveCollider(space: WalkSpace, fn: (c: ColliderBox3D) => boolean | undefined, includeDynamic = true): boolean {
  for (const c of space.colliders) {
    if (fn(c))
      return true
  }
  if (includeDynamic) {
    for (const c of space.dynamicColliders) {
      if (fn(c))
        return true
    }
  }
  return false
}

function colliderHorizontalOverlap(c: ColliderBox3D, x: number, z: number, radius: number): boolean {
  if (c.shape === 'cylinder') {
    const cx = (c.x0 + c.x1) / 2
    const cz = (c.z0 + c.z1) / 2
    const cr = Math.max(c.x1 - c.x0, c.z1 - c.z0) / 2
    const dx = x - cx
    const dz = z - cz
    const limit = cr + radius
    return dx * dx + dz * dz < limit * limit
  }
  const cx = clamp(x, c.x0, c.x1)
  const cz = clamp(z, c.z0, c.z1)
  const dx = x - cx
  const dz = z - cz
  return dx * dx + dz * dz < radius * radius
}

function pushOutCollider(c: ColliderBox3D, x: number, z: number, radius: number): { x: number, z: number, pushed: number } {
  if (c.shape === 'cylinder') {
    const cx = (c.x0 + c.x1) / 2
    const cz = (c.z0 + c.z1) / 2
    const cr = Math.max(c.x1 - c.x0, c.z1 - c.z0) / 2
    const dx = x - cx
    const dz = z - cz
    const distSq = dx * dx + dz * dz
    const minDist = cr + radius
    if (distSq >= minDist * minDist)
      return { x, z, pushed: 0 }
    if (distSq > 1e-12) {
      const dist = Math.sqrt(distSq)
      const push = minDist - dist
      return { x: x + (dx / dist) * push, z: z + (dz / dist) * push, pushed: push }
    }
    return { x: x + minDist, z, pushed: minDist }
  }
  const cx = clamp(x, c.x0, c.x1)
  const cz = clamp(z, c.z0, c.z1)
  const dx = x - cx
  const dz = z - cz
  const distSq = dx * dx + dz * dz
  if (distSq === 0) {
    const toLeft = x - c.x0
    const toRight = c.x1 - x
    const toTop = z - c.z0
    const toBottom = c.z1 - z
    const minD = Math.min(toLeft, toRight, toTop, toBottom)
    const push = minD + radius
    if (minD === toLeft)
      return { x: c.x0 - radius, z, pushed: push }
    if (minD === toRight)
      return { x: c.x1 + radius, z, pushed: push }
    if (minD === toTop)
      return { x, z: c.z0 - radius, pushed: push }
    return { x, z: c.z1 + radius, pushed: push }
  }
  if (distSq < radius * radius) {
    const dist = Math.sqrt(distSq)
    const push = radius - dist
    return { x: x + (dx / dist) * push, z: z + (dz / dist) * push, pushed: push }
  }
  return { x, z, pushed: 0 }
}

export function buildWalkSpace(home: ResolvedHome, restrictRoomId: string | null = null, options: BuildWalkSpaceOptions = {}): WalkSpace {
  const { template } = home
  const colliders: ColliderBox3D[] = options.sceneColliders
    ? options.sceneColliders.map(c => ({ ...c }))
    : buildHeadlessColliders(home, restrictRoomId, options.placements, options.openDoors, options.robotCleaning)

  const obstacles: FloorBounds[] = []
  for (const c of colliders) {
    if (c.y0 < RESIDENT_HEIGHT && c.y1 > STEP_HEIGHT)
      obstacles.push({ x0: c.x0, x1: c.x1, z0: c.z0, z1: c.z1 })
  }

  const walls: WallSegment[] = []
  const wallBoxes: ColliderWallOBB[] = []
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
    for (const wall of plan?.walls ?? []) {
      const built = slicePlanWallGeometry(wall, template.width, template.height, wallRadius)
      walls.push(...built.segments)
      wallBoxes.push(...built.boxes)
    }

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
      colliders,
      dynamicColliders: [],
      wallBoxes,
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

  const addElevationWall = (x0: number, z0: number, x1: number, z1: number) => {
    walls.push({ x0, z0, x1, z1, radius: wallRadius })
    const obb = segmentToWallOBB(x0, z0, x1, z1, WALL_HALF_THICKNESS, 0, SCENE3D.height)
    if (obb)
      wallBoxes.push(obb)
  }

  if (!restrictRoomId) {
    template.rooms.forEach((room, index) => {
      const rx0 = Math.max(left, worldX(room.x, template.width))
      const rx1 = Math.min(right, worldX(room.x + room.width, template.width))
      const roomDepth = roomBounds(template, room.id).z1
      if (index > 0) {
        const prevDepth = roomBounds(template, template.rooms[index - 1]!.id).z1
        const length = Math.min(roomDepth, prevDepth)
        addElevationWall(rx0, 0, rx0, length)
      }
      if (room.hallDoor) {
        const start = rx0 + room.hallDoor.at / 100
        const end = start + room.hallDoor.width / 100
        const z = room.hallDoor.depth / 100
        if (start > rx0 + 0.01)
          addElevationWall(rx0, z, start, z)
        if (end - start >= 0.01) {
          const lintelObb = segmentToWallOBB(start, z, end, z, WALL_HALF_THICKNESS, ELEVATION_HALL_LINTEL_HEIGHT, SCENE3D.height)
          if (lintelObb)
            wallBoxes.push(lintelObb)
        }
        if (rx1 > end + 0.01)
          addElevationWall(end, z, rx1, z)
      }
    })
  }

  return {
    home,
    restrictRoomId,
    plan: false,
    bounds,
    roomPolygons,
    colliders,
    dynamicColliders: [],
    wallBoxes,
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

function checkClearanceAt(
  space: WalkSpace,
  x: number,
  z: number,
  radius: number,
  y: number,
  includeDynamic: boolean,
  grounded: boolean,
): boolean {
  const rSq = radius * radius
  const bodyTop = y + RESIDENT_HEIGHT
  const blockedByCollider = forEachActiveCollider(space, (c) => {
    const bodyBottom = grounded && c.standable ? y + STEP_HEIGHT : y + 0.01
    if (!verticalOverlaps(c.y0, c.y1, bodyBottom, bodyTop))
      return false
    return colliderHorizontalOverlap(c, x, z, radius)
  }, includeDynamic)
  if (blockedByCollider)
    return false

  for (const wall of space.wallBoxes) {
    if (!verticalOverlaps(wall.y0, wall.y1, y, bodyTop))
      continue
    if (closestPointOnWallOBB(x, z, wall).distSq < rSq)
      return false
  }
  return true
}

export function isWalkable(
  space: WalkSpace,
  x: number,
  z: number,
  radius = RESIDENT_RADIUS,
  y = 0,
  includeDynamic = true,
  grounded = true,
): boolean {
  const edgeMargin = space.plan ? 0 : radius
  if (!isInsideFloor(space, x, z, edgeMargin))
    return false
  if (!checkClearanceAt(space, x, z, radius, y, includeDynamic, grounded))
    return false
  if (grounded) {
    const stepSupport = findSupportHeight(space, x, z, y, STEP_HEIGHT)
    if (stepSupport > y + 0.005 && stepSupport <= y + STEP_HEIGHT) {
      if (!checkClearanceAt(space, x, z, radius, stepSupport, includeDynamic, true))
        return false
    }
  }
  return true
}

export function findSupportHeight(
  space: WalkSpace,
  x: number,
  z: number,
  currentY: number,
  maxStepUp = STEP_HEIGHT,
  includeDynamic = true,
): number {
  let support = 0
  const footRadius = RESIDENT_RADIUS * 0.72
  const maxSurface = currentY + maxStepUp
  forEachActiveCollider(space, (c) => {
    if (!c.standable)
      return
    if (c.y1 <= support || c.y1 > maxSurface)
      return
    if (colliderHorizontalOverlap(c, x, z, footRadius))
      support = c.y1
  }, includeDynamic)
  return support
}

export function findCeilingHeight(
  space: WalkSpace,
  x: number,
  z: number,
  currentY: number,
  includeDynamic = true,
): number {
  let ceiling = Infinity
  const headRadius = RESIDENT_RADIUS
  const minCeiling = currentY + RESIDENT_HEIGHT - 0.05
  forEachActiveCollider(space, (c) => {
    if (c.y0 >= ceiling || c.y0 < minCeiling)
      return
    if (colliderHorizontalOverlap(c, x, z, headRadius))
      ceiling = c.y0
  }, includeDynamic)
  const headRadiusSq = headRadius * headRadius
  for (const wall of space.wallBoxes) {
    if (wall.y0 >= ceiling || wall.y0 < minCeiling)
      continue
    if (closestPointOnWallOBB(x, z, wall).distSq < headRadiusSq)
      ceiling = wall.y0
  }
  return ceiling
}

function pushOutWallOBB(x: number, z: number, wall: ColliderWallOBB, radius: number): { x: number, z: number, pushed: number } {
  const hit = closestPointOnWallOBB(x, z, wall)
  if (hit.distSq === 0) {
    const penU = wall.halfLen - Math.abs(hit.u)
    const penV = wall.halfThick - Math.abs(hit.v)
    if (penV <= penU) {
      const sign = hit.v >= 0 ? 1 : -1
      const amount = penV + radius
      return { x: x + hit.nx * sign * amount, z: z + hit.nz * sign * amount, pushed: amount }
    }
    const sign = hit.u >= 0 ? 1 : -1
    const amount = penU + radius
    return { x: x + wall.tx * sign * amount, z: z + wall.tz * sign * amount, pushed: amount }
  }
  if (hit.distSq < radius * radius) {
    const dist = Math.sqrt(hit.distSq)
    const amount = radius - dist
    return { x: x + (hit.rx / dist) * amount, z: z + (hit.rz / dist) * amount, pushed: amount }
  }
  return { x, z, pushed: 0 }
}

function pushOut(
  space: WalkSpace,
  x: number,
  z: number,
  y = 0,
  radius = RESIDENT_RADIUS,
  grounded = true,
  includeDynamic = true,
): WalkPoint {
  const bodyTop = y + RESIDENT_HEIGHT
  const margin = space.plan ? 0 : radius

  for (let iter = 0; iter < 8; iter++) {
    let maxPush = 0
    forEachActiveCollider(space, (c) => {
      const bodyBottom = grounded && c.standable ? y + STEP_HEIGHT : y + 0.01
      if (!verticalOverlaps(c.y0, c.y1, bodyBottom, bodyTop))
        return
      const res = pushOutCollider(c, x, z, radius)
      x = res.x
      z = res.z
      if (res.pushed > maxPush)
        maxPush = res.pushed
    }, includeDynamic)
    for (const wall of space.wallBoxes) {
      if (!verticalOverlaps(wall.y0, wall.y1, y, bodyTop))
        continue
      const res = pushOutWallOBB(x, z, wall, radius)
      x = res.x
      z = res.z
      if (res.pushed > maxPush)
        maxPush = res.pushed
    }
    const clampedX = clamp(x, space.bounds.x0 + margin, space.bounds.x1 - margin)
    const clampedZ = clamp(z, space.bounds.z0 + margin, space.bounds.z1 - margin)
    if (clampedX !== x || clampedZ !== z) {
      maxPush = Math.max(maxPush, Math.hypot(clampedX - x, clampedZ - z))
      x = clampedX
      z = clampedZ
    }
    if (maxPush < 1e-5)
      break
  }
  return { x, z }
}

function segmentIntersectsWallSolid(ax: number, az: number, bx: number, bz: number, wall: ColliderWallOBB): boolean {
  const nx = -wall.tz
  const nz = wall.tx
  const dax = ax - wall.cx
  const daz = az - wall.cz
  const dbx = bx - wall.cx
  const dbz = bz - wall.cz
  const u0 = dax * wall.tx + daz * wall.tz
  const v0 = dax * nx + daz * nz
  const u1 = dbx * wall.tx + dbz * wall.tz
  const v1 = dbx * nx + dbz * nz
  const du = u1 - u0
  const dv = v1 - v0

  if (Math.abs(u0) <= wall.halfLen && Math.abs(v0) <= wall.halfThick) {
    if ((v0 > 0 && v1 < 0) || (v0 < 0 && v1 > 0)) {
      const t = -v0 / dv
      return Math.abs(u0 + t * du) <= wall.halfLen + 1e-4
    }
    return false
  }

  let tMin = 0
  let tMax = 1
  const clip = (p: number, q: number): boolean => {
    if (Math.abs(p) < 1e-12)
      return q >= 0
    const r = q / p
    if (p < 0) {
      if (r > tMax) return false
      if (r > tMin) tMin = r
    }
    else {
      if (r < tMin) return false
      if (r < tMax) tMax = r
    }
    return true
  }

  if (!clip(-du, u0 + wall.halfLen)) return false
  if (!clip(du, wall.halfLen - u0)) return false
  if (!clip(-dv, v0 + wall.halfThick)) return false
  if (!clip(dv, wall.halfThick - v0)) return false
  return tMin <= tMax
}

function doorBoxToOBB(c: ColliderBox3D): ColliderWallOBB {
  const hx = (c.x1 - c.x0) / 2
  const hz = (c.z1 - c.z0) / 2
  const cx = (c.x0 + c.x1) / 2
  const cz = (c.z0 + c.z1) / 2
  if (hx >= hz)
    return { cx, cz, tx: 1, tz: 0, halfLen: hx, halfThick: hz, y0: c.y0, y1: c.y1 }
  return { cx, cz, tx: 0, tz: 1, halfLen: hz, halfThick: hx, y0: c.y0, y1: c.y1 }
}

function segmentIntersectsSolidDisk(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  cx: number,
  cz: number,
  radius: number,
): boolean {
  const rSq = radius * radius
  const dax = ax - cx
  const daz = az - cz
  const distASq = dax * dax + daz * daz
  const dx = bx - ax
  const dz = bz - az
  const lenSq = dx * dx + dz * dz
  const t = lenSq > 1e-12 ? clamp(((cx - ax) * dx + (cz - az) * dz) / lenSq, 0, 1) : 0
  const px = ax + t * dx
  const pz = az + t * dz
  const closestDistSq = (px - cx) ** 2 + (pz - cz) ** 2
  if (distASq <= rSq) {
    if (distASq <= 0.05 * 0.05)
      return false
    const dot = dx * (cx - ax) + dz * (cz - az)
    return dot > 0 && closestDistSq < distASq - 1e-4 && t > 1e-3 && t < 1
  }
  return closestDistSq <= rSq
}

export function canTransitionWithoutWallCrossing(
  space: WalkSpace,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  y: number,
  grounded = true,
  includeDynamic = true,
): boolean {
  const dist = Math.hypot(bx - ax, bz - az)
  if (dist < 1e-7)
    return true
  const bodyTop = y + RESIDENT_HEIGHT
  const validateRadius = RESIDENT_RADIUS - WALKABLE_EPSILON
  const maxAllowedSq = validateRadius * validateRadius
  const activeWalls: Array<{ wall: ColliderWallOBB, minAllowedSq: number }> = []
  for (const wall of space.wallBoxes) {
    if (!verticalOverlaps(wall.y0, wall.y1, y, bodyTop))
      continue
    if (segmentIntersectsWallSolid(ax, az, bx, bz, wall))
      return false
    const startDistSq = closestPointOnWallOBB(ax, az, wall).distSq
    activeWalls.push({ wall, minAllowedSq: Math.min(startDistSq, maxAllowedSq) - 1e-4 })
  }

  const interveningColliders: ColliderBox3D[] = []
  const blockedByCollider = forEachActiveCollider(space, (c) => {
    const bodyBottom = grounded && c.standable ? y + STEP_HEIGHT : y + 0.01
    if (!verticalOverlaps(c.y0, c.y1, bodyBottom, bodyTop))
      return false
    if (c.kind === 'door') {
      const obb = doorBoxToOBB(c)
      if (segmentIntersectsWallSolid(ax, az, bx, bz, obb))
        return true
      const startDistSq = closestPointOnWallOBB(ax, az, obb).distSq
      activeWalls.push({ wall: obb, minAllowedSq: Math.min(startDistSq, maxAllowedSq) - 1e-4 })
      return false
    }
    if (c.shape === 'cylinder') {
      const cx = (c.x0 + c.x1) / 2
      const cz = (c.z0 + c.z1) / 2
      const cr = Math.max(c.x1 - c.x0, c.z1 - c.z0) / 2
      if (segmentIntersectsSolidDisk(ax, az, bx, bz, cx, cz, cr))
        return true
    }
    else {
      const obb = doorBoxToOBB(c)
      if (segmentIntersectsWallSolid(ax, az, bx, bz, obb))
        return true
    }
    if (!colliderHorizontalOverlap(c, ax, az, validateRadius))
      interveningColliders.push(c)
    return false
  }, includeDynamic)
  if (blockedByCollider)
    return false

  const steps = Math.max(1, Math.ceil(dist / SUBSTEP_DISTANCE))
  const edgeMargin = space.plan ? 0 : RESIDENT_RADIUS
  const startInside = isInsideFloor(space, ax, az, edgeMargin)
  for (let i = 1; i < steps; i++) {
    const t = i / steps
    const px = ax + (bx - ax) * t
    const pz = az + (bz - az) * t
    if (startInside && !isInsideFloor(space, px, pz, edgeMargin))
      return false
    for (const entry of activeWalls) {
      if (entry.minAllowedSq > 0 && closestPointOnWallOBB(px, pz, entry.wall).distSq < entry.minAllowedSq)
        return false
    }
    for (const c of interveningColliders) {
      if (colliderHorizontalOverlap(c, px, pz, validateRadius))
        return false
    }
  }
  return true
}

function nearestReachableWalkable(
  space: WalkSpace,
  from: WalkPoint,
  maxRadius = 0.9,
  y = 0,
  grounded = true,
  includeDynamic = true,
): WalkPoint | null {
  if (isWalkable(space, from.x, from.z, RESIDENT_RADIUS, y, includeDynamic, grounded))
    return { x: from.x, z: from.z }
  const step = 0.06
  const angles = 24
  for (let r = step; r <= maxRadius + 1e-6; r += step) {
    let best: WalkPoint | null = null
    let bestDist = Infinity
    for (let i = 0; i < angles; i++) {
      const a = (i / angles) * Math.PI * 2
      const x = from.x + Math.cos(a) * r
      const z = from.z + Math.sin(a) * r
      if (!isWalkable(space, x, z, RESIDENT_RADIUS, y, includeDynamic, grounded))
        continue
      if (!canTransitionWithoutWallCrossing(space, from.x, from.z, x, z, y, grounded, includeDynamic))
        continue
      const d = Math.hypot(x - from.x, z - from.z)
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

export function resolveWalkMove(
  space: WalkSpace,
  from: WalkPoint,
  dx: number,
  dz: number,
  y = 0,
  grounded = true,
  includeDynamic = true,
): WalkPoint {
  const total = Math.hypot(dx, dz)
  if (total < 1e-7)
    return { x: from.x, z: from.z }
  const steps = Math.max(1, Math.ceil(total / SUBSTEP_DISTANCE))
  const sx = dx / steps
  const sz = dz / steps
  const validateRadius = RESIDENT_RADIUS - WALKABLE_EPSILON
  let cur = { x: from.x, z: from.z }
  for (let i = 0; i < steps; i++) {
    const candidate = pushOut(space, cur.x + sx, cur.z + sz, y, RESIDENT_RADIUS, grounded, includeDynamic)
    if (isWalkable(space, candidate.x, candidate.z, validateRadius, y, includeDynamic, grounded)
      && canTransitionWithoutWallCrossing(space, cur.x, cur.z, candidate.x, candidate.z, y, grounded, includeDynamic)) {
      cur = candidate
      continue
    }
    const slideX = pushOut(space, cur.x + sx, cur.z, y, RESIDENT_RADIUS, grounded, includeDynamic)
    if (isWalkable(space, slideX.x, slideX.z, validateRadius, y, includeDynamic, grounded)
      && canTransitionWithoutWallCrossing(space, cur.x, cur.z, slideX.x, slideX.z, y, grounded, includeDynamic)) {
      cur = slideX
      continue
    }
    const slideZ = pushOut(space, cur.x, cur.z + sz, y, RESIDENT_RADIUS, grounded, includeDynamic)
    if (isWalkable(space, slideZ.x, slideZ.z, validateRadius, y, includeDynamic, grounded)
      && canTransitionWithoutWallCrossing(space, cur.x, cur.z, slideZ.x, slideZ.z, y, grounded, includeDynamic)) {
      cur = slideZ
      continue
    }
    break
  }
  return cur
}

function ensureGridComponents(grid: NavGrid): GridComponents {
  if (grid.components)
    return grid.components
  const { cols, rows, walkable } = grid
  const total = cols * rows
  const ids = new Int32Array(total).fill(-1)
  const sizes: number[] = []
  const queue = new Int32Array(total)
  let nextId = 0
  let mainCompId = -1
  let mainCompSize = 0

  for (let idx = 0; idx < total; idx++) {
    if (!walkable[idx] || ids[idx] !== -1)
      continue
    const cid = nextId++
    let head = 0
    let tail = 0
    ids[idx] = cid
    queue[tail++] = idx
    while (head < tail) {
      const cur = queue[head++]!
      const cr = Math.floor(cur / cols)
      const cc = cur - cr * cols
      for (const [dc, dr] of NEIGHBORS) {
        const nc = cc + dc
        const nr = cr + dr
        if (nc < 0 || nc >= cols || nr < 0 || nr >= rows)
          continue
        const nIdx = nr * cols + nc
        if (!walkable[nIdx] || ids[nIdx] !== -1)
          continue
        if (dc !== 0 && dr !== 0) {
          if (!walkable[cr * cols + nc] || !walkable[nr * cols + cc])
            continue
        }
        ids[nIdx] = cid
        queue[tail++] = nIdx
      }
    }
    sizes.push(tail)
    if (tail > mainCompSize) {
      mainCompSize = tail
      mainCompId = cid
    }
  }

  grid.components = { ids, sizes, mainCompId, roomMainComp: new Map() }
  return grid.components
}

function getRoomMainCompId(space: WalkSpace, grid: NavGrid, comps: GridComponents, roomId: string): number {
  const cached = comps.roomMainComp.get(roomId)
  if (cached !== undefined)
    return cached
  const poly = roomPolygonFor(space, roomId)
  let bestComp = -1
  if (poly) {
    const counts = new Map<number, number>()
    let bestCount = 0
    const { cols, rows, x0, z0, cellSize } = grid
    for (let r = 0; r < rows; r++) {
      const z = z0 + r * cellSize
      const rowOffset = r * cols
      for (let c = 0; c < cols; c++) {
        const cid = comps.ids[rowOffset + c]!
        if (cid === -1)
          continue
        const x = x0 + c * cellSize
        if (!pointInPolygon({ x, y: z }, poly))
          continue
        const next = (counts.get(cid) ?? 0) + 1
        counts.set(cid, next)
        if (next > bestCount) {
          bestCount = next
          bestComp = cid
        }
      }
    }
  }
  comps.roomMainComp.set(roomId, bestComp)
  return bestComp
}

const doorOpenGridCache = new WeakMap<WalkSpace, NavGrid | null>()

function getDoorOpenGrid(space: WalkSpace): NavGrid | null {
  if (doorOpenGridCache.has(space))
    return doorOpenGridCache.get(space)!
  const hasDoor = space.colliders.some(c => c.kind === 'door')
  if (!hasDoor) {
    doorOpenGridCache.set(space, null)
    return null
  }
  const openSpace: WalkSpace = {
    ...space,
    grid: null,
    colliders: space.colliders.filter(c => c.kind !== 'door'),
  }
  const g = ensureGrid(openSpace)
  doorOpenGridCache.set(space, g)
  return g
}

function isEscapableGridComp(
  space: WalkSpace,
  grid: NavGrid,
  comps: ReturnType<typeof ensureGridComponents>,
  x: number,
  z: number,
  cid: number,
): boolean {
  if (cid === -1)
    return false
  if (cid === comps.mainCompId)
    return true
  if (space.restrictRoomId !== null)
    return cid === getRoomMainCompId(space, grid, comps, space.restrictRoomId)
  // In whole-home multi-room mode, evaluate against the door-open layout so temporarily
  // closing a room door does not turn an entire bedroom into a trapped pocket, while
  // genuine disconnected pockets behind furniture remain rejected.
  if (space.home.template.rooms.length > 1) {
    const openGrid = getDoorOpenGrid(space)
    if (!openGrid)
      return false
    const openComps = ensureGridComponents(openGrid)
    const oc = cellFor(openGrid, { x, z })
    return openComps.ids[oc.r * openGrid.cols + oc.c] === openComps.mainCompId
  }
  return (comps.sizes[cid] ?? 0) * grid.cellSize * grid.cellSize >= 2.0
}

function isEscapableFloorPoint(space: WalkSpace, x: number, z: number): boolean {
  const grid = ensureGrid(space)
  const comps = ensureGridComponents(grid)
  if (comps.mainCompId === -1)
    return false
  const base = cellFor(grid, { x, z })
  let c = base.c
  let r = base.r
  let cid = comps.ids[r * grid.cols + c]!
  if (cid === -1) {
    const near = nearestWalkableCell(space, grid, { x, z }, false, true)
    if (near && Math.abs(near.c - base.c) <= 2 && Math.abs(near.r - base.r) <= 2) {
      c = near.c
      r = near.r
      cid = comps.ids[r * grid.cols + c]!
    }
  }
  if (cid !== -1)
    return isEscapableGridComp(space, grid, comps, x, z, cid)
  if (!isWalkable(space, x, z, RESIDENT_RADIUS - WALKABLE_EPSILON, 0, false, true))
    return false
  // Fine bounded BFS when the 6 cm grid misses a narrow walkable pocket or aisle.
  const step = 0.04
  const maxNodes = 64
  const maxDistSq = 1.0
  const keyOf = (ix: number, iz: number) => `${ix},${iz}`
  const queue: Array<{ ix: number, iz: number, px: number, pz: number }> = [{ ix: 0, iz: 0, px: x, pz: z }]
  const visited = new Set<string>([keyOf(0, 0)])
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const
  let head = 0
  while (head < queue.length && head < maxNodes) {
    const cur = queue[head++]!
    for (const [dx, dz] of dirs) {
      const nix = cur.ix + dx
      const niz = cur.iz + dz
      const k = keyOf(nix, niz)
      if (visited.has(k))
        continue
      const nx = x + nix * step
      const nz = z + niz * step
      if ((nx - x) * (nx - x) + (nz - z) * (nz - z) > maxDistSq)
        continue
      visited.add(k)
      if (!isWalkable(space, nx, nz, RESIDENT_RADIUS - WALKABLE_EPSILON, 0, false, true))
        continue
      if (!canTransitionWithoutWallCrossing(space, cur.px, cur.pz, nx, nz, 0, true, false))
        continue
      const nc = cellFor(grid, { x: nx, z: nz })
      const ncid = comps.ids[nc.r * grid.cols + nc.c]!
      if (isEscapableGridComp(space, grid, comps, nx, nz, ncid))
        return true
      queue.push({ ix: nix, iz: niz, px: nx, pz: nz })
    }
  }
  return false
}

function isEnteringTrappedFloorPocket(space: WalkSpace, x: number, z: number, includeDynamic: boolean): boolean {
  if (isWalkable(space, x, z, RESIDENT_RADIUS - WALKABLE_EPSILON, 0, includeDynamic, true))
    return !isEscapableFloorPoint(space, x, z)
  // Ignore low non-standable floor obstacles (e.g. a parked vacuum) with no taller/standable blocker at the same spot.
  let hasLowObstacle = false
  const hasTallBlocker = forEachActiveCollider(space, (c) => {
    if (!colliderHorizontalOverlap(c, x, z, RESIDENT_RADIUS - WALKABLE_EPSILON))
      return false
    if (!c.standable && c.y1 > 0.01 && c.y1 <= 0.2) {
      hasLowObstacle = true
      return false
    }
    return c.standable || c.y1 > 0.2
  }, includeDynamic)
  if (hasLowObstacle && !hasTallBlocker)
    return false
  const pushed = recoverValidPosition(space, x, z, 0, true, includeDynamic)
  return !pushed || !isEscapableFloorPoint(space, pushed.x, pushed.z)
}

export function recoverValidPosition(
  space: WalkSpace,
  x: number,
  z: number,
  y = 0,
  grounded = true,
  includeDynamic = true,
): WalkPoint | null {
  if (isWalkable(space, x, z, RESIDENT_RADIUS - WALKABLE_EPSILON, y, includeDynamic, grounded))
    return { x, z }
  const pushed = pushOut(space, x, z, y, RESIDENT_RADIUS, grounded, includeDynamic)
  if (isWalkable(space, pushed.x, pushed.z, RESIDENT_RADIUS - WALKABLE_EPSILON, y, includeDynamic, grounded)
    && canTransitionWithoutWallCrossing(space, x, z, pushed.x, pushed.z, y, grounded, includeDynamic))
    return pushed
  const reachable = nearestReachableWalkable(space, { x, z }, 0.9, y, grounded, includeDynamic)
  if (reachable)
    return reachable
  // When trapped inside a closed door at a restricted room edge (e.g. focused kitchen view),
  // allow recovering onto the focused room's valid floor without crossing solid walls.
  const bodyTop = y + RESIDENT_HEIGHT
  const inClosedDoor = space.colliders.some(c =>
    c.kind === 'door'
    && verticalOverlaps(c.y0, c.y1, y + 0.01, bodyTop)
    && colliderHorizontalOverlap(c, x, z, RESIDENT_RADIUS - WALKABLE_EPSILON),
  )
  if (space.restrictRoomId !== null && inClosedDoor) {
    const doorExemptSpace: WalkSpace = {
      ...space,
      colliders: space.colliders.filter(c =>
        !(c.kind === 'door'
          && verticalOverlaps(c.y0, c.y1, y + 0.01, bodyTop)
          && colliderHorizontalOverlap(c, x, z, RESIDENT_RADIUS - WALKABLE_EPSILON)),
      ),
    }
    const step = 0.06
    const angles = 24
    for (let rad = step; rad <= 0.9 + 1e-6; rad += step) {
      let best: WalkPoint | null = null
      let bestDist = Infinity
      for (let i = 0; i < angles; i++) {
        const a = (i / angles) * Math.PI * 2
        const cx = x + Math.cos(a) * rad
        const cz = z + Math.sin(a) * rad
        if (!isWalkable(space, cx, cz, RESIDENT_RADIUS, y, includeDynamic, grounded))
          continue
        if (!canTransitionWithoutWallCrossing(doorExemptSpace, x, z, cx, cz, y, grounded, includeDynamic))
          continue
        const d = Math.hypot(cx - x, cz - z)
        if (d < bestDist) {
          bestDist = d
          best = { x: cx, z: cz }
        }
      }
      if (best)
        return best
    }
  }
  return null
}

export function canPlaceDynamicCollider(
  space: WalkSpace,
  collider: ColliderBox3D,
  state: CharacterState3D,
  maxNudge = 0.32,
): boolean {
  const testSpace: WalkSpace = { ...space, dynamicColliders: [collider] }
  if (isWalkable(testSpace, state.x, state.z, RESIDENT_RADIUS - WALKABLE_EPSILON, state.y, true, state.grounded))
    return true
  const nudged = recoverValidPosition(testSpace, state.x, state.z, state.y, state.grounded, true)
  return nudged !== null && Math.hypot(nudged.x - state.x, nudged.z - state.z) <= maxNudge
}

function canDescendSafelyAt(
  space: WalkSpace,
  x: number,
  z: number,
  targetY: number,
  includeDynamic: boolean,
): boolean {
  if (isWalkable(space, x, z, RESIDENT_RADIUS - WALKABLE_EPSILON, targetY, includeDynamic, true))
    return targetY > 0.02 || isEscapableFloorPoint(space, x, z)
  const rec = recoverValidPosition(space, x, z, targetY, true, includeDynamic)
  if (!rec)
    return false
  return targetY > 0.02 || isEscapableFloorPoint(space, rec.x, rec.z)
}

function recoverToNearbySupport(
  space: WalkSpace,
  x: number,
  z: number,
  prevY: number,
  includeDynamic: boolean,
): { x: number, z: number, y: number } | null {
  const step = 0.08
  const angles = 24
  for (let r = step; r <= 1.5 + 1e-6; r += step) {
    let best: { x: number, z: number, y: number } | null = null
    let bestDist = Infinity
    for (let i = 0; i < angles; i++) {
      const a = (i / angles) * Math.PI * 2
      const cx = x + Math.cos(a) * r
      const cz = z + Math.sin(a) * r
      const sy = findSupportHeight(space, cx, cz, prevY, 0.05, includeDynamic)
      if (!isWalkable(space, cx, cz, RESIDENT_RADIUS - WALKABLE_EPSILON, sy, includeDynamic, true))
        continue
      if (sy <= 0.02 && !isEscapableFloorPoint(space, cx, cz))
        continue
      if (!canTransitionWithoutWallCrossing(space, x, z, cx, cz, prevY, false, includeDynamic))
        continue
      const d = Math.hypot(cx - x, cz - z)
      if (d < bestDist) {
        bestDist = d
        best = { x: cx, z: cz, y: sy }
      }
    }
    if (best)
      return best
  }
  return null
}

export function stepCharacter3D(
  space: WalkSpace,
  state: CharacterState3D,
  input: CharacterStepInput,
): CharacterStepResult {
  const includeDynamic = input.includeDynamic ?? true
  let x = state.x
  let y = state.y
  let z = state.z
  let vy = state.vy
  let grounded = state.grounded
  let landed = false
  let hitCeiling = false

  if (input.jump && grounded) {
    vy = JUMP_VELOCITY
    grounded = false
  }

  const total = Math.hypot(input.dx, input.dz)
  let moved = 0
  if (total >= 1e-7) {
    const next = resolveWalkMove(space, { x, z }, input.dx, input.dz, y, grounded, includeDynamic)
    moved = Math.hypot(next.x - x, next.z - z)
    let chosenX = next.x
    let chosenZ = next.z
    let chosenY = y

    // Automatic step-up onto low standable obstacles when horizontal movement was impeded.
    if (grounded && moved < total * 0.8) {
      const stepSupport = findSupportHeight(space, x + input.dx, z + input.dz, y, STEP_HEIGHT, includeDynamic)
      if (stepSupport > y + 0.005
        && stepSupport - y <= STEP_HEIGHT
        && checkClearanceAt(space, x, z, RESIDENT_RADIUS - WALKABLE_EPSILON, stepSupport, includeDynamic, true)) {
        const stepNext = resolveWalkMove(space, { x, z }, input.dx, input.dz, stepSupport, true, includeDynamic)
        const dStepX = stepNext.x - x
        const dStepZ = stepNext.z - z
        const stepMoved = Math.hypot(dStepX, dStepZ)
        const forwardProgress = dStepX * input.dx + dStepZ * input.dz
        if (forwardProgress > 1e-6
          && stepMoved > moved + 1e-4
          && stepMoved <= total + WALKABLE_EPSILON + 1e-3
          && findSupportHeight(space, stepNext.x, stepNext.z, y, STEP_HEIGHT, includeDynamic) > y + 0.005
          && isWalkable(space, stepNext.x, stepNext.z, RESIDENT_RADIUS - WALKABLE_EPSILON, stepSupport, includeDynamic, true)) {
          chosenX = stepNext.x
          chosenZ = stepNext.z
          chosenY = stepSupport
          moved = stepMoved
        }
      }
    }

    x = chosenX
    z = chosenZ
    y = chosenY
  }

  // Prevent airborne horizontal motion from carrying the resident off a safe area into an inescapable floor pocket.
  if (!grounded && (x !== state.x || z !== state.z)) {
    const hasSafeSupportAt = (px: number, pz: number, py: number): boolean => {
      const sup = findSupportHeight(space, px, pz, py, 0.02, includeDynamic)
      return sup > 0.02 && isWalkable(space, px, pz, RESIDENT_RADIUS - WALKABLE_EPSILON, sup, includeDynamic, true)
    }
    if (!hasSafeSupportAt(x, z, y) && isEnteringTrappedFloorPocket(space, x, z, includeDynamic)) {
      if (hasSafeSupportAt(state.x, state.z, state.y) || !isEnteringTrappedFloorPocket(space, state.x, state.z, includeDynamic)) {
        const slides: WalkPoint[] = [
          { x, z: state.z },
          { x: state.x, z },
        ]
        let kept = false
        for (const cand of slides) {
          if (!isWalkable(space, cand.x, cand.z, RESIDENT_RADIUS - WALKABLE_EPSILON, y, includeDynamic, false))
            continue
          if (hasSafeSupportAt(cand.x, cand.z, y) || !isEnteringTrappedFloorPocket(space, cand.x, cand.z, includeDynamic)) {
            x = cand.x
            z = cand.z
            moved = Math.hypot(x - state.x, z - state.z)
            kept = true
            break
          }
        }
        if (!kept) {
          x = state.x
          z = state.z
          moved = 0
        }
      }
    }
  }

  // Always validate and recover overlapping characters, even while movement input is held.
  if (!isWalkable(space, x, z, RESIDENT_RADIUS - WALKABLE_EPSILON, y, includeDynamic, grounded)) {
    const safe = recoverValidPosition(space, x, z, y, grounded, includeDynamic)
    const safeSupport = safe ? findSupportHeight(space, safe.x, safe.z, y, 0.02, includeDynamic) : 0
    const safeTrapped = !grounded && Boolean(safe)
      && safeSupport <= 0.02
      && isEnteringTrappedFloorPocket(space, safe!.x, safe!.z, includeDynamic)
    if (safe && !safeTrapped) {
      moved = Math.max(moved, Math.hypot(safe.x - x, safe.z - z))
      x = safe.x
      z = safe.z
    }
  }

  const prevY = y
  if (grounded) {
    const groundSupport = findSupportHeight(space, x, z, y, STEP_HEIGHT, includeDynamic)
    if (y > groundSupport + 0.005) {
      if (y - groundSupport <= STEP_HEIGHT
        && isWalkable(space, x, z, RESIDENT_RADIUS - WALKABLE_EPSILON, groundSupport, includeDynamic, true)) {
        y = groundSupport
        vy = 0
      }
      else if (state.grounded && y > 0.02 && !canDescendSafelyAt(space, x, z, groundSupport, includeDynamic)) {
        const slides: WalkPoint[] = [
          { x, z: state.z },
          { x: state.x, z },
        ]
        let kept = false
        for (const cand of slides) {
          if (!isWalkable(space, cand.x, cand.z, RESIDENT_RADIUS - WALKABLE_EPSILON, state.y, includeDynamic, true))
            continue
          const sY = findSupportHeight(space, cand.x, cand.z, state.y, STEP_HEIGHT, includeDynamic)
          if (sY >= state.y - 0.005 || canDescendSafelyAt(space, cand.x, cand.z, sY, includeDynamic)) {
            x = cand.x
            z = cand.z
            moved = Math.hypot(x - state.x, z - state.z)
            if (y > sY + 0.005)
              grounded = false
            kept = true
            break
          }
        }
        if (!kept) {
          x = state.x
          z = state.z
          y = state.y
          moved = 0
        }
      }
      else {
        grounded = false
      }
    }
  }

  if (!grounded || vy > 0) {
    // Exact constant-acceleration kinematics so jump peak height is independent of frame rate.
    const nextY = y + vy * input.dt - 0.5 * JUMP_GRAVITY * input.dt * input.dt
    const nextVy = vy - JUMP_GRAVITY * input.dt
    y = nextY
    vy = nextVy
    const ceilingY = findCeilingHeight(space, x, z, prevY, includeDynamic)
    if (y + RESIDENT_HEIGHT > ceilingY) {
      y = Math.max(0, ceilingY - RESIDENT_HEIGHT - 1e-5)
      hitCeiling = true
      if (vy > 0)
        vy = 0
    }
    if (vy <= 0) {
      const airSupport = findSupportHeight(space, x, z, prevY, 0.02, includeDynamic)
      if (y <= airSupport) {
        y = airSupport
        vy = 0
        grounded = true
        landed = true
        if (airSupport <= 0.02 && !isEscapableFloorPoint(space, x, z)) {
          const sup = recoverToNearbySupport(space, x, z, prevY, includeDynamic)
          if (sup) {
            x = sup.x
            z = sup.z
            y = sup.y
          }
          else {
            const room = space.restrictRoomId ?? roomAt(space.home.template, { x, y: 0, z })
            const fallback = findBestRoomSpawn(space, { x, z }, room)
            if (fallback && canTransitionWithoutWallCrossing(space, x, z, fallback.x, fallback.z, 0, false, includeDynamic)) {
              x = fallback.x
              z = fallback.z
              y = 0
            }
          }
        }
      }
    }
  }
  else {
    const groundSupport = findSupportHeight(space, x, z, y, STEP_HEIGHT, includeDynamic)
    if (groundSupport > y + 0.005 && !isWalkable(space, x, z, RESIDENT_RADIUS - WALKABLE_EPSILON, groundSupport, includeDynamic, true)) {
      // Reject stepping up when there is insufficient headroom above the elevated surface.
      x = state.x
      z = state.z
      moved = 0
    }
    else {
      y = groundSupport
    }
    vy = 0
    grounded = true
  }

  // If dropping off a raised surface moved XiaoYun into a wider collider below, recover to a valid spot.
  if (y < prevY - 1e-4 && !isWalkable(space, x, z, RESIDENT_RADIUS - WALKABLE_EPSILON, y, includeDynamic, grounded)) {
    const safe = recoverValidPosition(space, x, z, y, grounded, includeDynamic)
    const safeSupport = safe ? findSupportHeight(space, safe.x, safe.z, y, 0.02, includeDynamic) : 0
    const safeTrapped = Boolean(safe)
      && safeSupport <= 0.02
      && isEnteringTrappedFloorPocket(space, safe!.x, safe!.z, includeDynamic)
    if (safe && !safeTrapped) {
      x = safe.x
      z = safe.z
    }
    else {
      const sup = recoverToNearbySupport(space, x, z, prevY, includeDynamic)
      if (sup) {
        x = sup.x
        z = sup.z
        y = sup.y
        vy = 0
        grounded = true
      }
      else {
        const room = space.restrictRoomId ?? roomAt(space.home.template, { x, y: 0, z })
        const floorSpawn = findBestRoomSpawn(space, { x, z }, room)
        if (floorSpawn && canTransitionWithoutWallCrossing(space, x, z, floorSpawn.x, floorSpawn.z, 0, false, includeDynamic)) {
          x = floorSpawn.x
          z = floorSpawn.z
          y = 0
          vy = 0
          grounded = true
        }
        else {
          const fallbackSupport = findSupportHeight(space, x, z, prevY, 0.02, includeDynamic)
          if (state.y > fallbackSupport + 0.005) {
            x = state.x
            z = state.z
            y = Math.max(y, fallbackSupport)
            grounded = false
          }
          else {
            x = state.x
            z = state.z
            y = state.y
            vy = 0
            grounded = true
          }
        }
      }
    }
  }

  return {
    state: { x, y, z, vy, grounded },
    moved,
    landed,
    hitCeiling,
  }
}

export function nearestWalkable(
  space: WalkSpace,
  target: WalkPoint,
  maxRadius = 0.85,
  y = 0,
  grounded = true,
  includeDynamic = true,
): WalkPoint | null {
  if (isWalkable(space, target.x, target.z, RESIDENT_RADIUS - WALKABLE_EPSILON, y, includeDynamic, grounded))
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
      if (!isWalkable(space, x, z, RESIDENT_RADIUS, y, includeDynamic, grounded))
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

function hasVerticalDropClearance(
  space: WalkSpace,
  x: number,
  z: number,
  fromY: number,
  toY: number,
  includeDynamic: boolean,
): boolean {
  if (fromY <= toY + 0.02)
    return true
  for (let sampleY = toY + 0.02; sampleY < fromY; sampleY += 0.15) {
    if (!checkClearanceAt(space, x, z, RESIDENT_RADIUS, sampleY, includeDynamic, false))
      return false
  }
  return true
}

interface ElevatedExit {
  point: WalkPoint
  dist: number
  prefix: WalkPoint[]
  rayDir: { dx: number, dz: number }
  extended?: boolean
}

function buildLocalWalkSpace(space: WalkSpace, center: WalkPoint, radius: number): WalkSpace {
  const x0 = center.x - radius
  const x1 = center.x + radius
  const z0 = center.z - radius
  const z1 = center.z + radius
  const colliders = space.colliders.filter(c => c.x1 >= x0 && c.x0 <= x1 && c.z1 >= z0 && c.z0 <= z1)
  const dynamicColliders = space.dynamicColliders.filter(c => c.x1 >= x0 && c.x0 <= x1 && c.z1 >= z0 && c.z0 <= z1)
  const wallBoxes = space.wallBoxes.filter((w) => {
    const hx = Math.abs(w.tx) * w.halfLen + Math.abs(w.tz) * w.halfThick
    const hz = Math.abs(w.tz) * w.halfLen + Math.abs(w.tx) * w.halfThick
    return w.cx + hx >= x0 && w.cx - hx <= x1 && w.cz + hz >= z0 && w.cz - hz <= z1
  })
  return {
    ...space,
    colliders,
    dynamicColliders,
    wallBoxes,
    grid: null,
  }
}

function buildExitPrefix(from: WalkPoint, trail: WalkPoint[], exit: WalkPoint): WalkPoint[] {
  const dx = exit.x - from.x
  const dz = exit.z - from.z
  const len = Math.hypot(dx, dz)
  if (len < 1e-4 || trail.length < 3)
    return [exit]
  let maxDev = 0
  let peak: WalkPoint | null = null
  for (let i = 1; i < trail.length - 1; i++) {
    const p = trail[i]!
    const dev = Math.abs((p.x - from.x) * dz - (p.z - from.z) * dx) / len
    if (dev > maxDev) {
      maxDev = dev
      peak = p
    }
  }
  return maxDev > 0.08 && peak ? [peak, exit] : [exit]
}

function validateElevatedExitPrefix(
  space: WalkSpace,
  from: WalkPoint,
  startY: number,
  prefix: WalkPoint[],
  includeDynamic: boolean,
): boolean {
  const exit = prefix[prefix.length - 1]
  if (!exit)
    return false
  let sim: CharacterState3D = { x: from.x, y: startY, z: from.z, vy: 0, grounded: true }
  const route = [...prefix]
  const dt = 1 / 60
  for (let frame = 0; frame < 300 && route.length > 0; frame++) {
    const wp = route[0]!
    const dx = wp.x - sim.x
    const dz = wp.z - sim.z
    const dist = Math.hypot(dx, dz)
    if (dist < 0.08) {
      if (route.length > 1 && !sim.grounded && sim.y > 0.02) {
        sim = stepCharacter3D(space, sim, { dx: 0, dz: 0, dt, includeDynamic }).state
        continue
      }
      route.shift()
      continue
    }
    const stepLen = Math.min(dist, WALK_SPEED * dt)
    const res = stepCharacter3D(space, sim, { dx: (dx / dist) * stepLen, dz: (dz / dist) * stepLen, dt, includeDynamic })
    sim = res.state
    if (res.moved < 1e-5 && sim.grounded)
      return false
  }
  for (let frame = 0; frame < 60 && (!sim.grounded || sim.y > 0.02); frame++) {
    sim = stepCharacter3D(space, sim, { dx: 0, dz: 0, dt, includeDynamic }).state
  }
  return sim.grounded
    && sim.y <= 0.02
    && Math.hypot(sim.x - exit.x, sim.z - exit.z) <= 0.22
    && isWalkable(space, sim.x, sim.z, RESIDENT_RADIUS - WALKABLE_EPSILON, 0, includeDynamic, true)
}

function collectElevatedExits(
  localSpace: WalkSpace,
  from: WalkPoint,
  startY: number,
  maxRadius = 2.6,
  includeDynamic = false,
): ElevatedExit[] {
  const exits: ElevatedExit[] = []
  const angles = 24
  const dt = 1 / 30
  const stepDist = WALK_SPEED * dt
  const maxSteps = Math.ceil(maxRadius / stepDist) + 12
  for (let i = 0; i < angles; i++) {
    const a = (i / angles) * Math.PI * 2
    const dx = Math.cos(a)
    const dz = Math.sin(a)
    let sim: CharacterState3D = { x: from.x, y: startY, z: from.z, vy: 0, grounded: true }
    let travelled = 0
    let maxNetDist = 0
    let stalledSteps = 0
    const visited = new Set<string>()
    const groundedTrail: WalkPoint[] = [{ x: from.x, z: from.z }]
    for (let step = 0; step < maxSteps; step++) {
      const prevSimY = sim.y
      const res = stepCharacter3D(localSpace, sim, {
        dx: dx * stepDist,
        dz: dz * stepDist,
        dt,
        includeDynamic,
      })
      sim = res.state
      travelled += res.moved
      if (!res.landed && (sim.y > prevSimY + STEP_HEIGHT + 0.005 || (!sim.grounded && sim.y > prevSimY + 0.02)))
        break
      const netDist = Math.hypot(sim.x - from.x, sim.z - from.z)
      if (netDist > maxNetDist + 0.015) {
        maxNetDist = netDist
        stalledSteps = 0
      }
      else if (sim.grounded) {
        stalledSteps++
      }
      if (sim.grounded) {
        const key = `${Math.round(sim.x * 25)},${Math.round(sim.z * 25)},${Math.round(sim.y * 25)}`
        if (visited.has(key) && step > 2)
          break
        visited.add(key)
      }
      if (stalledSteps >= 4)
        break
      if (sim.grounded && sim.y > 0.02) {
        const prev = groundedTrail[groundedTrail.length - 1]!
        if (Math.hypot(sim.x - prev.x, sim.z - prev.z) > 0.04)
          groundedTrail.push({ x: sim.x, z: sim.z })
      }

      if (isWalkable(localSpace, sim.x, sim.z, RESIDENT_RADIUS, 0, includeDynamic, true)
        && (sim.y <= 0.02 || hasVerticalDropClearance(localSpace, sim.x, sim.z, sim.y, 0, includeDynamic))) {
        if (!sim.grounded || sim.y > 0.02) {
          const backX = sim.x - dx * 0.09
          const backZ = sim.z - dz * 0.09
          if (findSupportHeight(localSpace, backX, backZ, startY, 0.05, includeDynamic) > 0.02)
            continue
        }
        const exit: WalkPoint = { x: sim.x, z: sim.z }
        const prefix = buildExitPrefix(from, groundedTrail, exit)
        exits.push({
          point: exit,
          dist: travelled,
          prefix,
          rayDir: { dx, dz },
        })
        break
      }
      if (res.moved < 1e-4 && sim.grounded)
        break
      if (travelled > maxRadius)
        break
    }
  }
  return exits
}

function segmentIntersectsAABB(ax: number, az: number, bx: number, bz: number, box: FloorBounds): boolean {
  const dx = bx - ax
  const dz = bz - az
  let tMin = 0
  let tMax = 1
  const clip = (p: number, q: number): boolean => {
    if (Math.abs(p) < 1e-12)
      return q >= 0
    const r = q / p
    if (p < 0) {
      if (r > tMax) return false
      if (r > tMin) tMin = r
    }
    else {
      if (r < tMin) return false
      if (r < tMax) tMax = r
    }
    return true
  }
  if (!clip(-dx, ax - box.x0)) return false
  if (!clip(dx, box.x1 - ax)) return false
  if (!clip(-dz, az - box.z0)) return false
  if (!clip(dz, box.z1 - az)) return false
  return tMin <= tMax
}

function colliderBoundsXZ(c: ColliderBox3D): FloorBounds {
  if (c.shape === 'cylinder') {
    const cx = (c.x0 + c.x1) / 2
    const cz = (c.z0 + c.z1) / 2
    const cr = Math.max(c.x1 - c.x0, c.z1 - c.z0) / 2
    return { x0: cx - cr, x1: cx + cr, z0: cz - cr, z1: cz + cr }
  }
  return { x0: c.x0, x1: c.x1, z0: c.z0, z1: c.z1 }
}

interface StepHeadroomTrap {
  bounds: FloorBounds
  step: ColliderBox3D
  blocker?: ColliderBox3D
  wall?: ColliderWallOBB
}

function pointHitsStepHeadroomTrap(px: number, pz: number, trap: StepHeadroomTrap): boolean {
  const { bounds } = trap
  if (px < bounds.x0 || px > bounds.x1 || pz < bounds.z0 || pz > bounds.z1)
    return false
  if (!colliderHorizontalOverlap(trap.step, px, pz, RESIDENT_RADIUS * 0.72))
    return false
  if (trap.wall)
    return closestPointOnWallOBB(px, pz, trap.wall).distSq < RESIDENT_RADIUS * RESIDENT_RADIUS
  return colliderHorizontalOverlap(trap.blocker!, px, pz, RESIDENT_RADIUS)
}

function segmentHitsStepHeadroomTrap(ax: number, az: number, bx: number, bz: number, trap: StepHeadroomTrap): boolean {
  if (!segmentIntersectsAABB(ax, az, bx, bz, trap.bounds))
    return false
  const dist = Math.hypot(bx - ax, bz - az)
  const steps = Math.max(1, Math.ceil(dist / 0.03))
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    if (pointHitsStepHeadroomTrap(ax + (bx - ax) * t, az + (bz - az) * t, trap))
      return true
  }
  return false
}

function computeStepHeadroomTraps(space: WalkSpace, includeDynamic: boolean): StepHeadroomTrap[] {
  const traps: StepHeadroomTrap[] = []
  const footRadius = RESIDENT_RADIUS * 0.72
  const steps: ColliderBox3D[] = []
  forEachActiveCollider(space, (c) => {
    if (c.standable && c.y1 > 0.005 && c.y1 <= STEP_HEIGHT)
      steps.push(c)
  }, includeDynamic)
  for (const s of steps) {
    const sb = colliderBoundsXZ(s)
    const sx0 = sb.x0 - footRadius
    const sx1 = sb.x1 + footRadius
    const sz0 = sb.z0 - footRadius
    const sz1 = sb.z1 + footRadius
    forEachActiveCollider(space, (o) => {
      if (o === s)
        return
      // Floor-level blockers are already rasterized with exact clearance in Pass 2.
      const minTop = o.standable ? STEP_HEIGHT : 0.01
      if (o.y0 < RESIDENT_HEIGHT && o.y1 > minTop)
        return
      const bodyBottom = o.standable ? s.y1 + STEP_HEIGHT : s.y1 + 0.01
      if (o.y1 <= bodyBottom || o.y0 >= s.y1 + RESIDENT_HEIGHT)
        return
      const ob = colliderBoundsXZ(o)
      const ix0 = Math.max(sx0, ob.x0 - RESIDENT_RADIUS)
      const ix1 = Math.min(sx1, ob.x1 + RESIDENT_RADIUS)
      const iz0 = Math.max(sz0, ob.z0 - RESIDENT_RADIUS)
      const iz1 = Math.min(sz1, ob.z1 + RESIDENT_RADIUS)
      if (ix0 < ix1 && iz0 < iz1)
        traps.push({ bounds: { x0: ix0, x1: ix1, z0: iz0, z1: iz1 }, step: s, blocker: o })
    }, includeDynamic)
    for (const wall of space.wallBoxes) {
      // Full-height walls are already handled by exact OBB collision checks.
      if (wall.y0 <= 0.01 || wall.y1 <= s.y1 + 0.01 || wall.y0 >= s.y1 + RESIDENT_HEIGHT)
        continue
      const hx = Math.abs(wall.tx) * wall.halfLen + Math.abs(wall.tz) * wall.halfThick + RESIDENT_RADIUS
      const hz = Math.abs(wall.tz) * wall.halfLen + Math.abs(wall.tx) * wall.halfThick + RESIDENT_RADIUS
      const ix0 = Math.max(sx0, wall.cx - hx)
      const ix1 = Math.min(sx1, wall.cx + hx)
      const iz0 = Math.max(sz0, wall.cz - hz)
      const iz1 = Math.min(sz1, wall.cz + hz)
      if (ix0 < ix1 && iz0 < iz1)
        traps.push({ bounds: { x0: ix0, x1: ix1, z0: iz0, z1: iz1 }, step: s, wall })
    }
  }
  return traps
}

function hasLineOfSight(space: WalkSpace, a: WalkPoint, b: WalkPoint, includeDynamic = false): boolean {
  const dist = Math.hypot(b.x - a.x, b.z - a.z)
  if (dist < 1e-6)
    return true
  const traps = computeStepHeadroomTraps(space, includeDynamic)
  for (const trap of traps) {
    if (segmentHitsStepHeadroomTrap(a.x, a.z, b.x, b.z, trap))
      return false
  }
  const steps = Math.max(1, Math.ceil(dist / 0.04))
  for (let i = 1; i < steps; i++) {
    const t = i / steps
    if (!isWalkable(space, a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t, RESIDENT_RADIUS, 0, includeDynamic))
      return false
  }
  return true
}

function cellRange(minVal: number, maxVal: number, origin: number, cellSize: number, maxIdx: number): [number, number] {
  const lo = clamp(Math.floor((minVal - origin) / cellSize), 0, maxIdx)
  const hi = clamp(Math.ceil((maxVal - origin) / cellSize), 0, maxIdx)
  return [lo, hi]
}

function ensureGrid(space: WalkSpace): NavGrid {
  if (space.grid)
    return space.grid
  const { x0, x1, z0, z1 } = space.bounds
  const area = Math.max(1, (x1 - x0) * (z1 - z0))
  const cellSize = Math.max(0.06, Math.sqrt(area / 45_000))
  const cols = Math.max(1, Math.ceil((x1 - x0) / cellSize) + 1)
  const rows = Math.max(1, Math.ceil((z1 - z0) / cellSize) + 1)
  const walkable = new Uint8Array(cols * rows)

  // Pass 1: floor membership mask.
  if (!space.plan) {
    const [c0, c1] = cellRange(x0 + RESIDENT_RADIUS, x1 - RESIDENT_RADIUS, x0, cellSize, cols - 1)
    const [r0, r1] = cellRange(z0 + RESIDENT_RADIUS, z1 - RESIDENT_RADIUS, z0, cellSize, rows - 1)
    for (let r = r0; r <= r1; r++) {
      const z = z0 + r * cellSize
      if (z < z0 + RESIDENT_RADIUS || z > z1 - RESIDENT_RADIUS)
        continue
      const rowOffset = r * cols
      for (let c = c0; c <= c1; c++) {
        const x = x0 + c * cellSize
        if (x >= x0 + RESIDENT_RADIUS && x <= x1 - RESIDENT_RADIUS)
          walkable[rowOffset + c] = 1
      }
    }
  }
  else {
    for (let r = 0; r < rows; r++) {
      const z = z0 + r * cellSize
      const rowOffset = r * cols
      for (let c = 0; c < cols; c++) {
        const x = x0 + c * cellSize
        if (isInsideFloor(space, x, z, 0))
          walkable[rowOffset + c] = 1
      }
    }
  }

  // Pass 2: rasterize blocking static colliders into their affected cell ranges.
  for (const col of space.colliders) {
    const minTop = col.standable ? STEP_HEIGHT : 0.01
    if (col.y0 >= RESIDENT_HEIGHT || col.y1 <= minTop)
      continue
    const cb = colliderBoundsXZ(col)
    const [c0, c1] = cellRange(cb.x0 - RESIDENT_RADIUS, cb.x1 + RESIDENT_RADIUS, x0, cellSize, cols - 1)
    const [r0, r1] = cellRange(cb.z0 - RESIDENT_RADIUS, cb.z1 + RESIDENT_RADIUS, z0, cellSize, rows - 1)
    for (let r = r0; r <= r1; r++) {
      const z = z0 + r * cellSize
      const rowOffset = r * cols
      for (let c = c0; c <= c1; c++) {
        if (!walkable[rowOffset + c])
          continue
        const x = x0 + c * cellSize
        if (colliderHorizontalOverlap(col, x, z, RESIDENT_RADIUS))
          walkable[rowOffset + c] = 0
      }
    }
  }

  // Pass 3: rasterize step-up headroom blockers so floor routes avoid even narrow low overhangs above low steps.
  const halfCell = cellSize * 0.5
  const traps = computeStepHeadroomTraps(space, false)
  for (const trap of traps) {
    const [c0, c1] = cellRange(trap.bounds.x0 - halfCell, trap.bounds.x1 + halfCell, x0, cellSize, cols - 1)
    const [r0, r1] = cellRange(trap.bounds.z0 - halfCell, trap.bounds.z1 + halfCell, z0, cellSize, rows - 1)
    for (let r = r0; r <= r1; r++) {
      const z = z0 + r * cellSize
      const rowOffset = r * cols
      for (let c = c0; c <= c1; c++) {
        if (!walkable[rowOffset + c])
          continue
        const x = x0 + c * cellSize
        if (
          pointHitsStepHeadroomTrap(x, z, trap)
          || pointHitsStepHeadroomTrap(x - halfCell, z, trap)
          || pointHitsStepHeadroomTrap(x + halfCell, z, trap)
          || pointHitsStepHeadroomTrap(x, z - halfCell, trap)
          || pointHitsStepHeadroomTrap(x, z + halfCell, trap)
        ) {
          walkable[rowOffset + c] = 0
        }
      }
    }
  }

  // Pass 4: rasterize wall OBBs.
  const rSq = RESIDENT_RADIUS * RESIDENT_RADIUS
  for (const wall of space.wallBoxes) {
    if (wall.y0 >= RESIDENT_HEIGHT || wall.y1 <= 0)
      continue
    const hx = Math.abs(wall.tx) * wall.halfLen + Math.abs(wall.tz) * wall.halfThick + RESIDENT_RADIUS
    const hz = Math.abs(wall.tz) * wall.halfLen + Math.abs(wall.tx) * wall.halfThick + RESIDENT_RADIUS
    const [c0, c1] = cellRange(wall.cx - hx, wall.cx + hx, x0, cellSize, cols - 1)
    const [r0, r1] = cellRange(wall.cz - hz, wall.cz + hz, z0, cellSize, rows - 1)
    for (let r = r0; r <= r1; r++) {
      const z = z0 + r * cellSize
      const rowOffset = r * cols
      for (let c = c0; c <= c1; c++) {
        if (!walkable[rowOffset + c])
          continue
        const x = x0 + c * cellSize
        if (closestPointOnWallOBB(x, z, wall).distSq < rSq)
          walkable[rowOffset + c] = 0
      }
    }
  }

  space.grid = { cellSize, cols, rows, x0, z0, walkable }
  return space.grid
}

function isCellBlockedByDynamic(space: WalkSpace, grid: NavGrid, c: number, r: number): boolean {
  if (space.dynamicColliders.length === 0)
    return false
  const x = grid.x0 + c * grid.cellSize
  const z = grid.z0 + r * grid.cellSize
  for (const col of space.dynamicColliders) {
    const bodyBottom = col.standable ? STEP_HEIGHT : 0.01
    if (!verticalOverlaps(col.y0, col.y1, bodyBottom, RESIDENT_HEIGHT))
      continue
    if (colliderHorizontalOverlap(col, x, z, RESIDENT_RADIUS))
      return true
  }
  return false
}

function roomPolygonFor(space: WalkSpace, roomId: string): HomePoint[] | null {
  const { template } = space.home
  if (!isPlan(template)) {
    const b = roomBounds(template, roomId)
    return [
      { x: b.x0, y: b.z0 },
      { x: b.x1, y: b.z0 },
      { x: b.x1, y: b.z1 },
      { x: b.x0, y: b.z1 },
    ]
  }
  const room = template.rooms.find(item => item.id === roomId)
  if (!room)
    return null
  const plan = getScene3DTemplate(template.id).plan
  const outline = plan?.outlines?.[roomId] ?? [
    { x: room.x, y: room.y },
    { x: room.x + room.width, y: room.y },
    { x: room.x + room.width, y: room.y + room.height },
    { x: room.x, y: room.y + room.height },
  ]
  return outline.map(p => ({ x: planX(p.x, template.width), y: planZ(p.y, template.height) }))
}

export function findBestRoomSpawn(
  space: WalkSpace,
  preferred: WalkPoint | null,
  roomId?: string | null,
): WalkPoint | null {
  const grid = ensureGrid(space)
  const { cols, rows, walkable, x0, z0, cellSize } = grid
  const total = cols * rows
  const poly = roomId ? roomPolygonFor(space, roomId) : null
  const inRoom = new Uint8Array(total)
  let rMinX = Infinity
  let rMaxX = -Infinity
  let rMinZ = Infinity
  let rMaxZ = -Infinity
  let roomCount = 0

  for (let r = 0; r < rows; r++) {
    const z = z0 + r * cellSize
    const rowOffset = r * cols
    for (let c = 0; c < cols; c++) {
      const idx = rowOffset + c
      if (!walkable[idx])
        continue
      if (isCellBlockedByDynamic(space, grid, c, r))
        continue
      const x = x0 + c * cellSize
      if (poly && !pointInPolygon({ x, y: z }, poly))
        continue
      inRoom[idx] = 1
      roomCount++
      if (x < rMinX) rMinX = x
      if (x > rMaxX) rMaxX = x
      if (z < rMinZ) rMinZ = z
      if (z > rMaxZ) rMaxZ = z
    }
  }

  if (roomCount === 0) {
    const fallbackTarget = preferred ?? { x: (space.bounds.x0 + space.bounds.x1) / 2, z: (space.bounds.z0 + space.bounds.z1) / 2 }
    return nearestWalkable(space, fallbackTarget, 3)
  }

  const visited = new Uint8Array(total)
  const queue = new Int32Array(total)
  let bestComponent: number[] = []

  for (let idx = 0; idx < total; idx++) {
    if (!inRoom[idx] || visited[idx])
      continue
    let head = 0
    let tail = 0
    visited[idx] = 1
    queue[tail++] = idx
    const comp: number[] = []
    while (head < tail) {
      const cur = queue[head++]!
      comp.push(cur)
      const cr = Math.floor(cur / cols)
      const cc = cur - cr * cols
      for (const [dc, dr] of NEIGHBORS) {
        const nc = cc + dc
        const nr = cr + dr
        if (nc < 0 || nc >= cols || nr < 0 || nr >= rows)
          continue
        const nIdx = nr * cols + nc
        if (visited[nIdx] || !inRoom[nIdx])
          continue
        if (dc !== 0 && dr !== 0) {
          if (!inRoom[cr * cols + nc] || !inRoom[nr * cols + cc])
            continue
        }
        visited[nIdx] = 1
        queue[tail++] = nIdx
      }
    }
    if (comp.length > bestComponent.length)
      bestComponent = comp
  }

  if (bestComponent.length === 0)
    return null

  const targetX = preferred?.x ?? (rMinX + rMaxX) / 2
  const targetZ = preferred?.z ?? (rMinZ + rMaxZ) / 2
  let bestIdx = bestComponent[0]!
  let bestDistSq = Infinity
  for (const idx of bestComponent) {
    const r = Math.floor(idx / cols)
    const c = idx - r * cols
    const x = x0 + c * cellSize
    const z = z0 + r * cellSize
    const dSq = (x - targetX) ** 2 + (z - targetZ) ** 2
    if (dSq < bestDistSq) {
      bestDistSq = dSq
      bestIdx = idx
    }
  }
  const br = Math.floor(bestIdx / cols)
  const bc = bestIdx - br * cols
  return { x: x0 + bc * cellSize, z: z0 + br * cellSize }
}

function cellFor(grid: NavGrid, p: WalkPoint): { c: number, r: number } {
  const c = clamp(Math.round((p.x - grid.x0) / grid.cellSize), 0, grid.cols - 1)
  const r = clamp(Math.round((p.z - grid.z0) / grid.cellSize), 0, grid.rows - 1)
  return { c, r }
}

function nearestWalkableCell(
  space: WalkSpace,
  grid: NavGrid,
  p: WalkPoint,
  includeDynamic: boolean,
  requireClearTransition = false,
): { c: number, r: number } | null {
  const traps = requireClearTransition ? computeStepHeadroomTraps(space, includeDynamic) : null
  const isCellOk = (c: number, r: number) => {
    if (!grid.walkable[r * grid.cols + c] || (includeDynamic && isCellBlockedByDynamic(space, grid, c, r)))
      return false
    if (!requireClearTransition)
      return true
    const x = grid.x0 + c * grid.cellSize
    const z = grid.z0 + r * grid.cellSize
    if (Math.hypot(x - p.x, z - p.z) <= 1e-4)
      return true
    if (traps && traps.some(trap => segmentHitsStepHeadroomTrap(p.x, p.z, x, z, trap)))
      return false
    return canTransitionWithoutWallCrossing(space, p.x, p.z, x, z, 0, true, includeDynamic)
  }
  const base = cellFor(grid, p)
  if (isCellOk(base.c, base.r))
    return base
  for (let radius = 1; radius <= 10; radius++) {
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
        if (!isCellOk(c, r))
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

function collectOffGridFloorExits(
  space: WalkSpace,
  grid: NavGrid,
  from: WalkPoint,
  maxRadius = 1.2,
  includeDynamic = false,
): ElevatedExit[] {
  const localSpace = buildLocalWalkSpace(space, from, 2.0)
  const exits: ElevatedExit[] = []
  const angles = 16
  const dt = 1 / 30
  const stepDist = WALK_SPEED * dt
  const maxSteps = Math.ceil(maxRadius / stepDist) + 6
  for (let i = 0; i < angles; i++) {
    const a = (i / angles) * Math.PI * 2
    const dx = Math.cos(a)
    const dz = Math.sin(a)
    let sim: CharacterState3D = { x: from.x, y: 0, z: from.z, vy: 0, grounded: true }
    let travelled = 0
    const trail: WalkPoint[] = [{ x: from.x, z: from.z }]
    for (let step = 0; step < maxSteps; step++) {
      const res = stepCharacter3D(localSpace, sim, {
        dx: dx * stepDist,
        dz: dz * stepDist,
        dt,
        includeDynamic,
      })
      sim = res.state
      travelled += res.moved
      if (res.moved < 1e-4)
        break
      const prev = trail[trail.length - 1]!
      if (Math.hypot(sim.x - prev.x, sim.z - prev.z) > 0.04)
        trail.push({ x: sim.x, z: sim.z })
      const seed = nearestWalkableCell(space, grid, { x: sim.x, z: sim.z }, includeDynamic, true)
      if (seed) {
        const pt: WalkPoint = { x: sim.x, z: sim.z }
        exits.push({
          point: pt,
          dist: travelled,
          prefix: [...trail, pt],
          rayDir: { dx, dz },
        })
        break
      }
      if (travelled > maxRadius)
        break
    }
  }
  return exits
}

export function findWalkPath(
  space: WalkSpace,
  from: WalkPoint,
  to: WalkPoint,
  startY = 0,
  includeDynamic = false,
): WalkPoint[] | null {
  const goal = nearestWalkable(space, to, 0.85, 0, true, includeDynamic)
  if (!goal)
    return null

  const isElevatedStart = startY > 0.02 && !isWalkable(space, from.x, from.z, RESIDENT_RADIUS, 0, includeDynamic, true)
  const finishWithExit = (path: WalkPoint[], prefix: WalkPoint[] | null): WalkPoint[] => {
    if (!prefix || prefix.length === 0)
      return path
    const first = path[0]
    const lastPrefix = prefix[prefix.length - 1]!
    if (first && Math.hypot(first.x - lastPrefix.x, first.z - lastPrefix.z) <= 0.05)
      return [...prefix.slice(0, -1), ...path]
    return [...prefix, ...path]
  }

  let start: WalkPoint | null = null
  let localSpace: WalkSpace | null = null
  let elevatedExits: ElevatedExit[] | null = null
  if (isElevatedStart) {
    localSpace = buildLocalWalkSpace(space, from, 3.4)
    elevatedExits = collectElevatedExits(localSpace, from, startY, 2.6, includeDynamic)
    if (elevatedExits.length === 0)
      return null
  }
  else {
    start = nearestWalkable(space, from, 0.6, 0, true, includeDynamic)
    if (!start)
      return null
    if (Math.hypot(goal.x - start.x, goal.z - start.z) < 0.04)
      return [goal]
    if (hasLineOfSight(space, start, goal, includeDynamic))
      return [goal]
  }

  const grid = ensureGrid(space)
  const gCell = nearestWalkableCell(space, grid, goal, includeDynamic, true)
  if (!gCell)
    return null

  if (!elevatedExits && start && !nearestWalkableCell(space, grid, start, includeDynamic, true)) {
    const floorExits = collectOffGridFloorExits(space, grid, start, 1.2, includeDynamic)
    if (floorExits.length > 0) {
      localSpace = buildLocalWalkSpace(space, start, 2.0)
      elevatedExits = floorExits
    }
    else {
      return null
    }
  }

  const { cols, rows, walkable } = grid
  const total = cols * rows
  const goalIdx = gCell.r * cols + gCell.c

  const runSearch = (candidates: ElevatedExit[] | null): { smoothed: WalkPoint[], chosenSeed: ElevatedExit | null } | null => {
    const gScore = new Float32Array(total).fill(Infinity)
    const fScore = new Float32Array(total).fill(Infinity)
    const cameFrom = new Int32Array(total).fill(-1)
    const closed = new Uint8Array(total)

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

    const seedExitByIdx = new Map<number, ElevatedExit>()
    let singleStartIdx = -1
    if (candidates) {
      for (const exit of candidates) {
        const direct = cellFor(grid, exit.point)
        const directOk = Boolean(walkable[direct.r * cols + direct.c])
          && (!includeDynamic || !isCellBlockedByDynamic(space, grid, direct.c, direct.r))
        const eCell = directOk ? direct : nearestWalkableCell(space, grid, exit.point, includeDynamic, true)
        if (!eCell)
          continue
        const ex = grid.x0 + eCell.c * grid.cellSize
        const ez = grid.z0 + eCell.r * grid.cellSize
        if (Math.hypot(ex - exit.point.x, ez - exit.point.z) > 1e-4
          && !canTransitionWithoutWallCrossing(space, exit.point.x, exit.point.z, ex, ez, 0, true, includeDynamic)) {
          continue
        }
        const eIdx = eCell.r * cols + eCell.c
        const seedG = exit.dist / grid.cellSize
        if (seedG < gScore[eIdx]!) {
          gScore[eIdx] = seedG
          fScore[eIdx] = seedG + Math.hypot(gCell.c - eCell.c, gCell.r - eCell.r)
          cameFrom[eIdx] = -1
          seedExitByIdx.set(eIdx, exit)
          heapPush(eIdx)
        }
      }
      if (heap.length === 0)
        return null
    }
    else {
      const sCell = nearestWalkableCell(space, grid, start!, includeDynamic, true)
      if (!sCell)
        return null
      singleStartIdx = sCell.r * cols + sCell.c
      gScore[singleStartIdx] = 0
      fScore[singleStartIdx] = Math.hypot(gCell.c - sCell.c, gCell.r - sCell.r)
      heapPush(singleStartIdx)
    }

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
        if (closed[nIdx] || !walkable[nIdx] || (includeDynamic && isCellBlockedByDynamic(space, grid, nc, nr)))
          continue
        // Prevent diagonal corner clipping
        if (dc !== 0 && dr !== 0) {
          if (!walkable[cr * cols + nc] || !walkable[nr * cols + cc])
            continue
          if (includeDynamic && (isCellBlockedByDynamic(space, grid, nc, cr) || isCellBlockedByDynamic(space, grid, cc, nr)))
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

    let rootIdx = goalIdx
    const raw: WalkPoint[] = []
    for (let idx = goalIdx; idx !== -1; idx = cameFrom[idx]!) {
      rootIdx = idx
      if (idx === singleStartIdx)
        break
      if (candidates && cameFrom[idx] === -1)
        break
      const r = Math.floor(idx / cols)
      const c = idx - r * cols
      raw.push({ x: grid.x0 + c * grid.cellSize, z: grid.z0 + r * grid.cellSize })
    }
    raw.reverse()
    if (raw.length > 0)
      raw[raw.length - 1] = goal
    else
      raw.push(goal)

    const chosenSeed = candidates ? (seedExitByIdx.get(rootIdx) ?? null) : null
    const anchorStart = chosenSeed?.point ?? start!

    // Greedy line-of-sight string-pulling
    const smoothed: WalkPoint[] = []
    let anchor: WalkPoint = anchorStart
    let i = 0
    while (i < raw.length) {
      let farthest = i
      for (let j = raw.length - 1; j > i; j--) {
        if (hasLineOfSight(space, anchor, raw[j]!, includeDynamic)) {
          farthest = j
          break
        }
      }
      const next = raw[farthest]!
      smoothed.push(next)
      anchor = next
      i = farthest + 1
    }
    return { smoothed, chosenSeed }
  }

  if (!elevatedExits || !localSpace) {
    const result = runSearch(null)
    return result ? result.smoothed : null
  }

  // Lazily validate untried exits first; extend each rejected original ray at most once.
  const remaining = [...elevatedExits]
  const extendedQueue: ElevatedExit[] = []
  let attempts = 0
  while (attempts < 12 && (remaining.length > 0 || extendedQueue.length > 0)) {
    attempts++
    const activePool = remaining.length > 0 ? remaining : extendedQueue
    const result = runSearch(activePool)
    if (!result || !result.chosenSeed) {
      if (activePool === remaining && extendedQueue.length > 0) {
        remaining.length = 0
        continue
      }
      return null
    }
    const seed = result.chosenSeed
    if (validateElevatedExitPrefix(localSpace, from, startY, seed.prefix, includeDynamic))
      return finishWithExit(result.smoothed, seed.prefix)
    const idx = activePool.indexOf(seed)
    if (idx !== -1)
      activePool.splice(idx, 1)
    if (!seed.extended) {
      const extended: WalkPoint = {
        x: seed.point.x + seed.rayDir.dx * 0.16,
        z: seed.point.z + seed.rayDir.dz * 0.16,
      }
      if (isWalkable(localSpace, extended.x, extended.z, RESIDENT_RADIUS, 0, includeDynamic, true)
        && hasLineOfSight(localSpace, seed.point, extended, includeDynamic)) {
        extendedQueue.push({
          point: extended,
          dist: seed.dist + 0.16,
          prefix: [...seed.prefix.slice(0, -1), extended],
          rayDir: seed.rayDir,
          extended: true,
        })
      }
    }
  }
  return null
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
  furnitureId?: string
  seatPose?: SeatPose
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
  binaryDoors?: ReadonlySet<string>
  openDoors?: ReadonlySet<string>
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

interface ChairCandidate {
  id: string
  label: string
  actionLabel: string
  pose: SeatPose
}

function localToWorldXZ(spec: FurnitureSpec, lx: number, lz: number): WalkPoint {
  const rad = ((spec.rotation ?? 0) * Math.PI) / 180
  const cos = Math.cos(rad)
  const sin = Math.sin(rad)
  return {
    x: spec.x + lx * cos + lz * sin,
    z: (spec.z ?? 0) - lx * sin + lz * cos,
  }
}

function chairSeatCandidates(home: ResolvedHome, spec: FurnitureSpec): ChairCandidate[] {
  const isMyHome = home.template.id === 'my-home'
  const rad = ((spec.rotation ?? 0) * Math.PI) / 180
  if (spec.kind === 'desk') {
    if (isMyHome && spec.id === 'home-office') {
      const p = localToWorldXZ(spec, -0.04, 0.65)
      return [{
        id: `${spec.id}:chair-0`,
        label: '网背办公椅',
        actionLabel: '坐办公椅',
        pose: {
          x: p.x,
          y: Math.max(0.05, 0.52 - 0.31),
          z: p.z,
          yaw: rad + Math.PI - 0.22,
        },
      }]
    }
    const isFixtureDesk = Boolean(spec.variant && ['dual', 'bare', 'plain'].includes(spec.variant))
    const p = isFixtureDesk
      ? localToWorldXZ(spec, 0, (spec.d ?? 0.7) / 2 + 0.16)
      : localToWorldXZ(spec, -0.3, (spec.d ?? 0.8) / 2 + 0.3)
    return [{
      id: `${spec.id}:chair-0`,
      label: '书桌椅',
      actionLabel: '坐书桌椅',
      pose: {
        x: p.x,
        y: Math.max(0.05, 0.46 - 0.31),
        z: p.z,
        yaw: rad + Math.PI + (isFixtureDesk ? 0 : 0.2),
      },
    }]
  }
  if (spec.kind === 'dining-table') {
    if (isMyHome && spec.id === 'home-dining-table') {
      return ([-0.254, 0.254] as const).map((lz, i) => {
        const p = localToWorldXZ(spec, -0.682, lz)
        return {
          id: `${spec.id}:chair-${i}`,
          label: '餐椅',
          actionLabel: '坐餐椅',
          pose: {
            x: p.x,
            y: Math.max(0.05, 0.5 - 0.31),
            z: p.z,
            yaw: rad + Math.PI / 2,
          },
        }
      })
    }
    const w = spec.w ?? 1.2
    const d = spec.d ?? 0.8
    const out: ChairCandidate[] = []
    let idx = 0
    for (const side of [-1, 1] as const) {
      for (const lx of [-w / 4, w / 4]) {
        const p = localToWorldXZ(spec, lx, side * (d / 2 + 0.2))
        out.push({
          id: `${spec.id}:chair-${idx++}`,
          label: '餐椅',
          actionLabel: '坐餐椅',
          pose: {
            x: p.x,
            y: Math.max(0.05, 0.46 - 0.31),
            z: p.z,
            yaw: side > 0 ? rad + Math.PI : rad,
          },
        })
      }
    }
    return out
  }
  return []
}

function distanceToFootprint(px: number, pz: number, fp: FloorBounds | null, cx: number, cz: number): number {
  if (!fp)
    return Math.hypot(px - cx, pz - cz)
  const qx = clamp(px, fp.x0, fp.x1)
  const qz = clamp(pz, fp.z0, fp.z1)
  return Math.hypot(px - qx, pz - qz)
}

export function findNearestInteractable(options: FindInteractableOptions): ResidentInteractable | null {
  const {
    home,
    pos,
    yaw,
    restrictRoomId = null,
    doors,
    binaryDoors,
    openDoors,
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
    if (spec.kind === 'desk' || spec.kind === 'dining-table') {
      for (const chair of chairSeatCandidates(home, spec)) {
        const dist = Math.hypot(pos.x - chair.pose.x, pos.z - chair.pose.z)
        consider({
          id: chair.id,
          kind: 'seat',
          label: chair.label,
          actionLabel: chair.actionLabel,
          x: chair.pose.x,
          z: chair.pose.z,
          furnitureId: spec.id,
          seatPose: chair.pose,
        }, dist)
      }
      continue
    }
    const fz = spec.z ?? 0
    const fp = furnitureFootprint(spec)
    const dist = distanceToFootprint(pos.x, pos.z, fp, spec.x, fz)
    if (dist > range)
      continue
    const label = PHOTO_LABELS[spec.id] ?? FURNITURE_KINDS[spec.kind].name
    if (doors?.has(spec.id)) {
      const hasBinaryState = Boolean(openDoors) && (!binaryDoors || binaryDoors.has(spec.id))
      const actionLabel = hasBinaryState ? (openDoors!.has(spec.id) ? '关门' : '开门') : '开关门'
      consider({ id: spec.id, kind: 'door', label, actionLabel, x: spec.x, z: fz }, dist)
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

  if (home.template.id === 'my-home' && (!restrictRoomId || restrictRoomId === 'home-living')) {
    const stoolPose: SeatPose = {
      x: planX(238, home.template.width),
      y: 0.05,
      z: planZ(202, home.template.height),
      yaw: Math.PI / 2,
    }
    const stoolDist = Math.hypot(pos.x - stoolPose.x, pos.z - stoolPose.z)
    consider({
      id: 'home-entry-stool',
      kind: 'seat',
      label: '矮凳',
      actionLabel: '坐矮凳',
      x: stoolPose.x,
      z: stoolPose.z,
      seatPose: stoolPose,
    }, stoolDist)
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
