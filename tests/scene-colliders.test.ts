import * as THREE from 'three'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { resolveHomeLayout } from '~/utils/scene3d/layout'
import { getDefaultPlacementsForTemplate } from '~/utils/floorplan-registry'
import { dressSet } from '~/utils/scene3d/details.mjs'
import { buildDevice } from '~/utils/scene3d/devices'
import { buildFurniture } from '~/utils/scene3d/furniture'
import { Kit } from '~/utils/scene3d/kit'
import { isPlan, PLAN3D, planX, planZ, projectPlacement, SCENE3D } from '~/utils/scene3d/projection'
import {
  auditSceneColliders,
  buildHeadlessColliders,
  buildRobotDynamicCollider,
  type ColliderBox3D,
  type DeviceColliderEntry,
  type DoorColliderHandle,
  extractSceneColliders,
  extractSingleFurnitureColliders,
} from '~/utils/scene3d/colliders'
import {
  buildWalkSpace,
  canPlaceDynamicCollider,
  findBestRoomSpawn,
  findCeilingHeight,
  findSupportHeight,
  findWalkPath,
  isWalkable,
  JOG_SPEED,
  recoverValidPosition,
  RESIDENT_HEIGHT,
  RESIDENT_RADIUS,
  resolveWalkMove,
  STEP_HEIGHT,
  stepCharacter3D,
  WALK_SPEED,
} from '~/utils/scene3d/resident-walk'

function createMockCanvas() {
  const grad = { addColorStop() {} }
  const ctx = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textAlign: 'center',
    textBaseline: 'middle',
    fillRect() {},
    clearRect() {},
    strokeRect() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    bezierCurveTo() {},
    quadraticCurveTo() {},
    arc() {},
    ellipse() {},
    roundRect() {},
    fill() {},
    stroke() {},
    fillText() {},
    save() {},
    restore() {},
    translate() {},
    rotate() {},
    scale() {},
    transform() {},
    setTransform() {},
    createLinearGradient: () => grad,
    createRadialGradient: () => grad,
  }
  return {
    width: 256,
    height: 256,
    getContext: () => ctx,
  }
}

let origDocument: unknown

beforeAll(() => {
  origDocument = (globalThis as { document?: unknown }).document
  ;(globalThis as { document?: unknown }).document = {
    createElement: (tag: string) => (tag === 'canvas' ? createMockCanvas() : {}),
  }
})

afterAll(() => {
  if (origDocument === undefined)
    delete (globalThis as { document?: unknown }).document
  else
    (globalThis as { document?: unknown }).document = origDocument
})

function buildMockSceneForTemplate(templateId: import('~/types').HomeTemplateId) {
  const home = resolveHomeLayout(templateId)
  const placements = getDefaultPlacementsForTemplate(templateId)
  const kit = new Kit()
  const deviceKit = new Kit()
  const furnitureRoot = new THREE.Group()
  const templateRoot = new THREE.Group()
  const furnitureObjects = new Map<string, THREE.Object3D>()
  const doors = new Map<string, NonNullable<import('~/utils/scene3d/furniture').BuiltFurniture['door']>>()
  const duvets = new Map<string, (amount: number) => void>()
  const devices = new Map<import('~/types').DeviceKind, DeviceColliderEntry>()
  const deviceModels = new Map<import('~/types').DeviceKind, import('~/utils/scene3d/devices').DeviceModel>()
  const phaseTargets = {
    sky: kit.track(new THREE.MeshBasicMaterial({ color: '#9fcbf3' })),
    cloud: kit.track(new THREE.MeshBasicMaterial({ color: '#ffffff' })),
    beams: [kit.track(new THREE.MeshBasicMaterial({ color: '#fff6dc', transparent: true, opacity: 0.3 }))],
  }
  const ceiling = isPlan(home.template) ? PLAN3D.height : SCENE3D.height

  for (const spec of home.furniture) {
    const built = buildFurniture(kit, spec, phaseTargets, ceiling, templateId === 'my-home')
    built.object.position.set(spec.x, spec.y ?? 0, spec.z ?? 0)
    built.object.rotation.y = THREE.MathUtils.degToRad(spec.rotation ?? 0)
    built.object.userData.roomId = spec.roomId
    built.object.userData.flat = spec.kind === 'rug'
    furnitureRoot.add(built.object)
    furnitureObjects.set(spec.id, built.object)
    if (built.door)
      doors.set(spec.id, built.door)
    if (built.tuck)
      duvets.set(spec.id, built.tuck)
  }

  // Minimal mock view expected by dressSet / lounge.mjs / photos.mjs / master.mjs
  const mockView = {
    furnitureKit: kit,
    furnitureRoot,
    templateRoot,
    furnitureObjects,
    lamps: [],
    officeDoorsOpen: false,
    setOfficeDoors: undefined as ((fraction: number) => void) | undefined,
    masterDuvetSim: undefined as { readonly asleep: boolean, readonly settledVersion: number, setFoldTarget: (target: number, immediate?: boolean) => void, step: (args: { dt: number, smartBedFraction: number, tuckAmount: number, residentBody: null, reducedMotion: boolean }) => boolean } | undefined,
    setSmartBedFraction: undefined as ((fraction: number) => void) | undefined,
    renderer: { extensions: { has: () => false } },
    nearestPlanWall: () => undefined,
  }
  dressSet(mockView, home.template)

  for (const placement of placements) {
    const projected = projectPlacement(home.template, placement, home.tabletops)
    if (!projected)
      continue
    const model = buildDevice(deviceKit, placement.deviceId)
    const holder = new THREE.Group()
    holder.visible = true
    holder.position.set(projected.position.x, projected.position.y, projected.position.z)
    holder.rotation.y = projected.surfaceKind === 'wall'
      ? Math.atan2(projected.normal.x, projected.normal.z)
      : -THREE.MathUtils.degToRad(placement.rotation)
    holder.add(model.object)
    devices.set(placement.deviceId, { holder, scale: 1, lift: 0 })
    deviceModels.set(placement.deviceId, model)
  }

  const dispose = () => {
    kit.dispose()
    deviceKit.dispose()
  }

  return { home, placements, furnitureRoot, furnitureObjects, devices, deviceModels, doors, duvets, mockView, dispose }
}

describe('automatic 3D scene collider extraction & audit', () => {
  it.each(['my-home', 'cloud-apartment', 'studio'] as const)('passes automated collision audit on real 3D meshes for %s', (templateId) => {
    const scene = buildMockSceneForTemplate(templateId)
    try {
      const colliders = extractSceneColliders({
        home: scene.home,
        furnitureRoot: scene.furnitureRoot,
        furnitureObjects: scene.furnitureObjects,
        devices: scene.devices,
        doors: scene.doors,
      })
      const space = buildWalkSpace(scene.home, null, { sceneColliders: colliders, placements: scene.placements })
      const report = auditSceneColliders(space, undefined, (s, x, z) => isWalkable(s, x, z))
      expect(report.colliderCount).toBeGreaterThan(0)
      expect(report.issues, JSON.stringify(report.issues, null, 2)).toEqual([])
    }
    finally {
      scene.dispose()
    }
  })

  it('captures previously-missing my-home props, protruding subparts, and floor devices while keeping flat/soft items walkable', () => {
    const scene = buildMockSceneForTemplate('my-home')
    try {
      const w = scene.home.template.width
      const h = scene.home.template.height
      const colliders = extractSceneColliders({
        home: scene.home,
        furnitureRoot: scene.furnitureRoot,
        furnitureObjects: scene.furnitureObjects,
        devices: scene.devices,
        doors: scene.doors,
      })
      const space = buildWalkSpace(scene.home, null, { sceneColliders: colliders, placements: scene.placements })

      // 1. Floor devices block walking
      for (const id of ['fan', 'christmas-tree'] as const) {
        const placement = scene.placements.find(p => p.deviceId === id)!
        const projected = projectPlacement(scene.home.template, placement, scene.home.tabletops)!
        expect(isWalkable(space, projected.position.x, projected.position.z), id).toBe(false)
      }

      // 2. dressSet props & protruding subparts block walking
      const solidSpots: Array<[string, number, number]> = [
        ['office chair', 438, 108],
        ['air purifier', 576, 143],
        ['entry stool', 238, 202],
        ['coffee side table', 406, 476],
        ['dining chair', 514, 459],
        ['bedroom-b oak box', 699, 148],
      ]
      for (const [label, px, py] of solidSpots) {
        expect(isWalkable(space, planX(px, w), planZ(py, h)), label).toBe(false)
      }

      // 3. 床尾杂物 must NOT have merged across the bedroom-b aisle into one giant box
      const bedroomBAisle = { x: planX(765, w), z: planZ(195, h) }
      expect(isWalkable(space, bedroomBAisle.x, bedroomBAisle.z)).toBe(true)

      // 4. Flat items (entry red doormat, weighing scale) and motorized curtains stay walkable
      expect(isWalkable(space, planX(282, w), planZ(39, h))).toBe(true)
      const stoolColliders = colliders.filter(c => c.id === '矮凳与秤')
      expect(stoolColliders.length).toBeGreaterThan(0)
      // The flat weighing scale (y=167) must be excluded; only the stool (y=202 ± 16) is solid.
      for (const c of stoolColliders)
        expect(c.z0).toBeGreaterThan(planZ(180, h))
      expect(isWalkable(space, planX(440, w), planZ(530, h))).toBe(true)

      // 5. High AC wall unit sits well above floor walking height (does not block floor movement)
      const acPlacement = scene.placements.find(p => p.deviceId === 'air-conditioner')!
      const acProj = projectPlacement(scene.home.template, acPlacement, scene.home.tabletops)!
      expect(acProj.position.y).toBeGreaterThan(RESIDENT_HEIGHT)
      const acColliders = colliders.filter(c => c.id === 'device:air-conditioner')
      for (const c of acColliders)
        expect(c.y0).toBeGreaterThan(RESIDENT_HEIGHT)
    }
    finally {
      scene.dispose()
    }
  })

  it('preserves living-to-balcony navigation on real my-home meshes and routes around parked vacuums', () => {
    const scene = buildMockSceneForTemplate('my-home')
    try {
      const w = scene.home.template.width
      const h = scene.home.template.height
      const colliders = extractSceneColliders({
        home: scene.home,
        furnitureRoot: scene.furnitureRoot,
        furnitureObjects: scene.furnitureObjects,
        devices: scene.devices,
        doors: scene.doors,
        robotCleaning: false,
      })
      const space = buildWalkSpace(scene.home, null, {
        sceneColliders: colliders,
        placements: scene.placements,
        robotCleaning: false,
      })

      // Living room -> balcony route passes cleanly around round coffee table & chairs (P1 #1)
      const living = { x: planX(480, w), z: planZ(220, h) }
      const balcony = { x: planX(460, w), z: planZ(630, h) }
      const toBalcony = findWalkPath(space, living, balcony)
      expect(toBalcony).not.toBeNull()
      expect(toBalcony!.length).toBeGreaterThan(0)

      // Parked robot vacuum is in static colliders and pathing routes around it (P2 #3)
      const vacuumEntry = scene.devices.get('robot-vacuum')!
      const vx = vacuumEntry.holder.position.x
      const vz = vacuumEntry.holder.position.z
      expect(space.colliders.some(c => c.id === 'device:robot-vacuum' && c.shape === 'cylinder')).toBe(true)
      expect(isWalkable(space, vx, vz)).toBe(false)
      const detour = findWalkPath(space, { x: vx - 0.8, z: vz }, { x: vx + 0.8, z: vz })
      expect(detour).not.toBeNull()
      expect(detour!.some(wp => Math.hypot(wp.x - vx, wp.z - vz) > 0.35)).toBe(true)

      // Clicking a floor spot while standing on top of the open north edge of home-living-table finds a path (P2 #9)
      const tableSpec = scene.home.furniture.find(f => f.id === 'home-living-table')!
      const tableStand = { x: tableSpec.x - 0.1, z: tableSpec.z! - 0.28 }
      const tableSupport = findSupportHeight(space, tableStand.x, tableStand.z, 0.42, 0.05)
      expect(tableSupport).toBeGreaterThan(0.38)
      expect(tableSupport).toBeLessThan(0.45)
      const fromTable = findWalkPath(space, tableStand, living, tableSupport)
      expect(fromTable).not.toBeNull()
    }
    finally {
      scene.dispose()
    }
  })

  it('preserves tabletop support heights when clustering furniture with accessories', () => {
    const myHome = buildMockSceneForTemplate('my-home')
    const apt = buildMockSceneForTemplate('cloud-apartment')
    try {
      const myColliders = extractSceneColliders({
        home: myHome.home,
        furnitureRoot: myHome.furnitureRoot,
        furnitureObjects: myHome.furnitureObjects,
        devices: myHome.devices,
        doors: myHome.doors,
      })
      const myTable = myHome.home.furniture.find(f => f.id === 'home-living-table')!
      const myGlassBoxes = myColliders.filter(c => c.id === myTable.id && c.standable && c.x1 - c.x0 > 0.7)
      expect(myGlassBoxes.length).toBeGreaterThan(0)
      for (const b of myGlassBoxes)
        expect(b.y1).toBeLessThan(0.45)

      const aptColliders = extractSceneColliders({
        home: apt.home,
        furnitureRoot: apt.furnitureRoot,
        furnitureObjects: apt.furnitureObjects,
        devices: apt.devices,
        doors: apt.doors,
      })
      const aptTable = apt.home.furniture.find(f => f.id === 'living-table')!
      const aptTop = aptColliders.filter(c => c.id === aptTable.id && c.standable && c.x1 - c.x0 > 1.5)
      expect(aptTop.length).toBeGreaterThan(0)
      for (const b of aptTop)
        expect(b.y1).toBeLessThan(0.47)
    }
    finally {
      myHome.dispose()
      apt.dispose()
    }
  })

  it('keeps uncontrolled sliding doors passable, updates office cabinet bounds when opened, and skips hidden variant meshes', () => {
    const scene = buildMockSceneForTemplate('my-home')
    try {
      // Uncontrolled sliding doors (not in doors map) never emit blocking colliders (P1 #2)
      const noControllerColliders = extractSceneColliders({
        home: scene.home,
        furnitureRoot: scene.furnitureRoot,
        furnitureObjects: scene.furnitureObjects,
        devices: scene.devices,
        doors: new Map(),
      })
      expect(noControllerColliders.some(c => c.id === 'home-kitchen-door')).toBe(false)

      // Office glass cabinet doors widen collider footprint when swung open (P3 #10)
      const closedBoxes = extractSceneColliders({
        home: scene.home,
        furnitureRoot: scene.furnitureRoot,
        furnitureObjects: scene.furnitureObjects,
        doors: scene.doors,
      }).filter(c => c.id === 'home-glass-cabinet')
      const closedMinX = Math.min(...closedBoxes.map(b => b.x0))

      scene.mockView.setOfficeDoors?.(1)
      const openBoxes = extractSceneColliders({
        home: scene.home,
        furnitureRoot: scene.furnitureRoot,
        furnitureObjects: scene.furnitureObjects,
        doors: scene.doors,
      }).filter(c => c.id === 'home-glass-cabinet')
      const openMinX = Math.min(...openBoxes.map(b => b.x0))
      expect(openMinX).toBeLessThan(closedMinX - 0.15)

      // Hidden descendant replacement mesh is skipped; top-level hidden camera-cutaway root is kept (P3 #11)
      const testRoot = new THREE.Group()
      testRoot.visible = false
      const solid = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.8, 0.5), new THREE.MeshBasicMaterial())
      solid.position.set(0, 0.4, 0)
      const hiddenVariant = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.8, 0.5), new THREE.MeshBasicMaterial())
      hiddenVariant.position.set(2, 0.4, 0)
      hiddenVariant.visible = false
      testRoot.add(solid, hiddenVariant)
      const wrapper = new THREE.Group()
      wrapper.add(testRoot)
      const extracted = extractSceneColliders({
        home: scene.home,
        furnitureRoot: wrapper,
        furnitureObjects: new Map(),
        doors: new Map(),
      })
      expect(extracted.length).toBe(1)
      expect(extracted[0]!.x1).toBeLessThan(1)
    }
    finally {
      scene.dispose()
    }
  })

  it('prevents desk-chair over-merging, excludes inactive morph targets, enforces single-mesh standability, matches audit ids, and orients headless devices', () => {
    const myHome = buildMockSceneForTemplate('my-home')
    const apt = buildMockSceneForTemplate('cloud-apartment')
    try {
      const w = myHome.home.template.width
      const h = myHome.home.template.height
      const myColliders = extractSceneColliders({
        home: myHome.home,
        furnitureRoot: myHome.furnitureRoot,
        furnitureObjects: myHome.furnitureObjects,
        devices: myHome.devices,
        doors: myHome.doors,
      })
      const mySpace = buildWalkSpace(myHome.home, null, { sceneColliders: myColliders, placements: myHome.placements })

      // Office chair must not inflate the entire 2.0m desk footprint across (360, 115) (R2 P2)
      expect(isWalkable(mySpace, planX(360, w), planZ(115, h))).toBe(true)

      // Tall single/batched fridge must not be marked standable (R2 P3)
      const fridgeBoxes = myColliders.filter(c => c.id === 'home-kitchen-fridge')
      expect(fridgeBoxes.length).toBeGreaterThan(0)
      for (const b of fridgeBoxes)
        expect(b.standable).toBe(false)

      // Removing home-living-table colliders must fail audit even with hand-warmer on top (R2 P3)
      const withoutTable = buildWalkSpace(myHome.home, null, {
        sceneColliders: myColliders.filter(c => c.id !== 'home-living-table'),
        placements: myHome.placements,
      })
      const missingReport = auditSceneColliders(withoutTable, undefined, (s, x, z) => isWalkable(s, x, z))
      expect(missingReport.issues.some(i => i.code === 'missing-collider' && i.id === 'home-living-table')).toBe(true)

      // Resting cloud-apartment duvet must exclude inactive morph targets (R2 P2)
      const aptColliders = extractSceneColliders({
        home: apt.home,
        furnitureRoot: apt.furnitureRoot,
        furnitureObjects: apt.furnitureObjects,
        devices: apt.devices,
        doors: apt.doors,
      })
      const standableBedBoxes = aptColliders.filter(c => c.id === 'bed' && c.standable)
      expect(standableBedBoxes.length).toBeGreaterThan(0)
      expect(Math.max(...standableBedBoxes.map(b => b.y1))).toBeLessThan(0.75)

      // Headless wall-mounted TV on a vertical wall must orient its long span along Z (R2 P3)
      const tvPlacement = myHome.placements.find(p => p.deviceId === 'television')!
      const headless = buildHeadlessColliders(myHome.home, null, [tvPlacement])
      const tvBox = headless.find(c => c.id === 'device:television')
      if (tvBox) {
        const dx = tvBox.x1 - tvBox.x0
        const dz = tvBox.z1 - tvBox.z0
        // Television on home-bedroom-a-wall faces east/west -> thin along X, wide along Z
        expect(dz).toBeGreaterThan(dx)
      }
    }
    finally {
      myHome.dispose()
      apt.dispose()
    }
  })

  it('blocks closed kitchen sliding door and allows passage when open using live door handles', () => {
    const scene = buildMockSceneForTemplate('my-home')
    try {
      const w = scene.home.template.width
      const h = scene.home.template.height
      const from = { x: planX(196, w), z: planZ(290, h) }
      const to = { x: planX(160, w), z: planZ(420, h) }

      const closedColliders = extractSceneColliders({
        home: scene.home,
        furnitureRoot: scene.furnitureRoot,
        furnitureObjects: scene.furnitureObjects,
        devices: scene.devices,
        doors: scene.doors,
      })
      const closedSpace = buildWalkSpace(scene.home, null, { sceneColliders: closedColliders })
      expect(findWalkPath(closedSpace, from, to)).toBeNull()

      const openDoors = new Map<string, DoorColliderHandle>([
        ['home-kitchen-door', { getOpenFraction: () => 1 }],
      ])
      const openColliders = extractSceneColliders({
        home: scene.home,
        furnitureRoot: scene.furnitureRoot,
        furnitureObjects: scene.furnitureObjects,
        devices: scene.devices,
        doors: openDoors,
      })
      const openSpace = buildWalkSpace(scene.home, null, { sceneColliders: openColliders })
      expect(findWalkPath(openSpace, from, to)).not.toBeNull()
    }
    finally {
      scene.dispose()
    }
  })
})

