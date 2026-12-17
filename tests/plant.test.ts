import { Box3, MeshBasicMaterial } from 'three'
import { expect, it } from 'vitest'
import { SCENE3D_TEMPLATES } from '~/constants/scene3d'
import { buildFurniture } from '~/utils/scene3d/furniture'
import { Kit } from '~/utils/scene3d/kit'

it.each([undefined, 'tall', 'bush'] as const)('keeps soil above the solid pot cap for %s plants', (variant) => {
  const kit = new Kit()
  const material = kit.track(new MeshBasicMaterial())
  try {
    const plant = SCENE3D_TEMPLATES['my-home'].furniture.find(item => item.id === 'home-balcony-plant')!
    const { object } = buildFurniture(kit, { ...plant, variant }, {
      sky: material,
      cloud: material,
      beams: [],
    })
    const [pot, soil, foliage] = object.children
    const cap = new Box3().setFromObject(pot!).max.y
    const fill = new Box3().setFromObject(soil!)
    expect(fill.min.y).toBeLessThan(cap)
    expect(fill.max.y - cap).toBeGreaterThan(0.001)
    if (variant !== 'bush') {
      for (const leaf of foliage!.children)
        expect(new Box3().setFromObject(leaf).min.y).toBeLessThan(fill.max.y)
    }
  }
  finally {
    kit.dispose()
  }
})
