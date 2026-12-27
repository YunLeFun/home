import * as THREE from 'three'
import { BALCONY_DOOR, FURNITURE_KINDS } from '~/constants/furniture'
import type { FurnitureSpec, PlanWall } from '~/constants/scene3d'
import type { DeviceKind, DevicePlacement, FurnitureKind } from '~/types'
import { getScene3DTemplate } from '~/utils/floorplan-registry'
import { pointInPolygon } from '~/utils/home'
import { FITTED_SLIDING_DOOR_DEFAULT_WIDTH, SWING_DOOR_DEFAULT_WIDTH } from './kitchen'
import type { ResolvedHome } from './layout'
import { furnitureFootprint, quarterTurn } from './layout'
import { planX, planZ, projectPlacement, roomBounds } from './projection'
import type { WalkSpace } from './resident-walk'

export type ColliderKind = 'furniture' | 'prop' | 'device' | 'door' | 'wall'

export interface ColliderBox3D {
  id: string
  kind: ColliderKind
  x0: number
  x1: number
  y0: number
  y1: number
  z0: number
  z1: number
  shape?: 'box' | 'cylinder'
  standable?: boolean
  roomId?: string
}

export interface ColliderWallOBB {
  cx: number
  cz: number
  tx: number
  tz: number
  halfLen: number
  halfThick: number
  y0: number
  y1: number
}

export interface DeviceColliderEntry {
  holder: THREE.Object3D
  scale?: number
  lift?: number
}

export interface DoorColliderHandle {
  getOpenFraction?: () => number
}

export interface ExtractSceneCollidersOptions {
  home: ResolvedHome
  restrictRoomId?: string | null
  furnitureRoot?: THREE.Object3D | null
  furnitureObjects?: ReadonlyMap<string, THREE.Object3D>
  devices?: ReadonlyMap<DeviceKind, DeviceColliderEntry>
  dock?: THREE.Object3D | null
  doors?: ReadonlyMap<string, DoorColliderHandle>
  openDoors?: ReadonlySet<string>
  robotCleaning?: boolean
}

export interface CollisionAuditIssue {
  severity: 'error' | 'warning'
  code: string
  id: string
  message: string
}

export interface CollisionAuditReport {
  colliderCount: number
  wallCount: number
  issues: CollisionAuditIssue[]
}

export const DOOR_OPEN_THRESHOLD = 0.65

export const DEVICE_FALLBACK_BOXES: Record<DeviceKind, { hx: number, hz: number, y0: number, y1: number }> = {
  'fan': { hx: 0.37, hz: 0.37, y0: 0, y1: 1.24 },
  'christmas-tree': { hx: 0.44, hz: 0.44, y0: 0, y1: 1.52 },
  'robot-vacuum': { hx: 0.27, hz: 0.27, y0: 0, y1: 0.11 },
  'air-conditioner': { hx: 0.58, hz: 0.16, y0: -0.18, y1: 0.18 },
  'television': { hx: 0.76, hz: 0.08, y0: -0.45, y1: 0.45 },
  'hand-warmer': { hx: 0.13, hz: 0.08, y0: 0, y1: 0.2 },
  'night-light': { hx: 0.12, hz: 0.12, y0: 0, y1: 0.22 },
}

const NON_STANDABLE_FURNITURE_KINDS = new Set<FurnitureKind>([
  'plant',
  'floor-lamp',
  'sliding-door',
  'shower',
  'radiator',
  'window',
  'clock',
  'moon-gate',
  'pendant',
  'table-lamp',
])

const SKIP_FURNITURE_KINDS = new Set<FurnitureKind>([
  'rug',
  'window',
  'clock',
  'moon-gate',
])

const SKIP_NODE_NAMES = new Set([
  'ground-shadow',
  '分区灯光',
  'motorized-curtains',
  'photo-bath-trim',
  '卫生间门套',
  '主卧 · 深色门套',
])

const MIN_MESH_SPAN = 0.004
const MAX_FLAT_HEIGHT = 0.06
const MIN_CEILING_HEIGHT = 3.1
const DEFAULT_CLUSTER_GAP = 0.05
const DEFAULT_MAX_AREA_WASTE = 1.32
const SMALL_DETAIL_SPAN = 0.24

function boxAreaXZ(b: ColliderBox3D): number {
  return Math.max(0, b.x1 - b.x0) * Math.max(0, b.z1 - b.z0)
}

