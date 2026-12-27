import type { FurnitureSpec, PlanWall } from '~/constants/scene3d'
import type { HomePoint, HomeSurface, HomeTemplate } from '~/types'
import type { Vec3 } from './projection'

export const APARTMENT_WALL_SIDES = ['back', 'left', 'right', 'front'] as const
export type ApartmentWallSide = typeof APARTMENT_WALL_SIDES[number]
export type WallMode = 'auto' | 'manual'
export type WallVisibility = Readonly<Partial<Record<string, boolean>>>

export interface WallPanel {
  /** For a plan segment, measure along its tangent and across its normal. */
  tangent?: { x: number, z: number }
  /** Signed side containing the rooms, or zero for a shared partition. */
  inside?: number
  axis: 'x' | 'z'
  position: number
  start: number
  end: number
  height: number
}

export function apartmentWallKeys(template: HomeTemplate, roomId: string | null): Record<ApartmentWallSide, string> | null {
  if (template.layout === 'plan')
    return null
  const index = template.rooms.findIndex(room => room.id === roomId)
  if (index < 0)
    return null
  return {
    back: `back-${roomId}`,
    left: `side-${index}`,
    right: `side-${index + 1}`,
    front: `front-${roomId}`,
  }
}

export function wallIsVisible(key: string, visibility: WallVisibility) {
  return visibility[key] ?? !key.startsWith('front-')
}

export function followsWall(item: Pick<FurnitureSpec, 'kind' | 'variant'>) {
  return item.kind === 'window'
}

// Existing devices stay in the room even when their mounting surface is cut away.
export function placedDeviceIsVisible(surface: HomeSurface | undefined, roomId: string | null) {
  return Boolean(surface && (!roomId || surface.roomId === roomId))
}

export function surfaceIsVisible(template: HomeTemplate, surface: HomeSurface, visibility: WallVisibility) {
  if (surface.kind !== 'wall')
    return true
  if (template.layout === 'plan')
    return visibility[`surface-${surface.id}`] ?? true
  const keys = apartmentWallKeys(template, surface.roomId)
  return !keys || wallIsVisible(keys[surface.wallSide ?? 'back'], visibility)
}

/** Express even diagonal walls in a local frame where the wall runs along X. */
export function planPanel(a: { x: number, y: number }, b: { x: number, y: number }, height: number): WallPanel {
  const length = Math.hypot(b.x - a.x, b.y - a.y) || 1
  const x = (b.x - a.x) / length
  const z = (b.y - a.y) / length
  const start = a.x * x + a.y * z
  return { axis: 'z', tangent: { x, z }, position: a.y * x - a.x * z, start, end: start + length, height }
}

/** A boundary has rooms on only one side. Winding is arbitrary in imported plans. */
export function insideSide(panel: WallPanel, rooms: { x: number, z: number }[]) {
  const t = panel.tangent
  if (!t)
    return 0
  let side = 0
  for (const room of rooms) {
    const distance = room.z * t.x - room.x * t.z - panel.position
    if (Math.abs(distance) < 0.01)
      continue
    if (side && side !== Math.sign(distance))
      return 0
    side = Math.sign(distance)
  }
  return side
}

/** Facing is independent of zoom. Keep a small dead band when nearly edge-on. */
export function nearFacade(panel: WallPanel, direction: { x: number, z: number }, hidden: boolean) {
  const t = panel.tangent
  const facing = t ? direction.z * t.x - direction.x * t.z : direction[panel.axis]
  return Boolean(panel.inside) && facing * (panel.inside ?? 0) < (hidden ? -0.04 : -0.09)
}

export function panelDistance(panel: WallPanel, x: number, z: number) {
  const t = panel.tangent
  if (!t)
    return Infinity
  const along = x * t.x + z * t.z
  return Math.hypot(z * t.x - x * t.z - panel.position, Math.max(0, panel.start - along, along - panel.end))
}

