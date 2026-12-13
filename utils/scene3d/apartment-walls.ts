import type { FurnitureSpec } from '~/constants/scene3d'
import type { HomeSurface, HomeTemplate } from '~/types'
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
  return item.kind === 'window' || (item.kind === 'sliding-door' && item.variant === 'fitted')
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
