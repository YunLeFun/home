import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { MASTER_WARDROBE, PHOTO_LABELS } from '~/constants/furniture'
import { HOME_TEMPLATES } from '~/constants/home'
import { SCENE3D_TEMPLATES } from '~/constants/scene3d'
import { compileCustomFloorplan, exportHomeToFloorplanJson } from '~/utils/floorplan'
import { buildFurniture } from '~/utils/scene3d/furniture'
import { Kit } from '~/utils/scene3d/kit'
import { computeMasterWardrobeLayout } from '~/utils/scene3d/master-wardrobe'
import { furnishMaster } from '~/utils/scene3d/master.mjs'

function makeTargets(kit: Kit) {
  return {
    sky: kit.track(new THREE.MeshBasicMaterial()),
    cloud: kit.track(new THREE.MeshBasicMaterial()),
    beams: [],
  }
}

function getMasterWardrobeSpec() {
  const spec = SCENE3D_TEMPLATES['my-home'].furniture.find(item => item.id === MASTER_WARDROBE.id)
  if (!spec)
    throw new Error(`Missing ${MASTER_WARDROBE.id} in my-home template`)
  return spec
}

function ancestorNamed(object: THREE.Object3D, names: readonly string[]): string | null {
  let node: THREE.Object3D | null = object
  while (node) {
    if (names.includes(node.name))
      return node.name
    node = node.parent
  }
  return null
}

function raycastBay(root: THREE.Object3D, x: number, y = 1.2) {
  root.updateMatrixWorld(true)
  const raycaster = new THREE.Raycaster(new THREE.Vector3(x, y, 2), new THREE.Vector3(0, 0, -1))
  const hits = raycaster.intersectObject(root, true)
  const hit = hits[0]
  return hit
    ? ancestorNamed(hit.object, ['WardrobeSlidingDoorLeft', 'WardrobeSlidingDoorRight', 'WardrobeInterior', 'WardrobeCarcass'])
    : null
}

