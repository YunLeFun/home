import * as THREE from 'three'
import { getScene3DTemplate } from '~/utils/floorplan-registry'
import { at, type Kit } from './kit'
import type { ResolvedHome } from './layout'
import { isPlan, PLAN3D, planX, planZ, roomBounds, SCENE3D, surfaceFrame } from './projection'
import { festiveBell, festiveInstances, pineGreenery, velvetBow } from './props/festive'

export interface ChristmasDecor {
  object: THREE.Group
  update: (dt: number, time: number, reducedMotion: boolean) => void
}

function garland(kit: Kit, parent: THREE.Group, length: number, y: number, sag = 0.155) {
  const safeLength = Math.min(Math.max(0.3, length), 16)
  const group = at(new THREE.Group(), 0, y, 0)
  parent.add(group)
  const spans = Math.min(14, Math.max(1, Math.round(safeLength / 1.22)))
  const points = Array.from({ length: spans * 12 + 1 }, (_, i) => {
    const u = i % 12 / 12
    return new THREE.Vector3(safeLength * (i / (12 * spans) - 0.5), -4 * u * (1 - u) * sag, 0)
  })
  pineGreenery(kit, group, new THREE.CatmullRomCurve3(points), false)
  for (let i = 0; i <= spans; i++)
    group.add(at(velvetBow(kit, 1.24), safeLength * (i / spans - 0.5), 0, 0.067))
}

function wreath(kit: Kit, parent: THREE.Group, x: number, y: number) {
  const ring = at(new THREE.Group(), x, y, 0.008)
  ring.name = 'Wreath'
  parent.add(ring)
  const circle = new THREE.CatmullRomCurve3(Array.from({ length: 32 }, (_, i) => {
    const a = Math.PI * i / 16
    return new THREE.Vector3(0.225 * Math.sin(a), 0.225 * Math.cos(a), 0)
  }), true)
  pineGreenery(kit, ring, circle, true)
  const berries: THREE.Matrix4[] = []
  for (let i = 0; i < 7; i++) {
    const p = circle.getPoint(i / 7)
    for (let j = 0; j < 3; j++) {
      const a = j * Math.PI * 2 / 3 + i
      berries.push(new THREE.Matrix4().setPosition(p.x + 0.019 * Math.cos(a), p.y + 0.019 * Math.sin(a), 0.064))
    }
  }
  festiveInstances(kit, ring, kit.sphere(0.018, 12, 8), kit.material('#dc3231', { roughness: 0.28 }), berries)
  const gold = kit.material('#f4ba42', { roughness: 0.29, metalness: 0.57 })
  ring.add(
    at(velvetBow(kit, 1.91), 0, -0.207, 0.079),
    at(festiveBell(kit, gold, gold, 1.25), 0, -0.278, 0.102),
  )
}

export function buildChristmasDecor(kit: Kit, home: ResolvedHome): ChristmasDecor {
  const object = new THREE.Group()
  object.name = 'christmas-decor'
  const { template } = home
  // Each run is centred on its support, local +Z facing out from the wall.
  function support(x: number, z: number, yaw = 0) {
    const group = at(new THREE.Group(), x, 0, z)
    group.rotation.y = yaw
    object.add(group)
    return group
  }
  if (template.id === 'my-home') {
    const north = support(planX(439, template.width), planZ(0, template.height) + 0.122)
    north.userData.roomId = 'home-living'
    garland(kit, north, 3.78, 2.51)
    wreath(kit, north, 0.03, 1.96)
    // The long front span ends where the curved return starts.
    const rail = getScene3DTemplate(template.id).plan?.walls.find(wall => wall.height === 'rail')
    const start = rail?.points[1]
    const end = rail?.points[2]
    if (start && end) {
      const front = support(planX((start.x + end.x) / 2, template.width), planZ(start.y, template.height) + 0.068)
      front.userData.balconyRail = true
      garland(kit, front, (end.x - start.x) * PLAN3D.scale - 0.2, 0.956, 0.116)
    }
  }
  else if (isPlan(template)) {
    const room = template.defaultRoomId ?? template.rooms[0]?.id
    const pad = 20
    const maxPlanSpan = Math.min(16, Math.hypot(template.width, template.height) * PLAN3D.scale)
    const walls = template.surfaces.flatMap((surface) => {
      if (surface.kind !== 'wall' || !surface.run)
        return []
      const [a, b] = surface.run
      if (
        !Number.isFinite(a.x) || !Number.isFinite(a.y) || !Number.isFinite(b.x) || !Number.isFinite(b.y)
        || a.x < -pad || a.x > template.width + pad || b.x < -pad || b.x > template.width + pad
        || a.y < -pad || a.y > template.height + pad || b.y < -pad || b.y > template.height + pad
      ) {
        return []
      }
      const length = Math.min(Math.hypot(b.x - a.x, b.y - a.y) * PLAN3D.scale, maxPlanSpan)
      const frame = surfaceFrame(template, surface)
      return length > 0.6 ? [{ surfaceId: surface.id, roomId: surface.roomId, frame, length, preferred: surface.roomId === room }] : []
    }).sort((a, b) => Number(b.preferred) - Number(a.preferred) || b.frame.normal.z - a.frame.normal.z || b.length - a.length)
    const wall = walls[0]
    if (wall) {
      const { origin, axisX, normal } = wall.frame
      const half = wall.length / (2 * PLAN3D.scale)
      const run = support(origin.x + axisX.x * half + normal.x * 0.022, origin.z + axisX.z * half + normal.z * 0.022, Math.atan2(normal.x, normal.z))
      run.userData.surfaceId = wall.surfaceId
      run.userData.roomId = wall.roomId
      garland(kit, run, wall.length - 0.3, PLAN3D.height - 0.1)
      wreath(kit, run, 0, PLAN3D.height - 0.68)
    }
  }
  else {
    const primaryRoom = template.defaultRoomId ?? template.rooms[0]?.id
    for (const room of template.rooms) {
      const bounds = roomBounds(template, room.id)
      const width = bounds.x1 - bounds.x0 - 0.56
      if (width < 0.6)
        continue
      const back = support((bounds.x0 + bounds.x1) / 2, 0.078)
      back.userData.roomId = room.id
      back.userData.wallSide = 'back'
      garland(kit, back, width, SCENE3D.height - 0.14)
      if (room.id === primaryRoom)
        wreath(kit, back, 0, SCENE3D.height - 0.72)
    }
  }
  object.traverse((part) => {
    part.raycast = () => {}
  })
  return { object, update: () => {} }
}
