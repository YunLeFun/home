import { describe, expect, it } from 'vitest'
import { HOME_TEMPLATES } from '~/constants/home'
import { apartmentWallKeys, followsWall, insideSide, nearFacade, panelDistance, placedDeviceIsVisible, planPanel, surfaceIsVisible, wallBlocksView } from '~/utils/scene3d/apartment-walls'

describe('camera-relative wall visibility', () => {
  const centre = { x: 0, y: 0.8, z: 0 }
  const corners = [{ x: -3, y: -2 }, { x: 3, y: -2 }, { x: 3, y: 2 }, { x: -3, y: 2 }]
  const walls = corners.map((point, i) => {
    const next = corners[(i + 1) % corners.length]!
    const panel = i % 2 ? planPanel(next, point, 2.6) : planPanel(point, next, 2.6)
    panel.inside = insideSide(panel, [centre])
    return panel
  })

  it('exchanges near and opposite walls over two full turns regardless of segment winding', () => {
    for (let i = -4; i <= 4; i++) {
      const yaw = i * Math.PI / 2
      const direction = { x: Math.sin(yaw), z: Math.cos(yaw) }
      const near = (6 - i) % 4
      expect(walls.map(panel => nearFacade(panel, direction, false))).toEqual(walls.map((_, index) => index === near))
    }
  })

  it('cuts both near sides at a corner even when the camera sees over them', () => {
    const direction = { x: 0.6, z: 0.8 }
    expect(walls.map(panel => nearFacade(panel, direction, false))).toEqual([false, true, true, false])
    expect(nearFacade(walls[1]!, { x: 0.06, z: 1 }, false)).toBe(false)
    expect(nearFacade(walls[1]!, { x: 0.06, z: 1 }, true)).toBe(true)
  })

  it('checks the actual span and height of a diagonal partition', () => {
    const panel = planPanel({ x: 0, y: 1 }, { x: 2, y: -1 }, 2.6)
    const eye = { x: 3, y: 3, z: 3 }
    expect(insideSide(panel, [centre, eye])).toBe(0)
    expect(wallBlocksView(panel, eye, centre, false)).toBe(true)
    expect(wallBlocksView(panel, { ...eye, y: 30 }, centre, false)).toBe(false)
    expect(wallBlocksView(panel, { x: -3, y: 2, z: 6 }, centre, false)).toBe(false)
    expect(panelDistance(panel, 1, 0)).toBeCloseTo(0)
    expect(panelDistance(panel, 3, -2)).toBeCloseTo(Math.SQRT2)
  })

  it('cuts windows with the wall and keeps the sliding door accessible', () => {
    expect(followsWall({ kind: 'window' })).toBe(true)
    expect(followsWall({ kind: 'sliding-door', variant: 'fitted' })).toBe(false)
    expect(followsWall({ kind: 'shelf', variant: 'fitted' })).toBe(false)
    expect(followsWall({ kind: 'clock' })).toBe(false)
    expect(followsWall({ kind: 'moon-gate' })).toBe(false)
  })

  it('keeps the TV on a cut wall but excludes the wall from drop targets', () => {
    const plan = HOME_TEMPLATES['my-home']
    const wall = plan.surfaces.find(surface => surface.id === 'home-living-wall')!
    expect(surfaceIsVisible(plan, wall, { [`surface-${wall.id}`]: false })).toBe(false)
    expect(placedDeviceIsVisible(wall, null)).toBe(true)
    expect(placedDeviceIsVisible(wall, 'home-living')).toBe(true)
    expect(placedDeviceIsVisible(wall, 'home-kitchen')).toBe(false)
    expect(placedDeviceIsVisible(undefined, null)).toBe(false)
  })

  it('excludes hidden plan walls from placement and gives the studio four sides', () => {
    const plan = HOME_TEMPLATES['my-home']
    const wall = plan.surfaces.find(surface => surface.kind === 'wall')!
    expect(surfaceIsVisible(plan, wall, { [`surface-${wall.id}`]: false })).toBe(false)
    expect(surfaceIsVisible(plan, wall, {})).toBe(true)
    expect(apartmentWallKeys(HOME_TEMPLATES.studio, 'studio-room')).toEqual({
      back: 'back-studio-room', left: 'side-0', right: 'side-1', front: 'front-studio-room',
    })
  })
})
