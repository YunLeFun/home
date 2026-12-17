import { Raycaster, Vector3 } from 'three'
import { expect, it } from 'vitest'
import { SCENE3D_TEMPLATES } from '~/constants/scene3d'
import { Kit } from '~/utils/scene3d/kit'
import { buildKitchenPiece } from '~/utils/scene3d/kitchen'
import { furnitureFootprint, resolveHomeLayout } from '~/utils/scene3d/layout'
import { PLAN3D, planX, planZ, roomBounds } from '~/utils/scene3d/projection'

it('keeps the kitchen fixtures separate and the vacuum route clear', () => {
  const { template, furniture } = resolveHomeLayout('my-home')
  const room = roomBounds(template, 'home-kitchen')
  const footprints = furniture.filter(item => item.roomId === 'home-kitchen')
    .map(item => furnitureFootprint(item)).filter(item => item !== null)
  expect(footprints).toHaveLength(5)
  const route = template.robotRoutes.find(route => route.roomId === 'home-kitchen')!
  for (const [i, a] of footprints.entries()) {
    expect(a.x0).toBeGreaterThan(room.x0)
    expect(a.x1).toBeLessThan(room.x1 - PLAN3D.wall / 2)
    expect(a.z0).toBeGreaterThan(room.z0)
    expect(a.z1).toBeLessThan(room.z1)
    for (const b of footprints.slice(i + 1))
      expect(a.x1 <= b.x0 || b.x1 <= a.x0 || a.z1 <= b.z0 || b.z1 <= a.z0).toBe(true)
    for (const [j, point] of route.points.entries()) {
      const previous = route.points[j - 1] ?? point
      const xs = [previous, point].map(p => planX(p.x, template.width))
      const zs = [previous, point].map(p => planZ(p.y, template.height))
      expect(Math.max(...xs) < a.x0 || Math.min(...xs) > a.x1 || Math.max(...zs) < a.z0 || Math.min(...zs) > a.z1).toBe(true)
    }
  }
})

it('backs the fridge against a solid corner and leaves the gap beside the sink', () => {
  const { template, furniture } = resolveHomeLayout('my-home')
  const room = roomBounds(template, 'home-kitchen')
  const footprint = (name: string) => furnitureFootprint(furniture.find(item => item.id === `home-kitchen-${name}`)!)!
  const fridge = footprint('fridge')
  const rack = footprint('rack')
  const counter = footprint('counter')
  expect(room.x1 - PLAN3D.wall / 2 - fridge.x1).toBeCloseTo(0.01)
  expect(fridge.x0 - rack.x1).toBeCloseTo(0.02)
  expect(rack.x0 - counter.x1).toBeCloseTo(0.32)
  const wall = SCENE3D_TEMPLATES['my-home'].plan!.walls.find(w => w.points[0]?.x === 0 && w.points[0]?.y === 565 && w.points[1]?.y === 565)
  expect(wall).toBeDefined()
  expect(wall?.openings?.some(gap => planX(gap.at, template.width) < room.x1)).toBe(false)
})

it('covers the kitchen opening and slides clear along the inside wall', () => {
  const { template, furniture } = resolveHomeLayout('my-home')
  const spec = furniture.find(item => item.id === 'home-kitchen-door')!
  const wall = SCENE3D_TEMPLATES['my-home'].plan!.walls.find(w => w.points[0]?.x === 0 && w.points[0]?.y === 325)!
  const gap = wall.openings![0]!
  const kit = new Kit()
  try {
    const { object, door } = buildKitchenPiece(kit, spec)!
    object.position.set(spec.x, 0, spec.z!)
    const hits = (x: number) => {
      object.updateMatrixWorld()
      const eye = new Vector3(planX(x, template.width), 1.4, planZ(300, template.height))
      return new Raycaster(eye, new Vector3(0, 0, 1)).intersectObject(object).length > 0
    }
    const across = [gap.at + 1, gap.at + gap.width / 2, Math.min(gap.at + gap.width, 232 - PLAN3D.wall * 50) - 1]
    expect(across.every(hits)).toBe(true)
    door!.toggle()
    door!.step(0.225, false)
    expect(across.map(hits)).toEqual([true, false, false])
    door!.step(0.225, false)
    expect(across.some(hits)).toBe(false)
    expect(hits(137)).toBe(true)
    door!.toggle()
    door!.step(0, true)
    expect(across.every(hits)).toBe(true)
  }
  finally {
    kit.dispose()
  }
})