/** Whether the segment from the camera to the room crosses the wall panel. */
export function wallBlocksView(panel: WallPanel, camera: Vec3, room: Vec3, wasHidden: boolean) {
  const axis = panel.axis
  const t = panel.tangent
  const eye = t ? camera.z * t.x - camera.x * t.z : camera[axis]
  const target = t ? room.z * t.x - room.x * t.z : room[axis]
  const delta = target - eye
  if (Math.abs(delta) < 1e-6)
    return false
  const distance = (panel.position - eye) / delta
  if (distance <= 0 || distance >= 1)
    return false

  const along = axis === 'x' ? 'z' : 'x'
  const start = t ? camera.x * t.x + camera.z * t.z : camera[along]
  const end = t ? room.x * t.x + room.z * t.z : room[along]
  const position = start + (end - start) * distance
  const height = camera.y + (room.y - camera.y) * distance
  // Use slightly different edges to keep walls steady as the view grazes them.
  const inset = wasHidden ? -0.06 : 0.06
  return position > panel.start + inset && position < panel.end - inset
    && height > 0 && height < panel.height - inset
}

export interface PlanWallProfile {
  cross: boolean
  endExtend: number
  bodyDepth: number
  bodyY0: number
  bodyY1: number
  capY0: number
  capY1: number
  capDepth: number
  capOuterOverhang: number
  capInnerOverhang: number
}

/**
 * Give north-south and cut segments small sub-centimetre insets on every axis
 * so perpendicular wall bodies/caps and close full-vs-cut walls never share
 * coplanar planes at junctions (even when scaled down to cut-wall sill height).
 */
export function planWallSegmentProfile(
  angle: number,
  thickness: number,
  height: number,
  kind: NonNullable<PlanWall['height']> = 'full',
): PlanWallProfile {
  const cross = Math.abs(Math.sin(angle)) > Math.abs(Math.cos(angle))
  const tier = (kind === 'cut' ? 2 : 0) + (cross ? 1 : 0)
  const yPad = tier * 0.002
  if (!cross) {
    return {
      cross: false,
      endExtend: thickness / 2,
      bodyDepth: thickness,
      bodyY0: tier * 0.001,
      bodyY1: height + yPad,
      capY0: height + yPad,
      capY1: height + 0.04 - yPad,
      capDepth: thickness + 0.03,
      capOuterOverhang: 0.015,
      capInnerOverhang: 0.01,
    }
  }
  return {
    cross: true,
    endExtend: thickness / 2 - 0.002,
    bodyDepth: thickness - 0.002,
    bodyY0: tier * 0.001,
    bodyY1: height + yPad,
    capY0: height + yPad,
    capY1: height + 0.04 - yPad,
    capDepth: thickness + 0.026,
    capOuterOverhang: 0.013,
    capInnerOverhang: 0.008,
  }
}

export type PlanWallPieceKind = 'body' | 'lintel' | 'cap' | 'rail-base' | 'rail-glass' | 'rail-top'

export interface PlanWallPieceSpec {
  kind: PlanWallPieceKind
  from: number
  to: number
  y0: number
  y1: number
  depth: number
}

export interface PlanWallSegmentSpec {
  index: number
  start: { x: number, y: number }
  end: { x: number, y: number }
  angle: number
  pieces: PlanWallPieceSpec[]
}

/** Stagger consecutive and perpendicular railing segments so curved/corner joints never z-fight. */
export function planRailSegmentProfile(index: number, angle = 0) {
  const cross = Math.abs(Math.sin(angle)) > Math.abs(Math.cos(angle))
  const inset = ((index % 2) + (cross ? 2 : 0)) * 0.001
  return {
    inset,
    baseY0: 0.004 + inset,
    baseY1: 0.08 + inset,
    baseDepth: 0.1 - inset * 2,
    glassY0: 0.08 + inset,
    glassY1: 0.92 - inset,
    glassDepth: 0.03 - inset * 2,
    topY0: 0.92 - inset,
    topY1: 0.97 - inset,
    topDepth: 0.07 - inset * 2,
  }
}

