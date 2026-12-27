import * as THREE from 'three'
import { afterEach, expect, it } from 'vitest'
import { followsWall } from '~/utils/scene3d/apartment-walls'
import { buildDoorColliders } from '~/utils/scene3d/colliders'
import { buildFurniture } from '~/utils/scene3d/furniture'
import { Kit } from '~/utils/scene3d/kit'
import { dressSet } from '~/utils/scene3d/details.mjs'
import { resolveHomeLayout } from '~/utils/scene3d/layout'
import { PLAN3D, planX, planZ } from '~/utils/scene3d/projection'
import { buildWalkSpace, findNearestInteractable, findWalkPath, isWalkable } from '~/utils/scene3d/resident-walk'

const home = resolveHomeLayout('my-home')
const spec = home.furniture.find(item => item.id === 'home-balcony-door')!
const kit = new Kit()
afterEach(() => kit.dispose())

function build() {
  const { object, door } = buildFurniture(kit, spec, {
    sky: kit.track(new THREE.MeshBasicMaterial()),
    cloud: kit.track(new THREE.MeshBasicMaterial()),
    beams: [],
  })
  const hits = (x: number, y: number, face = 1, target = object) => {
    object.updateMatrixWorld(true)
    const ray = new THREE.Raycaster(new THREE.Vector3(x, y, -face), new THREE.Vector3(0, 0, face))
    return ray.intersectObject(target).map(hit => hit.object.name)
  }
  return { object, door: door!, hits }
}

function ownerDoorId(object: THREE.Object3D | null) {
  let node: THREE.Object3D | null = object
  while (node && !node.userData.deviceId && !node.userData.furnitureId && !node.userData.doorId)
    node = node.parent
  return node?.userData.doorId
}

it('fits the south opening clear of the curtain folds and retains three low running tracks', () => {
  const { object, hits } = build()
  expect(followsWall(spec)).toBe(false)
  for (const y of [0.014, 2.063]) {
    const rails = hits(0, y)
    expect(rails).toEqual(Array(3).fill(y < 1 ? 'bottom-tracks' : 'top-tracks'))
  }
  object.position.set(spec.x, 0, spec.z!)
  const bounds = new THREE.Box3().setFromObject(object)
  expect(bounds.min.x).toBeCloseTo(planX(355, home.template.width), 6)
  expect(bounds.max.x).toBeCloseTo(planX(640, home.template.width), 6)
  expect(bounds.min.y).toBeCloseTo(0, 6)
  expect(bounds.max.y).toBeCloseTo(2.1, 6)
  expect(spec.z).toBeCloseTo(planZ(565, home.template.height), 6)
  expect(bounds.min.z).toBeGreaterThan(planZ(554, home.template.height) + 0.024 + 0.091 / 2)
  expect(bounds.max.z).toBeLessThan(spec.z! + PLAN3D.wall / 2)
})

it('puts a woven screen and its midrail in front of the right full-height pane only', () => {
  const { object, door, hits } = build()
  door.toggle()
  door.step(0, true)
  for (const y of [0.45, 1.055, 1.7]) {
    for (const x of [0.92, 0])
      expect(hits(x, y)).toEqual(['tempered-glass'])
    const right = hits(-0.85, y)
    expect(right.at(0)).toBe(y === 1.055 ? 'screen-crossbar' : 'woven-screen')
    expect(right.at(-1)).toBe('tempered-glass')
  }
  expect(hits(-1.27, 1.4)).toEqual(['tempered-glass'])
  const material = (name: string) => (object.getObjectByName(name) as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>).material
  const net = material('woven-screen')
  const glass = material('tempered-glass')
  expect(net.map?.repeat.x).toBeGreaterThan(150)
  expect(net.transparent && glass.transparent).toBe(true)
  expect(net.depthWrite || glass.depthWrite).toBe(false)
  expect(net.color.getHex()).toBeLessThan(glass.color.getHex())
  const leaves = object.children.filter(child => child instanceof THREE.Group)
  expect(leaves).toHaveLength(4)
  for (const leaf of leaves) {
    const pulls = leaf.children.filter(child => child.name === 'recessed-pull')
    for (const face of [-1, 1]) {
      const pull = pulls.find(p => p.position.z * face < 0)!
      const x = leaf.position.x + pull.position.x
      expect(pull.position.y).toBeCloseTo(1.01)
      expect(hits(x, 1.08, face, leaf)[0]).toBe('recessed-pull')
      expect(hits(x, 1.01, face, leaf)[0]).toMatch(/frame$/)
    }
  }
  const silver = material('recessed-pull')
  expect(silver.metalness).toBeGreaterThan(0.4)
  expect(Math.min(silver.color.r, silver.color.g, silver.color.b)).toBeGreaterThan(0.5)
})

