import asset from '../scripts/xiaoyun/asset.json'
import { readFileSync } from 'node:fs'
import type { Mesh } from 'three'
import { Color, MeshBasicMaterial, PointLight, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { expect, it, vi } from 'vitest'
import { makeDuvet } from '~/utils/scene3d/bedding'
import { Kit } from '~/utils/scene3d/kit'
import { resolveHomeLayout } from '~/utils/scene3d/layout'
import { loadResident } from '~/utils/scene3d/resident'

function mockResidentModel() {
  const bytes = readFileSync(`public/scene/xiaoyun-${asset.version}.glb`)
  // Mock only the network so parsing uses the application's decoder configuration.
  return vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementationOnce(function (this: GLTFLoader) {
    return this.parseAsync(Uint8Array.from(bytes).buffer, '')
  })
}

it('tints cel and ink once per frame, falls off with lamp distance and restores the daytime palette', async () => {
  const loader = mockResidentModel()
  const guest = await loadResident()
  try {
    const materials = new Set<MeshBasicMaterial>()
    guest.root.traverse((part) => {
      const material = (part as Mesh).material
      if (material instanceof MeshBasicMaterial)
        materials.add(material)
    })
    expect(materials.size).toBeGreaterThanOrEqual(2)
    const original = [...materials].map(m => m.color.clone())
    const colors = () => [...materials].map(m => m.color.clone())
    const night = new Color('#697fa9')
    guest.setLighting(night)
    const dark = colors()
    expect(dark).toEqual(original.map(color => color.clone().multiply(night)))
    const lamp = new PointLight('#ffcb8c', 2.35, 2.8)
    guest.root.getObjectByName('head')!.getWorldPosition(lamp.position)
    guest.setLighting(night, lamp)
    const warm = colors()
    expect(warm[0]!.r).toBeGreaterThan(dark[0]!.r)
    guest.setLighting(night, lamp)
    expect(colors()).toEqual(warm)
    lamp.position.x += lamp.distance + 1
    guest.setLighting(night, lamp)
    expect(colors()).toEqual(dark)
    guest.setLighting(new Color('#ffffff'))
    expect(colors()).toEqual(original)
  }
  finally {
    loader.mockRestore()
    guest.dispose()
  }
})

it('rests on the rotated bed, breathes under the fold and wakes without retaining the sleeping pose', async () => {
  const loader = mockResidentModel()
  const kit = new Kit()
  const guest = await loadResident()
  try {
    const home = resolveHomeLayout('my-home')
    const bed = home.furniture.find(f => f.kind === 'bed')!
    const { quilt, fold, tuck } = makeDuvet(kit, bed.w!, bed.d!)
    const duvets = new Map([[bed.id, tuck]])
    const pose = (state: 'awake' | 'sleep' | 'warm', time: number) => {
      guest.update(home, bed.roomId, state, undefined, time, 0.5, duvets)
      guest.root.updateMatrixWorld(true)
    }
    const bone = (name: string) => guest.root.getObjectByName(name)!.getWorldPosition(new Vector3())
    const face = guest.root.getObjectByName('Expression') as Mesh
    const eye = () => face.morphTargetInfluences![face.morphTargetDictionary!.blinkLeft!]
    pose('awake', 1)
    const upright = bone('head')
    pose('sleep', 0)
    expect(eye()).toBe(1)
    const head = bone('head')
    expect(head.y).toBeGreaterThan(0.68)
    expect(head.y).toBeLessThan(0.86)
    expect(head.x - bone('leftFoot').x).toBeGreaterThan(0.4)
    const low = fold.morphTargetInfluences![0]!
    const chest = bone('chest')
    pose('sleep', 2.3)
    expect(bone('chest').y).toBeGreaterThan(chest.y)
    expect(fold.morphTargetInfluences![0]).toBeGreaterThan(low)
    expect(quilt.morphTargetInfluences![0]).toBe(fold.morphTargetInfluences![0])
    pose('sleep', 0)
    expect(bone('head').distanceTo(head)).toBeLessThan(1e-6)
    pose('warm', 0)
    expect(eye()).toBeLessThan(0.01)
    pose('awake', 1)
    expect(bone('head').distanceTo(upright)).toBeLessThan(1e-6)
  }
  finally {
    loader.mockRestore()
    guest.dispose()
    kit.dispose()
  }
})

it('animates procedural walk gait on the GLB rig and restores awake/sleep poses cleanly', async () => {
  const loader = mockResidentModel()
  const guest = await loadResident()
  try {
    const home = resolveHomeLayout('my-home')
    const duvets = new Map<string, (amount: number) => void>()
    const boneLocalToRoot = (name: string) => {
      guest.root.updateMatrixWorld(true)
      const wp = guest.root.getObjectByName(name)!.getWorldPosition(new Vector3())
      return guest.root.worldToLocal(wp)
    }

    guest.update(home, 'home-living', 'awake', undefined, 1, 0.5, duvets)
    const awakeHead = boneLocalToRoot('head')

    guest.update(home, 'home-living', 'awake', undefined, 1, 0.5, duvets, {
      x: 1.2,
      z: -0.5,
      yaw: 0.75,
      blend: 0.7,
      phase: Math.PI / 2,
    })
    expect(guest.root.position.x).toBeCloseTo(1.2, 5)
    expect(guest.root.position.z).toBeCloseTo(-0.5, 5)
    expect(guest.root.rotation.y).toBeCloseTo(0.75, 5)

    const leftFootA = boneLocalToRoot('leftFoot')
    const rightFootA = boneLocalToRoot('rightFoot')
    const leftHandA = boneLocalToRoot('leftHand')
    const rightHandA = boneLocalToRoot('rightHand')
    // At phase = pi/2, sin = 1 so left leg swings forward (+Z) and right leg swings back (-Z).
    expect(leftFootA.z).toBeGreaterThan(rightFootA.z)
    // Arms swing opposite to legs.
    expect(leftHandA.z).toBeLessThan(rightHandA.z)

    // At phase = 3*pi/2, legs and arms invert.
    guest.update(home, 'home-living', 'awake', undefined, 1, 0.5, duvets, {
      x: 1.2,
      z: -0.5,
      yaw: 0.75,
      blend: 0.7,
      phase: (Math.PI * 3) / 2,
    })
    const leftFootB = boneLocalToRoot('leftFoot')
    const rightFootB = boneLocalToRoot('rightFoot')
    expect(rightFootB.z).toBeGreaterThan(leftFootB.z)

    // At phase = 0, cos > 0 so left knee bends backward (foot Z behind knee Z).
    guest.update(home, 'home-living', 'awake', undefined, 1, 0.5, duvets, {
      x: 1.2,
      z: -0.5,
      yaw: 0,
      blend: 0.7,
      phase: 0,
    })
    const leftKneePos = boneLocalToRoot('leftLowerLeg')
    const leftFootBend = boneLocalToRoot('leftFoot')
    expect(leftFootBend.z).toBeLessThan(leftKneePos.z)

    // Exiting walk mode cleanly restores exact awake pose with zero residual tilt.
    guest.update(home, 'home-living', 'awake', undefined, 1, 0.5, duvets)
    expect(boneLocalToRoot('head').distanceTo(awakeHead)).toBeLessThan(1e-6)
  }
  finally {
    loader.mockRestore()
    guest.dispose()
  }
})

it('animates jump, landing cushion, sit, and interact reach poses and restores awake pose', async () => {
  const loader = mockResidentModel()
  const guest = await loadResident()
  try {
    const home = resolveHomeLayout('my-home')
    const duvets = new Map<string, (amount: number) => void>()
    const boneLocalToRoot = (name: string) => {
      guest.root.updateMatrixWorld(true)
      const wp = guest.root.getObjectByName(name)!.getWorldPosition(new Vector3())
      return guest.root.worldToLocal(wp)
    }

    guest.update(home, 'home-living', 'awake', undefined, 1, 0.5, duvets)
    const awakeHead = boneLocalToRoot('head')

    // Idle standing reference
    guest.update(home, 'home-living', 'awake', undefined, 1, 0.5, duvets, {
      x: 0,
      z: 0,
      y: 0,
      yaw: 0,
      blend: 0,
      phase: 0,
    })
    const idleHipsY = boneLocalToRoot('hips').y
    const idleLeftHandY = boneLocalToRoot('leftHand').y
    const idleRightHandZ = boneLocalToRoot('rightHand').z

    // Airborne jump pose lifts root.y, raises arms outward/upward, and bends knees backward.
    guest.update(home, 'home-living', 'awake', undefined, 1, 0.5, duvets, {
      x: 0,
      z: 0,
      y: 0.45,
      yaw: 0,
      blend: 0,
      phase: 0,
      air: 1,
      airVy: 1.5,
    })
    expect(guest.root.position.y).toBeCloseTo(0.475, 5)
    expect(boneLocalToRoot('leftHand').y).toBeGreaterThan(idleLeftHandY)
    expect(boneLocalToRoot('leftFoot').z).toBeLessThan(boneLocalToRoot('leftLowerLeg').z)

    // Landing cushion lowers hips smoothly.
    guest.update(home, 'home-living', 'awake', undefined, 1, 0.5, duvets, {
      x: 0,
      z: 0,
      y: 0,
      yaw: 0,
      blend: 0,
      phase: 0,
      land: 1,
    })
    expect(boneLocalToRoot('hips').y).toBeLessThan(idleHipsY)

    // Reach gesture raises right hand forward.
    guest.update(home, 'home-living', 'awake', undefined, 1, 0.5, duvets, {
      x: 0,
      z: 0,
      y: 0,
      yaw: 0,
      blend: 0,
      phase: 0,
      interact: 0.5,
    })
    expect(boneLocalToRoot('rightHand').z).toBeGreaterThan(idleRightHandZ)

    // Seated pose extends thighs forward and keeps shins below knees.
    guest.update(home, 'home-living', 'awake', undefined, 1, 0.5, duvets, {
      x: 0.5,
      z: 0.5,
      y: 0.2,
      yaw: Math.PI / 2,
      blend: 0,
      phase: 0,
      posture: 'sit',
    })
    expect(guest.root.position.y).toBeCloseTo(0.2, 5)
    expect(boneLocalToRoot('leftLowerLeg').z).toBeGreaterThan(boneLocalToRoot('leftUpperLeg').z)
    expect(boneLocalToRoot('leftFoot').y).toBeLessThan(boneLocalToRoot('leftLowerLeg').y)

    // Returning to awake restores baseline head position with zero residual pose.
    guest.update(home, 'home-living', 'awake', undefined, 1, 0.5, duvets)
    expect(boneLocalToRoot('head').distanceTo(awakeHead)).toBeLessThan(1e-6)
  }
  finally {
    loader.mockRestore()
    guest.dispose()
  }
})