function hasCollinearWallAt(
  point: { x: number, y: number },
  angle: number,
  wallIndex: number,
  allWalls: readonly PlanWall[],
  toWorld: (point: HomePoint) => { x: number, y: number },
): boolean {
  const EPS = 0.005
  for (let i = 0; i < allWalls.length; i++) {
    if (i === wallIndex)
      continue
    const pts = allWalls[i]!.points.map(toWorld)
    for (let j = 1; j < pts.length; j++) {
      const a = pts[j - 1]!
      const b = pts[j]!
      const len = Math.hypot(b.x - a.x, b.y - a.y)
      if (len < 1e-6)
        continue
      const otherAngle = Math.atan2(b.y - a.y, b.x - a.x)
      if (Math.abs(Math.sin(angle - otherAngle)) > 1e-3)
        continue
      if (Math.hypot(point.x - a.x, point.y - a.y) < EPS || Math.hypot(point.x - b.x, point.y - b.y) < EPS)
        return true
    }
  }
  return false
}

/** Pure single source of truth for plan wall box dimensions, shared by renderer and audits. */
export function planWallPieces(
  wall: PlanWall,
  toWorld: (point: HomePoint) => { x: number, y: number },
  thickness: number,
  height: number,
  doorHeight = 2.1,
  context?: { wallIndex: number, allWalls: readonly PlanWall[] },
): PlanWallSegmentSpec[] {
  const kind = wall.height ?? 'full'
  const openings = (wall.openings ?? []).map(opening => [opening.at / 100, (opening.at + opening.width) / 100] as const)
  const points = wall.points.map(toWorld)
  const segments: PlanWallSegmentSpec[] = []
  let travelled = 0
  points.slice(1).forEach((end, index) => {
    const start = points[index]!
    const length = Math.hypot(end.x - start.x, end.y - start.y)
    if (length < 1e-6)
      return
    const angle = Math.atan2(end.y - start.y, end.x - start.x)
    const profile = planWallSegmentProfile(angle, thickness, height, kind)
    const pieces: PlanWallPieceSpec[] = []
    // Solid stretches between the door gaps; outer ends close corners unless
    // another collinear wall continues seamlessly from that vertex.
    const gaps = openings
      .map(([a, b]) => [a - travelled, b - travelled] as const)
      .filter(([a, b]) => b > 0 && a < length)
    const startJoined = index === 0 && context
      ? hasCollinearWallAt(start, angle, context.wallIndex, context.allWalls, toWorld)
      : false
    const endJoined = index === points.length - 2 && context
      ? hasCollinearWallAt(end, angle, context.wallIndex, context.allWalls, toWorld)
      : false
    const first = index === 0 ? (startJoined ? 0 : -profile.endExtend) : 0
    const last = index === points.length - 2 ? (endJoined ? length : length + profile.endExtend) : length
    let cursor = first
    const solids: Array<[number, number]> = []
    for (const [a, b] of gaps) {
      if (a > cursor)
        solids.push([cursor, a])
      if (kind !== 'rail') {
        pieces.push({
          kind: 'lintel',
          from: Math.max(0, a),
          to: Math.min(length, b),
          y0: doorHeight,
          y1: profile.bodyY1,
          depth: profile.bodyDepth,
        })
      }
      cursor = Math.max(cursor, b)
    }
    if (cursor < last)
      solids.push([cursor, last])
    for (const [from, to] of solids) {
      if (to - from < 0.01)
        continue
      if (kind === 'rail') {
        const rail = planRailSegmentProfile(index, angle)
        pieces.push(
          { kind: 'rail-base', from, to, y0: rail.baseY0, y1: rail.baseY1, depth: rail.baseDepth },
          { kind: 'rail-glass', from, to, y0: rail.glassY0, y1: rail.glassY1, depth: rail.glassDepth },
          { kind: 'rail-top', from, to, y0: rail.topY0, y1: rail.topY1, depth: rail.topDepth },
        )
        continue
      }
      pieces.push({ kind: 'body', from, to, y0: profile.bodyY0, y1: profile.bodyY1, depth: profile.bodyDepth })
      const capStart = from - (from === first && index === 0 ? (startJoined ? 0 : profile.capOuterOverhang) : profile.capInnerOverhang)
      const capEnd = to + (to === last && index === points.length - 2 ? (endJoined ? 0 : profile.capOuterOverhang) : profile.capInnerOverhang)
      pieces.push({ kind: 'cap', from: capStart, to: capEnd, y0: profile.capY0, y1: profile.capY1, depth: profile.capDepth })
    }
    segments.push({ index, start, end, angle, pieces })
    travelled += length
  })
  return segments
}