it('slides on separate rails, reverses in place and snaps with reduced motion', () => {
  const { object, door, hits } = build()
  const centre = object.getObjectByName('centre-glass')!
  const screen = object.getObjectByName('right-screen')!
  const parked = centre.position.clone()
  const screenStart = screen.position.clone()
  expect(door.getOpenFraction!()).toBe(1)
  expect(door.step(1, false)).toBe(false)
  expect(hits(0, 1)).toEqual([])
  for (const x of [-0.485, 0.485])
    expect(hits(x, 1.08)[0]).toBe('recessed-pull')
  door.toggle()
  expect(door.step(0.3, false)).toBe(true)
  expect(door.getOpenFraction!()).toBeCloseTo(0.5)
  expect(centre.position.x).toBeCloseTo(parked.x / 2)
  expect(screen.position.x).toBeGreaterThan(screenStart.x)
  expect(screen.position.z).toBeLessThan(centre.position.z)
  door.toggle()
  door.step(0.15, false)
  expect(centre.position.x).toBeGreaterThan(parked.x / 2)
  door.toggle()
  door.step(0, true)
  expect(door.getOpenFraction!()).toBe(0)
  expect(door.step(1, false)).toBe(false)
  for (let i = -140; i <= 140; i += 5)
    expect(hits(i / 100, 1.4).length).toBeGreaterThan(0)
  door.toggle()
  door.step(0, true)
  expect(centre.position).toEqual(parked)
  expect(screen.position).toEqual(screenStart)
})

it('keeps the stacks solid, opens a walkable centre and offers the correct action on both sides', () => {
  const { door } = build()
  const doors = new Map([[spec.id, door]])
  const living = { x: planX(470, home.template.width), z: planZ(530, home.template.height) }
  const balcony = { x: planX(460, home.template.width), z: planZ(630, home.template.height) }
  for (const open of [true, false, true]) {
    const space = buildWalkSpace(home, null, { sceneColliders: buildDoorColliders(home, doors) })
    for (const x of [spec.x - 0.9, spec.x + 0.9])
      expect(isWalkable(space, x, spec.z!)).toBe(false)
    expect(isWalkable(space, spec.x, spec.z!)).toBe(open)
    expect(Boolean(findWalkPath(space, living, balcony))).toBe(open)
    for (const side of [-1, 1]) {
      const target = findNearestInteractable({
        home, pos: { x: spec.x - 0.12, z: spec.z! + side * 0.28 }, yaw: side < 0 ? 0 : Math.PI,
        doors: new Set(doors.keys()), openDoors: new Set(open ? [spec.id] : []),
        hasCurtain: true, curtainPos: { x: planX(440, home.template.width), z: planZ(554, home.template.height) },
      })
      expect(target).toMatchObject({ id: spec.id, kind: 'door', actionLabel: open ? '关门' : '开门' })
    }
    door.toggle()
    door.step(1, false)
  }
})

function ownerLightZone(object: THREE.Object3D | null) {
  let node: THREE.Object3D | null = object
  while (node && !node.userData.deviceId && !node.userData.furnitureId && !node.userData.doorId && !node.userData.lightZone)
    node = node.parent
  return node?.userData.lightZone
}

it('resolves pane raycasts from both sides to the balcony door id in open and closed states', () => {
  const { object, door } = build()
  object.userData.doorId = spec.id
  object.position.set(spec.x, 0, spec.z!)
  object.updateMatrixWorld(true)
  const hitDoor = (localX: number, y: number, side: -1 | 1) => {
    const ray = new THREE.Raycaster(
      new THREE.Vector3(spec.x + localX, y, spec.z! + side),
      new THREE.Vector3(0, 0, -side),
    )
    const hits = ray.intersectObject(object, true)
    const first = hits[0]
    return {
      name: first?.object.name,
      names: hits.map(hit => hit.object.name),
      doorId: ownerDoorId(first?.object ?? null),
    }
  }
  for (const closed of [false, true]) {
    if (closed) {
      door.toggle()
      door.step(0, true)
      object.updateMatrixWorld(true)
    }
    for (const side of [-1, 1] as const) {
      // Check woven screen mesh (above and below the horizontal crossbar) and clear glass panes.
      const screenUpper = hitDoor(closed ? -0.82 : -1.0, 1.4, side)
      const screenLower = hitDoor(closed ? -0.82 : -1.0, 0.55, side)
      expect(screenUpper.doorId).toBe(spec.id)
      expect(screenLower.doorId).toBe(spec.id)
      if (side === -1) {
        // From the living room (-Z), the front-track woven screen is hit first.
        expect([screenUpper.name, screenLower.name]).toContain('woven-screen')
      }
      else {
        // From the balcony (+Z), the rear glass leaf sits in front of the screen track.
        expect(screenUpper.name).toBe('tempered-glass')
        expect(screenLower.name).toBe('tempered-glass')
        expect([...screenUpper.names, ...screenLower.names]).toContain('woven-screen')
      }
      const glassPane = hitDoor(closed ? 0 : 0.92, 1.4, side)
      expect(glassPane.doorId).toBe(spec.id)
      expect(glassPane.name).toBe('tempered-glass')
    }
  }
})