function boxesOverlapPadded(a: ColliderBox3D, b: ColliderBox3D, gap: number): boolean {
  return a.x0 - gap <= b.x1
    && a.x1 + gap >= b.x0
    && a.z0 - gap <= b.z1
    && a.z1 + gap >= b.z0
    && a.y0 - gap <= b.y1
    && a.y1 + gap >= b.y0
}

function cylinderRadiusOf(c: ColliderBox3D): number {
  return Math.max(c.x1 - c.x0, c.z1 - c.z0) / 2
}

function cylinderCenterOf(c: ColliderBox3D): { x: number, z: number } {
  return { x: (c.x0 + c.x1) / 2, z: (c.z0 + c.z1) / 2 }
}

function rectCornersInsideCylinder(rect: ColliderBox3D, cyl: ColliderBox3D, tol = 0.03): boolean {
  const { x: cx, z: cz } = cylinderCenterOf(cyl)
  const rSq = (cylinderRadiusOf(cyl) + tol) ** 2
  const xs = [rect.x0, rect.x1]
  const zs = [rect.z0, rect.z1]
  for (const x of xs) {
    for (const z of zs) {
      if ((x - cx) ** 2 + (z - cz) ** 2 > rSq)
        return false
    }
  }
  return true
}

function shouldPreventSupportMerge(a: ColliderBox3D, b: ColliderBox3D): boolean {
  if (!a.standable && !b.standable)
    return false
  const lower = a.y1 <= b.y1 ? a : b
  const higher = a.y1 <= b.y1 ? b : a
  const lowerArea = boxAreaXZ(lower)
  const higherArea = boxAreaXZ(higher)
  const heightDiff = higher.y1 - lower.y1
  // Guard A: never let accessories, mugs, books, or taller parts raise a wide support surface's top height.
  if (lower.standable && lowerArea >= 0.1 && heightDiff > 0.015)
    return true
  // Guard B: keep two distinct wide horizontal surfaces at different heights separate.
  if (lowerArea >= 0.1 && higherArea >= 0.1 && heightDiff > 0.015)
    return true
  // Guard C: keep smaller accessories sitting on top of a slightly smaller support surface separate too.
  if (heightDiff > 0.06 && higher.y0 >= lower.y1 - 0.05 && lowerArea > higherArea * 1.15)
    return true
  return false
}

function mergedShape(a: ColliderBox3D, b: ColliderBox3D): 'box' | 'cylinder' {
  const aCyl = a.shape === 'cylinder'
  const bCyl = b.shape === 'cylinder'
  if (aCyl && bCyl) {
    const ca = cylinderCenterOf(a)
    const cb = cylinderCenterOf(b)
    if (Math.hypot(ca.x - cb.x, ca.z - cb.z) <= 0.06)
      return 'cylinder'
    return 'box'
  }
  if (aCyl && boxAreaXZ(a) >= boxAreaXZ(b) && rectCornersInsideCylinder(b, a))
    return 'cylinder'
  if (bCyl && boxAreaXZ(b) >= boxAreaXZ(a) && rectCornersInsideCylinder(a, b))
    return 'cylinder'
  return 'box'
}

function mergeTwoBoxes(a: ColliderBox3D, b: ColliderBox3D): ColliderBox3D {
  return {
    id: a.id,
    kind: a.kind,
    x0: Math.min(a.x0, b.x0),
    x1: Math.max(a.x1, b.x1),
    y0: Math.min(a.y0, b.y0),
    y1: Math.max(a.y1, b.y1),
    z0: Math.min(a.z0, b.z0),
    z1: Math.max(a.z1, b.z1),
    shape: mergedShape(a, b),
    standable: Boolean(a.standable && b.standable),
    roomId: a.roomId ?? b.roomId,
  }
}

interface ClusterEntry {
  box: ColliderBox3D
  members: ColliderBox3D[]
}

function estimateUnionOccupancyXZ(members: ColliderBox3D[], ux0: number, ux1: number, uz0: number, uz1: number): number {
  const unionW = ux1 - ux0
  const unionD = uz1 - uz0
  if (unionW <= 1e-6 || unionD <= 1e-6)
    return 1
  const res = 12
  let occupied = 0
  for (let iz = 0; iz < res; iz++) {
    const z = uz0 + ((iz + 0.5) / res) * unionD
    for (let ix = 0; ix < res; ix++) {
      const x = ux0 + ((ix + 0.5) / res) * unionW
      if (members.some(m => x >= m.x0 && x <= m.x1 && z >= m.z0 && z <= m.z1))
        occupied++
    }
  }
  return occupied / (res * res)
}

