import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { makeDuvet } from '~/utils/scene3d/bedding'
import {
  buildResidentDuvetColliders,
  DUVET_SIM_GRID,
  type MasterDuvetSim,
} from '~/utils/scene3d/duvet-sim'
import { Kit } from '~/utils/scene3d/kit'
import { furnishMaster } from '~/utils/scene3d/master.mjs'
import { sampleSmartBedCollider, SMART_BED_SPEC, solveSmartBedResidentPose } from '~/utils/scene3d/smart-bed'

function buildMasterBedFixture(form?: 'neat' | 'draped' | 'folded') {
  const kit = new Kit()
  kit.canvasTexture = () => kit.track(new THREE.CanvasTexture({} as HTMLCanvasElement))
  const root = new THREE.Group()
  const bed = new THREE.Group()
  if (form)
    bed.userData.beddingForm = form
  // Mirror production furniture.ts: draped master beds start from a neat base mesh before furnishMaster sculpts them.
  const baseForm = form === 'draped' ? 'neat' : form
  const { quilt, fold } = makeDuvet(kit, 1.5, 2.06, baseForm ? { form: baseForm } : undefined)
  bed.add(quilt, fold)

  const view: {
    furnitureObjects: Map<string, THREE.Object3D>
    nearestPlanWall: () => string
    renderer: { extensions: { has: () => boolean } }
    smartBedFraction: number
    setSmartBedFraction?: (fraction: number) => void
    masterDuvetSim?: MasterDuvetSim
  } = {
    furnitureObjects: new Map<string, THREE.Object3D>([['home-bedroom-a-bed', bed]]),
    nearestPlanWall: () => 'wall-0',
    renderer: { extensions: { has: () => false } },
    smartBedFraction: 0,
  }

  furnishMaster(THREE, view, kit, root)
  const lining = bed.getObjectByName('垂下的格纹被里') as THREE.Mesh
  const sim = view.masterDuvetSim!
  return { kit, bed, quilt, fold, lining, sim }
}

function measureBedLocalBounds(mesh: THREE.Mesh) {
  const pos = mesh.geometry.getAttribute('position')
  const oz = mesh.position.z
  const oy = mesh.position.y
  let minY = Infinity
  let maxY = -Infinity
  let minZ = Infinity
  let maxZ = -Infinity
  let hasNaN = false
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    const y = pos.getY(i) + oy
    const z = pos.getZ(i) + oz
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z))
      hasNaN = true
    if (y < minY)
      minY = y
    if (y > maxY)
      maxY = y
    if (z < minZ)
      minZ = z
    if (z > maxZ)
      maxZ = z
  }
  return { minY, maxY, minZ, maxZ, hasNaN }
}

