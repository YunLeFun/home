import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { makeDuvet } from '~/utils/scene3d/bedding'
import { Kit } from '~/utils/scene3d/kit'
import { furnishMaster } from '~/utils/scene3d/master.mjs'
import {
  clampSmartBedFraction,
  sampleSmartBedCollider,
  solveSmartBedResidentPose,
} from '~/utils/scene3d/smart-bed'

describe('master bedroom motorized smart bed', () => {
  it('builds articulated backrest, actuators, LED strip, and clamps tilt while preserving duvet morph targets', () => {
    const kit = new Kit()
    kit.canvasTexture = () => kit.track(new THREE.CanvasTexture({} as HTMLCanvasElement))
    const root = new THREE.Group()
    const bed = new THREE.Group()

    const { quilt, fold } = makeDuvet(kit, 1.5, 2)
    bed.add(quilt, fold)

    const view: {
      furnitureObjects: Map<string, THREE.Object3D>
      nearestPlanWall: () => string
      renderer: { extensions: { has: () => boolean } }
      smartBedFraction: number
      setSmartBedFraction?: (fraction: number) => void
    } = {
      furnitureObjects: new Map<string, THREE.Object3D>([['home-bedroom-a-bed', bed]]),
      nearestPlanWall: () => 'wall-0',
      renderer: { extensions: { has: () => false } },
      smartBedFraction: 0,
    }

    furnishMaster(THREE, view, kit, root)

    const backrest = bed.getObjectByName('SmartBedBackrest')
    const actuatorL = bed.getObjectByName('SmartBedActuatorL')
    const actuatorR = bed.getObjectByName('SmartBedActuatorR')
    const pistonL = bed.getObjectByName('SmartBedPistonL')
    const led = bed.getObjectByName('SmartBedControlLed') as THREE.Mesh

    expect(backrest).toBeDefined()
    expect(actuatorL).toBeDefined()
    expect(actuatorR).toBeDefined()
    expect(pistonL).toBeDefined()
    expect(led).toBeDefined()
    expect(typeof view.setSmartBedFraction).toBe('function')

    // Bedding morph targets remain intact after splitting the mattress.
    expect(bed.children.filter(c => (c as THREE.Mesh).morphTargetInfluences)).toHaveLength(2)

    expect(quilt.name).toBe('橄榄蓝格棉被')
    expect(fold.name).toBe('藏蓝小格翻边')
    for (const part of [quilt, fold]) {
      const { morphAttributes } = part.geometry
      expect(morphAttributes.position).toHaveLength(2)
      expect(morphAttributes.normal).toHaveLength(2)
      expect(part.morphTargetDictionary).toEqual({ tucked: 0, seatedRise: 1 })
      expect(part.morphTargetInfluences).toEqual([0, 0])

      const base = part.geometry.getAttribute('position')
      const seated = morphAttributes.position![1]!
      const collar: number[] = []
      const knees: number[] = []
      const foot: number[] = []
      for (let i = 0; i < base.count; i++) {
        const x = base.getX(i)
        const z = base.getZ(i) + part.position.z
        const dy = seated.getY(i) - base.getY(i)
        if (Math.abs(x + 0.3) < 0.1 && z > -0.35 && z < -0.15)
          collar.push(dy)
        if (Math.abs(x + 0.3) < 0.05 && Math.abs(z - 0.29) < 0.05)
          knees.push(dy)
        if (z > 0.85)
          foot.push(Math.abs(dy))
      }
      expect(collar.length).toBeGreaterThan(0)
      expect(Math.min(...collar)).toBeGreaterThan(0.05)
      expect(Math.max(...collar)).toBeGreaterThan(0.08)
      expect(Math.max(...collar)).toBeLessThan(0.16)
      if (part === quilt) {
        expect(Math.max(...knees)).toBeGreaterThan(0.07)
        expect(Math.max(...knees)).toBeLessThan(0.13)
        expect(foot.length).toBeGreaterThan(0)
        expect(Math.max(...foot)).toBeLessThan(0.02)
      }
      part.morphTargetInfluences![0] = 0.65
    }
    view.setSmartBedFraction!(1)
    for (const part of [quilt, fold])
      expect(part.morphTargetInfluences).toEqual([0.65, 1])

    // Flat state clamps negative input to 0.
    view.setSmartBedFraction!(-0.5)
    for (const part of [quilt, fold])
      expect(part.morphTargetInfluences).toEqual([0.65, 0])
    expect(backrest!.rotation.x).toBe(0)
    const flatPistonLen = pistonL!.scale.y
    const ledMat = led.material as THREE.MeshStandardMaterial
    expect(ledMat.emissiveIntensity).toBe(0)

    // Raised state clamps >1 input to 1, lifts -Z head end (+rotation.x), extends pistons, lights LED.
    view.setSmartBedFraction!(1.4)
    expect(backrest!.rotation.x).toBeGreaterThan(0.75)
    expect(backrest!.rotation.x).toBeLessThanOrEqual(0.85)
    expect(pistonL!.scale.y).toBeGreaterThan(flatPistonLen)
    expect(ledMat.emissiveIntensity).toBeGreaterThan(1)

    kit.dispose()
  })

  it('solves collision-free resident poses and clamps smart bed fractions', () => {
    const base = { baseY: 0.59, baseZ: 0.0186, baseSlope: 0.31, scale: 0.58 }
    expect(clampSmartBedFraction(Number.NaN)).toBe(0)
    expect(clampSmartBedFraction(-0.5)).toBe(0)
    expect(clampSmartBedFraction(1.4)).toBe(1)

    const flat = solveSmartBedResidentPose({ ...base, fraction: 0 })
    expect(flat.fraction).toBe(0)
    expect(flat.angle).toBe(0)
    expect(flat.posY).toBe(base.baseY)
    expect(flat.posZ).toBe(base.baseZ)
    expect(flat.slope).toBe(base.baseSlope)
    expect(flat.hipFlex).toBe(0)
    expect(flat.kneeFlex).toBe(0)
    expect(flat.hairPush).toBe(0)

    expect(solveSmartBedResidentPose({ ...base, fraction: -0.5 })).toEqual(flat)

    const mid = solveSmartBedResidentPose({ ...base, fraction: 0.5 })
    const full = solveSmartBedResidentPose({ ...base, fraction: 1 })
    expect(solveSmartBedResidentPose({ ...base, fraction: 1.4 })).toEqual(full)

    const headWorld = (pose: ReturnType<typeof solveSmartBedResidentPose>) => {
      const sinS = Math.sin(pose.slope)
      const cosS = Math.cos(pose.slope)
      const my = 1.13
      const mz = -0.13
      return {
        y: pose.posY + base.scale * (my * sinS + mz * cosS),
        z: pose.posZ + base.scale * (-my * cosS + mz * sinS),
      }
    }

    const headFlat = headWorld(flat)
    const headMid = headWorld(mid)
    const headFull = headWorld(full)
    expect(mid.slope).toBeGreaterThan(flat.slope)
    expect(full.slope).toBeGreaterThan(mid.slope)
    expect(headMid.y).toBeGreaterThan(headFlat.y)
    expect(headFull.y).toBeGreaterThan(headMid.y)
    expect(mid.hairPush).toBeGreaterThan(0)
    expect(full.hairPush).toBeGreaterThan(mid.hairPush)

    const spheres = [
      { my: 0.488, mz: -0.10, r: 0.10 * base.scale, cushion: 0 },
      { my: 0.72, mz: -0.14, r: 0.11 * base.scale, cushion: 0 },
      { my: 1.128, mz: -0.13, r: 0.24 * base.scale, cushion: 0.01 },
      { my: 1.318, mz: -0.10, r: 0.20 * base.scale, cushion: 0.01 },
    ]
    for (const pose of [mid, full]) {
      const sinS = Math.sin(pose.slope)
      const cosS = Math.cos(pose.slope)
      for (const sp of spheres) {
        const wy = pose.posY + base.scale * (sp.my * sinS + sp.mz * cosS)
        const wz = pose.posZ + base.scale * (-sp.my * cosS + sp.mz * sinS)
        const sample = sampleSmartBedCollider(wy, wz, pose.fraction)
        expect(sample.sdDeck).toBeGreaterThanOrEqual(sp.r - 0.002)
        expect(sample.sdPillow).toBeGreaterThanOrEqual(sp.r - sp.cushion - 0.002)
        expect(sample.sdLower).toBeGreaterThanOrEqual(sp.r - 0.002)
        expect(sample.sdHeadboard).toBeGreaterThanOrEqual(sp.r - 0.002)
      }
    }
  })
})
