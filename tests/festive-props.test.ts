import * as THREE from 'three'
import { describe, expect, it, vi } from 'vitest'
import { Kit } from '~/utils/scene3d/kit'
import { festiveBell, festiveInstances, giftBox, pineGreenery, satinBow, velvetBow } from '~/utils/scene3d/props/festive'
import { createRainfield, createSnowfield } from '~/utils/scene3d/props/particles'

describe('shared festive 3D props', () => {
  it('builds reusable snowfields with raycasting disabled and respects reducedMotion', () => {
    const kit = new Kit()
    const rectSnow = createSnowfield(kit, {
      bounds: { x0: -2, x1: 2, z0: -2, z1: 2 },
      height: 3,
      count: 40,
    })
    const radialSnow = createSnowfield(kit, {
      radial: { minRadius: 0.2, maxRadius: 1.5 },
      height: 2.5,
      count: 30,
    })

    const hits: THREE.Intersection[] = []
    const raycaster = new THREE.Raycaster()
    rectSnow.object.raycast(raycaster, hits)
    radialSnow.object.raycast(raycaster, hits)
    expect(hits).toHaveLength(0)

    const before = rectSnow.object.geometry.attributes.position!.array.slice()
    rectSnow.update(0.5, 1.0, true)
    expect(rectSnow.object.geometry.attributes.position!.array).toEqual(before)

    rectSnow.update(0.5, 1.0, false)
    expect(rectSnow.object.geometry.attributes.position!.array).not.toEqual(before)

    radialSnow.update(0.25, 0.8, false)
    expect(radialSnow.object.geometry.attributes.position!.count).toBe(30)
    kit.dispose()
  })

  it('animates non-interactive rain, freezes it for reduced motion and releases resources', () => {
    const kit = new Kit()
    const rain = createRainfield(kit, {
      bounds: { x0: -2, x1: 2, z0: -2, z1: 2 },
      height: 3,
    })
    const { object } = rain
    expect(object).toBeInstanceOf(THREE.LineSegments)
    const hits: THREE.Intersection[] = []
    object.raycast(new THREE.Raycaster(), hits)
    expect(hits).toHaveLength(0)

    const positions = object.geometry.attributes.position!
    expect(positions.count).toBe(440)
    const before = positions.array.slice()
    rain.update(0.1, 1, true)
    expect(positions.array).toEqual(before)
    rain.update(0.1, 1, false)
    expect(positions.array).not.toEqual(before)
    rain.update(1, 2, false)
    for (let i = 0; i < positions.count; i += 2) {
      expect(positions.getY(i)).toBeGreaterThanOrEqual(0)
      expect(positions.getY(i)).toBeLessThanOrEqual(3)
    }

    const geometryDisposed = vi.spyOn(object.geometry, 'dispose')
    const materialDisposed = vi.spyOn(object.material as THREE.LineBasicMaterial, 'dispose')
    kit.dispose()
    expect(geometryDisposed).toHaveBeenCalledOnce()
    expect(materialDisposed).toHaveBeenCalledOnce()
  })

  it('builds bows, gift boxes, bells, instances, and greenery and disposes cleanly', () => {
    const kit = new Kit()
    const group = new THREE.Group()
    const red = kit.material('#d13b34')
    const gold = kit.material('#eab749')

    group.add(satinBow(kit, red, 1))
    group.add(velvetBow(kit, 1.2))
    group.add(giftBox(kit, { w: 0.2, h: 0.16, d: 0.18, paper: red, ribbon: gold }))
    group.add(festiveBell(kit, gold, gold, 1.1))
    festiveInstances(kit, group, kit.sphere(0.02, 8, 6), gold, [new THREE.Matrix4().setPosition(0, 0.2, 0)])

    const path = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.5, 0, 0),
      new THREE.Vector3(0, -0.1, 0),
      new THREE.Vector3(0.5, 0, 0),
    ])
    pineGreenery(kit, group, path, false)

    expect(group.children.length).toBeGreaterThanOrEqual(6)
    kit.dispose()
  })
})