describe('master bedroom sliding wardrobe', () => {
  it('keeps metadata, template spec, floorplan round-trip, and furnishMaster in sync without drift', () => {
    const spec = getMasterWardrobeSpec()
    expect(spec.kind).toBe('wardrobe')
    expect(spec.variant).toBe('fitted')
    expect({ w: spec.w, d: spec.d, h: spec.h }).toEqual(MASTER_WARDROBE.size)
    expect(PHOTO_LABELS[MASTER_WARDROBE.id]).toBe(MASTER_WARDROBE.label)

    const kit = new Kit()
    try {
      const built = buildFurniture(kit, spec, makeTargets(kit))
      expect(built.door).toBeDefined()
      for (const name of [
        'WardrobeCarcass',
        'WardrobeInterior',
        'WardrobeUpperCupboards',
        'WardrobeSlidingTracks',
        'WardrobeSlidingDoorLeft',
        'WardrobeSlidingDoorRight',
        '五层开放端架',
      ]) {
        expect(built.object.getObjectByName(name), name).toBeDefined()
      }

      const childCountBefore = built.object.children.length
      const leftDoorBefore = built.object.getObjectByName('WardrobeSlidingDoorLeft')
      const rightDoorBefore = built.object.getObjectByName('WardrobeSlidingDoorRight')

      const root = new THREE.Group()
      const view = {
        furnitureObjects: new Map<string, THREE.Object3D>([[MASTER_WARDROBE.id, built.object]]),
        nearestPlanWall: () => 'wall-0',
        renderer: { extensions: { has: () => false } },
        smartBedFraction: 0,
      }
      furnishMaster(THREE, view, kit, root)

      // furnishMaster must leave the single-source sliding wardrobe completely untouched.
      expect(built.object.children).toHaveLength(childCountBefore)
      expect(built.object.getObjectByName('WardrobeSlidingDoorLeft')).toBe(leftDoorBefore)
      expect(built.object.getObjectByName('WardrobeSlidingDoorRight')).toBe(rightDoorBefore)
    }
    finally {
      kit.dispose()
    }

    const exported = exportHomeToFloorplanJson(HOME_TEMPLATES['my-home'], SCENE3D_TEMPLATES['my-home'])
    const recompiled = compileCustomFloorplan(exported)
    expect(recompiled.ok, recompiled.ok ? '' : recompiled.errors.join('; ')).toBe(true)
    if (recompiled.ok) {
      const roundTripped = recompiled.scene3d.furniture.find(item => item.id === MASTER_WARDROBE.id)
      expect(roundTripped?.variant).toBe('fitted')
      expect(roundTripped?.w).toBeCloseTo(MASTER_WARDROBE.size.w)
      expect(roundTripped?.d).toBeCloseTo(MASTER_WARDROBE.size.d)
      expect(roundTripped?.h).toBeCloseTo(MASTER_WARDROBE.size.h)
    }
  })

  it('respects footprint bounds, track separation, upper clearance, and shelf separation', () => {
    const spec = getMasterWardrobeSpec()
    const { w, d, h } = MASTER_WARDROBE.size
    const kit = new Kit()
    try {
      const { object } = buildFurniture(kit, spec, makeTargets(kit))
      object.updateMatrixWorld(true)

      const fullBox = new THREE.Box3().setFromObject(object)
      expect(fullBox.min.x).toBeGreaterThanOrEqual(-w / 2 - 0.01)
      expect(fullBox.max.x).toBeLessThanOrEqual(w / 2 + 0.01)
      expect(fullBox.min.y).toBeGreaterThanOrEqual(-0.005)
      expect(fullBox.max.y).toBeLessThanOrEqual(h + 0.03)
      expect(fullBox.min.z).toBeGreaterThanOrEqual(-d / 2 - 0.01)
      expect(fullBox.max.z).toBeLessThanOrEqual(d / 2 + 0.015)

      const frontBox = new THREE.Box3().setFromObject(object.getObjectByName('WardrobeSlidingDoorLeft')!)
      const rearBox = new THREE.Box3().setFromObject(object.getObjectByName('WardrobeSlidingDoorRight')!)
      expect(frontBox.min.z).toBeGreaterThan(rearBox.max.z)

      const upperBox = new THREE.Box3().setFromObject(object.getObjectByName('WardrobeUpperCupboards')!)
      expect(upperBox.min.y).toBeGreaterThanOrEqual(frontBox.max.y - 0.005)
      expect(upperBox.min.y).toBeGreaterThanOrEqual(rearBox.max.y - 0.005)

      const endBox = new THREE.Box3().setFromObject(object.getObjectByName('五层开放端架')!)
      expect(endBox.max.x).toBeLessThan(frontBox.min.x)
      expect(endBox.max.x).toBeLessThan(rearBox.min.x)
    }
    finally {
      kit.dispose()
    }
  })

  it('cycles bypass sliding doors through closed, open-left, open-right, and reduced-motion close', () => {
    const spec = getMasterWardrobeSpec()
    const layout = computeMasterWardrobeLayout(spec.w, spec.d, spec.h)
    const leftBayX = (layout.innerLeftX + layout.innerCenterX) / 2
    const rightBayX = (layout.innerCenterX + layout.innerRightX) / 2
    const kit = new Kit()
    try {
      const { object, door } = buildFurniture(kit, spec, makeTargets(kit))
      const leftDoor = object.getObjectByName('WardrobeSlidingDoorLeft')!
      const rightDoor = object.getObjectByName('WardrobeSlidingDoorRight')!

      // Closed state blocks both bays.
      expect(object.userData.wardrobeDoorState).toBe('closed')
      expect(raycastBay(object, leftBayX)).toBe('WardrobeSlidingDoorLeft')
      expect(raycastBay(object, rightBayX)).toBe('WardrobeSlidingDoorRight')

      // 1st toggle -> open-left: front door slides right within opening, exposing left bay.
      door!.toggle()
      expect(object.userData.wardrobeDoorState).toBe('open-left')
      expect(door!.step(0.5, false)).toBe(true)
      expect(door!.step(0.016, false)).toBe(false)
      const leftOpenBox = new THREE.Box3().setFromObject(leftDoor)
      const rightClosedBox = new THREE.Box3().setFromObject(rightDoor)
      expect(leftOpenBox.min.x).toBeGreaterThanOrEqual(layout.innerLeftX)
      expect(leftOpenBox.max.x).toBeLessThanOrEqual(layout.innerRightX)
      expect(leftOpenBox.min.z).toBeGreaterThan(rightClosedBox.max.z)
      expect(raycastBay(object, leftBayX)).toBe('WardrobeInterior')
      expect(raycastBay(object, rightBayX)).toBe('WardrobeSlidingDoorLeft')

      // 2nd toggle -> open-right: left door returns left, right door slides left behind it, exposing right bay.
      door!.toggle()
      expect(object.userData.wardrobeDoorState).toBe('open-right')
      expect(door!.step(0.5, false)).toBe(true)
      expect(door!.step(0.016, false)).toBe(false)
      const leftReturnedBox = new THREE.Box3().setFromObject(leftDoor)
      const rightOpenBox = new THREE.Box3().setFromObject(rightDoor)
      expect(rightOpenBox.min.x).toBeGreaterThanOrEqual(layout.innerLeftX)
      expect(rightOpenBox.max.x).toBeLessThanOrEqual(layout.innerRightX)
      expect(leftReturnedBox.min.z).toBeGreaterThan(rightOpenBox.max.z)
      expect(raycastBay(object, leftBayX)).toBe('WardrobeSlidingDoorLeft')
      expect(raycastBay(object, rightBayX)).toBe('WardrobeInterior')

      // 3rd toggle -> closed with reducedMotion snaps immediately and stops stepping.
      door!.toggle()
      expect(object.userData.wardrobeDoorState).toBe('closed')
      expect(door!.step(0, true)).toBe(true)
      expect(door!.step(0.016, false)).toBe(false)
      expect(raycastBay(object, leftBayX)).toBe('WardrobeSlidingDoorLeft')
      expect(raycastBay(object, rightBayX)).toBe('WardrobeSlidingDoorRight')
    }
    finally {
      kit.dispose()
    }
  })
})