function finalizeStandability(box: ColliderBox3D): void {
  if (box.standable) {
    const w = box.x1 - box.x0
    const d = box.z1 - box.z0
    box.standable = w >= 0.25 && d >= 0.25 && box.y1 <= 1.2
  }
}

export function clusterMeshBoxes(
  boxes: ColliderBox3D[],
  gap = DEFAULT_CLUSTER_GAP,
  maxAreaWaste = DEFAULT_MAX_AREA_WASTE,
): ColliderBox3D[] {
  const clusters: ClusterEntry[] = boxes.map(b => ({ box: { ...b }, members: [{ ...b }] }))
  if (clusters.length > 1) {
    const minOccupancy = 1 / maxAreaWaste
    let merged = true
    while (merged) {
      merged = false
      for (let i = 0; i < clusters.length; i++) {
        const entryA = clusters[i]!
        const a = entryA.box
        const aSmall = Math.max(a.x1 - a.x0, a.z1 - a.z0) < SMALL_DETAIL_SPAN
        for (let j = i + 1; j < clusters.length; j++) {
          const entryB = clusters[j]!
          const b = entryB.box
          if (!boxesOverlapPadded(a, b, gap))
            continue
          if (shouldPreventSupportMerge(a, b))
            continue
          const bSmall = Math.max(b.x1 - b.x0, b.z1 - b.z0) < SMALL_DETAIL_SPAN
          if (!(aSmall && bSmall)) {
            const ux0 = Math.min(a.x0, b.x0)
            const ux1 = Math.max(a.x1, b.x1)
            const uz0 = Math.min(a.z0, b.z0)
            const uz1 = Math.max(a.z1, b.z1)
            const combinedMembers = [...entryA.members, ...entryB.members]
            const occupancy = estimateUnionOccupancyXZ(combinedMembers, ux0, ux1, uz0, uz1)
            if (occupancy < minOccupancy)
              continue
          }
          clusters[i] = {
            box: mergeTwoBoxes(a, b),
            members: [...entryA.members, ...entryB.members],
          }
          clusters.splice(j, 1)
          merged = true
          break
        }
        if (merged)
          break
      }
    }
  }

  const result = clusters.map(c => c.box)
  for (const c of result)
    finalizeStandability(c)

  return result
}

export function shouldSkipObject(obj: THREE.Object3D): boolean {
  return Boolean(
    obj.userData?.noCollision
    || obj.userData?.flat
    || obj.userData?.eyeOnly
    || SKIP_NODE_NAMES.has(obj.name)
    || obj.name.startsWith('photo-trim-'),
  )
}

export function shouldSkipMesh(mesh: THREE.Mesh): boolean {
  const defaultRaycast = mesh instanceof THREE.InstancedMesh
    ? THREE.InstancedMesh.prototype.raycast
    : THREE.Mesh.prototype.raycast
  if (mesh.raycast !== defaultRaycast)
    return true
  if (!mesh.geometry)
    return true
  const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
  if (materials.length > 0 && materials.every(m => !m || !m.visible))
    return true
  return false
}

function isCircularMesh(mesh: THREE.Mesh, dx: number, dz: number): boolean {
  if (dx <= 0.01 || dz <= 0.01)
    return false
  if (Math.min(dx, dz) / Math.max(dx, dz) < 0.85)
    return false
  const e = mesh.matrixWorld.elements
  if (mesh.geometry instanceof THREE.CylinderGeometry) {
    const len = Math.hypot(e[4]!, e[5]!, e[6]!)
    return len > 1e-6 && Math.abs(e[5]!) / len > 0.9
  }
  if (mesh.geometry instanceof THREE.TorusGeometry) {
    const len = Math.hypot(e[8]!, e[9]!, e[10]!)
    return len > 1e-6 && Math.abs(e[9]!) / len > 0.9
  }
  return mesh.geometry instanceof THREE.SphereGeometry
}