describe('master bedroom duvet folding and proxy PBD cloth simulation', () => {
  it('defaults master bed to neat rectangular duvet without draped lining', () => {
    const { kit, lining, sim } = buildMasterBedFixture()
    try {
      expect(sim).toBeDefined()
      expect(sim.canFold).toBe(true)
      expect(sim.isFolded).toBe(false)
      expect(lining.visible).toBe(false)
    }
    finally {
      kit.dispose()
    }
  })

  it('folds and unfolds in 3 phases without mutating initial geometry or morph weights at construction', () => {
    const { kit, quilt, fold, lining, sim } = buildMasterBedFixture('draped')
    try {
      expect(sim).toBeDefined()
      expect(sim.canFold).toBe(true)
      expect(sim.isFolded).toBe(false)
      expect(sim.foldProgress).toBe(0)
      expect(sim.asleep).toBe(true)

      // Construction must leave morphTargetInfluences untouched for smart-bed morph tests.
      expect(quilt.morphTargetInfluences).toEqual([0, 0])
      expect(fold.morphTargetInfluences).toEqual([0, 0])
      expect(lining.visible).toBe(true)

      // Stage 1: fold to foot bundle.
      sim.setFoldTarget(1)
      expect(sim.isFolded).toBe(true)
      expect(sim.asleep).toBe(false)

      let prevProgress = 0
      let busy = true
      for (let frame = 0; frame < 140 && busy; frame++) {
        busy = sim.step({
          dt: 1 / 60,
          smartBedFraction: 0,
          tuckAmount: 0,
          residentBody: null,
          reducedMotion: false,
        })
        expect(sim.foldProgress).toBeGreaterThanOrEqual(prevProgress)
        prevProgress = sim.foldProgress
        const qb = measureBedLocalBounds(quilt)
        expect(qb.hasNaN).toBe(false)
      }

      expect(sim.foldProgress).toBe(1)
      expect(sim.asleep).toBe(true)
      expect(busy).toBe(false)
      expect(lining.visible).toBe(false)

      const foldedBounds = measureBedLocalBounds(quilt)
      const foldedCuffBounds = measureBedLocalBounds(fold)
      expect(foldedBounds.minZ).toBeGreaterThan(0.55)
      expect(foldedBounds.maxZ).toBeLessThanOrEqual(1.00)
      expect(foldedCuffBounds.maxZ).toBeLessThanOrEqual(1.00)
      expect(foldedBounds.minY).toBeGreaterThanOrEqual(0.53)
      // Morph weights are zeroed once sim owns vertex positions to avoid double deformation.
      expect(quilt.morphTargetInfluences).toEqual([0, 0])
      expect(fold.morphTargetInfluences).toEqual([0, 0])

      // Unfold smoothly back across the bed.
      sim.setFoldTarget(0)
      expect(sim.isFolded).toBe(false)
      busy = true
      for (let frame = 0; frame < 260 && busy; frame++) {
        busy = sim.step({
          dt: 1 / 60,
          smartBedFraction: 0,
          tuckAmount: 0,
          residentBody: null,
          reducedMotion: false,
        })
      }

      expect(sim.foldProgress).toBe(0)
      expect(sim.asleep).toBe(true)
      expect(lining.visible).toBe(true)
      const unfoldedBounds = measureBedLocalBounds(quilt)
      expect(unfoldedBounds.hasNaN).toBe(false)
      expect(unfoldedBounds.minZ).toBeLessThan(-0.15)

      // Reduced motion snaps fold immediately and enters sleep in a single step.
      sim.setFoldTarget(1)
      const rmBusy = sim.step({
        dt: 1 / 60,
        smartBedFraction: 0,
        tuckAmount: 0,
        residentBody: null,
        reducedMotion: true,
      })
      expect(rmBusy).toBe(false)
      expect(sim.foldProgress).toBe(1)
      expect(sim.asleep).toBe(true)
    }
    finally {
      kit.dispose()
    }
  })

  it('resolves proxy PBD collisions against the smart bed and resident body and auto-sleeps', () => {
    const { kit, quilt, sim } = buildMasterBedFixture()
    try {
      const scale = 0.58
      const basePosX = -1.5 * 0.22
      const basePosY = 0.59
      const basePosZ = -2.06 / 2 + 0.36 + 0.07 + 1.12 * scale * Math.cos(0.31)
      const poseAt = (fraction: number) => solveSmartBedResidentPose({
        baseY: basePosY,
        baseZ: basePosZ,
        baseSlope: 0.31,
        scale,
        fraction,
      })

      let body = buildResidentDuvetColliders(poseAt(0), basePosX, scale, 0.5)
      let busy = true
      for (let frame = 0; frame < 220 && busy; frame++) {
        const fraction = Math.min(1, frame / 35)
        body = buildResidentDuvetColliders(poseAt(fraction), basePosX, scale, 0.5)
        busy = sim.step({
          dt: 1 / 60,
          smartBedFraction: fraction,
          tuckAmount: 0.95,
          residentBody: body,
          reducedMotion: false,
        })
      }

      // Cloth must settle cleanly to sleep after smart bed lift completes.
      expect(busy).toBe(false)
      expect(sim.asleep).toBe(true)
      expect(measureBedLocalBounds(quilt).hasNaN).toBe(false)

      // Every proxy particle stays clear of the headboard and resident body spheres.
      const tolerance = 0.015
      const pad = 0.055
      for (let r = 0; r < DUVET_SIM_GRID.rows; r++) {
        for (let c = 0; c < DUVET_SIM_GRID.cols; c++) {
          const p = sim.getProxyParticle(c, r)
          expect(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z)).toBe(true)
          expect(p.z).toBeGreaterThanOrEqual(SMART_BED_SPEC.headboardFrontZ + pad - tolerance)
          for (const sp of body.spheres) {
            const dist = Math.hypot(p.x - sp.x, p.y - sp.y, p.z - sp.z)
            expect(dist).toBeGreaterThanOrEqual(sp.r + pad - tolerance)
          }
        }
      }

      // Impulse wakes sleeping cloth and converges back to sleep when stationary.
      sim.impulse(-0.33, 0.1, 0.35)
      expect(sim.asleep).toBe(false)
      let wokeBusy = sim.step({
        dt: 1 / 60,
        smartBedFraction: 1,
        tuckAmount: 0.95,
        residentBody: body,
        reducedMotion: false,
      })
      expect(wokeBusy).toBe(true)

      for (let frame = 0; frame < 180 && wokeBusy; frame++) {
        wokeBusy = sim.step({
          dt: 1 / 60,
          smartBedFraction: 1,
          tuckAmount: 0.95,
          residentBody: body,
          reducedMotion: false,
        })
      }
      expect(wokeBusy).toBe(false)
      expect(sim.asleep).toBe(true)
    }
    finally {
      kit.dispose()
    }
  })

  it('disables runtime folding when master bed is created in static folded edit form', () => {
    const kit = new Kit()
    kit.canvasTexture = () => kit.track(new THREE.CanvasTexture({} as HTMLCanvasElement))
    const root = new THREE.Group()
    const bed = new THREE.Group()
    bed.userData.beddingForm = 'folded'
    const { quilt, fold } = makeDuvet(kit, 1.5, 2.06, { form: 'folded' })
    bed.add(quilt, fold)
    const view: {
      furnitureObjects: Map<string, THREE.Object3D>
      nearestPlanWall: () => string
      renderer: { extensions: { has: () => boolean } }
      smartBedFraction: number
      masterDuvetSim?: MasterDuvetSim
    } = {
      furnitureObjects: new Map<string, THREE.Object3D>([['home-bedroom-a-bed', bed]]),
      nearestPlanWall: () => 'wall-0',
      renderer: { extensions: { has: () => false } },
      smartBedFraction: 0,
    }
    furnishMaster(THREE, view, kit, root)
    expect(view.masterDuvetSim?.canFold).toBe(false)
    expect(view.masterDuvetSim?.isFolded).toBe(true)
    kit.dispose()
  })

  it('covers raised resident from above, clears backrest during fold, refreshes bounds, and keeps breathing asleep', () => {
    const { kit, quilt, fold, sim } = buildMasterBedFixture()
    try {
      const scale = 0.58
      const basePosX = -1.5 * 0.22
      const basePosY = 0.59
      const basePosZ = -2.06 / 2 + 0.36 + 0.07 + 1.12 * scale * Math.cos(0.31)
      const poseFull = solveSmartBedResidentPose({
        baseY: basePosY,
        baseZ: basePosZ,
        baseSlope: 0.31,
        scale,
        fraction: 1,
      })
      const bodyFull = buildResidentDuvetColliders(poseFull, basePosX, scale, 0.5)

      // Resident enters an already-raised bed: rendered duvet must cover spheres from ABOVE.
      let busy = true
      for (let frame = 0; frame < 200 && busy; frame++) {
        busy = sim.step({
          dt: 1 / 60,
          smartBedFraction: 1,
          tuckAmount: 0.95,
          residentBody: bodyFull,
          reducedMotion: false,
        })
      }
      expect(sim.ownsMesh).toBe(true)
      expect(sim.asleep).toBe(true)
      expect(quilt.morphTargetInfluences).toEqual([0, 0])
      expect(fold.morphTargetInfluences).toEqual([0, 0])

      quilt.updateMatrixWorld(true)
      fold.updateMatrixWorld(true)
      // Check pelvis (index 1), knee (index 2), and shin (index 3) cover height via downward raycast on rendered meshes.
      for (const idx of [1, 2, 3]) {
        const sp = bodyFull.spheres[idx]!
        const raycaster = new THREE.Raycaster(
          new THREE.Vector3(sp.x, 2, sp.z),
          new THREE.Vector3(0, -1, 0),
        )
        const hits = raycaster.intersectObjects([quilt, fold], false)
        expect(hits.length, `ray hit for sphere ${idx}`).toBeGreaterThan(0)
        expect(hits[0]!.point.y, `upper cover Y for sphere ${idx}`).toBeGreaterThan(sp.y + sp.r * 0.5)
      }

      // Breathing-only updates must NOT wake the sim or force 60fps busy rendering.
      for (let frame = 0; frame < 20; frame++) {
        const breath = 0.5 - 0.5 * Math.cos((frame / 20) * Math.PI * 2)
        const breathBody = buildResidentDuvetColliders(poseFull, basePosX, scale, breath)
        const breathBusy = sim.step({
          dt: 1 / 60,
          smartBedFraction: 1,
          tuckAmount: 0.95 + 0.05 * breath,
          residentBody: breathBody,
          reducedMotion: false,
        })
        expect(breathBusy).toBe(false)
        expect(sim.asleep).toBe(true)
        expect(quilt.morphTargetInfluences).toEqual([0, 0])
      }

      // Folding while backrest is already raised must preserve deck clearance (no 11cm penetration).
      sim.setFoldTarget(1)
      let checkedMidFold = false
      for (let frame = 0; frame < 140; frame++) {
        const stillBusy = sim.step({
          dt: 1 / 60,
          smartBedFraction: 1,
          tuckAmount: 0,
          residentBody: null,
          reducedMotion: false,
        })
        if (!checkedMidFold && sim.foldProgress >= 0.22 && sim.foldProgress <= 0.30) {
          checkedMidFold = true
          for (const mesh of [quilt, fold]) {
            const pos = mesh.geometry.getAttribute('position')
            for (let i = 0; i < pos.count; i++) {
              const s = sampleSmartBedCollider(pos.getY(i) + mesh.position.y, pos.getZ(i) + mesh.position.z, 1)
              expect(s.sdDeck, `mid-fold ${mesh.name} deck clearance`).toBeGreaterThanOrEqual(-0.005)
            }
          }
        }
        if (!stillBusy)
          break
      }
      expect(checkedMidFold).toBe(true)
      expect(sim.foldProgress).toBe(1)

      // Refreshed bounding spheres must enclose every deformed vertex after folding.
      const pt = new THREE.Vector3()
      for (const mesh of [quilt, fold]) {
        const sphere = mesh.geometry.boundingSphere
        expect(sphere).not.toBeNull()
        const pos = mesh.geometry.getAttribute('position')
        for (let i = 0; i < pos.count; i++) {
          pt.fromBufferAttribute(pos, i)
          expect(pt.distanceTo(sphere!.center)).toBeLessThanOrEqual(sphere!.radius + 1e-4)
        }
      }
    }
    finally {
      kit.dispose()
    }
  })

  it('keeps raised cuff clear of resident face, protects unfolding body clearance, and has zero breathing drift', () => {
    const { kit, quilt, fold, sim } = buildMasterBedFixture()
    try {
      const scale = 0.58
      const basePosX = -1.5 * 0.22
      const basePosY = 0.59
      const basePosZ = -2.06 / 2 + 0.36 + 0.07 + 1.12 * scale * Math.cos(0.31)
      const poseAt = (fraction: number) => solveSmartBedResidentPose({
        baseY: basePosY,
        baseZ: basePosZ,
        baseSlope: 0.31,
        scale,
        fraction,
      })

      const bodyFull = buildResidentDuvetColliders(poseAt(1), basePosX, scale, 0)
      expect(bodyFull.head).toBeDefined()

      // Settle occupied raised bed.
      let busy = true
      for (let frame = 0; frame < 200 && busy; frame++) {
        busy = sim.step({
          dt: 1 / 60,
          smartBedFraction: 1,
          tuckAmount: 0.95,
          residentBody: bodyFull,
          reducedMotion: false,
        })
      }
      expect(sim.asleep).toBe(true)

      // 1) Raised duvet and cuff must stay strictly outside resident's head/face sphere.
      const head = bodyFull.head!
      for (const mesh of [quilt, fold]) {
        const pos = mesh.geometry.getAttribute('position')
        for (let i = 0; i < pos.count; i++) {
          const x = pos.getX(i)
          const y = pos.getY(i) + mesh.position.y
          const z = pos.getZ(i) + mesh.position.z
          const dist = Math.hypot(x - head.x, y - head.y, z - head.z)
          expect(dist, `${mesh.name} vertex ${i} head clearance`).toBeGreaterThanOrEqual(head.r - 1e-3)
        }
      }

      // 2) Full breathing cycle (0 -> 2π -> 0) must keep asleep and return with zero drift.
      const baselineFold = new Float32Array(fold.geometry.getAttribute('position').array)
      for (let frame = 1; frame <= 140; frame++) {
        const breath = 0.5 - 0.5 * Math.cos((frame / 140) * Math.PI * 2)
        const breathBody = buildResidentDuvetColliders(poseAt(1), basePosX, scale, breath)
        const breathBusy = sim.step({
          dt: 1 / 30,
          smartBedFraction: 1,
          tuckAmount: 0.95 + 0.05 * breath,
          residentBody: breathBody,
          reducedMotion: false,
        })
        expect(breathBusy).toBe(false)
        expect(sim.asleep).toBe(true)
      }
      const afterFold = fold.geometry.getAttribute('position').array as Float32Array
      let maxDrift = 0
      for (let i = 0; i < baselineFold.length; i++) {
        const d = Math.abs(afterFold[i]! - baselineFold[i]!)
        if (d > maxDrift)
          maxDrift = d
      }
      expect(maxDrift).toBeLessThan(1e-4)

      // 3) Unfolding over an occupied bed maintains pelvis/knee clearance around foldProgress = 0.25.
      for (const fraction of [0, 1]) {
        const body = buildResidentDuvetColliders(poseAt(fraction), basePosX, scale, 0)
        sim.setFoldTarget(1, true)
        sim.step({ dt: 1 / 60, smartBedFraction: fraction, tuckAmount: 0, residentBody: null, reducedMotion: true })
        sim.setFoldTarget(0)
        let checked = false
        for (let frame = 0; frame < 140; frame++) {
          const stillBusy = sim.step({
            dt: 1 / 60,
            smartBedFraction: fraction,
            tuckAmount: 0.95,
            residentBody: body,
            reducedMotion: false,
          })
          if (!checked && sim.foldProgress <= 0.30 && sim.foldProgress >= 0.20) {
            checked = true
            quilt.updateMatrixWorld(true)
            fold.updateMatrixWorld(true)
            for (const idx of [1, 2]) {
              const sp = body.spheres[idx]!
              const ray = new THREE.Raycaster(new THREE.Vector3(sp.x, 2, sp.z), new THREE.Vector3(0, -1, 0))
              const hits = ray.intersectObjects([quilt, fold], false)
              expect(hits.length, `unfold f=${fraction} sphere ${idx} hit`).toBeGreaterThan(0)
              expect(hits[0]!.point.y, `unfold f=${fraction} sphere ${idx} cover Y`).toBeGreaterThan(sp.y + sp.r * 0.4)
            }
          }
          if (!stillBusy)
            break
        }
        expect(checked).toBe(true)
      }
    }
    finally {
      kit.dispose()
    }
  })
})