it('places the interactive single-gang balcony light switch clear of the door and curtain, bound to the cut wall and balcony lamp', () => {
  const furnitureRoot = new THREE.Group()
  const furnitureObjects = new Map<string, THREE.Object3D>()
  const lamps: Array<{ zone?: string, shade: THREE.MeshStandardMaterial }> = []
  const wallQueries: Array<[number, number]> = []
  dressSet({
    furnitureKit: kit,
    furnitureRoot,
    templateRoot: new THREE.Group(),
    furnitureObjects,
    lamps,
    officeDoorsOpen: false,
    renderer: { extensions: { has: () => false } },
    nearestPlanWall: (x: number, z: number) => {
      wallQueries.push([x, z])
      return Math.abs(z - planZ(565, home.template.height)) <= 0.12 ? 'plan-south' : undefined
    },
  }, home.template)
  const wallSwitch = furnitureObjects.get('photo-living-wall-switch')!
  expect(wallSwitch).toBeDefined()
  expect(wallSwitch.name).toBe('living-wall-switch')
  expect(wallSwitch.userData.roomId).toBe('home-living')
  expect(wallSwitch.userData.noCollision).toBe(true)
  expect(wallSwitch.userData.lightZone).toBe('balcony')
  expect(wallSwitch.userData.wallKey).toBe('plan-south')
  const switchX = planX(308, home.template.width)
  const switchZ = planZ(559, home.template.height)
  expect(wallSwitch.position.x).toBeCloseTo(switchX, 6)
  expect(wallSwitch.position.z).toBeCloseTo(switchZ, 6)
  expect(wallQueries.some(([x, z]) => Math.abs(x - switchX) < 1e-6 && Math.abs(z - switchZ) < 1e-6)).toBe(true)
  const doorRightJambX = planX(355, home.template.width)
  const rightCurtainInnerX = planX(271, home.template.width)
  wallSwitch.updateMatrixWorld(true)
  const bezel = wallSwitch.getObjectByName('living-wall-switch-bezel')!
  const bezelBounds = new THREE.Box3().setFromObject(bezel)
  expect(bezelBounds.min.x).toBeGreaterThan(rightCurtainInnerX)
  expect(bezelBounds.max.x).toBeLessThan(doorRightJambX)
  expect(bezelBounds.max.z).toBeCloseTo(switchZ, 5)
  expect(bezelBounds.min.y).toBeCloseTo(1.3 - 0.043, 4)
  expect(bezelBounds.max.y).toBeCloseTo(1.3 + 0.043, 4)
  // Full switch bounds (including invisible hit-pad) still clear door and curtain.
  const fullBounds = new THREE.Box3().setFromObject(wallSwitch)
  expect(fullBounds.min.x).toBeGreaterThan(rightCurtainInnerX)
  expect(fullBounds.max.x).toBeLessThan(doorRightJambX)
  // Switch meshes do not cast shadows, and raycasting from the living room resolves to the balcony light zone.
  wallSwitch.traverse((child) => {
    if (child instanceof THREE.Mesh)
      expect(child.castShadow).toBe(false)
  })
  const ray = new THREE.Raycaster(new THREE.Vector3(switchX, 1.3, switchZ - 0.5), new THREE.Vector3(0, 0, 1))
  const firstHit = ray.intersectObject(wallSwitch, true)[0]
  expect(firstHit).toBeDefined()
  expect(ownerLightZone(firstHit!.object)).toBe('balcony')
  // Balcony simulated lamp shade is bound to the switch indicator LED material.
  const balconyLamp = lamps.find(lamp => lamp.zone === 'balcony')
  expect(balconyLamp).toBeDefined()
  expect(balconyLamp!.shade.emissive.getHex()).toBe(0xffb84d)
})