function computeCurrentMeshBox(mesh: THREE.Mesh, target: THREE.Box3): THREE.Box3 {
  if (mesh instanceof THREE.InstancedMesh)
    return target.setFromObject(mesh)
  const geometry = mesh.geometry
  const morphs = geometry.morphAttributes.position
  const posAttr = geometry.getAttribute('position')
  if (morphs?.length && posAttr) {
    const influences = mesh.morphTargetInfluences
    const relative = Boolean(geometry.morphTargetsRelative)
    const v = new THREE.Vector3()
    target.makeEmpty()
    for (let i = 0; i < posAttr.count; i++) {
      v.fromBufferAttribute(posAttr, i)
      if (influences) {
        for (let m = 0; m < morphs.length; m++) {
          const w = influences[m] ?? 0
          if (Math.abs(w) < 1e-6)
            continue
          const morphAttr = morphs[m]!
          if (relative) {
            v.x += w * morphAttr.getX(i)
            v.y += w * morphAttr.getY(i)
            v.z += w * morphAttr.getZ(i)
          }
          else {
            v.x += w * (morphAttr.getX(i) - posAttr.getX(i))
            v.y += w * (morphAttr.getY(i) - posAttr.getY(i))
            v.z += w * (morphAttr.getZ(i) - posAttr.getZ(i))
          }
        }
      }
      v.applyMatrix4(mesh.matrixWorld)
      target.expandByPoint(v)
    }
    return target
  }
  if (!geometry.boundingBox)
    geometry.computeBoundingBox()
  const localBox = geometry.boundingBox
  if (!localBox || localBox.isEmpty())
    return target.makeEmpty()
  return target.copy(localBox).applyMatrix4(mesh.matrixWorld)
}

export function extractObjectMeshBoxes(
  root: THREE.Object3D,
  meta: { id: string, kind: ColliderKind, standable: boolean, roomId?: string },
  yOffset = 0,
): ColliderBox3D[] {
  root.updateMatrixWorld(true)
  const raw: ColliderBox3D[] = []
  const tmpBox = new THREE.Box3()

  const visit = (node: THREE.Object3D) => {
    // Skip deliberately hidden descendant replacement meshes while keeping top-level camera-cutaway roots.
    if (node !== root && !node.visible)
      return
    if (shouldSkipObject(node))
      return
    if (node instanceof THREE.Mesh && !shouldSkipMesh(node)) {
      computeCurrentMeshBox(node, tmpBox)
      if (!tmpBox.isEmpty()
        && Number.isFinite(tmpBox.min.x) && Number.isFinite(tmpBox.max.x)
        && Number.isFinite(tmpBox.min.y) && Number.isFinite(tmpBox.max.y)
        && Number.isFinite(tmpBox.min.z) && Number.isFinite(tmpBox.max.z)) {
        const y0 = tmpBox.min.y + yOffset
        const y1 = tmpBox.max.y + yOffset
        const dx = tmpBox.max.x - tmpBox.min.x
        const dz = tmpBox.max.z - tmpBox.min.z
        if ((dx >= MIN_MESH_SPAN || dz >= MIN_MESH_SPAN)
          && y1 > MAX_FLAT_HEIGHT
          && y0 < MIN_CEILING_HEIGHT) {
          raw.push({
            id: meta.id,
            kind: meta.kind,
            x0: tmpBox.min.x,
            x1: tmpBox.max.x,
            y0,
            y1,
            z0: tmpBox.min.z,
            z1: tmpBox.max.z,
            shape: isCircularMesh(node, dx, dz) ? 'cylinder' : 'box',
            standable: meta.standable,
            roomId: meta.roomId,
          })
        }
      }
    }
    for (const child of node.children)
      visit(child)
  }

  visit(root)
  return clusterMeshBoxes(raw)
}

function overlapsXZ(box: { x0: number, x1: number, z0: number, z1: number }, bounds: { x0: number, x1: number, z0: number, z1: number }): boolean {
  return box.x0 < bounds.x1 && box.x1 > bounds.x0 && box.z0 < bounds.z1 && box.z1 > bounds.z0
}

