import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { HOME_TEMPLATES } from '~/constants/home'
import { normalizeFurnitureEdits } from '~/utils/home'
import { BEDDING_FORMS, BEDDING_SKINS, createBeddingMaterial, makeDuvet } from '~/utils/scene3d/bedding'
import { buildFurniture } from '~/utils/scene3d/furniture'
import { Kit } from '~/utils/scene3d/kit'
import { moveFurnitureEdit, poseOf, resolveHomeLayout, styleFurnitureEdit } from '~/utils/scene3d/layout'

describe('bedding skins and forms', () => {
  it('supports every concrete skin and all duvet forms while preserving tuck morph target', () => {
    const kit = new Kit()
    kit.canvasTexture = () => kit.track(new THREE.CanvasTexture({} as HTMLCanvasElement))

    for (const skin of BEDDING_SKINS) {
      if (skin.id === 'default')
        continue
      const quiltMat = createBeddingMaterial(kit, skin.id, false)
      const foldMat = createBeddingMaterial(kit, skin.id, true)
      expect(quiltMat).toBeInstanceOf(THREE.MeshStandardMaterial)
      expect(foldMat).toBeInstanceOf(THREE.MeshStandardMaterial)
      if (skin.id === 'warm-cream')
        expect(quiltMat.map).toBeNull()
      else
        expect(quiltMat.map).toBeTruthy()
    }

    for (const form of BEDDING_FORMS) {
      const { quilt, fold, tuck, applySkin } = makeDuvet(kit, 1.5, 2.0, { skin: 'christmas-plaid', form: form.id })
      expect(quilt.geometry.morphAttributes.position).toHaveLength(1)
      expect(fold.geometry.morphAttributes.position).toHaveLength(1)
      tuck(0.8)
      expect(quilt.morphTargetInfluences![0]).toBeCloseTo(0.8)
      expect(fold.morphTargetInfluences![0]).toBeCloseTo(0.8)
      applySkin('winter-frost')
      applySkin('warm-cream')
    }

    kit.dispose()
  })

  it('persists skin and form edits independently of pose and clears cleanly', () => {
    const template = HOME_TEMPLATES['my-home']
    const bedId = 'home-bedroom-a-bed'

    const styled = styleFurnitureEdit('my-home', [], bedId, { skin: 'christmas-plaid', form: 'folded' })
    expect(styled).toEqual([{ id: bedId, skin: 'christmas-plaid', form: 'folded' }])

    const normalized = normalizeFurnitureEdits(styled, template)
    expect(normalized).toEqual(styled)

    const resolved = resolveHomeLayout('my-home', normalized)
    const bed = resolved.furniture.find(item => item.id === bedId)!
    expect(bed.skin).toBe('christmas-plaid')
    expect(bed.form).toBe('folded')

    // Moving and returning to original pose preserves style override.
    const moved = moveFurnitureEdit('my-home', styled, bedId, { ...poseOf(bed), x: bed.x + 0.1 })
    expect(moved[0]).toMatchObject({ id: bedId, skin: 'christmas-plaid', form: 'folded' })
    const returned = moveFurnitureEdit('my-home', moved, bedId, poseOf(bed))
    expect(returned).toEqual([{ id: bedId, skin: 'christmas-plaid', form: 'folded' }])

    // Resetting skin to 'default' removes skin key; invalid edits remain rejected.
    const clearedSkin = styleFurnitureEdit('my-home', returned, bedId, { skin: 'default' })
    expect(clearedSkin).toEqual([{ id: bedId, form: 'folded' }])
    expect(normalizeFurnitureEdits([{ id: bedId, skin: 'unknown' }], template)).toEqual([])
  })

  it('produces identical base duvet geometry for implicit and explicit neat master bed', () => {
    const kit = new Kit()
    kit.canvasTexture = () => kit.track(new THREE.CanvasTexture({} as HTMLCanvasElement))
    const targets = {
      sky: kit.track(new THREE.MeshBasicMaterial()),
      cloud: kit.track(new THREE.MeshBasicMaterial()),
      beams: [],
    }
    const baseSpec = resolveHomeLayout('my-home').furniture.find(item => item.id === 'home-bedroom-a-bed')!
    const implicitBed = buildFurniture(kit, { ...baseSpec, form: undefined }, targets, undefined, true)
    const explicitNeatBed = buildFurniture(kit, { ...baseSpec, form: 'neat' }, targets, undefined, true)
    const explicitDrapedBed = buildFurniture(kit, { ...baseSpec, form: 'draped' }, targets, undefined, false)

    const implicitDuvet = implicitBed.object.children.find(child => child instanceof THREE.Mesh && child.geometry.morphAttributes.position?.length) as THREE.Mesh
    const explicitNeatDuvet = explicitNeatBed.object.children.find(child => child instanceof THREE.Mesh && child.geometry.morphAttributes.position?.length) as THREE.Mesh
    const explicitDrapedDuvet = explicitDrapedBed.object.children.find(child => child instanceof THREE.Mesh && child.geometry.morphAttributes.position?.length) as THREE.Mesh
    expect(implicitDuvet).toBeDefined()
    expect(explicitNeatDuvet).toBeDefined()
    expect(explicitDrapedDuvet).toBeDefined()
    expect(explicitNeatDuvet.geometry.attributes.position!.array).toEqual(implicitDuvet.geometry.attributes.position!.array)
    expect(explicitDrapedDuvet.geometry.attributes.position!.array).not.toEqual(implicitDuvet.geometry.attributes.position!.array)
    kit.dispose()
  })
})
