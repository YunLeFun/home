import { describe, expect, it } from 'vitest'
import { furnitureFootprint, resolveHomeLayout } from '~/utils/scene3d/layout'
import { planX, planZ, roomAt, roomBounds, SCENE3D, worldX } from '~/utils/scene3d/projection'
import {
  buildWalkSpace,
  findWalkPath,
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