export function buildDoorColliders(
  home: ResolvedHome,
  doors?: ReadonlyMap<string, DoorColliderHandle>,
  restrictRoomId?: string | null,
  openDoors?: ReadonlySet<string>,
): ColliderBox3D[] {
  const result: ColliderBox3D[] = []
  for (const spec of home.furniture) {
    if (spec.kind !== 'sliding-door')
      continue
    if (restrictRoomId && spec.roomId !== restrictRoomId)
      continue
    // Doors without an interactive open controller must remain passable.
    if (doors !== undefined && !doors.has(spec.id))
      continue
    const balcony = spec.id === BALCONY_DOOR.id
    if (doors === undefined && spec.variant !== 'fitted' && !balcony)
      continue
    const openFrac = openDoors?.has(spec.id)
      ? 1
      : (doors?.get(spec.id)?.getOpenFraction?.() ?? (balcony ? 1 : 0))
    const open = openFrac >= DOOR_OPEN_THRESHOLD
    if (open && !balcony)
      continue
    const w = spec.w ?? (spec.variant === 'fitted'
      ? FITTED_SLIDING_DOOR_DEFAULT_WIDTH
      : spec.variant === 'swing'
        ? SWING_DOOR_DEFAULT_WIDTH
        : FURNITURE_KINDS['sliding-door'].size.w)
    const d = Math.max(spec.d ?? FURNITURE_KINDS['sliding-door'].size.d, 0.06)
    const h = spec.h ?? FURNITURE_KINDS['sliding-door'].size.h ?? 2.1
    const rot = quarterTurn(spec.rotation)
    const across = rot % 180 === 0
    const hx = (across ? w : d) / 2
    const hz = (across ? d : w) / 2
    const z = spec.z ?? 0
    const y0 = spec.y ?? 0
    const box: ColliderBox3D = {
      id: spec.id,
      kind: 'door',
      x0: spec.x - hx,
      x1: spec.x + hx,
      y0,
      y1: y0 + h,
      z0: z - hz,
      z1: z + hz,
      standable: false,
      roomId: spec.roomId,
    }
    if (balcony && open) {
      // Only the centre opens. The two stacks still span the outer thirds.
      const stack = BALCONY_DOOR.jamb + BALCONY_DOOR.leafWidth
      result.push({ ...box, x1: box.x0 + stack }, { ...box, x0: box.x1 - stack })
    }
    else {
      result.push(box)
    }
  }
  return result
}

export function extractSingleFurnitureColliders(spec: FurnitureSpec, obj: THREE.Object3D): ColliderBox3D[] {
  if (SKIP_FURNITURE_KINDS.has(spec.kind) || spec.kind === 'sliding-door')
    return []
  if (spec.kind === 'shower') {
    const parts = extractObjectMeshBoxes(obj, {
      id: spec.id,
      kind: 'furniture',
      standable: false,
      roomId: spec.roomId,
    })
    if (parts.length > 0)
      return [parts.reduce((acc, p) => mergeTwoBoxes(acc, p))]
    return []
  }
  const standable = !NON_STANDABLE_FURNITURE_KINDS.has(spec.kind) && !spec.on && !spec.y
  return extractObjectMeshBoxes(obj, {
    id: spec.id,
    kind: 'furniture',
    standable,
    roomId: spec.roomId,
  })
}

