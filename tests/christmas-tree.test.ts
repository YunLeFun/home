import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { buildChristmasDecor } from '~/utils/scene3d/christmas-decor'
import { buildDevice } from '~/utils/scene3d/devices'
import { Kit } from '~/utils/scene3d/kit'
import { resolveHomeLayout } from '~/utils/scene3d/layout'

describe('christmas tree 3D device', () => {
  it('builds, reacts to state changes, animates, and disposes cleanly', () => {
    const kit = new Kit()
    const model = buildDevice(kit, 'christmas-tree')

    expect(model.kind).toBe('christmas-tree')
    expect(model.light).toBeInstanceOf(THREE.PointLight)
    expect(model.object.children.length).toBeGreaterThan(0)

    for (const palette of ['classic', 'frost', 'pastel'] as const) {
      for (const lightMode of ['warm', 'twinkle', 'breathe', 'aurora'] as const) {
        model.setVisual({ active: true, tone: palette === 'frost' ? 'cool' : 'warm', lightMode, palette, topper: true, snowDust: true })
        model.update(1 / 60, 1.2, false)
      }
    }

    // Steady light modes report ambient motion, not busy 60fps transitions.
    model.setVisual({ active: true, tone: 'warm', lightMode: 'twinkle', palette: 'classic', topper: true, snowDust: true })
    model.update(2, 1.5, false)
    expect(model.update(1 / 60, 1.6, false)).toBe(false)
    expect(model.ambient?.()).toBe(true)

    expect(model.light!.intensity).toBeGreaterThan(0)

    model.setVisual({ active: false, tone: 'idle', lightMode: 'warm', palette: 'classic', topper: false, snowDust: false })
    model.update(1 / 60, 2.0, true)
    expect(model.light!.intensity).toBe(0)

    kit.dispose()
  })
})

describe('christmas home decor', () => {
  it.each(['my-home', 'cloud-apartment', 'studio'] as const)('builds non-blocking festive decor for %s', (templateId) => {
    const kit = new Kit()
    const home = resolveHomeLayout(templateId)
    const decor = buildChristmasDecor(kit, home)

    expect(decor.object.children.length).toBeGreaterThan(0)

    let renderableCount = 0
    const dummyHits: THREE.Intersection[] = []
    const raycaster = new THREE.Raycaster()
    decor.object.traverse((node) => {
      if (node instanceof THREE.Mesh || node instanceof THREE.Points || node instanceof THREE.Line) {
        renderableCount++
        node.raycast(raycaster, dummyHits)
      }
    })

    expect(renderableCount).toBeGreaterThan(0)
    expect(dummyHits).toHaveLength(0)

    decor.update(1 / 30, 1.5, false)
    decor.update(1 / 30, 2.0, true)
    kit.dispose()
  })

  it('ignores out-of-bounds wall runs on imported floorplans and tags wall associations', () => {
    const kit = new Kit()
    const home = resolveHomeLayout('my-home')
    const decor = buildChristmasDecor(kit, home)
    expect(decor.object.children.some(child => child.userData.balconyRail)).toBe(true)

    const studioDecor = buildChristmasDecor(kit, resolveHomeLayout('studio'))
    expect(studioDecor.object.children.every(child => child.userData.wallSide === 'back' && Boolean(child.userData.roomId))).toBe(true)

    const badPlan = resolveHomeLayout('my-home')
    const fakeHome = {
      ...badPlan,
      template: {
        ...badPlan.template,
        id: 'imported-bad-run',
        layout: 'plan' as const,
        width: 800,
        height: 600,
        surfaces: [
          {
            id: 'huge-wall',
            roomId: badPlan.template.rooms[0]!.id,
            name: '超长墙',
            kind: 'wall' as const,
            run: [{ x: 0, y: 0 }, { x: 1000000, y: 0 }] as [{ x: number, y: number }, { x: number, y: number }],
            polygon: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }] as [{ x: number, y: number }, { x: number, y: number }, { x: number, y: number }, { x: number, y: number }],
            accepts: [],
          },
        ],
      },
    }
    const bounded = buildChristmasDecor(kit, fakeHome)
    expect(bounded.object.children).toHaveLength(0)
    kit.dispose()
  })
})
