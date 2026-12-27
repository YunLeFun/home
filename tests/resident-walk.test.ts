import { describe, expect, it } from 'vitest'
import { furnitureFootprint, resolveHomeLayout } from '~/utils/scene3d/layout'
import { planX, planZ, roomAt, roomBounds, SCENE3D, worldX } from '~/utils/scene3d/projection'
import {
  buildWalkSpace,
  computeSeatPose,
  findNearestInteractable,
  findWalkPath,
  INTERACT_RANGE,
  isWalkable,
  nearestWalkable,
  RESIDENT_RADIUS,
  resolveWalkMove,
} from '~/utils/scene3d/resident-walk'

describe('resident walk navigation', () => {
  it('slides along blocking furniture without penetrating footprints in cloud-apartment', () => {
    const home = resolveHomeLayout('cloud-apartment')
    const space = buildWalkSpace(home)
    const table = home.furniture.find(item => item.id === 'living-table')!
    const fp = furnitureFootprint(table)!
    // Start just in front of the coffee table and push diagonally into it.
    const start = { x: (fp.x0 + fp.x1) / 2, z: fp.z1 + RESIDENT_RADIUS + 0.05 }
    expect(isWalkable(space, start.x, start.z)).toBe(true)
    const moved = resolveWalkMove(space, start, 0.5, -0.6)
    expect(moved.x).toBeGreaterThan(start.x + 0.3)
    expect(moved.z).toBeGreaterThanOrEqual(fp.z1 + RESIDENT_RADIUS - 1e-4)
  })

  it('walks freely over rugs and stops at outer walls in studio', () => {
    const home = resolveHomeLayout('studio')
    const space = buildWalkSpace(home)
    const rug = home.furniture.find(item => item.id === 'studio-rug')!
    const rugFp = furnitureFootprint(rug)!
    const onRug = { x: rug.x, z: (rugFp.z0 + rugFp.z1) / 2 }
    expect(isWalkable(space, onRug.x, onRug.z)).toBe(true)
    const walked = resolveWalkMove(space, onRug, 1.2, 0)
    expect(walked.x).toBeCloseTo(onRug.x + 1.2, 3)

    const leftWall = worldX(SCENE3D.outerWallInset, home.template.width)
    const bumped = resolveWalkMove(space, { x: leftWall + 0.4, z: onRug.z }, -2, 0)
    expect(bumped.x).toBeGreaterThanOrEqual(leftWall + RESIDENT_RADIUS - 1e-4)
  })

  it('crosses hallway doorway between living room and bedroom in cloud-apartment', () => {
    const home = resolveHomeLayout('cloud-apartment')
    const space = buildWalkSpace(home)
    const living = roomBounds(home.template, 'living-room')
    const bedroom = roomBounds(home.template, 'bedroom')
    const from = nearestWalkable(space, { x: (living.x0 + living.x1) / 2 - 0.8, z: 3.6 })!
    const to = nearestWalkable(space, { x: bedroom.x0 + 0.7, z: 2.6 })!
    const path = findWalkPath(space, from, to)
    expect(path).not.toBeNull()
    expect(path!.length).toBeGreaterThan(0)
    expect(path!.at(-1)!.x).toBeCloseTo(to.x, 2)
    expect(path!.at(-1)!.z).toBeCloseTo(to.z, 2)
    for (const wp of path!)
      expect(isWalkable(space, wp.x, wp.z)).toBe(true)
  })

  it('navigates between rooms through doorways in my-home and blocks solid walls', () => {
    const home = resolveHomeLayout('my-home')
    const space = buildWalkSpace(home)
    const living = { x: planX(480, home.template.width), z: planZ(220, home.template.height) }
    const balcony = { x: planX(460, home.template.width), z: planZ(630, home.template.height) }
    const master = { x: planX(730, home.template.width), z: planZ(350, home.template.height) }

    expect(isWalkable(space, living.x, living.z)).toBe(true)
    const toBalcony = findWalkPath(space, living, balcony)
    expect(toBalcony).not.toBeNull()
    expect(roomAt(home.template, { x: toBalcony!.at(-1)!.x, y: 0, z: toBalcony!.at(-1)!.z })).toBe('home-balcony')

    const toMaster = findWalkPath(space, living, master)
    expect(toMaster).not.toBeNull()
    expect(roomAt(home.template, { x: toMaster!.at(-1)!.x, y: 0, z: toMaster!.at(-1)!.z })).toBe('home-bedroom-a')

    // Trying to walk straight through the solid wall segment south of the master door (y=400, x=647) should be blocked.
    const wallSide = { x: planX(610, home.template.width), z: planZ(400, home.template.height) }
    const afterPush = resolveWalkMove(space, wallSide, 0.8, 0)
    expect(afterPush.x).toBeLessThan(planX(647, home.template.width))
  })

  it('navigates bathroom and bedroom-b doorways and toggles kitchen sliding door blocking in my-home', () => {
    const home = resolveHomeLayout('my-home')
    const w = home.template.width
    const h = home.template.height
    const living = { x: planX(400, w), z: planZ(250, h) }
    const kitchen = { x: planX(160, w), z: planZ(420, h) }
    const bathroom = { x: planX(95, w), z: planZ(265, h) }
    const bedroomB = { x: planX(740, w), z: planZ(195, h) }

    const closedSpace = buildWalkSpace(home)
    expect(findWalkPath(closedSpace, living, kitchen)).toBeNull()

    const doorFront = { x: planX(196, w), z: planZ(365, h) }
    const bumpedDoor = resolveWalkMove(closedSpace, doorFront, 0, -0.6)
    expect(bumpedDoor.z).toBeGreaterThan(planZ(334, h))

    const openSpace = buildWalkSpace(home, null, { openDoors: new Set(['home-kitchen-door']) })
    const toKitchen = findWalkPath(openSpace, doorFront, kitchen)
    expect(toKitchen).not.toBeNull()
    expect(roomAt(home.template, { x: toKitchen!.at(-1)!.x, y: 0, z: toKitchen!.at(-1)!.z })).toBe('home-kitchen')

    const toBathroom = findWalkPath(openSpace, living, bathroom)
    expect(toBathroom).not.toBeNull()
    expect(roomAt(home.template, { x: toBathroom!.at(-1)!.x, y: 0, z: toBathroom!.at(-1)!.z })).toBe('home-bathroom')

    const toBedroomB = findWalkPath(openSpace, living, bedroomB)
    expect(toBedroomB).not.toBeNull()
    expect(roomAt(home.template, { x: toBedroomB!.at(-1)!.x, y: 0, z: toBedroomB!.at(-1)!.z })).toBe('home-bedroom-b')
  })

  it('keeps resident inside restrictRoomId when restricted to one room', () => {
    const home = resolveHomeLayout('my-home')
    const space = buildWalkSpace(home, 'home-living')
    const start = { x: planX(480, home.template.width), z: planZ(450, home.template.height) }
    const pushed = resolveWalkMove(space, start, 0, 2.5)
    expect(roomAt(home.template, { x: pushed.x, y: 0, z: pushed.z })).toBe('home-living')
    const clampedPath = findWalkPath(space, start, { x: planX(460, home.template.width), z: planZ(620, home.template.height) })
    expect(clampedPath).not.toBeNull()
    const clampedGoal = clampedPath!.at(-1)!
    expect(roomAt(home.template, { x: clampedGoal.x, y: 0, z: clampedGoal.z })).toBe('home-living')
    expect(findWalkPath(space, start, { x: planX(460, home.template.width), z: planZ(680, home.template.height) })).toBeNull()
  })

  it('snaps a destination slightly inside furniture to a nearby walkable spot and rejects far unreachable coordinates', () => {
    const home = resolveHomeLayout('cloud-apartment')
    const space = buildWalkSpace(home)
    const table = home.furniture.find(item => item.id === 'living-table')!
    const start = { x: table.x - 1.8, z: table.z! }
    const path = findWalkPath(space, start, { x: table.x, z: table.z! })
    expect(path).not.toBeNull()
    expect(isWalkable(space, path!.at(-1)!.x, path!.at(-1)!.z)).toBe(true)

    expect(findWalkPath(space, start, { x: 50, z: 50 })).toBeNull()
  })
})