export function extractSceneColliders(options: ExtractSceneCollidersOptions): ColliderBox3D[] {
  const {
    home,
    restrictRoomId = null,
    furnitureRoot = null,
    furnitureObjects,
    devices,
    dock = null,
    doors,
    openDoors,
    robotCleaning = false,
  } = options

  const colliders: ColliderBox3D[] = []
  const specById = new Map(home.furniture.map(spec => [spec.id, spec]))
  const specByObj = new Map<THREE.Object3D, FurnitureSpec>()
  if (furnitureObjects) {
    for (const [id, obj] of furnitureObjects) {
      const spec = specById.get(id)
      if (spec)
        specByObj.set(obj, spec)
    }
  }

  const restrictBounds = restrictRoomId ? roomBounds(home.template, restrictRoomId) : null

  if (furnitureRoot) {
    for (const child of furnitureRoot.children) {
      if (shouldSkipObject(child))
        continue
      const spec = specByObj.get(child)
      if (spec) {
        if (restrictRoomId && spec.roomId !== restrictRoomId)
          continue
        colliders.push(...extractSingleFurnitureColliders(spec, child))
        continue
      }

      const propRoomId = typeof child.userData?.roomId === 'string' ? child.userData.roomId : undefined
      if (restrictRoomId && propRoomId && propRoomId !== restrictRoomId)
        continue
      const boxes = extractObjectMeshBoxes(child, {
        id: child.name || 'scene-prop',
        kind: 'prop',
        standable: true,
        roomId: propRoomId,
      })
      for (const box of boxes) {
        if (restrictBounds && !propRoomId && !overlapsXZ(box, restrictBounds))
          continue
        colliders.push(box)
      }
    }
  }

  if (devices) {
    for (const [deviceId, entry] of devices) {
      if (!entry.holder.visible)
        continue
      if (deviceId === 'robot-vacuum') {
        if (robotCleaning)
          continue
        const parked = buildRobotDynamicCollider(entry.holder.position.x, entry.holder.position.z, true)
        if (parked && (!restrictBounds || overlapsXZ(parked, restrictBounds)))
          colliders.push(parked)
        continue
      }
      const prevScale = entry.holder.scale.clone()
      const hasScale = entry.scale !== undefined && Math.abs(entry.scale - 1) > 1e-4
      try {
        if (hasScale) {
          entry.holder.scale.setScalar(1)
          entry.holder.updateMatrixWorld(true)
        }
        if (deviceId === 'fan') {
          const swept = extractSweptFanCollider(entry.holder, -(entry.lift ?? 0))
          if (swept && (!restrictBounds || overlapsXZ(swept, restrictBounds)))
            colliders.push(swept)
          continue
        }
        const boxes = extractObjectMeshBoxes(
          entry.holder,
          { id: `device:${deviceId}`, kind: 'device', standable: false },
          -(entry.lift ?? 0),
        )
        for (const box of boxes) {
          if (restrictBounds && !overlapsXZ(box, restrictBounds))
            continue
          colliders.push(box)
        }
      }
      finally {
        if (hasScale) {
          entry.holder.scale.copy(prevScale)
          entry.holder.updateMatrixWorld(true)
        }
      }
    }
  }

  if (dock?.visible) {
    const boxes = extractObjectMeshBoxes(dock, {
      id: 'robot-dock',
      kind: 'device',
      standable: false,
    })
    for (const box of boxes) {
      if (restrictBounds && !overlapsXZ(box, restrictBounds))
        continue
      colliders.push(box)
    }
  }

  colliders.push(...buildDoorColliders(home, doors, restrictRoomId, openDoors))
  return colliders
}

export function buildHeadlessColliders(
  home: ResolvedHome,
  restrictRoomId: string | null = null,
  placements?: readonly DevicePlacement[],
  openDoors?: ReadonlySet<string>,
  robotCleaning = false,
): ColliderBox3D[] {
  const colliders: ColliderBox3D[] = []
  const restrictBounds = restrictRoomId ? roomBounds(home.template, restrictRoomId) : null

  for (const item of home.furniture) {
    const info = FURNITURE_KINDS[item.kind]
    if (!info.blocks || item.y || item.on || item.kind === 'sliding-door')
      continue
    if (restrictRoomId && item.roomId !== restrictRoomId)
      continue
    const fp = furnitureFootprint(item)
    if (!fp)
      continue
    const h = item.h ?? info.size.h ?? 0.85
    const box: ColliderBox3D = {
      id: item.id,
      kind: 'furniture',
      x0: fp.x0,
      x1: fp.x1,
      y0: 0,
      y1: h,
      z0: fp.z0,
      z1: fp.z1,
      standable: !NON_STANDABLE_FURNITURE_KINDS.has(item.kind),
      roomId: item.roomId,
    }
    finalizeStandability(box)
    colliders.push(box)
  }

  if (placements) {
    for (const placement of placements) {
      if (!placement.roomId)
        continue
      if (placement.deviceId === 'robot-vacuum' && robotCleaning)
        continue
      if (restrictRoomId && placement.roomId !== restrictRoomId)
        continue
      const projected = projectPlacement(home.template, placement, home.tabletops)
      if (!projected)
        continue
      const def = DEVICE_FALLBACK_BOXES[placement.deviceId]
      const yaw = projected.surfaceKind === 'wall'
        ? Math.atan2(projected.normal.x, projected.normal.z)
        : -(placement.rotation * Math.PI) / 180
      const cos = Math.abs(Math.cos(yaw))
      const sin = Math.abs(Math.sin(yaw))
      const rx = def.hx * cos + def.hz * sin
      const rz = def.hx * sin + def.hz * cos
      const box: ColliderBox3D = {
        id: `device:${placement.deviceId}`,
        kind: 'device',
        x0: projected.position.x - rx,
        x1: projected.position.x + rx,
        y0: projected.position.y + def.y0,
        y1: projected.position.y + def.y1,
        z0: projected.position.z - rz,
        z1: projected.position.z + rz,
        shape: placement.deviceId === 'robot-vacuum' || placement.deviceId === 'fan' ? 'cylinder' : 'box',
        standable: false,
        roomId: placement.roomId,
      }
      if (restrictBounds && !overlapsXZ(box, restrictBounds))
        continue
      colliders.push(box)
    }
  }

  colliders.push(...buildDoorColliders(home, undefined, restrictRoomId, openDoors))
  return colliders
}