describe('3D game-engine capsule character controller', () => {
  it('slides cleanly along walls/furniture and never tunnels into tight corners', () => {
    const home = resolveHomeLayout('cloud-apartment')
    const space = buildWalkSpace(home)
    const table = home.furniture.find(f => f.id === 'living-table')!
    const tableBox = space.colliders.find(c => c.id === table.id)!
    const start = { x: tableBox.x0 + 0.6, z: tableBox.z1 + RESIDENT_RADIUS + 0.04 }
    const slid = resolveWalkMove(space, start, -0.4, -0.5)
    expect(slid.x).toBeLessThan(start.x - 0.3)
    expect(slid.z).toBeGreaterThanOrEqual(tableBox.z1 + RESIDENT_RADIUS - 0.005)

    // Corner stress test: jam diagonally into room corner repeatedly
    const cornerBox: ColliderBox3D = {
      id: 'corner-wall-test',
      kind: 'furniture',
      x0: -0.5,
      x1: 0.5,
      y0: 0,
      y1: 1.2,
      z0: 0.5,
      z1: 1.5,
      standable: false,
    }
    const testSpace = buildWalkSpace(home, 'living-room', { sceneColliders: [cornerBox] })
    let pos = { x: 0.5 + RESIDENT_RADIUS + 0.1, z: 0.5 - RESIDENT_RADIUS - 0.1 }
    for (let i = 0; i < 30; i++) {
      pos = resolveWalkMove(testSpace, pos, -0.15, 0.15)
      expect(isWalkable(testSpace, pos.x, pos.z, RESIDENT_RADIUS - 0.005)).toBe(true)
    }
  })

  it('supports jumping onto a standable coffee table, falling off edges, step-up, and ceiling clamping', () => {
    const home = resolveHomeLayout('studio')
    const table: ColliderBox3D = {
      id: 'test-table',
      kind: 'furniture',
      x0: -0.6,
      x1: 0.6,
      y0: 0,
      y1: 0.42,
      z0: 1.8,
      z1: 2.6,
      standable: true,
    }
    const step: ColliderBox3D = {
      id: 'test-step',
      kind: 'prop',
      x0: 1.2,
      x1: 2.0,
      y0: 0,
      y1: 0.08,
      z0: 1.8,
      z1: 2.6,
      standable: true,
    }
    const lowCeiling: ColliderBox3D = {
      id: 'test-ceiling',
      kind: 'prop',
      x0: -2.6,
      x1: -1.4,
      y0: 1.25,
      y1: 1.4,
      z0: 1.8,
      z1: 2.6,
      standable: false,
    }
    const space = buildWalkSpace(home, null, { sceneColliders: [table, step, lowCeiling] })

    // Jump onto coffee table and land cleanly at y = 0.42
    let state = { x: 0, y: 0, z: 1.8 - RESIDENT_RADIUS - 0.12, vy: 0, grounded: true }
    let res = stepCharacter3D(space, state, { dx: 0, dz: 0, dt: 1 / 60, jump: true })
    state = res.state
    expect(state.grounded).toBe(false)
    let landedOnTable = false
    for (let i = 0; i < 60; i++) {
      res = stepCharacter3D(space, state, { dx: 0, dz: 0.02, dt: 1 / 60 })
      state = res.state
      if (res.landed && state.y > 0.35) {
        landedOnTable = true
        break
      }
    }
    expect(landedOnTable).toBe(true)
    expect(state.y).toBeCloseTo(0.42, 3)
    expect(state.grounded).toBe(true)

    // Walk off the table edge -> immediately clears grounded on the first step off (P2 #6)
    let becameAirborne = false
    let fellToFloor = false
    for (let i = 0; i < 60; i++) {
      res = stepCharacter3D(space, state, { dx: 0, dz: -0.04, dt: 1 / 60 })
      state = res.state
      if (!state.grounded)
        becameAirborne = true
      if (res.landed && state.y === 0) {
        fellToFloor = true
        break
      }
    }
    expect(becameAirborne).toBe(true)
    expect(fellToFloor).toBe(true)
    expect(state.y).toBe(0)
    expect(state.grounded).toBe(true)

    // Jump next to a 0.60m platform (higher than peak jump ~0.51m): must never snap/land while ascending (P2 #8)
    const highPlatform: ColliderBox3D = {
      id: 'test-high-platform',
      kind: 'furniture',
      x0: 3.0,
      x1: 4.0,
      y0: 0,
      y1: 0.6,
      z0: 1.8,
      z1: 2.6,
      standable: true,
    }
    const highSpace = buildWalkSpace(home, null, { sceneColliders: [highPlatform] })
    let jumpState = { x: 3.0 - RESIDENT_RADIUS - 0.05, y: 0, z: 2.2, vy: 0, grounded: true }
    let jumpRes = stepCharacter3D(highSpace, jumpState, { dx: 0.04, dz: 0, dt: 1 / 60, jump: true })
    jumpState = jumpRes.state
    for (let i = 0; i < 40; i++) {
      jumpRes = stepCharacter3D(highSpace, jumpState, { dx: 0.04, dz: 0, dt: 1 / 60 })
      jumpState = jumpRes.state
      if (jumpRes.landed)
        expect(jumpState.y).toBeLessThan(0.55)
    }

    // Stationary resident overlapped by a newly closed static door is pushed out with dx=0, dz=0 (P2 #7)
    const doorBox: ColliderBox3D = {
      id: 'test-closed-door',
      kind: 'door',
      x0: -0.2,
      x1: 0.2,
      y0: 0,
      y1: 2.1,
      z0: 2.15,
      z1: 2.25,
      standable: false,
    }
    const doorSpace = buildWalkSpace(home, null, { sceneColliders: [doorBox] })
    const stuckRes = stepCharacter3D(doorSpace, { x: 0, y: 0, z: 2.2, vy: 0, grounded: true }, { dx: 0, dz: 0, dt: 1 / 60 })
    expect(isWalkable(doorSpace, stuckRes.state.x, stuckRes.state.z, RESIDENT_RADIUS - 0.005)).toBe(true)

    // Auto step-up over 8cm platform (<= STEP_HEIGHT)
    expect(step.y1).toBeLessThanOrEqual(STEP_HEIGHT)
    let stepState = { x: 1.2 - RESIDENT_RADIUS - 0.04, y: 0, z: 2.2, vy: 0, grounded: true }
    for (let i = 0; i < 15; i++) {
      stepState = stepCharacter3D(space, stepState, { dx: 0.04, dz: 0, dt: 1 / 60 }).state
    }
    expect(stepState.x).toBeGreaterThan(1.2)
    expect(findSupportHeight(space, stepState.x, stepState.z, stepState.y)).toBeCloseTo(0.08, 3)

    // Ceiling bonk clamping
    let ceilState = { x: -2.0, y: 0, z: 2.2, vy: 0, grounded: true }
    expect(findCeilingHeight(space, ceilState.x, ceilState.z, ceilState.y)).toBeCloseTo(1.25, 3)
    let bonked = false
    ceilState = stepCharacter3D(space, ceilState, { dx: 0, dz: 0, dt: 1 / 60, jump: true }).state
    for (let i = 0; i < 30; i++) {
      const stepRes = stepCharacter3D(space, ceilState, { dx: 0, dz: 0, dt: 1 / 60 })
      ceilState = stepRes.state
      if (stepRes.hitCeiling)
        bonked = true
      expect(ceilState.y + RESIDENT_HEIGHT).toBeLessThanOrEqual(1.25 + 1e-4)
    }
    expect(bonked).toBe(true)
  })

  it('nudges a standing resident aside when a moving robot vacuum collider enters', () => {
    const home = resolveHomeLayout('studio')
    const space = buildWalkSpace(home, null, { sceneColliders: [] })
    const start = { x: 0, y: 0, z: 2.2, vy: 0, grounded: true }
    const robot = buildRobotDynamicCollider(0.15, 2.2, true)!
    space.dynamicColliders = [robot]
    const res = stepCharacter3D(space, start, { dx: 0, dz: 0, dt: 1 / 60 })
    expect(res.state.x).toBeLessThanOrEqual(robot.x0 - RESIDENT_RADIUS + 1e-4)
  })

  it('prevents airborne tunneling, validates recovery against obstacles, checks step-up headroom, selects same-side elevated exits, and matches jump peaks across frame rates', () => {
    const home = resolveHomeLayout('cloud-apartment')

    // 1. Airborne sprint-jump must not tunnel through a 0.60m tall, 0.26m deep obstacle (R2 P1)
    const wallTable: ColliderBox3D = {
      id: 'tall-thin',
      kind: 'furniture',
      x0: -4.5,
      x1: -3.5,
      y0: 0,
      y1: 0.6,
      z0: 2.0,
      z1: 2.26,
      standable: true,
    }
    const tunnelSpace = buildWalkSpace(home, 'living-room', { sceneColliders: [wallTable] })
    let s = { x: -4.0, y: 0, z: 2.0 - RESIDENT_RADIUS - 0.05, vy: 0, grounded: true }
    s = stepCharacter3D(tunnelSpace, s, { dx: 0, dz: 0.06, dt: 1 / 60, jump: true }).state
    for (let i = 0; i < 45; i++) {
      s = stepCharacter3D(tunnelSpace, s, { dx: 0, dz: 0.06, dt: 1 / 60 }).state
    }
    expect(s.z).toBeLessThan(2.0)

    // 2. Stationary recovery must never push resident into a neighbouring collider (R2 P2)
    const tree: ColliderBox3D = {
      id: 'nearby-tree',
      kind: 'device',
      x0: -4.65,
      x1: -4.1,
      y0: 0,
      y1: 1.5,
      z0: 1.8,
      z1: 2.6,
      standable: false,
    }
    const recSpace = buildWalkSpace(home, 'living-room', { sceneColliders: [tree] })
    recSpace.dynamicColliders = [buildRobotDynamicCollider(-3.95, 2.2, true)!]
    const recovered = stepCharacter3D(recSpace, { x: -4.02, y: 0, z: 2.2, vy: 0, grounded: true }, { dx: 0, dz: 0, dt: 1 / 60 }).state
    expect(isWalkable(recSpace, recovered.x, recovered.z, RESIDENT_RADIUS - 0.005)).toBe(true)

    // 3. Grounded step-up must reject moving under a low overhang when headroom is insufficient (R2 P2)
    const step: ColliderBox3D = { id: 'low-step', kind: 'prop', x0: -4.4, x1: -3.6, y0: 0, y1: 0.08, z0: 2.0, z1: 2.6, standable: true }
    const overhang: ColliderBox3D = { id: 'low-overhang', kind: 'prop', x0: -4.4, x1: -3.6, y0: 1.1, y1: 1.4, z0: 2.0, z1: 2.6, standable: false }
    const headSpace = buildWalkSpace(home, 'living-room', { sceneColliders: [step, overhang] })
    let hs = { x: -4.0, y: 0, z: 2.0 - RESIDENT_RADIUS - 0.02, vy: 0, grounded: true }
    for (let i = 0; i < 10; i++) {
      hs = stepCharacter3D(headSpace, hs, { dx: 0, dz: 0.04, dt: 1 / 60 }).state
      expect(hs.y + RESIDENT_HEIGHT).toBeLessThanOrEqual(1.1 + 1e-4)
    }

    // 4. Elevated pathfinding beside cloud-apartment partition wall picks exit on the same side (R2 P2)
    const sideTable: ColliderBox3D = { id: 'side-table', kind: 'furniture', x0: -2.6, x1: -1.86, y0: 0, y1: 0.42, z0: 0.7, z1: 1.5, standable: true }
    const partSpace = buildWalkSpace(home, null, { sceneColliders: [sideTable] })
    const exitPath = findWalkPath(partSpace, { x: -2.2, z: 1.1 }, { x: -3.0, z: 2.0 }, 0.42)
    expect(exitPath).not.toBeNull()
    expect(exitPath![0]!.x).toBeLessThan(-1.8)

    // 5. Frame-rate-independent vertical jump peak: lands on 0.52m platform at both 60 FPS and 144 FPS (R2 P2)
    const studioHome = resolveHomeLayout('studio')
    const sofa: ColliderBox3D = { id: 'studio-sofa-test', kind: 'furniture', x0: -0.5, x1: 0.5, y0: 0, y1: 0.52, z0: 2.0, z1: 2.8, standable: true }
    const fpsSpace = buildWalkSpace(studioHome, null, { sceneColliders: [sofa] })
    const simulatePeak = (fps: number) => {
      const dt = 1 / fps
      let st = { x: 0, y: 0, z: 2.0 - RESIDENT_RADIUS - 0.1, vy: 0, grounded: true }
      let peak = 0
      st = stepCharacter3D(fpsSpace, st, { dx: 0, dz: 0, dt, jump: true }).state
      for (let i = 0; i < fps; i++) {
        st = stepCharacter3D(fpsSpace, st, { dx: 0, dz: 0, dt }).state
        if (st.y > peak)
          peak = st.y
      }
      return peak
    }
    const peak60 = simulatePeak(60)
    const peak144 = simulatePeak(144)
    expect(peak60).toBeGreaterThan(0.52)
    expect(peak144).toBeGreaterThan(0.52)
    expect(Math.abs(peak60 - peak144)).toBeLessThan(0.01)
  })

  it('handles connected master bedroom spawn, elevated wall exits, large grid speed, active-input recovery, dynamic vacuum detours, quilt fold refresh, step-up headroom pathing, and fitted door width defaults', () => {
    const myScene = buildMockSceneForTemplate('my-home')
    try {
      const w = myScene.home.template.width
      const h = myScene.home.template.height
      const myColliders = extractSceneColliders({
        home: myScene.home,
        furnitureRoot: myScene.furnitureRoot,
        furnitureObjects: myScene.furnitureObjects,
        devices: myScene.devices,
        doors: myScene.doors,
      })
      const mySpace = buildWalkSpace(myScene.home, null, { sceneColliders: myColliders, placements: myScene.placements })

      // 1. Master bedroom connected spawn reaches main aisle (730, 350) (R3 P1)
      const preferredIsolated = { x: planX(799, w), z: planZ(540, h) }
      const spawn = findBestRoomSpawn(mySpace, preferredIsolated, 'home-bedroom-a')
      expect(spawn).not.toBeNull()
      const aislePath = findWalkPath(mySpace, spawn!, { x: planX(730, w), z: planZ(350, h) })
      expect(aislePath).not.toBeNull()

      // 2. Elevated start beside partition never bypasses elevated exit check (R3 P2)
      const aptHome = resolveHomeLayout('cloud-apartment')
      const sideTable: ColliderBox3D = { id: 'side-table', kind: 'furniture', x0: -2.6, x1: -1.86, y0: 0, y1: 0.42, z0: 0.7, z1: 1.5, standable: true }
      const partSpace = buildWalkSpace(aptHome, null, { sceneColliders: [sideTable] })
      const acrossPath = findWalkPath(partSpace, { x: -2.05, z: 1.1 }, { x: -1.2, z: 1.1 }, 0.42)
      expect(acrossPath).not.toBeNull()
      expect(acrossPath![0]!.x).toBeLessThan(-1.8)

      // 3. Large 30x30m layout with 49 obstacles builds path quickly via rasterized grid (R3 P2)
      const bigObstacles: ColliderBox3D[] = []
      for (let ix = 0; ix < 7; ix++) {
        for (let iz = 0; iz < 7; iz++) {
          const cx = -12 + ix * 4
          const cz = -12 + iz * 4
          bigObstacles.push({
            id: `sofa-${ix}-${iz}`,
            kind: 'furniture',
            x0: cx - 1,
            x1: cx + 1,
            y0: 0,
            y1: 0.8,
            z0: cz - 0.45,
            z1: cz + 0.45,
            standable: true,
          })
        }
      }
      const bigSpace = {
        ...partSpace,
        plan: false,
        bounds: { x0: -15, x1: 15, z0: -15, z1: 15 },
        roomPolygons: [[{ x: -15, y: -15 }, { x: 15, y: -15 }, { x: 15, y: 15 }, { x: -15, y: 15 }]],
        colliders: bigObstacles,
        dynamicColliders: [],
        wallBoxes: [],
        obstacles: [],
        walls: [],
        grid: null,
      }
      const t0 = performance.now()
      const bigPath = findWalkPath(bigSpace, { x: -14, z: -14 }, { x: 14, z: 14 })
      const elapsedMs = performance.now() - t0
      expect(bigPath).not.toBeNull()
      expect(elapsedMs).toBeLessThan(250)

      // 4. Overlap recovery runs even while movement input is held (R3 P2)
      mySpace.dynamicColliders = [buildRobotDynamicCollider(planX(576, w), planZ(220, h), true)!]
      const heldRes = stepCharacter3D(
        mySpace,
        { x: planX(584, w), y: 0, z: planZ(183, h), vy: 0, grounded: true },
        { dx: 0, dz: 0.02, dt: 1 / 60 },
      )
      expect(isWalkable(mySpace, heldRes.state.x, heldRes.state.z, RESIDENT_RADIUS - 0.005)).toBe(true)

      // 5. Cleaning vacuum detour via includeDynamic=true (R3 P2)
      const vacX = planX(440, w)
      const vacZ = planZ(220, h)
      mySpace.dynamicColliders = [buildRobotDynamicCollider(vacX, vacZ, true)!]
      const detour = findWalkPath(mySpace, { x: planX(355, w), z: vacZ }, { x: planX(555, w), z: vacZ }, 0, true)
      expect(detour).not.toBeNull()
      expect(detour!.some(wp => Math.abs(wp.z - vacZ) > 0.25)).toBe(true)

      // 6. Folding master bed quilt updates extracted bed colliders (R3 P2)
      const drapedBed = extractSceneColliders({
        home: myScene.home,
        furnitureRoot: myScene.furnitureRoot,
        furnitureObjects: myScene.furnitureObjects,
        doors: myScene.doors,
      }).filter(c => c.id === 'home-bedroom-a-bed')
      const drapedArea = drapedBed.reduce((sum, b) => sum + (b.x1 - b.x0) * (b.z1 - b.z0), 0)
      myScene.mockView.masterDuvetSim?.setFoldTarget(1, true)
      myScene.mockView.masterDuvetSim?.step({ dt: 1 / 60, smartBedFraction: 0, tuckAmount: 0, residentBody: null, reducedMotion: true })
      const foldedBed = extractSceneColliders({
        home: myScene.home,
        furnitureRoot: myScene.furnitureRoot,
        furnitureObjects: myScene.furnitureObjects,
        doors: myScene.doors,
      }).filter(c => c.id === 'home-bedroom-a-bed')
      const foldedArea = foldedBed.reduce((sum, b) => sum + (b.x1 - b.x0) * (b.z1 - b.z0), 0)
      expect(foldedBed.length).toBeGreaterThan(0)
      expect(foldedArea).not.toBeCloseTo(drapedArea, 2)

      // 7. Floor pathfinding detours around low step + low overhang headroom trap (R3 P2)
      const stepTrap: ColliderBox3D = { id: 'step-trap', kind: 'prop', x0: -4.4, x1: -3.6, y0: 0, y1: 0.08, z0: 2.0, z1: 2.6, standable: true }
      const overhangTrap: ColliderBox3D = { id: 'overhang-trap', kind: 'prop', x0: -4.4, x1: -3.6, y0: 1.1, y1: 1.4, z0: 2.0, z1: 2.6, standable: false }
      const trapSpace = buildWalkSpace(aptHome, 'living-room', { sceneColliders: [stepTrap, overhangTrap] })
      expect(isWalkable(trapSpace, -4.0, 2.3)).toBe(false)
      const trapPath = findWalkPath(trapSpace, { x: -4.0, z: 1.6 }, { x: -4.0, z: 3.0 })
      expect(trapPath).not.toBeNull()
      expect(trapPath!.length).toBeGreaterThan(1)
      expect(trapPath!.some(wp => Math.abs(wp.x + 4.0) > 0.35)).toBe(true)

      // 8. Fitted sliding door without explicit width uses 0.6m default matching renderer (R3 P3)
      const customHome = {
        ...myScene.home,
        furniture: [
          { id: 'custom-fitted-door', kind: 'sliding-door' as const, variant: 'fitted' as const, roomId: 'home-kitchen', x: 0, z: 0 },
        ],
      }
      const doorColliders = extractSceneColliders({
        home: customHome,
        doors: new Map([['custom-fitted-door', { getOpenFraction: () => 0 }]]),
      })
      expect(doorColliders).toHaveLength(1)
      expect(doorColliders[0]!.x1 - doorColliders[0]!.x0).toBeCloseTo(0.6, 5)
    }
    finally {
      myScene.dispose()
    }
  })

  it('passes Round 4 regressions (wall recovery, multi-exit bed path, step-up overhang, duvet version, lintels, swept fan, bundled audits)', () => {
    // 1. Collision recovery must not push through solid walls (R4 P1)
    const myScene = buildMockSceneForTemplate('my-home')
    try {
      const w = myScene.home.template.width
      const h = myScene.home.template.height
      const colliders = extractSceneColliders({
        home: myScene.home,
        furnitureRoot: myScene.furnitureRoot,
        furnitureObjects: myScene.furnitureObjects,
        devices: myScene.devices,
        doors: myScene.doors,
      })
      const mySpace = buildWalkSpace(myScene.home, null, { sceneColliders: colliders, placements: myScene.placements })
      const vacX = planX(612, w)
      const vacZ = planZ(265, h)
      mySpace.dynamicColliders = [buildRobotDynamicCollider(vacX, vacZ, true)!]
      let charState = { x: planX(623, w), y: 0.25, z: planZ(265, h), vy: -1.2, grounded: false }
      for (let i = 0; i < 40; i++) {
        charState = stepCharacter3D(mySpace, charState, { dx: 0, dz: 0, dt: 1 / 60 }).state
      }
      expect(charState.x).toBeLessThan(planX(640, w))
      expect(isWalkable(mySpace, charState.x, charState.z, RESIDENT_RADIUS - 0.005, charState.y, true, charState.grounded)).toBe(true)

      // 2. Elevated pathfinding picks an exit that actually reaches the goal (R4 P2)
      mySpace.dynamicColliders = []
      const bedStart = { x: planX(790, w), z: planZ(490, h) }
      const bedY = findSupportHeight(mySpace, bedStart.x, bedStart.z, 0, 1.0)
      expect(bedY).toBeGreaterThan(0.2)
      const dest = { x: planX(440, w), z: planZ(220, h) }
      const bedPath = findWalkPath(mySpace, bedStart, dest, bedY)
      expect(bedPath).not.toBeNull()
      const lastPt = bedPath![bedPath!.length - 1]!
      expect(Math.hypot(lastPt.x - dest.x, lastPt.z - dest.z)).toBeLessThan(0.2)

      // 3. Step-up under overhang validates upward clearance and caps horizontal displacement (R4 P2)
      const aptHome = resolveHomeLayout('cloud-apartment')
      const overhang: ColliderBox3D = { id: 'overhang', kind: 'prop', x0: -1.0, x1: 0, y0: 1.1, y1: 1.5, z0: 1.5, z1: 2.5, standable: false }
      const lowStep: ColliderBox3D = { id: 'low-step', kind: 'prop', x0: 0.05, x1: 0.8, y0: 0, y1: 0.08, z0: 1.5, z1: 2.5, standable: true }
      const stepSpace = buildWalkSpace(aptHome, null, { sceneColliders: [overhang, lowStep] })
      const stepRes = stepCharacter3D(
        stepSpace,
        { x: -0.092, y: 0, z: 2.0, vy: 0, grounded: true },
        { dx: 0.024, dz: 0, dt: 1 / 60 },
      )
      expect(stepRes.state.x).toBeLessThanOrEqual(-0.092 + 0.024 + 0.005)
      expect(stepRes.state.y).toBe(0)

      // 4. Reduced-motion duvet fold increments settledVersion even while asleep remains true (R4 P2)
      const sim = myScene.mockView.masterDuvetSim!
      expect(sim.asleep).toBe(true)
      const beforeVer = sim.settledVersion
      sim.setFoldTarget(1, true)
      sim.step({ dt: 1 / 60, smartBedFraction: 0, tuckAmount: 0, residentBody: null, reducedMotion: true })
      expect(sim.asleep).toBe(true)
      expect(sim.settledVersion).toBeGreaterThan(beforeVer)

      // 5. Doorway lintels block elevated jumps (R4 P2)
      let dockState = { x: planX(600, w), y: 0, z: planZ(355, h), vy: 0, grounded: true }
      let maxHeadInDoor = 0
      const doorX = planX(647, w)
      for (let i = 0; i < 60; i++) {
        dockState = stepCharacter3D(mySpace, dockState, { dx: 0.03, dz: 0, dt: 1 / 60, jump: i === 0 }).state
        if (Math.abs(dockState.x - doorX) < 0.1) {
          maxHeadInDoor = Math.max(maxHeadInDoor, dockState.y + RESIDENT_HEIGHT)
        }
      }
      expect(findCeilingHeight(mySpace, doorX, planZ(355, h), 1.0)).toBeLessThanOrEqual(2.1 + 1e-4)
      expect(maxHeadInDoor).toBeLessThanOrEqual(2.1 + 1e-4)
    }
    finally {
      myScene.dispose()
    }
  })

  it('uses a stable swept cylinder collider for oscillating fans across head angles', () => {
    const studio = buildMockSceneForTemplate('studio')
    try {
      const fanModel = studio.deviceModels.get('fan')!
      const fanHolder = studio.devices.get('fan')!.holder
      const initialFan = extractSceneColliders({
        home: studio.home,
        furnitureRoot: studio.furnitureRoot,
        furnitureObjects: studio.furnitureObjects,
        devices: studio.devices,
        doors: studio.doors,
      }).find(c => c.id === 'device:fan')!
      expect(initialFan.shape).toBe('cylinder')
      fanModel.setVisual({ active: true, tone: 'cool', speed: 2, oscillating: true })
      for (let i = 0; i < 23; i++) {
        fanModel.update(0.1, i * 0.1, false)
      }
      const rotatedFan = extractSceneColliders({
        home: studio.home,
        furnitureRoot: studio.furnitureRoot,
        furnitureObjects: studio.furnitureObjects,
        devices: studio.devices,
        doors: studio.doors,
      }).find(c => c.id === 'device:fan')!
      expect(rotatedFan.x0).toBeCloseTo(initialFan.x0, 4)
      expect(rotatedFan.x1).toBeCloseTo(initialFan.x1, 4)
      expect(rotatedFan.z0).toBeCloseTo(initialFan.z0, 4)
      expect(rotatedFan.z1).toBeCloseTo(initialFan.z1, 4)
      const studioSpace = buildWalkSpace(studio.home, null, {
        sceneColliders: extractSceneColliders({
          home: studio.home,
          furnitureRoot: studio.furnitureRoot,
          furnitureObjects: studio.furnitureObjects,
          devices: studio.devices,
          doors: studio.doors,
        }),
        placements: studio.placements,
      })
      const probeX = fanHolder.position.x - 0.25
      const probeZ = fanHolder.position.z + 0.4
      expect(isWalkable(studioSpace, probeX, probeZ)).toBe(false)
    }
    finally {
      studio.dispose()
    }
  })

  it.each(['video-home-01', 'video-home-02', 'video-home-03', 'video-home-04'] as const)('passes automated collision audit on bundled floorplan %s', (id) => {
    const memScene = buildMockSceneForTemplate(id)
    try {
      const memColliders = extractSceneColliders({
        home: memScene.home,
        furnitureRoot: memScene.furnitureRoot,
        furnitureObjects: memScene.furnitureObjects,
        devices: memScene.devices,
        doors: memScene.doors,
      })
      const memSpace = buildWalkSpace(memScene.home, null, { sceneColliders: memColliders, placements: memScene.placements })
      const report = auditSceneColliders(memSpace, undefined, (s, x, z) => isWalkable(s, x, z))
      const errors = report.issues.filter(issue => issue.severity === 'error')
      expect(errors, `${id}: ${JSON.stringify(errors, null, 2)}`).toEqual([])
    }
    finally {
      memScene.dispose()
    }
  })

  it('passes Round 5 regressions (closed door recovery, wall-aware placement recovery, elevated descent, connected spawn, ordinary duvet, overhead reach, cylinder audit)', () => {
    const myScene = buildMockSceneForTemplate('my-home')
    try {
      const w = myScene.home.template.width
      const h = myScene.home.template.height
      const colliders = extractSceneColliders({
        home: myScene.home,
        furnitureRoot: myScene.furnitureRoot,
        furnitureObjects: myScene.furnitureObjects,
        devices: myScene.devices,
        doors: myScene.doors,
      })
      const mySpace = buildWalkSpace(myScene.home, null, { sceneColliders: colliders, placements: myScene.placements })

      // 1. Closed door blocks recovery push-through (R5 P1)
      const kitchenDoorZ = planZ(334, h)
      mySpace.dynamicColliders = [buildRobotDynamicCollider(planX(198, w), planZ(395, h), true)!]
      const doorRes = stepCharacter3D(
        mySpace,
        { x: planX(198, w), y: 0, z: planZ(355, h), vy: 0, grounded: true },
        { dx: 0, dz: 0, dt: 1 / 60 },
      )
      expect(doorRes.state.z).toBeGreaterThan(kitchenDoorZ)

      // Initially overlapping a closed door still recovers back to the original side.
      mySpace.dynamicColliders = []
      const doorSide = recoverValidPosition(mySpace, planX(196, w), kitchenDoorZ + 0.01, 0, true)
      expect(doorSide).not.toBeNull()
      expect(doorSide!.z).toBeGreaterThan(kitchenDoorZ)

      // 3. Elevated exit descent validation avoids parked vacuum on coffee table jump-off (R5 P2)
      const tableStart = { x: planX(405, w), z: planZ(363, h) }
      const tableY = findSupportHeight(mySpace, tableStart.x, tableStart.z, 0, 1.0)
      expect(tableY).toBeGreaterThan(0.2)
      const tableGoal = { x: planX(740, w), z: planZ(400, h) }
      const tablePath = findWalkPath(mySpace, tableStart, tableGoal, tableY)
      expect(tablePath).not.toBeNull()
      let sim = { x: tableStart.x, y: tableY, z: tableStart.z, vy: 0, grounded: true }
      let wpIdx = 0
      const dt = 1 / 60
      for (let frame = 0; frame < 600 && wpIdx < tablePath!.length; frame++) {
        const wp = tablePath![wpIdx]!
        const dx = wp.x - sim.x
        const dz = wp.z - sim.z
        const dist = Math.hypot(dx, dz)
        const reach = wpIdx === tablePath!.length - 1 ? 0.08 : 0.09
        if (dist <= reach) {
          wpIdx++
          continue
        }
        const stepLen = Math.min(dist, WALK_SPEED * dt)
        sim = stepCharacter3D(mySpace, sim, { dx: (dx / dist) * stepLen, dz: (dz / dist) * stepLen, dt }).state
      }
      expect(Math.hypot(sim.x - tableGoal.x, sim.z - tableGoal.z)).toBeLessThan(0.25)

      // 4. Connected-component spawn avoids isolated pocket when fan is moved in focused master bedroom (R5 P2)
      const masterFan = myScene.devices.get('fan')!.holder
      masterFan.position.set(planX(740, w), masterFan.position.y, planZ(455, h))
      masterFan.updateMatrixWorld(true)
      const masterColliders = extractSceneColliders({
        home: myScene.home,
        restrictRoomId: 'home-bedroom-a',
        furnitureRoot: myScene.furnitureRoot,
        furnitureObjects: myScene.furnitureObjects,
        devices: myScene.devices,
        doors: myScene.doors,
      })
      const masterSpace = buildWalkSpace(myScene.home, 'home-bedroom-a', { sceneColliders: masterColliders, placements: myScene.placements })
      const isolatedSpot = { x: planX(747, w), z: planZ(537, h) }
      const spawn = findBestRoomSpawn(masterSpace, isolatedSpot, 'home-bedroom-a')
      expect(spawn).not.toBeNull()
      expect(Math.hypot(spawn!.x - isolatedSpot.x, spawn!.z - isolatedSpot.z)).toBeGreaterThan(0.12)
      expect(findWalkPath(masterSpace, spawn!, { x: planX(737, w), z: planZ(401, h) })).not.toBeNull()

      // 7. Cylindrical collider audit rejects bounding-box corner (R5 P3)
      const livingTable = colliders.find(c => c.id === 'home-living-table' && c.shape === 'cylinder')!
      expect(livingTable).toBeDefined()
      const cornerAudit = auditSceneColliders(mySpace, [{
        id: 'home-living-table',
        x: livingTable.x1,
        z: livingTable.z1,
        y0: 0.12,
        y1: 1.05,
      }])
      expect(cornerAudit.issues.some(i => i.code === 'missing-collider' && i.id === 'home-living-table')).toBe(true)
    }
    finally {
      myScene.dispose()
    }

    // 2. Wall-aware recovery prevents snapping across cloud-apartment partition (R5 P2)
    // 5. Ordinary duvet morphs update extracted bed height (R5 P2)
    const apt = buildMockSceneForTemplate('cloud-apartment')
    try {
      const fanHolder = apt.devices.get('fan')!.holder
      fanHolder.position.set(-2.25, fanHolder.position.y, 2)
      fanHolder.updateMatrixWorld(true)
      const aptColliders = extractSceneColliders({
        home: apt.home,
        furnitureRoot: apt.furnitureRoot,
        furnitureObjects: apt.furnitureObjects,
        devices: apt.devices,
        doors: apt.doors,
      })
      const aptSpace = buildWalkSpace(apt.home, null, { sceneColliders: aptColliders, placements: apt.placements })
      const recovered = recoverValidPosition(aptSpace, -2.04, 2, 0, true)
      expect(recovered).not.toBeNull()
      expect(recovered!.x).toBeLessThan(-1.8)
      expect(isWalkable(aptSpace, recovered!.x, recovered!.z)).toBe(true)

      const bedEntry = [...apt.duvets.entries()][0]
      expect(bedEntry).toBeDefined()
      const [bedId, tuck] = bedEntry!
      const duvetTop = () => Math.max(...extractSceneColliders({
        home: apt.home,
        furnitureRoot: apt.furnitureRoot,
        furnitureObjects: apt.furnitureObjects,
        devices: apt.devices,
        doors: apt.doors,
      }).filter(c => c.id === bedId && c.y1 < 1.0).map(c => c.y1))
      tuck(0)
      const restTop = duvetTop()
      tuck(0.95)
      const tuckedTop = duvetTop()
      tuck(0)
      const resetTop = duvetTop()
      expect(tuckedTop).toBeGreaterThan(restTop + 0.1)
      expect(resetTop).toBeCloseTo(restTop, 2)
    }
    finally {
      apt.dispose()
    }

    // 6. Overhead pendant within jump reach from furniture is retained for ceiling checks (R5 P2)
    const kit = new Kit()
    try {
      const aptHome = resolveHomeLayout('cloud-apartment')
      const phaseTargets = {
        sky: kit.track(new THREE.MeshBasicMaterial({ color: '#9fcbf3' })),
        cloud: kit.track(new THREE.MeshBasicMaterial({ color: '#ffffff' })),
        beams: [kit.track(new THREE.MeshBasicMaterial({ color: '#fff6dc', transparent: true, opacity: 0.3 }))],
      }
      const root = new THREE.Group()
      const map = new Map<string, THREE.Object3D>()
      const tableSpec: import('~/constants/scene3d').FurnitureSpec = { id: 'test-dining', kind: 'dining-table', roomId: 'living-room', x: -4.0, z: 2.0, w: 1.2, d: 0.9, h: 0.75 }
      const pendantSpec: import('~/constants/scene3d').FurnitureSpec = { id: 'test-pendant', kind: 'pendant', roomId: 'living-room', x: -4.0, y: 2.46, z: 2.0 }
      for (const spec of [tableSpec, pendantSpec]) {
        const built = buildFurniture(kit, spec, phaseTargets, 2.7, false)
        built.object.position.set(spec.x, spec.y ?? 0, spec.z ?? 0)
        built.object.userData.roomId = spec.roomId
        root.add(built.object)
        map.set(spec.id, built.object)
      }
      const customHome = { ...aptHome, furniture: [tableSpec, pendantSpec] }
      const overheadColliders = extractSceneColliders({
        home: customHome,
        furnitureRoot: root,
        furnitureObjects: map,
      })
      const pendantCol = overheadColliders.find(c => c.id === 'test-pendant')
      expect(pendantCol).toBeDefined()
      expect(pendantCol!.y0).toBeGreaterThan(2.25)
      const overheadSpace = buildWalkSpace(customHome, 'living-room', { sceneColliders: overheadColliders })
      const startY = findSupportHeight(overheadSpace, -4.0, 2.0, 0, 1.0)
      let jumpState = { x: -4.0, y: startY, z: 2.0, vy: 0, grounded: true }
      let maxHead = jumpState.y + RESIDENT_HEIGHT
      let hit = false
      for (let i = 0; i < 60; i++) {
        const res = stepCharacter3D(overheadSpace, jumpState, { dx: 0, dz: 0, dt: 1 / 60, jump: i === 0 })
        jumpState = res.state
        if (res.hitCeiling)
          hit = true
        maxHead = Math.max(maxHead, jumpState.y + RESIDENT_HEIGHT)
      }
      expect(hit).toBe(true)
      expect(maxHead).toBeLessThanOrEqual(pendantCol!.y0 + 1e-4)
    }
    finally {
      kit.dispose()
    }
  })

  it('passes Round 6 regressions (furniture anti-tunneling, consistent ceiling radius, descent wait, bedroom-b spawn)', () => {
    const aptHome = resolveHomeLayout('cloud-apartment')

    // 1. Collision recovery must not tunnel through furniture (R6 P1)
    const radiator: ColliderBox3D = { id: 'rad', kind: 'furniture', x0: 0, x1: 0.12, y0: 0, y1: 0.65, z0: 1.0, z1: 3.0, standable: false }
    const vac = buildRobotDynamicCollider(-0.32, 2.0, true)!
    vac.z0 = 1.73
    vac.z1 = 2.27
    const radSpace = buildWalkSpace(aptHome, null, { sceneColliders: [radiator] })
    radSpace.dynamicColliders = [vac]
    let radState = { x: -0.45, y: 0, z: 2.0, vy: 0, grounded: true }
    const dt = 1 / 60
    for (let i = 0; i < 60; i++) {
      radState = stepCharacter3D(radSpace, radState, { dx: WALK_SPEED * dt, dz: 0, dt, jump: i === 0 }).state
      expect(radState.x).toBeLessThan(0)
    }

    // 3. Elevated descent waits before following floor route under shelf (R6 P2)
    const table: ColliderBox3D = { id: 'tbl', kind: 'furniture', x0: -0.6, x1: 0.6, y0: 0, y1: 0.42, z0: 1.2, z1: 2.8, standable: true }
    const shelf: ColliderBox3D = { id: 'shf', kind: 'furniture', x0: 1.0, x1: 2.6, y0: 1.25, y1: 1.5, z0: 1.2, z1: 2.8, standable: false }
    const descSpace = buildWalkSpace(aptHome, null, { sceneColliders: [table, shelf] })
    const descPath = findWalkPath(descSpace, { x: 0.2, z: 2.0 }, { x: 2.0, z: 2.0 }, 0.42)
    expect(descPath).not.toBeNull()
    let descState = { x: 0.2, y: 0.42, z: 2.0, vy: 0, grounded: true }
    const route = [...descPath!]
    for (let i = 0; i < 360 && route.length > 0; i++) {
      const wp = route[0]!
      const dx = wp.x - descState.x
      const dz = wp.z - descState.z
      const dist = Math.hypot(dx, dz)
      if (dist < 0.08) {
        if (route.length > 1 && !descState.grounded && descState.y > 0.02) {
          descState = stepCharacter3D(descSpace, descState, { dx: 0, dz: 0, dt }).state
          continue
        }
        route.shift()
        continue
      }
      const stepLen = Math.min(dist, WALK_SPEED * dt)
      descState = stepCharacter3D(descSpace, descState, { dx: (dx / dist) * stepLen, dz: (dz / dist) * stepLen, dt }).state
    }
    expect(Math.hypot(descState.x - 2.0, descState.z - 2.0)).toBeLessThan(0.2)

    // 5. Ceiling collision uses full RESIDENT_RADIUS so stationary jumps never enter invalid overlap (R6 P3)
    const ceilSpace = buildWalkSpace(aptHome, null, { sceneColliders: [shelf] })
    let ceilState = { x: 0.84, y: 0, z: 2.0, vy: 0, grounded: true }
    let ceilHit = false
    for (let i = 0; i < 60; i++) {
      const res = stepCharacter3D(ceilSpace, ceilState, { dx: 0, dz: 0, dt, jump: i === 0 })
      ceilState = res.state
      if (res.hitCeiling)
        ceilHit = true
      expect(isWalkable(ceilSpace, ceilState.x, ceilState.z, RESIDENT_RADIUS - 0.004, ceilState.y, true, ceilState.grounded)).toBe(true)
      expect(Math.abs(ceilState.x - 0.84)).toBeLessThan(1e-6)
    }
    expect(ceilHit).toBe(true)
  })

  it('passes Round 6 my-home regressions (bedroom-b spawn preservation and coffee table sliding exit)', () => {
    const myScene = buildMockSceneForTemplate('my-home')
    try {
      const w = myScene.home.template.width
      const h = myScene.home.template.height
      const colliders = extractSceneColliders({
        home: myScene.home,
        furnitureRoot: myScene.furnitureRoot,
        furnitureObjects: myScene.furnitureObjects,
        devices: myScene.devices,
        doors: myScene.doors,
      })
      const mySpace = buildWalkSpace(myScene.home, null, { sceneColliders: colliders, placements: myScene.placements })

      // 2. Bedroom-B fallback spawn remains inside bedroom-b instead of overview's default living room (R6 P2)
      const bSpawn = findBestRoomSpawn(mySpace, { x: 3.63, z: -3.28 }, 'home-bedroom-b')
      expect(bSpawn).not.toBeNull()
      expect(bSpawn!.x).toBeGreaterThan(planX(647, w))

      // 4. Controller-sliding elevated exit finds a traversable route from coffee table (406, 440) to (440, 220) (R6 P2)
      const start = { x: planX(406, w), z: planZ(440, h) }
      const goal = { x: planX(440, w), z: planZ(220, h) }
      const path = findWalkPath(mySpace, start, goal, 0.4905)
      expect(path).not.toBeNull()
      let sim = { x: start.x, y: 0.4905, z: start.z, vy: 0, grounded: true }
      const route = [...path!]
      const dt = 1 / 60
      for (let i = 0; i < 600 && route.length > 0; i++) {
        const wp = route[0]!
        const dx = wp.x - sim.x
        const dz = wp.z - sim.z
        const dist = Math.hypot(dx, dz)
        if (dist < 0.08) {
          if (route.length > 1 && !sim.grounded && sim.y > 0.02) {
            sim = stepCharacter3D(mySpace, sim, { dx: 0, dz: 0, dt }).state
            continue
          }
          route.shift()
          continue
        }
        const stepLen = Math.min(dist, WALK_SPEED * dt)
        sim = stepCharacter3D(mySpace, sim, { dx: (dx / dist) * stepLen, dz: (dz / dist) * stepLen, dt }).state
      }
      expect(Math.hypot(sim.x - goal.x, sim.z - goal.z)).toBeLessThan(0.25)
    }
    finally {
      myScene.dispose()
    }
  })

  it('passes Round 7 regressions (narrow-gap trapping, exit prefix validation, elevated refresh, dynamic room spawn)', () => {
    // 1. Narrow 31cm gap behind cloud-apartment console cannot trap resident at y=0 (R7 P1)
    const aptHome = resolveHomeLayout('cloud-apartment')
    const consoleCol: ColliderBox3D = { id: 'console', kind: 'furniture', x0: -5.0, x1: -3.2, y0: 0, y1: 0.55, z0: 0.31, z1: 0.79, standable: true }
    const gapSpace = buildWalkSpace(aptHome, 'living-room', { sceneColliders: [consoleCol] })
    const dt = 1 / 60
    let gapState = { x: -4.1, y: 0.55, z: 0.55, vy: 0, grounded: true }
    for (let i = 0; i < 90; i++) {
      gapState = stepCharacter3D(gapSpace, gapState, { dx: 0, dz: -WALK_SPEED * dt, dt }).state
      expect(isWalkable(gapSpace, gapState.x, gapState.z, RESIDENT_RADIUS - 0.004, gapState.y, true, gapState.grounded)).toBe(true)
    }

    // 2–4. my-home elevated exit prefix, elevated layout refresh, and dynamic vacuum spawn filtering (R7 P2)
    const myScene = buildMockSceneForTemplate('my-home')
    try {
      const w = myScene.home.template.width
      const h = myScene.home.template.height
      const colliders = extractSceneColliders({
        home: myScene.home,
        furnitureRoot: myScene.furnitureRoot,
        furnitureObjects: myScene.furnitureObjects,
        devices: myScene.devices,
        doors: myScene.doors,
      })
      const mySpace = buildWalkSpace(myScene.home, null, { sceneColliders: colliders, placements: myScene.placements })

      // 2. Elevated coffee table (405,363) -> (730,350) replays cleanly with stepWalk rules
      const start = { x: planX(405, w), z: planZ(363, h) }
      const startY = findSupportHeight(mySpace, start.x, start.z, 0, 1.0)
      const goal = { x: planX(730, w), z: planZ(350, h) }
      const path = findWalkPath(mySpace, start, goal, startY)
      expect(path).not.toBeNull()
      let sim = { x: start.x, y: startY, z: start.z, vy: 0, grounded: true }
      let route = [...path!]
      for (let i = 0; i < 600 && route.length > 0; i++) {
        const wp = route[0]!
        const dx = wp.x - sim.x
        const dz = wp.z - sim.z
        const dist = Math.hypot(dx, dz)
        if (dist < 0.08) {
          if (route.length > 1 && !sim.grounded && sim.y > 0.02) {
            sim = stepCharacter3D(mySpace, sim, { dx: 0, dz: 0, dt }).state
            continue
          }
          route.shift()
          continue
        }
        const stepLen = Math.min(dist, WALK_SPEED * dt)
        const res = stepCharacter3D(mySpace, sim, { dx: (dx / dist) * stepLen, dz: (dz / dist) * stepLen, dt })
        sim = res.state
        if (res.moved < 1e-5 && sim.grounded) {
          route = []
          break
        }
      }
      expect(Math.hypot(sim.x - goal.x, sim.z - goal.z)).toBeLessThan(0.25)

      // 3. Elevated position at (405, 382) stays intact under height-aware recovery
      const keep = { x: planX(405, w), z: planZ(382, h) }
      const keepY = findSupportHeight(mySpace, keep.x, keep.z, 0, 1.0)
      const rec = recoverValidPosition(mySpace, keep.x, keep.z, keepY, true)
      expect(rec).not.toBeNull()
      expect(Math.hypot(rec!.x - keep.x, rec!.z - keep.z)).toBeLessThan(1e-5)

      // 4. findBestRoomSpawn avoids active dynamic vacuum collider
      const cleaningSpace = buildWalkSpace(myScene.home, null, {
        sceneColliders: colliders.filter(c => c.id !== 'device:robot-vacuum'),
      })
      const vacPos = { x: planX(440, w), z: planZ(220, h) }
      cleaningSpace.dynamicColliders = [buildRobotDynamicCollider(vacPos.x, vacPos.z, true)!]
      const spawn = findBestRoomSpawn(cleaningSpace, vacPos, 'home-living')
      expect(spawn).not.toBeNull()
      expect(isWalkable(cleaningSpace, spawn!.x, spawn!.z, RESIDENT_RADIUS, 0, true, true)).toBe(true)
    }
    finally {
      myScene.dispose()
    }
  })

  it('passes Round 8 regressions (no midair freeze, isolated cylinder exit, bounded elevated latency, incremental bed refresh)', () => {
    // 2. Isolated standable cylinder exit in studio succeeds and replays cleanly (R8 P2)
    const studioHome = resolveHomeLayout('studio')
    const cyl: ColliderBox3D = { id: 'cyl', kind: 'prop', x0: -0.4, x1: 0.4, y0: 0, y1: 0.42, z0: 1.6, z1: 2.4, shape: 'cylinder', standable: true }
    const cylSpace = buildWalkSpace(studioHome, null, { sceneColliders: [cyl] })
    const cylPath = findWalkPath(cylSpace, { x: 0, z: 2.0 }, { x: 1.6, z: 2.0 }, 0.42)
    expect(cylPath).not.toBeNull()
    let cylState = { x: 0, y: 0.42, z: 2.0, vy: 0, grounded: true }
    const cylRoute = [...cylPath!]
    const dt = 1 / 60
    for (let i = 0; i < 360 && cylRoute.length > 0; i++) {
      const wp = cylRoute[0]!
      const dx = wp.x - cylState.x
      const dz = wp.z - cylState.z
      const dist = Math.hypot(dx, dz)
      if (dist < 0.08) {
        if (cylRoute.length > 1 && !cylState.grounded && cylState.y > 0.02) {
          cylState = stepCharacter3D(cylSpace, cylState, { dx: 0, dz: 0, dt }).state
          continue
        }
        cylRoute.shift()
        continue
      }
      const stepLen = Math.min(dist, WALK_SPEED * dt)
      cylState = stepCharacter3D(cylSpace, cylState, { dx: (dx / dist) * stepLen, dz: (dz / dist) * stepLen, dt }).state
    }
    expect(Math.hypot(cylState.x - 1.6, cylState.z - 2.0)).toBeLessThan(0.2)

    // 1, 3, 4. my-home bedroom B sprint-jump, bounded elevated path latency, and incremental smart-bed extraction
    const myScene = buildMockSceneForTemplate('my-home')
    try {
      const w = myScene.home.template.width
      const h = myScene.home.template.height
      const colliders = extractSceneColliders({
        home: myScene.home,
        furnitureRoot: myScene.furnitureRoot,
        furnitureObjects: myScene.furnitureObjects,
        devices: myScene.devices,
        doors: myScene.doors,
      })
      const mySpace = buildWalkSpace(myScene.home, null, { sceneColliders: colliders, placements: myScene.placements })

      // 1. Sprint-jump east from bedroom B bed (950, 160), release after 0.45s -> never freezes midair (R8 P1)
      const bedStart = { x: planX(950, w), z: planZ(160, h) }
      const bedY = findSupportHeight(mySpace, bedStart.x, bedStart.z, 0, 1.0)
      let airState = { x: bedStart.x, y: bedY, z: bedStart.z, vy: 0, grounded: true }
      for (let i = 0; i < 27; i++) {
        airState = stepCharacter3D(mySpace, airState, { dx: JOG_SPEED * dt, dz: 0, dt, jump: i === 0 }).state
      }
      for (let i = 0; i < 120; i++) {
        airState = stepCharacter3D(mySpace, airState, { dx: 0, dz: 0, dt }).state
      }
      expect(airState.grounded).toBe(true)
      expect(isWalkable(mySpace, airState.x, airState.z, RESIDENT_RADIUS - 0.004, airState.y, true, true)).toBe(true)

      // 3. Elevated pathfinding from bedroom B bed (950, 160) -> (440, 220) succeeds cleanly (R8 P2)
      const fastPath = findWalkPath(mySpace, bedStart, { x: planX(440, w), z: planZ(220, h) }, bedY)
      expect(fastPath).not.toBeNull()

      // 4. Incremental single-bed extraction matches full extraction across 20 tilt steps (R8 P2)
      const bedSpec = myScene.home.furniture.find(f => f.id === 'home-bedroom-a-bed')!
      const bedObj = myScene.furnitureObjects.get(bedSpec.id)!
      for (let i = 1; i <= 20; i++) {
        const f = i / 20
        myScene.mockView.setSmartBedFraction?.(f)
        myScene.mockView.masterDuvetSim?.step({ dt, smartBedFraction: f, tuckAmount: 0, residentBody: null, reducedMotion: false })
        extractSingleFurnitureColliders(bedSpec, bedObj)
      }
      const singleFinal = extractSingleFurnitureColliders(bedSpec, bedObj)
      const fullAll = extractSceneColliders({
        home: myScene.home,
        furnitureRoot: myScene.furnitureRoot,
        furnitureObjects: myScene.furnitureObjects,
        devices: myScene.devices,
        doors: myScene.doors,
      })
      const fullFinal = fullAll.filter(c => c.id === bedSpec.id)
      expect(singleFinal).toEqual(fullFinal)
      expect(singleFinal.length).toBeLessThan(fullAll.length / 10)
    }
    finally {
      myScene.dispose()
    }
  })

  it('passes Round 9 regressions (vacuum dead-end yield, small downward step, no disk-center teleport)', () => {
    const myScene = buildMockSceneForTemplate('my-home')
    try {
      const w = myScene.home.template.width
      const h = myScene.home.template.height
      const colliders = extractSceneColliders({
        home: myScene.home,
        furnitureRoot: myScene.furnitureRoot,
        furnitureObjects: myScene.furnitureObjects,
        devices: myScene.devices,
        doors: myScene.doors,
      })
      const baseSpace = buildWalkSpace(myScene.home, null, {
        sceneColliders: colliders.filter(c => c.id !== 'device:robot-vacuum'),
      })

      // 1. Advancing a cleaning vacuum directly into a pinned resident at (350, 360) is rejected by canPlaceDynamicCollider (R9 P2)
      const pinned = { x: planX(350, w), y: 0, z: planZ(360, h), vy: 0, grounded: true }
      const blockingVac = buildRobotDynamicCollider(pinned.x, pinned.z, true)!
      expect(canPlaceDynamicCollider(baseSpace, blockingVac, pinned)).toBe(false)

      // Open-floor nudge remains allowed.
      const openPos = { x: planX(440, w), y: 0, z: planZ(220, h), vy: 0, grounded: true }
      const openVac = buildRobotDynamicCollider(openPos.x + 0.35, openPos.z, true)!
      expect(canPlaceDynamicCollider(baseSpace, openVac, openPos)).toBe(true)

      // 2. Small downward step <= STEP_HEIGHT stays grounded without snapping back backward (R9 P2)
      const mySpace = buildWalkSpace(myScene.home, null, { sceneColliders: colliders, placements: myScene.placements })
      const start = { x: planX(950, w), z: planZ(160, h) }
      const startY = findSupportHeight(mySpace, start.x, start.z, 0, 1.0)
      let state = { x: start.x, y: startY, z: start.z, vy: 0, grounded: true }
      const dt = 1 / 60
      let prevX = state.x
      let prevY = state.y
      let prevZ = state.z
      let stepDownCount = 0
      let backwardSnaps = 0
      for (let i = 0; i < 45; i++) {
        state = stepCharacter3D(mySpace, state, { dx: 0.7 * WALK_SPEED * dt, dz: 0.7 * WALK_SPEED * dt, dt }).state
        if (state.y < prevY - 0.01 && prevY - state.y <= STEP_HEIGHT) {
          stepDownCount++
          expect(state.grounded).toBe(true)
        }
        if ((state.x - prevX) * 0.7 + (state.z - prevZ) * 0.7 < -0.02)
          backwardSnaps++
        prevX = state.x
        prevY = state.y
        prevZ = state.z
      }
      expect(stepDownCount).toBeGreaterThan(0)
      expect(backwardSnaps).toBe(0)

      // 3. Recovery near a solid vacuum cylinder does not teleport > 0.5m across its center in one frame (R9 P2)
      const trapSpace = { ...baseSpace, dynamicColliders: [buildRobotDynamicCollider(pinned.x - 0.12, pinned.z, true)!] }
      const res = stepCharacter3D(trapSpace, pinned, { dx: 0, dz: 0, dt })
      expect(Math.hypot(res.state.x - pinned.x, res.state.z - pinned.z)).toBeLessThan(0.5)
    }
    finally {
      myScene.dispose()
    }
  })

  it('passes Round 10 regressions (pocket trap guard, focused kitchen door recovery, bed unfold lift, sofa exit retries)', () => {
    const myScene = buildMockSceneForTemplate('my-home')
    try {
      const w = myScene.home.template.width
      const h = myScene.home.template.height
      const colliders = extractSceneColliders({
        home: myScene.home,
        furnitureRoot: myScene.furnitureRoot,
        furnitureObjects: myScene.furnitureObjects,
        devices: myScene.devices,
        doors: myScene.doors,
      })
      const mySpace = buildWalkSpace(myScene.home, null, { sceneColliders: colliders, placements: myScene.placements })
      const dt = 1 / 60

      // 1. Master bed south walk cannot trap resident in inescapable floor pocket near (830, 534) (R10 P1)
      const bedPt = { x: planX(830, w), z: planZ(480, h) }
      const bedY = findSupportHeight(mySpace, bedPt.x, bedPt.z, 0, 1.0)
      let pState = { x: bedPt.x, y: bedY, z: bedPt.z, vy: 0, grounded: true }
      for (let i = 0; i < 60; i++) {
        pState = stepCharacter3D(mySpace, pState, { dx: 0, dz: WALK_SPEED * dt, dt }).state
      }
      if (pState.y <= 0.02) {
        expect(findWalkPath(mySpace, { x: pState.x, z: pState.z }, { x: planX(737, w), z: planZ(401, h) })).not.toBeNull()
      }
      else {
        expect(isWalkable(mySpace, pState.x, pState.z, RESIDENT_RADIUS - 0.004, pState.y, true, pState.grounded)).toBe(true)
      }

      // 2. Focused home-kitchen view recovers resident trapped inside closed kitchen door at (196, 328) (R10 P1)
      const kitchenColliders = extractSceneColliders({
        home: myScene.home,
        restrictRoomId: 'home-kitchen',
        furnitureRoot: myScene.furnitureRoot,
        furnitureObjects: myScene.furnitureObjects,
        devices: myScene.devices,
        doors: myScene.doors,
      })
      const kitchenSpace = buildWalkSpace(myScene.home, 'home-kitchen', { sceneColliders: kitchenColliders, placements: myScene.placements })
      const kRec = recoverValidPosition(kitchenSpace, planX(196, w), planZ(328, h), 0, true)
      expect(kRec).not.toBeNull()
      expect(kRec!.z).toBeGreaterThan(planZ(334, h))
      expect(isWalkable(kitchenSpace, kRec!.x, kRec!.z)).toBe(true)

      // 3. Unfolding master bed quilt raises support height at (860, 440) cleanly within lift check (R10 P1)
      const bedSpec = myScene.home.furniture.find(f => f.id === 'home-bedroom-a-bed')!
      const bedObj = myScene.furnitureObjects.get(bedSpec.id)!
      myScene.mockView.masterDuvetSim?.setFoldTarget(1, true)
      myScene.mockView.masterDuvetSim?.step({ dt, smartBedFraction: 0, tuckAmount: 0, residentBody: null, reducedMotion: true })
      const foldedSpace = buildWalkSpace(myScene.home, null, {
        sceneColliders: colliders.filter(c => c.id !== bedSpec.id).concat(extractSingleFurnitureColliders(bedSpec, bedObj)),
      })
      const quiltPt = { x: planX(860, w), z: planZ(440, h) }
      const foldedY = findSupportHeight(foldedSpace, quiltPt.x, quiltPt.z, 0, 1.0)
      myScene.mockView.masterDuvetSim?.setFoldTarget(0, true)
      myScene.mockView.masterDuvetSim?.step({ dt, smartBedFraction: 0, tuckAmount: 0, residentBody: null, reducedMotion: true })
      const unfoldedSpace = buildWalkSpace(myScene.home, null, {
        sceneColliders: colliders.filter(c => c.id !== bedSpec.id).concat(extractSingleFurnitureColliders(bedSpec, bedObj)),
      })
      const liftedY = findSupportHeight(unfoldedSpace, quiltPt.x, quiltPt.z, foldedY, 0.6)
      // Default neat rectangular duvet rises ~0.087m above the folded bundle height.
      expect(liftedY).toBeGreaterThan(foldedY + 0.05)
      expect(isWalkable(unfoldedSpace, quiltPt.x, quiltPt.z, RESIDENT_RADIUS - 0.004, liftedY, true, true)).toBe(true)

      // 4. Sofa elevated pathfinding from (340, 480) to (440, 220) does not exhaust retries on one ray (R10 P2)
      const sofaStart = { x: planX(340, w), z: planZ(480, h) }
      const sofaY = findSupportHeight(mySpace, sofaStart.x, sofaStart.z, 0, 1.0)
      const sofaPath = findWalkPath(mySpace, sofaStart, { x: planX(440, w), z: planZ(220, h) }, sofaY)
      expect(sofaPath).not.toBeNull()
    }
    finally {
      myScene.dispose()
    }
  })

  it('passes Round 11 regressions (overview door guard, large disconnected area, narrow step-overhang detour, balcony vacuum start)', () => {
    const dt = 1 / 60
    const studioHome = resolveHomeLayout('studio')

    // 2. Large disconnected floor half in studio is NOT treated as an inescapable trap (R11 P2)
    const divider: ColliderBox3D = { id: 'div', kind: 'furniture', x0: 1.0, x1: 1.6, y0: 0, y1: 0.42, z0: 0, z1: 6.0, standable: true }
    const splitSpace = buildWalkSpace(studioHome, null, { sceneColliders: [divider] })
    let jumpState = { x: 5.0, y: 0, z: 2.0, vy: 0, grounded: true }
    for (let i = 0; i < 60; i++) {
      jumpState = stepCharacter3D(splitSpace, jumpState, { dx: 0, dz: 0, dt, jump: i === 0 }).state
    }
    expect(jumpState.x).toBeGreaterThan(1.6)
    expect(jumpState.grounded).toBe(true)

    // 3. Narrow 3.1cm step+overhang headroom trap forces A* detour (R11 P2)
    const narrowStep: ColliderBox3D = { id: 'ns', kind: 'prop', x0: -0.5, x1: 0.5, y0: 0, y1: 0.1, z0: 1.5, z1: 2.5, standable: true }
    const narrowOver: ColliderBox3D = { id: 'no', kind: 'prop', x0: 0.77, x1: 1.8, y0: 1.1, y1: 1.3, z0: 1.5, z1: 2.5, standable: false }
    const nsSpace = buildWalkSpace(studioHome, null, { sceneColliders: [narrowStep, narrowOver] })
    const nsPath = findWalkPath(nsSpace, { x: -0.98, z: 2.0 }, { x: 2.02, z: 2.0 })
    expect(nsPath).not.toBeNull()
    expect(nsPath!.some(wp => Math.abs(wp.z - 2.0) > 0.25)).toBe(true)
    let nsSim = { x: -0.98, y: 0, z: 2.0, vy: 0, grounded: true }
    const nsRoute = [...nsPath!]
    for (let i = 0; i < 400 && nsRoute.length > 0; i++) {
      const wp = nsRoute[0]!
      const dx = wp.x - nsSim.x
      const dz = wp.z - nsSim.z
      const dist = Math.hypot(dx, dz)
      if (dist < 0.08) {
        nsRoute.shift()
        continue
      }
      const stepLen = Math.min(dist, WALK_SPEED * dt)
      nsSim = stepCharacter3D(nsSpace, nsSim, { dx: (dx / dist) * stepLen, dz: (dz / dist) * stepLen, dt }).state
    }
    expect(Math.hypot(nsSim.x - 2.02, nsSim.z - 2.0)).toBeLessThan(0.2)

    // 1 & 4. my-home overview closed-door guard and balcony immediate vacuum start validation
    const myScene = buildMockSceneForTemplate('my-home')
    try {
      const w = myScene.home.template.width
      const h = myScene.home.template.height
      const colliders = extractSceneColliders({
        home: myScene.home,
        furnitureRoot: myScene.furnitureRoot,
        furnitureObjects: myScene.furnitureObjects,
        devices: myScene.devices,
        doors: myScene.doors,
      })
      const mySpace = buildWalkSpace(myScene.home, null, { sceneColliders: colliders, placements: myScene.placements })
      const kitchenDoorZ = planZ(334, h)
      const vacSpace = { ...mySpace, dynamicColliders: [buildRobotDynamicCollider(planX(198, w), planZ(395, h), true)!] }
      const rec = recoverValidPosition(vacSpace, planX(196, w), planZ(340, h), 0, true)
      if (rec)
        expect(rec.z).toBeGreaterThan(kitchenDoorZ)

      // Balcony immediate vacuum start at (283, 600) is rejected while resident stands at (257, 590)
      const balSpace = buildWalkSpace(myScene.home, null, {
        sceneColliders: colliders.filter(c => c.id !== 'device:robot-vacuum'),
      })
      const balRes = { x: planX(257, w), y: 0, z: planZ(590, h), vy: 0, grounded: true }
      const balVac = buildRobotDynamicCollider(planX(283, w), planZ(600, h), true)!
      expect(canPlaceDynamicCollider(balSpace, balVac, balRes)).toBe(false)
    }
    finally {
      myScene.dispose()
    }
  })

  it('round 12 regressions: partition landing, narrow-aisle jump, step-up exit, adjoining steps, elliptical cylinder raster, and headless standability', () => {
    const dt = 1 / 60

    // 1. Failed landing recovery in cloud-apartment must not cross the solid partition wall at x = -1.8
    const cloudHome = resolveHomeLayout('cloud-apartment')
    const cloudColliders = buildHeadlessColliders(cloudHome)
    const cloudSpace = buildWalkSpace(cloudHome, null, { sceneColliders: cloudColliders })
    // Add a low blocker on the floor right at (-1.42, 0.0) and advance until landing/recovery completes
    const floorBlocker: ColliderBox3D = { id: 'r12-floor-block', kind: 'prop', x0: -1.78, x1: -0.9, y0: 0, y1: 0.45, z0: -0.45, z1: 0.45, standable: false }
    const partitionSpace = buildWalkSpace(cloudHome, null, {
      sceneColliders: [...cloudColliders, floorBlocker],
    })
    let landed = stepCharacter3D(partitionSpace, { x: -1.42, y: 0.8, z: 0.0, vy: -2.0, grounded: false }, { dx: 0, dz: 0, dt })
    for (let i = 0; i < 90 && !landed.state.grounded; i++)
      landed = stepCharacter3D(partitionSpace, landed.state, { dx: 0, dz: 0, dt })
    expect(landed.state.grounded).toBe(true)
    expect(landed.state.x).toBeGreaterThan(-1.8)
    expect(isWalkable(partitionSpace, landed.state.x, landed.state.z, RESIDENT_RADIUS - 0.004, landed.state.y, true, true)).toBe(true)
    expect(cloudSpace.wallBoxes.length).toBeGreaterThan(0)

    // 2. Narrow 6cm-grid-miss aisle in studio at (2.185, 0.29) must not jump to z=0.93 when stepping off
    const studioHome = resolveHomeLayout('studio')
    const studioSpace = buildWalkSpace(studioHome, null, { sceneColliders: buildHeadlessColliders(studioHome) })
    const studioDrop = stepCharacter3D(studioSpace, { x: 2.185, y: 0.5, z: 0.29, vy: -4, grounded: false }, { dx: 0, dz: 0, dt: 0.2 })
    expect(Math.abs(studioDrop.state.z - 0.29)).toBeLessThan(0.55)

    // 3. Elevated exit allows grounded step-up from 0.42m to 0.50m (<= STEP_HEIGHT) toward floor exit
    const platLow: ColliderBox3D = { id: 'r12-plat-low', kind: 'prop', x0: -0.4, x1: 0.4, y0: 0, y1: 0.42, z0: -0.4, z1: 0.4, standable: true }
    const platHigh: ColliderBox3D = { id: 'r12-plat-high', kind: 'prop', x0: 0.4, x1: 1.0, y0: 0, y1: 0.5, z0: -0.4, z1: 0.4, standable: true }
    const wallLeft: ColliderBox3D = { id: 'r12-wl', kind: 'prop', x0: -1.0, x1: -0.4, y0: 0, y1: 1.8, z0: -0.8, z1: 0.8, standable: false }
    const wallTop: ColliderBox3D = { id: 'r12-wt', kind: 'prop', x0: -0.4, x1: 0.4, y0: 0, y1: 1.8, z0: -1.0, z1: -0.4, standable: false }
    const wallBot: ColliderBox3D = { id: 'r12-wb', kind: 'prop', x0: -0.4, x1: 0.4, y0: 0, y1: 1.8, z0: 0.4, z1: 1.0, standable: false }
    const stepExitSpace = buildWalkSpace(studioHome, null, { sceneColliders: [platLow, platHigh, wallLeft, wallTop, wallBot] })
    const exitPath = findWalkPath(stepExitSpace, { x: 0, z: 0 }, { x: 1.6, z: 0 }, 0.42)
    expect(exitPath).not.toBeNull()
    expect(exitPath!.at(-1)!.x).toBeGreaterThan(1.3)

    // 4. Adjoining standable 0.08m + 0.11m platforms do not trigger a false step-headroom trap
    const stepA: ColliderBox3D = { id: 'r12-sa', kind: 'prop', x0: -0.5, x1: 0.5, y0: 0, y1: 0.08, z0: 1.5, z1: 2.5, standable: true }
    const stepB: ColliderBox3D = { id: 'r12-sb', kind: 'prop', x0: 0.5, x1: 1.3, y0: 0, y1: 0.11, z0: 1.5, z1: 2.5, standable: true }
    const stepPairSpace = buildWalkSpace(studioHome, null, { sceneColliders: [stepA, stepB] })
    const pairPath = findWalkPath(stepPairSpace, { x: -1.0, z: 2.0 }, { x: 1.8, z: 2.0 })
    expect(pairPath).not.toBeNull()
    expect(pairPath!.every(wp => Math.abs(wp.z - 2.0) < 0.2)).toBe(true)

    // 5. Elliptical cylinder collider (0.86m wide on X, 0.2m deep on Z) rasterizes with max radius cr = 0.43 on both axes
    const ellipseCyl: ColliderBox3D = {
      id: 'r12-cyl',
      kind: 'prop',
      shape: 'cylinder',
      x0: -0.43,
      x1: 0.43,
      y0: 0,
      y1: 0.9,
      z0: 1.9,
      z1: 2.1,
      standable: false,
    }
    const cylSpace = buildWalkSpace(studioHome, null, { sceneColliders: [ellipseCyl] })
    expect(isWalkable(cylSpace, 0, 2.0 + 0.43 + RESIDENT_RADIUS - 0.05, RESIDENT_RADIUS, 0, false)).toBe(false)
    const cylSpawn = findBestRoomSpawn(cylSpace, { x: 0, z: 2.0 + 0.43 + RESIDENT_RADIUS - 0.05 }, null)
    expect(cylSpawn).not.toBeNull()
    expect(Math.hypot(cylSpawn!.x, cylSpawn!.z - 2.0)).toBeGreaterThanOrEqual(0.43 + RESIDENT_RADIUS - 0.06)

    // 6. buildHeadlessColliders runs finalizeStandability so tall fridge/wardrobe are not standable
    const tallFurniture = cloudColliders.filter(c => c.kind === 'furniture' && c.y1 > 1.2)
    expect(tallFurniture.length).toBeGreaterThan(0)
    expect(tallFurniture.every(c => !c.standable)).toBe(true)
    const myHeadless = buildHeadlessColliders(resolveHomeLayout('my-home'))
    const myFridgeOrWardrobe = myHeadless.filter(c => c.kind === 'furniture' && c.y1 > 1.2)
    expect(myFridgeOrWardrobe.length).toBeGreaterThan(0)
    expect(myFridgeOrWardrobe.every(c => !c.standable)).toBe(true)
  })

  it('round 13 regressions: pocket obstacle guard, vacuum sync reconciliation, reachable fall height, exit-seed connectivity, and diagonal wall trap', () => {
    const dt = 1 / 60
    const studioHome = resolveHomeLayout('studio')

    // 1. Jumping off a 0.42m table into a disconnected pocket between two 2.15m wardrobes must not teleport across them
    const table: ColliderBox3D = { id: 'r13-table', kind: 'prop', x0: -0.5, x1: 0.15, y0: 0, y1: 0.42, z0: 1.4, z1: 2.6, standable: true }
    const wardA: ColliderBox3D = { id: 'r13-wa', kind: 'prop', x0: 0.55, x1: 1.13, y0: 0, y1: 2.15, z0: 1.2, z1: 2.8, standable: false }
    const wardB: ColliderBox3D = { id: 'r13-wb', kind: 'prop', x0: 0.15, x1: 0.55, y0: 0, y1: 2.15, z0: 1.2, z1: 1.65, standable: false }
    const wardC: ColliderBox3D = { id: 'r13-wc', kind: 'prop', x0: 0.15, x1: 0.55, y0: 0, y1: 2.15, z0: 2.35, z1: 2.8, standable: false }
    const pocketSpace = buildWalkSpace(studioHome, null, { sceneColliders: [table, wardA, wardB, wardC] })
    let pState = { x: 0.35, y: 0.42, z: 2.0, vy: -1.5, grounded: false }
    for (let i = 0; i < 60 && !pState.grounded; i++) {
      const next = stepCharacter3D(pocketSpace, pState, { dx: 0, dz: 0, dt })
      expect(next.state.x).toBeLessThan(0.55)
      pState = next.state
    }
    expect(pState.grounded).toBe(true)
    expect(pState.y).toBeCloseTo(0, 3)

    // 2. Kitchen door close with cleaning vacuum present must sync dynamic collider before recovery
    const myScene = buildMockSceneForTemplate('my-home')
    try {
      const w = myScene.home.template.width
      const h = myScene.home.template.height
      const colliders = extractSceneColliders({
        home: myScene.home,
        furnitureRoot: myScene.furnitureRoot,
        furnitureObjects: myScene.furnitureObjects,
        devices: myScene.devices,
        doors: myScene.doors,
      })
      const vacSpace = buildWalkSpace(myScene.home, null, { sceneColliders: colliders, placements: myScene.placements })
      const vacCollider = buildRobotDynamicCollider(planX(198, w), planZ(395, h), true)!
      vacSpace.dynamicColliders = [vacCollider]
      const rec = recoverValidPosition(vacSpace, planX(196, w), planZ(340, h), 0, true, true)
      if (rec) {
        expect(isWalkable(vacSpace, rec.x, rec.z, RESIDENT_RADIUS - 0.004, 0, true, true)).toBe(true)
        expect(canPlaceDynamicCollider(vacSpace, vacCollider, { x: rec.x, y: 0, z: rec.z, vy: 0, grounded: true })).toBe(true)
      }
    }
    finally {
      myScene.dispose()
    }

    // 3. Falling recovery beside a 0.8m cabinet with an approaching vacuum must not lift above reachable jump height
    const cabinet: ColliderBox3D = { id: 'r13-cab', kind: 'prop', x0: 0.3, x1: 1.0, y0: 0, y1: 0.8, z0: 1.4, z1: 2.6, standable: true }
    const backWall: ColliderBox3D = { id: 'r13-bw', kind: 'prop', x0: -0.9, x1: -0.3, y0: 0, y1: 2.0, z0: 1.4, z1: 2.6, standable: false }
    const fallSpace = buildWalkSpace(studioHome, null, { sceneColliders: [cabinet, backWall] })
    fallSpace.dynamicColliders = [buildRobotDynamicCollider(0.0, 2.0, true)!]
    const fallRes = stepCharacter3D(fallSpace, { x: 0.0, y: 0.114, z: 2.0, vy: -2.0, grounded: false }, { dx: 0, dz: 0, dt })
    expect(fallRes.state.y).toBeLessThan(0.65)

    // 4. Elevated exit beside a full-depth wall must not connect to an A* seed on the opposite side of the wall
    const lowTable: ColliderBox3D = { id: 'r13-lt', kind: 'prop', x0: -0.8, x1: -0.18, y0: 0, y1: 0.45, z0: 1.4, z1: 2.6, standable: true }
    const solidWall: ColliderBox3D = { id: 'r13-sw', kind: 'prop', x0: 0.2, x1: 0.32, y0: 0, y1: 2.4, z0: 0.0, z1: 4.0, standable: false }
    const splitWallSpace = buildWalkSpace(studioHome, null, { sceneColliders: [lowTable, solidWall] })
    const crossPath = findWalkPath(splitWallSpace, { x: -0.45, z: 2.0 }, { x: 1.0, z: 2.0 }, 0.45)
    if (crossPath) {
      for (let i = 1; i < crossPath.length; i++) {
        const a = crossPath[i - 1]!
        const b = crossPath[i]!
        // Must never jump directly across the solid wall at x=0.20..0.32
        expect(a.x < 0.2 && b.x > 0.32).toBe(false)
      }
    }
    // Same-side goal still gets a valid path even when a cross-wall cell may be closer to the exit point
    const sameSidePath = findWalkPath(splitWallSpace, { x: -0.45, z: 2.0 }, { x: -1.4, z: 2.0 }, 0.45)
    expect(sameSidePath).not.toBeNull()
    expect(sameSidePath!.every(wp => wp.x < 0.2)).toBe(true)

    // 5. Full-height diagonal wall AABB must not mark an unrelated clear 0.1m platform as blocked
    const diagSpace = buildWalkSpace(studioHome, null, {
      sceneColliders: [{ id: 'r13-plat', kind: 'prop', x0: 0.7, x1: 1.3, y0: 0, y1: 0.1, z0: 2.7, z1: 3.3, standable: true }],
    })
    const diagLen = Math.hypot(4, 4)
    diagSpace.wallBoxes.push({
      cx: 2,
      cz: 2,
      tx: 4 / diagLen,
      tz: 4 / diagLen,
      halfLen: diagLen / 2,
      halfThick: 0.06,
      y0: 0,
      y1: 2.6,
    })
    // Invalidate cached grid so Pass 3 runs with the diagonal wall
    diagSpace.grid = null
    const diagPath = findWalkPath(diagSpace, { x: -0.5, z: 3.0 }, { x: 1.0, z: 3.0 })
    expect(diagPath).not.toBeNull()
  })

  it('round 14 regressions: no midair false grounding, clear floor endpoint seeds, and no extra padding on floor blockers', () => {
    const studioHome = resolveHomeLayout('studio')

    // 1. Falling resident on real my-home meshes must not become permanently grounded midair
    const myScene = buildMockSceneForTemplate('my-home')
    try {
      const colliders = extractSceneColliders({
        home: myScene.home,
        furnitureRoot: myScene.furnitureRoot,
        furnitureObjects: myScene.furnitureObjects,
        devices: myScene.devices,
        doors: myScene.doors,
      })
      const mySpace = buildWalkSpace(myScene.home, null, { sceneColliders: colliders, placements: myScene.placements })
      const start = { x: -3.44, y: 1.166, z: -1.92, vy: -2.96, grounded: false }
      const first = stepCharacter3D(mySpace, start, { dx: 0, dz: 0, dt: 1 / 30 })
      const sup = findSupportHeight(mySpace, start.x, start.z, start.y, 0.02, true)
      if (first.state.y > sup + 0.005)
        expect(first.state.grounded).toBe(false)
      let cur = first.state
      for (let i = 0; i < 40 && !cur.grounded; i++)
        cur = stepCharacter3D(mySpace, cur, { dx: 0, dz: 0, dt: 1 / 30 }).state
      expect(cur.y).toBeLessThan(1.166)
    }
    finally {
      myScene.dispose()
    }

    // 2. Floor endpoint selection must not cross a solid divider into a narrow aisle
    const divider: ColliderBox3D = { id: 'r14-div', kind: 'prop', x0: 0.015, x1: 0.115, y0: 0, y1: 2.2, z0: 0.0, z1: 4.0, standable: false }
    const ward: ColliderBox3D = { id: 'r14-ward', kind: 'prop', x0: 0.485, x1: 1.1, y0: 0, y1: 2.2, z0: 0.0, z1: 4.0, standable: false }
    const aisleSpace = buildWalkSpace(studioHome, null, { sceneColliders: [divider, ward] })
    expect(findWalkPath(aisleSpace, { x: -1.0, z: 2.0 }, { x: 0.3, z: 2.0 })).toBeNull()

    // 3. Floor-level cabinets flanking a 40cm gap with a 10cm step must not close the gap with extra headroom padding
    const cabA: ColliderBox3D = { id: 'r14-ca', kind: 'prop', x0: 0.0, x1: 0.6, y0: 0, y1: 2.0, z0: 1.2, z1: 1.8, standable: false }
    const cabB: ColliderBox3D = { id: 'r14-cb', kind: 'prop', x0: 0.0, x1: 0.6, y0: 0, y1: 2.0, z0: 2.2, z1: 2.8, standable: false }
    const gapStep: ColliderBox3D = { id: 'r14-step', kind: 'prop', x0: 0.0, x1: 0.6, y0: 0, y1: 0.1, z0: 1.8, z1: 2.2, standable: true }
    const gapSpace = buildWalkSpace(studioHome, null, { sceneColliders: [cabA, cabB, gapStep] })
    const gapPath = findWalkPath(gapSpace, { x: -0.6, z: 1.4 }, { x: 1.2, z: 2.0 })
    expect(gapPath).not.toBeNull()
  })

  it('round 15 regressions: master bed jump pocket guard, focused door furniture guard, and raised-bottom cabinet aisle', () => {
    const dt = 1 / 60

    // 1. Jumping south from my-home master bed at (830, 480) must never trap resident behind the bed at (830, 534)
    const myScene = buildMockSceneForTemplate('my-home')
    try {
      const w = myScene.home.template.width
      const h = myScene.home.template.height
      const colliders = extractSceneColliders({
        home: myScene.home,
        furnitureRoot: myScene.furnitureRoot,
        furnitureObjects: myScene.furnitureObjects,
        devices: myScene.devices,
        doors: myScene.doors,
      })
      const mySpace = buildWalkSpace(myScene.home, null, { sceneColliders: colliders, placements: myScene.placements })
      const startX = planX(830, w)
      const startZ = planZ(480, h)
      const bedY = findSupportHeight(mySpace, startX, startZ, 0.8, 0.05)
      let st = { x: startX, y: bedY, z: startZ, vy: 0, grounded: true }
      for (let i = 0; i < 120; i++) {
        const res = stepCharacter3D(mySpace, st, {
          dx: 0,
          dz: i < 22 ? WALK_SPEED * dt : 0,
          dt,
          jump: i === 0,
        })
        st = res.state
        if (i > 22 && st.grounded)
          break
      }
      expect(st.grounded).toBe(true)
      // Resident must either still be safely supported on the bed or able to walk to the bedroom aisle
      const aislePath = findWalkPath(mySpace, { x: st.x, z: st.z }, { x: planX(760, w), z: planZ(400, h) }, st.y)
      expect(st.y > 0.1 || aislePath !== null).toBe(true)

      // 3. Focused-door recovery in home-kitchen with parked vacuum must not jump across the kitchen cart
      const kitchenColliders = extractSceneColliders({
        home: myScene.home,
        restrictRoomId: 'home-kitchen',
        furnitureRoot: myScene.furnitureRoot,
        furnitureObjects: myScene.furnitureObjects,
        devices: myScene.devices,
        doors: myScene.doors,
      })
      const kitchenSpace = buildWalkSpace(myScene.home, 'home-kitchen', {
        sceneColliders: kitchenColliders,
        placements: myScene.placements,
      })
      const fx = planX(196, w)
      const fz = planZ(340, h)
      const kRec = recoverValidPosition(kitchenSpace, fx, fz, 0, true, true)
      if (kRec)
        expect(Math.hypot(kRec.x - fx, kRec.z - fz)).toBeLessThan(0.6)
    }
    finally {
      myScene.dispose()
    }

    // 5. Cabinets starting 2cm above the floor flanking a 40cm aisle with a 10cm step remain traversable
    const studioHome = resolveHomeLayout('studio')
    const floatA: ColliderBox3D = { id: 'r15-fa', kind: 'prop', x0: -0.3, x1: 0.3, y0: 0.02, y1: 2.0, z0: 0.0, z1: 1.8, standable: false }
    const floatB: ColliderBox3D = { id: 'r15-fb', kind: 'prop', x0: -0.3, x1: 0.3, y0: 0.02, y1: 2.0, z0: 2.2, z1: 4.0, standable: false }
    const aisleStep: ColliderBox3D = { id: 'r15-as', kind: 'prop', x0: -0.3, x1: 0.3, y0: 0, y1: 0.1, z0: 1.8, z1: 2.2, standable: true }
    const floatSpace = buildWalkSpace(studioHome, null, { sceneColliders: [floatA, floatB, aisleStep] })
    const floatPath = findWalkPath(floatSpace, { x: -0.9, z: 2.0 }, { x: 0.9, z: 2.0 })
    expect(floatPath).not.toBeNull()
  })

  it('round 16 regressions: diagonal bed jump pocket guard, sprint-jump over parked vacuum, and step-headroom endpoint check', () => {
    const dt = 1 / 60

    // 1 & 2. Real my-home meshes: diagonal SE jump off master bed never traps at (885, 531),
    // and sprint-jumping east from (405, 347) clears the 0.11m parked vacuum.
    const myScene = buildMockSceneForTemplate('my-home')
    try {
      const w = myScene.home.template.width
      const h = myScene.home.template.height
      const colliders = extractSceneColliders({
        home: myScene.home,
        furnitureRoot: myScene.furnitureRoot,
        furnitureObjects: myScene.furnitureObjects,
        devices: myScene.devices,
        doors: myScene.doors,
      })
      const mySpace = buildWalkSpace(myScene.home, null, { sceneColliders: colliders, placements: myScene.placements })

      const startX = planX(830, w)
      const startZ = planZ(480, h)
      const bedY = findSupportHeight(mySpace, startX, startZ, 0.8, 0.05)
      let diag = { x: startX, y: bedY, z: startZ, vy: 0, grounded: true }
      const diagSpeed = WALK_SPEED / Math.SQRT2
      for (let i = 0; i < 120; i++) {
        diag = stepCharacter3D(mySpace, diag, {
          dx: i < 32 ? diagSpeed * dt : 0,
          dz: i < 32 ? diagSpeed * dt : 0,
          dt,
          jump: i === 0,
        }).state
        if (i > 32 && diag.grounded)
          break
      }
      expect(diag.grounded).toBe(true)
      const diagAisle = findWalkPath(mySpace, { x: diag.x, z: diag.z }, { x: planX(760, w), z: planZ(400, h) }, diag.y)
      expect(diag.y > 0.1 || diagAisle !== null).toBe(true)

      const vx = planX(405, w)
      const vz = planZ(347, h)
      let jumper = { x: vx, y: 0, z: vz, vy: 0, grounded: true }
      for (let i = 0; i < 60; i++) {
        jumper = stepCharacter3D(mySpace, jumper, {
          dx: JOG_SPEED * dt,
          dz: 0,
          dt,
          jump: i === 0,
        }).state
        if (i > 5 && jumper.grounded)
          break
      }
      expect(jumper.x - vx).toBeGreaterThan(0.75)
    }
    finally {
      myScene.dispose()
    }

    // 3. Endpoint cell selection rejects crossing a step-headroom overhang trap
    const studioHome = resolveHomeLayout('studio')
    const step: ColliderBox3D = { id: 'r16-step', kind: 'prop', x0: -0.5, x1: 0.5, y0: 0, y1: 0.1, z0: 0.0, z1: 4.0, standable: true }
    const overhang: ColliderBox3D = { id: 'r16-over', kind: 'prop', x0: 0.69, x1: 1.5, y0: 1.1, y1: 1.3, z0: 0.0, z1: 4.0, standable: false }
    const cab: ColliderBox3D = { id: 'r16-cab', kind: 'prop', x0: 0.84, x1: 1.5, y0: 0, y1: 2.0, z0: 0.0, z1: 4.0, standable: false }
    const headSpace = buildWalkSpace(studioHome, null, { sceneColliders: [step, overhang, cab] })
    expect(findWalkPath(headSpace, { x: -1.0, z: 2.0 }, { x: 0.64, z: 2.0 })).toBeNull()
  })

  it('round 17 regressions: narrow-pocket BFS, off-grid aisle click navigation, and exact circular step-headroom overlap', () => {
    const dt = 1 / 60
    const studioHome = resolveHomeLayout('studio')

    // 1. 0.70m platform ending at x=0.15 with enclosed 0.36m gap to its right: resident must not walk off into the trap
    const plat: ColliderBox3D = { id: 'r17-plat', kind: 'prop', x0: -0.6, x1: 0.15, y0: 0, y1: 0.7, z0: 1.5, z1: 2.5, standable: true }
    const rightWard: ColliderBox3D = { id: 'r17-rw', kind: 'prop', x0: 0.51, x1: 1.2, y0: 0, y1: 2.1, z0: 1.2, z1: 2.8, standable: false }
    const northWard: ColliderBox3D = { id: 'r17-nw', kind: 'prop', x0: 0.15, x1: 0.51, y0: 0, y1: 2.1, z0: 1.2, z1: 1.5, standable: false }
    const southWard: ColliderBox3D = { id: 'r17-sw', kind: 'prop', x0: 0.15, x1: 0.51, y0: 0, y1: 2.1, z0: 2.5, z1: 2.8, standable: false }
    const pocketSpace = buildWalkSpace(studioHome, null, { sceneColliders: [plat, rightWard, northWard, southWard] })
    let st = { x: 0.0, y: 0.7, z: 2.0, vy: 0, grounded: true }
    for (let i = 0; i < 60; i++)
      st = stepCharacter3D(pocketSpace, st, { dx: WALK_SPEED * dt, dz: 0, dt }).state
    expect(st.y).toBeGreaterThan(0.5)

    // 2. Real my-home balcony narrow aisle between washer and wall supports click-to-walk back out
    const myScene = buildMockSceneForTemplate('my-home')
    try {
      const w = myScene.home.template.width
      const h = myScene.home.template.height
      const colliders = extractSceneColliders({
        home: myScene.home,
        furnitureRoot: myScene.furnitureRoot,
        furnitureObjects: myScene.furnitureObjects,
        devices: myScene.devices,
        doors: myScene.doors,
      })
      const mySpace = buildWalkSpace(myScene.home, null, { sceneColliders: colliders, placements: myScene.placements })
      const backGoal = { x: planX(280, w), z: planZ(596, h) }
      let cur = { ...backGoal, y: 0, vy: 0, grounded: true }
      for (let i = 0; i < 40; i++)
        cur = stepCharacter3D(mySpace, cur, { dx: i < 5 ? 0 : -WALK_SPEED * dt, dz: i < 5 ? -WALK_SPEED * dt : 0, dt }).state
      expect(findWalkPath(mySpace, { x: cur.x, z: cur.z }, backGoal)).not.toBeNull()
    }
    finally {
      myScene.dispose()
    }

    // 3. Exact circular step-headroom overlap allows walking past the unblocked corner at (0.61, 2.61)
    const stepBox: ColliderBox3D = { id: 'r17-step', kind: 'prop', x0: -0.5, x1: 0.5, y0: 0, y1: 0.1, z0: 1.5, z1: 2.5, standable: true }
    const overBox: ColliderBox3D = { id: 'r17-over', kind: 'prop', x0: -0.5, x1: 0.5, y0: 1.1, y1: 1.3, z0: 1.5, z1: 2.5, standable: false }
    const cornerSpace = buildWalkSpace(studioHome, null, { sceneColliders: [stepBox, overBox] })
    expect(findWalkPath(cornerSpace, { x: 0.61, z: 2.61 }, { x: 1.4, z: 3.4 })).not.toBeNull()
    expect(findWalkPath(cornerSpace, { x: 1.4, z: 3.4 }, { x: 0.61, z: 2.61 })).not.toBeNull()
  })

  it('keeps interior hinged room doors open by default and syncs colliders when toggled', () => {
    const myScene = buildMockSceneForTemplate('my-home')
    try {
      const doorIds = ['home-bathroom-door', 'home-bedroom-b-door', 'home-bedroom-a-door'] as const
      for (const id of doorIds) {
        const door = myScene.doors.get(id)
        expect(door).toBeDefined()
        expect(door!.getOpenFraction?.()).toBe(1)
      }

      // Open by default -> no door collider for any of the 3 hinged room doors
      const openColliders = extractSceneColliders({
        home: myScene.home,
        furnitureRoot: myScene.furnitureRoot,
        furnitureObjects: myScene.furnitureObjects,
        devices: myScene.devices,
        doors: myScene.doors,
      })
      for (const id of doorIds)
        expect(openColliders.some(c => c.id === id)).toBe(false)

      // Toggle all 3 closed and advance animation to closed state -> colliders become active
      for (const id of doorIds) {
        const door = myScene.doors.get(id)!
        door.toggle()
        door.step(1, true)
        expect(door.getOpenFraction?.()).toBe(0)
      }
      const closedColliders = extractSceneColliders({
        home: myScene.home,
        furnitureRoot: myScene.furnitureRoot,
        furnitureObjects: myScene.furnitureObjects,
        devices: myScene.devices,
        doors: myScene.doors,
      })
      for (const id of doorIds)
        expect(closedColliders.some(c => c.id === id && c.kind === 'door')).toBe(true)

      // Toggle master bedroom door back open -> collider disappears again
      const masterDoor = myScene.doors.get('home-bedroom-a-door')!
      masterDoor.toggle()
      masterDoor.step(1, true)
      expect(masterDoor.getOpenFraction?.()).toBe(1)
      const reopened = extractSceneColliders({
        home: myScene.home,
        furnitureRoot: myScene.furnitureRoot,
        furnitureObjects: myScene.furnitureObjects,
        devices: myScene.devices,
        doors: myScene.doors,
      })
      expect(reopened.some(c => c.id === 'home-bedroom-a-door')).toBe(false)

      // Master bedroom door hinges on the north jamb so its open leaf stays north of the window camera (z < 296)
      const masterDoorObj = myScene.furnitureObjects.get('home-bedroom-a-door')!
      masterDoorObj.updateMatrixWorld(true)
      const leaf = masterDoorObj.getObjectByName('swing-door-leaf')!
      const leafBox = new THREE.Box3().setFromObject(leaf)
      expect(leafBox.max.z).toBeLessThan(planZ(296, myScene.home.template.height))

      // Closing bedroom B's door must still allow stepping off a coffee table onto bedroom B's floor
      const bedBDoor = myScene.doors.get('home-bedroom-b-door')!
      bedBDoor.toggle()
      bedBDoor.step(1, true)
      const w = myScene.home.template.width
      const h = myScene.home.template.height
      const tableBox: ColliderBox3D = {
        id: 'r-p2-table',
        kind: 'prop',
        x0: planX(740, w),
        x1: planX(820, w),
        y0: 0,
        y1: 0.42,
        z0: planZ(150, h),
        z1: planZ(225, h),
        standable: true,
      }
      const closedBedBSpace = buildWalkSpace(myScene.home, null, {
        sceneColliders: extractSceneColliders({
          home: myScene.home,
          furnitureRoot: myScene.furnitureRoot,
          furnitureObjects: myScene.furnitureObjects,
          devices: myScene.devices,
          doors: myScene.doors,
        }).concat(tableBox),
      })
      let bt = { x: planX(764, w), y: 0.42, z: planZ(210, h), vy: 0, grounded: true }
      for (let i = 0; i < 90; i++)
        bt = stepCharacter3D(closedBedBSpace, bt, { dx: -WALK_SPEED / 60, dz: 0, dt: 1 / 60 }).state
      expect(bt.y).toBeCloseTo(0, 2)
    }
    finally {
      myScene.dispose()
    }
  })
})