describe('resident seat pose and object interaction', () => {
  it('computes forward seat offsets across sofa and bay-seat rotations', () => {
    const base = { id: 's', kind: 'sofa' as const, roomId: 'r', x: 1, z: 2, d: 1 }
    const p0 = computeSeatPose({ ...base, rotation: 0 })
    const p90 = computeSeatPose({ ...base, rotation: 90 })
    const p180 = computeSeatPose({ ...base, rotation: 180 })
    const p270 = computeSeatPose({ ...base, rotation: 270 })
    expect(p0.z).toBeCloseTo(2.14, 5)
    expect(p0.x).toBeCloseTo(1, 5)
    expect(p90.x).toBeCloseTo(1.14, 5)
    expect(p90.z).toBeCloseTo(2, 5)
    expect(p180.z).toBeCloseTo(1.86, 5)
    expect(p270.x).toBeCloseTo(0.86, 5)
    expect(p0.y).toBeCloseTo(0.19, 5)

    const bay = computeSeatPose({ id: 'b', kind: 'bay-seat', roomId: 'r', x: 0, z: 0, h: 0.61, d: 0.64, rotation: 180 })
    expect(bay.y).toBeCloseTo(0.38, 5)
    expect(bay.z).toBeCloseTo(-0.064, 5)
  })

  it('finds nearby sofa, bed, door, cabinet, curtain, and devices within range', () => {
    const home = resolveHomeLayout('my-home')
    const sofa = home.furniture.find(f => f.id === 'home-living-sofa')!
    const bed = home.furniture.find(f => f.id === 'home-bedroom-a-bed')!
    const cabinet = home.furniture.find(f => f.id === 'home-glass-cabinet')!
    const kitchenDoor = home.furniture.find(f => f.id === 'home-kitchen-door')!

    expect(findNearestInteractable({
      home,
      pos: { x: sofa.x + 0.85, z: sofa.z! },
      yaw: -Math.PI / 2,
    })?.kind).toBe('seat')

    expect(findNearestInteractable({
      home,
      pos: { x: bed.x - 1.2, z: bed.z! },
      yaw: Math.PI / 2,
    })?.kind).toBe('bed')

    expect(findNearestInteractable({
      home,
      pos: { x: kitchenDoor.x, z: (kitchenDoor.z ?? 0) + 0.5 },
      yaw: Math.PI,
      doors: new Set([kitchenDoor.id]),
    })?.kind).toBe('door')

    const cabTarget = findNearestInteractable({
      home,
      pos: { x: cabinet.x - 0.6, z: cabinet.z! },
      yaw: Math.PI / 2,
      hasOfficeDoors: true,
      officeDoorsOpen: true,
    })
    expect(cabTarget?.kind).toBe('cabinet')
    expect(cabTarget?.actionLabel).toBe('关柜门')

    expect(findNearestInteractable({
      home,
      pos: { x: 0, z: 0 },
      yaw: 0,
      hasCurtain: true,
      curtainPos: { x: 0.5, z: 0 },
    })?.kind).toBe('curtain')

    const devTarget = findNearestInteractable({
      home,
      pos: { x: 0, z: 0 },
      yaw: 0,
      devices: [{ deviceId: 'fan', name: '循环风扇', x: 0.6, z: 0, active: false }],
    })
    expect(devTarget?.kind).toBe('device')
    expect(devTarget?.actionLabel).toBe('开循环风扇')

    // Beyond INTERACT_RANGE returns null (use an open spot away from dining chairs)
    expect(findNearestInteractable({
      home,
      pos: { x: 0.4, z: -0.6 },
      yaw: 0,
      devices: [{ deviceId: 'fan', name: '循环风扇', x: INTERACT_RANGE + 1.5, z: -0.6, active: false }],
    })).toBeNull()
  })

  it('prefers the target Xiao Yun faces and respects restrictRoomId', () => {
    const home = resolveHomeLayout('my-home')
    const nearA = { deviceId: 'fan' as const, name: '风扇', x: 0.7, z: 0, active: false }
    const nearB = { deviceId: 'night-light' as const, name: '小夜灯', x: -0.65, z: 0, active: true }
    // Slightly closer to night-light, but facing fan (+X) gives fan the -0.2 bonus.
    const picked = findNearestInteractable({
      home,
      pos: { x: 0, z: 0 },
      yaw: Math.PI / 2,
      devices: [nearA, nearB],
    })
    expect(picked?.deviceId).toBe('fan')

    const bed = home.furniture.find(f => f.id === 'home-bedroom-a-bed')!
    expect(findNearestInteractable({
      home,
      pos: { x: bed.x - 1.2, z: bed.z! },
      yaw: Math.PI / 2,
      restrictRoomId: 'home-living',
    })).toBeNull()
  })

  it('detects dining chairs, office mesh chair, generic desk chair, entry stool, and open/closed door labels', () => {
    const myHome = resolveHomeLayout('my-home')
    const w = myHome.template.width
    const h = myHome.template.height

    // Office mesh chair
    const officeHit = findNearestInteractable({
      home: myHome,
      pos: { x: planX(438, w), z: planZ(132, h) },
      yaw: Math.PI,
    })
    expect(officeHit?.kind).toBe('seat')
    expect(officeHit?.id).toBe('home-office:chair-0')
    expect(officeHit?.actionLabel).toBe('坐办公椅')
    expect(officeHit?.seatPose?.y).toBeCloseTo(0.21, 2)

    // Dining chair
    const dining = myHome.furniture.find(f => f.id === 'home-dining-table')!
    const diningHit = findNearestInteractable({
      home: myHome,
      pos: { x: dining.x - 0.9, z: (dining.z ?? 0) + 0.25 },
      yaw: Math.PI / 2,
    })
    expect(diningHit?.kind).toBe('seat')
    expect(diningHit?.id).toBe('home-dining-table:chair-1')
    expect(diningHit?.actionLabel).toBe('坐餐椅')
    expect(diningHit?.seatPose).toBeDefined()

    // Entry stool
    const stoolHit = findNearestInteractable({
      home: myHome,
      pos: { x: planX(260, w), z: planZ(202, h) },
      yaw: -Math.PI / 2,
    })
    expect(stoolHit?.kind).toBe('seat')
    expect(stoolHit?.id).toBe('home-entry-stool')
    expect(stoolHit?.actionLabel).toBe('坐矮凳')

    // Generic studio desk chair matches furniture.ts desk() (-0.3, d / 2 + 0.3)
    const studio = resolveHomeLayout('studio')
    const desk = studio.furniture.find(f => f.id === 'studio-desk')!
    const deskHit = findNearestInteractable({
      home: studio,
      pos: { x: desk.x - 0.3, z: (desk.z ?? 0) + (desk.d ?? 0.8) / 2 + 0.55 },
      yaw: Math.PI,
    })
    expect(deskHit?.kind).toBe('seat')
    expect(deskHit?.id).toBe('studio-desk:chair-0')
    expect(deskHit?.furnitureId).toBe('studio-desk')
    expect(deskHit?.actionLabel).toBe('坐书桌椅')
    expect(deskHit?.seatPose?.x).toBeCloseTo(desk.x - 0.3, 2)

    // Moved office desk transforms its chair pose with the desk
    const movedOfficeHome = {
      ...myHome,
      furniture: myHome.furniture.map(f => f.id === 'home-office' ? { ...f, x: f.x + 0.5, z: (f.z ?? 0) + 0.25 } : f),
    }
    const movedOffice = movedOfficeHome.furniture.find(f => f.id === 'home-office')!
    const movedOfficeHit = findNearestInteractable({
      home: movedOfficeHome,
      pos: { x: movedOffice.x - 0.04, z: (movedOffice.z ?? 0) + 0.85 },
      yaw: Math.PI,
    })
    expect(movedOfficeHit?.id).toBe('home-office:chair-0')
    expect(movedOfficeHit?.seatPose?.x).toBeCloseTo(movedOffice.x - 0.04, 2)
    expect(movedOfficeHit?.seatPose?.z).toBeCloseTo((movedOffice.z ?? 0) + 0.65, 2)

    // Room door labels reflect open/closed state; non-binary controllers (wardrobe) stay neutral
    const door = myHome.furniture.find(f => f.id === 'home-bedroom-a-door')!
    const doorOpen = findNearestInteractable({
      home: myHome,
      pos: { x: door.x - 0.35, z: door.z ?? 0 },
      yaw: Math.PI / 2,
      doors: new Set(['home-bedroom-a-door']),
      binaryDoors: new Set(['home-bedroom-a-door']),
      openDoors: new Set(['home-bedroom-a-door']),
    })
    expect(doorOpen?.actionLabel).toBe('关门')
    const doorClosed = findNearestInteractable({
      home: myHome,
      pos: { x: door.x - 0.35, z: door.z ?? 0 },
      yaw: Math.PI / 2,
      doors: new Set(['home-bedroom-a-door']),
      binaryDoors: new Set(['home-bedroom-a-door']),
      openDoors: new Set(),
    })
    expect(doorClosed?.actionLabel).toBe('开门')
    const wardrobe = myHome.furniture.find(f => f.id === 'home-bedroom-a-wardrobe')!
    const wardrobeHit = findNearestInteractable({
      home: myHome,
      pos: { x: wardrobe.x, z: (wardrobe.z ?? 0) + (wardrobe.d ?? 0.6) / 2 + 0.08 },
      yaw: Math.PI,
      doors: new Set(['home-bedroom-a-wardrobe']),
      binaryDoors: new Set(['home-bedroom-a-door']),
      openDoors: new Set(),
    })
    expect(wardrobeHit?.id).toBe('home-bedroom-a-wardrobe')
    expect(wardrobeHit?.actionLabel).toBe('开关门')
  })
})