function extractSweptFanCollider(holder: THREE.Object3D, yOffset: number): ColliderBox3D | null {
  holder.updateMatrixWorld(true)
  const origin = new THREE.Vector3()
  holder.getWorldPosition(origin)
  const vertex = new THREE.Vector3()
  let minY = Infinity
  let maxY = -Infinity
  let maxRadius = 0

  const visit = (node: THREE.Object3D) => {
    if (node !== holder && !node.visible)
      return
    if (node !== holder && shouldSkipObject(node))
      return
    if (node instanceof THREE.Mesh) {
      const pos = node.geometry?.attributes?.position
      if (pos) {
        for (let i = 0; i < pos.count; i++) {
          vertex.fromBufferAttribute(pos, i).applyMatrix4(node.matrixWorld)
          const vy = vertex.y + yOffset
          if (vy < minY) minY = vy
          if (vy > maxY) maxY = vy
          const r = Math.hypot(vertex.x - origin.x, vertex.z - origin.z)
          if (r > maxRadius) maxRadius = r
        }
      }
    }
    for (const child of node.children)
      visit(child)
  }

  visit(holder)
  if (!Number.isFinite(minY) || !Number.isFinite(maxY) || maxRadius <= 0)
    return null
  return {
    id: 'device:fan',
    kind: 'device',
    x0: origin.x - maxRadius,
    x1: origin.x + maxRadius,
    y0: minY,
    y1: maxY,
    z0: origin.z - maxRadius,
    z1: origin.z + maxRadius,
    shape: 'cylinder',
    standable: false,
  }
}

export function buildRobotDynamicCollider(
  x: number,
  z: number,
  visible: boolean,
  radius = 0.27,
  height = 0.11,
): ColliderBox3D | null {
  if (!visible)
    return null
  return {
    id: 'device:robot-vacuum',
    kind: 'device',
    x0: x - radius,
    x1: x + radius,
    y0: 0,
    y1: height,
    z0: z - radius,
    z1: z + radius,
    shape: 'cylinder',
    standable: false,
  }
}

export interface AuditExpectedObject {
  id: string
  x: number
  z: number
  y0?: number
  y1?: number
}

function pointCoveredByCollider(c: ColliderBox3D, x: number, z: number, y0: number, y1: number, tol = 0.05): boolean {
  if (c.y1 <= y0 || c.y0 >= y1)
    return false
  if (c.shape === 'cylinder') {
    const cx = (c.x0 + c.x1) / 2
    const cz = (c.z0 + c.z1) / 2
    const cr = Math.max(c.x1 - c.x0, c.z1 - c.z0) / 2 + tol
    const dx = x - cx
    const dz = z - cz
    return dx * dx + dz * dz <= cr * cr
  }
  return x >= c.x0 - tol && x <= c.x1 + tol
    && z >= c.z0 - tol && z <= c.z1 + tol
}

function openingMidpoint(wall: PlanWall, width: number, height: number, atCm: number, openWidthCm: number) {
  const target = (atCm + openWidthCm / 2) / 100
  const points = wall.points.map(p => ({ x: planX(p.x, width), z: planZ(p.y, height) }))
  let travelled = 0
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!
    const b = points[i]!
    const dx = b.x - a.x
    const dz = b.z - a.z
    const len = Math.hypot(dx, dz)
    if (len < 1e-6)
      continue
    if (target >= travelled && target <= travelled + len) {
      const t = (target - travelled) / len
      return {
        x: a.x + dx * t,
        z: a.z + dz * t,
        nx: -dz / len,
        nz: dx / len,
      }
    }
    travelled += len
  }
  return null
}

function isPointInsideAnyRoom(space: WalkSpace, x: number, z: number): boolean {
  const pt = { x, y: z }
  return space.roomPolygons.some(poly => pointInPolygon(pt, poly))
}

