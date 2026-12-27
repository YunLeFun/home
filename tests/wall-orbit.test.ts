import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { HOME_TEMPLATES } from '~/constants/home'
import { SCENE3D_TEMPLATES } from '~/constants/scene3d'
import { compileCustomFloorplan, SAMPLE_CUSTOM_FLOORPLANS } from '~/utils/floorplan'
import { apartmentWallKeys, followsWall, insideSide, nearFacade, panelDistance, placedDeviceIsVisible, planPanel, planWallPieces, planWallSegmentProfile, surfaceIsVisible, wallBlocksView } from '~/utils/scene3d/apartment-walls'
import { PLAN3D, planX, planZ } from '~/utils/scene3d/projection'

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

  it('offsets perpendicular plan wall bodies and caps on all axes to prevent z-fighting', () => {
    for (const hAngle of [0, Math.PI]) {
      for (const vAngle of [Math.PI / 2, -Math.PI / 2]) {
        const horiz = planWallSegmentProfile(hAngle, 0.12, 2.6)
        const vert = planWallSegmentProfile(vAngle, 0.12, 2.6)
        expect(horiz.cross).toBe(false)
        expect(vert.cross).toBe(true)
        // Body meets cap seamlessly for both orientations.
        expect(horiz.bodyY1).toBe(horiz.capY0)
        expect(vert.bodyY1).toBe(vert.capY0)
        // Every axis stays strictly separated at T-junctions and L-corners.
        expect(vert.capY1).toBeLessThan(horiz.capY1)
        expect(vert.capY0).toBeGreaterThan(horiz.capY0)
        expect(vert.capDepth).toBeLessThan(horiz.capDepth)
        expect(vert.endExtend + vert.capOuterOverhang).toBeLessThan(horiz.endExtend + horiz.capOuterOverhang)
        expect(vert.bodyDepth).toBeLessThan(horiz.bodyDepth)
        expect(vert.endExtend).toBeLessThan(horiz.endExtend)
        expect(vert.bodyY0).toBeGreaterThan(horiz.bodyY0)
      }
    }
  })

  it('audits all plan walls in my-home and sample custom floorplans for coplanar z-fighting', () => {
    const cases = [
      {
        name: 'my-home',
        width: HOME_TEMPLATES['my-home'].width,
        height: HOME_TEMPLATES['my-home'].height,
        walls: SCENE3D_TEMPLATES['my-home'].plan!.walls,
      },
      ...SAMPLE_CUSTOM_FLOORPLANS.map((doc) => {
        const compiled = compileCustomFloorplan(doc)
        if (!compiled.ok)
          throw new Error(`failed to compile ${doc.id}: ${compiled.errors.join(', ')}`)
        return {
          name: doc.id,
          width: compiled.template.width,
          height: compiled.template.height,
          walls: compiled.scene3d.plan!.walls,
        }
      }),
    ]

    const EPS = 0.0005
    const OVERLAP_TOL = 0.0001
    const axes = ['x', 'y', 'z'] as const
    const overlaps = (a0: number, a1: number, b0: number, b1: number) => Math.min(a1, b1) - Math.max(a0, b0) > OVERLAP_TOL

    for (const plan of cases) {
      const toWorld = (p: { x: number, y: number }) => ({
        x: planX(p.x, plan.width),
        y: planZ(p.y, plan.height),
      })
      const boxes: Array<{ segmentKey: string, label: string, box: THREE.Box3 }> = []
      plan.walls.forEach((wall, wallIndex) => {
        const segments = planWallPieces(wall, toWorld, PLAN3D.wall, PLAN3D.height, 2.1, { wallIndex, allWalls: plan.walls })
        for (let i = 1; i < segments.length; i++) {
          if (wall.height === 'rail') {
            const prevTop = segments[i - 1]!.pieces.find(p => p.kind === 'rail-top')
            const currTop = segments[i]!.pieces.find(p => p.kind === 'rail-top')
            expect(prevTop && currTop && Math.abs(prevTop.y1 - currTop.y1) > EPS, `${plan.name} rail-${wallIndex} seg ${i - 1}/${i} top`).toBe(true)
          }
        }
        for (const seg of segments) {
          const axisAligned = Math.abs(Math.sin(seg.angle)) < 1e-4 || Math.abs(Math.cos(seg.angle)) < 1e-4
          if (!axisAligned)
            continue
          const segmentKey = `${wallIndex}:${seg.index}`
          for (const piece of seg.pieces) {
            const along = (piece.from + piece.to) / 2
            const cx = seg.start.x + Math.cos(seg.angle) * along
            const cy = (piece.y0 + piece.y1) / 2
            const cz = seg.start.y + Math.sin(seg.angle) * along
            const sizeAlong = piece.to - piece.from
            const sizeY = piece.y1 - piece.y0
            const horizontal = Math.abs(Math.cos(seg.angle)) >= Math.abs(Math.sin(seg.angle))
            const hx = (horizontal ? sizeAlong : piece.depth) / 2
            const hy = sizeY / 2
            const hz = (horizontal ? piece.depth : sizeAlong) / 2
            boxes.push({
              segmentKey,
              label: `${plan.name} w${wallIndex}s${seg.index}:${piece.kind}`,
              box: new THREE.Box3(
                new THREE.Vector3(cx - hx, cy - hy, cz - hz),
                new THREE.Vector3(cx + hx, cy + hy, cz + hz),
              ),
            })
          }
        }
      })

      const violations: string[] = []
      for (let i = 0; i < boxes.length; i++) {
        const a = boxes[i]!
        for (let j = i + 1; j < boxes.length; j++) {
          const b = boxes[j]!
          if (a.segmentKey === b.segmentKey)
            continue
          for (const axis of axes) {
            const [o1, o2] = axes.filter(k => k !== axis) as [typeof axis, typeof axis]
            if (!overlaps(a.box.min[o1], a.box.max[o1], b.box.min[o1], b.box.max[o1]))
              continue
            if (!overlaps(a.box.min[o2], a.box.max[o2], b.box.min[o2], b.box.max[o2]))
              continue
            // Same-side coplanar faces (min≈min or max≈max) z-fight; opposite-side contacts (max≈min) do not.
            if (Math.abs(a.box.min[axis] - b.box.min[axis]) <= EPS)
              violations.push(`${a.label} vs ${b.label} min.${axis}`)
            if (Math.abs(a.box.max[axis] - b.box.max[axis]) <= EPS)
              violations.push(`${a.label} vs ${b.label} max.${axis}`)
          }
        }
      }
      expect(violations, `${plan.name} coplanar wall faces`).toEqual([])
    }
  })
})