export function auditSceneColliders(
  space: WalkSpace,
  expectedObjects?: AuditExpectedObject[],
  checkWalkableFn?: (space: WalkSpace, x: number, z: number) => boolean,
): CollisionAuditReport {
  const issues: CollisionAuditIssue[] = []
  const { home } = space
  const targets: AuditExpectedObject[] = expectedObjects ?? home.furniture
    .filter(item => FURNITURE_KINDS[item.kind].blocks && !item.y && !item.on && item.kind !== 'sliding-door')
    .filter(item => !space.restrictRoomId || item.roomId === space.restrictRoomId)
    .map((item) => {
      if (item.kind === 'shower' && item.variant === 'handheld') {
        // Handheld showers mount their mixer & hose against the rear wall instead of footprint center.
        const d = item.d ?? FURNITURE_KINDS.shower.size.d
        const lx = -0.12
        const lz = -d / 2 + 0.1
        const rad = ((item.rotation ?? 0) * Math.PI) / 180
        const cos = Math.cos(rad)
        const sin = Math.sin(rad)
        return {
          id: item.id,
          x: item.x + lx * cos + lz * sin,
          z: (item.z ?? 0) - lx * sin + lz * cos,
          y0: 0.12,
          y1: 1.05,
        }
      }
      return {
        id: item.id,
        x: item.x,
        z: item.z ?? 0,
        y0: 0.12,
        y1: 1.05,
      }
    })

  for (const target of targets) {
    const y0 = target.y0 ?? 0.12
    const y1 = target.y1 ?? 1.05
    const hit = space.colliders.some(c => c.id === target.id && pointCoveredByCollider(c, target.x, target.z, y0, y1))
    if (!hit) {
      issues.push({
        severity: 'error',
        code: 'missing-collider',
        id: target.id,
        message: `Object "${target.id}" at (${target.x.toFixed(2)}, ${target.z.toFixed(2)}) has no covering collider.`,
      })
    }
  }

  for (const c of space.colliders) {
    if (c.y1 <= 0.12 || c.y0 >= 1.05)
      continue
    const area = boxAreaXZ(c)
    const roomId = c.roomId
    if (!roomId)
      continue
    const rb = roomBounds(home.template, roomId)
    const roomArea = Math.max(0.01, (rb.x1 - rb.x0) * (rb.z1 - rb.z0))
    if (area > roomArea * 0.45) {
      issues.push({
        severity: 'warning',
        code: 'oversized-collider',
        id: c.id,
        message: `Collider "${c.id}" covers ${Math.round((area / roomArea) * 100)}% of room "${roomId}".`,
      })
    }
  }

  if (space.plan && checkWalkableFn) {
    const plan = getScene3DTemplate(home.template.id).plan
    for (const wall of plan?.walls ?? []) {
      for (const opening of wall.openings ?? []) {
        const mid = openingMidpoint(wall, home.template.width, home.template.height, opening.at, opening.width)
        if (!mid)
          continue
        const sideA = { x: mid.x + mid.nx * 0.28, z: mid.z + mid.nz * 0.28 }
        const sideB = { x: mid.x - mid.nx * 0.28, z: mid.z - mid.nz * 0.28 }
        if (!isPointInsideAnyRoom(space, sideA.x, sideA.z) || !isPointInsideAnyRoom(space, sideB.x, sideB.z))
          continue
        const blockedByDoorOrBay = space.colliders.some((c) => {
          if (c.kind === 'door' && pointCoveredByCollider(c, mid.x, mid.z, 0.12, 1.05, 0.08))
            return true
          const spec = home.furniture.find(f => f.id === c.id)
          return Boolean(spec?.kind === 'bay-seat' && pointCoveredByCollider(c, mid.x, mid.z, 0.12, 1.05, 0.28))
        })
        if (blockedByDoorOrBay)
          continue
        if (!checkWalkableFn(space, mid.x, mid.z)) {
          issues.push({
            severity: 'error',
            code: 'blocked-doorway',
            id: `opening:${opening.at}:${opening.width}`,
            message: `Open doorway at (${mid.x.toFixed(2)}, ${mid.z.toFixed(2)}) is not walkable.`,
          })
        }
      }
    }
  }

  return {
    colliderCount: space.colliders.length,
    wallCount: space.wallBoxes.length,
    issues,
  }
}
