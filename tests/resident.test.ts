import asset from '../scripts/xiaoyun/asset.json'
import { readFileSync } from 'node:fs'
import type { Mesh, SkinnedMesh } from 'three'
import { Color, MeshBasicMaterial, PointLight, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { expect, it, vi } from 'vitest'
import { makeDuvet } from '~/utils/scene3d/bedding'
import { Kit } from '~/utils/scene3d/kit'
import { resolveHomeLayout } from '~/utils/scene3d/layout'
import { loadResident } from '~/utils/scene3d/resident'
import { sampleSmartBedCollider } from '~/utils/scene3d/smart-bed'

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

it('prevents clipping against the motorized smart bed in sleep, warm, and walk lie modes', async () => {
  const loader = mockResidentModel()
  const kit = new Kit()
  const guest = await loadResident()
  try {
    const home = resolveHomeLayout('my-home')
    const bed = home.furniture.find(f => f.id === 'home-bedroom-a-bed')!
    const { tuck } = makeDuvet(kit, bed.w!, bed.d!)
    const duvets = new Map([[bed.id, tuck]])

    const groups = {
      head: ['Expression', 'Cheeks', 'Ears', 'Crown', 'Parting', 'Forelock'],
      hair: ['Waterfall', 'Tail_center', 'Cascade_left', 'Cascade_right', 'Wave_left', 'Wave_right'],
      torso: ['Blouse', 'Sailor', 'Waist', 'Skirt', 'Bloomers', 'Neck'],
      legs: ['leftLeg', 'rightLeg', 'leftSocks', 'rightSocks', 'leftMaryJane', 'rightMaryJane'],
    }
    const tmp = new Vector3()
    const audit = (fraction: number) => {
      guest.root.updateMatrixWorld(true)
      const results: Record<string, { deck: number, pillow: number, lower: number, board: number }> = {}
      for (const [group, names] of Object.entries(groups)) {
        let minDeck = Infinity
        let minPillow = Infinity
        let minLower = Infinity
        let minBoard = Infinity
        for (const name of names) {
          const mesh = guest.root.getObjectByName(name) as SkinnedMesh | undefined
          if (!mesh?.isSkinnedMesh)
            continue
          mesh.skeleton.update()
          const pos = mesh.geometry.getAttribute('position')
          for (let i = 0; i < pos.count; i++) {
            tmp.fromBufferAttribute(pos, i)
            mesh.applyBoneTransform(i, tmp)
            tmp.applyMatrix4(mesh.matrixWorld)
            guest.root.worldToLocal(tmp)
            const s = sampleSmartBedCollider(tmp.y, tmp.z, fraction)
            if (s.sdDeck < minDeck)
              minDeck = s.sdDeck
            if (s.sdPillow < minPillow)
              minPillow = s.sdPillow
            if (s.sdLower < minLower)
              minLower = s.sdLower
            if (s.sdHeadboard < minBoard)
              minBoard = s.sdHeadboard
          }
        }
        results[group] = { deck: minDeck, pillow: minPillow, lower: minLower, board: minBoard }
      }
      return results
    }
    const headWorldY = () => {
      guest.root.updateMatrixWorld(true)
      return guest.root.getObjectByName('head')!.getWorldPosition(new Vector3()).y
    }

    guest.update(home, bed.roomId, 'awake', undefined, 1, 0.5, duvets)
    const awakeHead = guest.root.getObjectByName('head')!.getWorldPosition(new Vector3())

    guest.update(home, bed.roomId, 'sleep', undefined, 0, 0.5, duvets, undefined, 0)
    const flatSleepHead = guest.root.getObjectByName('head')!.getWorldPosition(new Vector3())

    for (const mode of ['sleep', 'warm', 'walk-lie'] as const) {
      const updateAt = (fraction: number) => {
        if (mode === 'walk-lie') {
          guest.update(home, bed.roomId, 'awake', undefined, 0, 0.5, duvets, {
            x: 0,
            z: 0,
            yaw: 0,
            blend: 0,
            phase: 0,
            posture: 'lie',
            bed,
          }, fraction)
        }
        else {
          guest.update(home, bed.roomId, mode, undefined, 0, 0.5, duvets, undefined, fraction)
        }
      }

      updateAt(0)
      const headY0 = headWorldY()
      updateAt(0.5)
      const headYMid = headWorldY()
      updateAt(1)
      const headYFull = headWorldY()
      expect(headYMid).toBeGreaterThan(headY0)
      expect(headYFull).toBeGreaterThan(headYMid)

      for (const fraction of [0.25, 0.5, 0.75, 1]) {
        updateAt(fraction)
        const clearances = audit(fraction)
        for (const [group, c] of Object.entries(clearances)) {
          expect(c.deck, `${mode} f=${fraction} ${group} deck`).toBeGreaterThan(0)
          expect(c.lower, `${mode} f=${fraction} ${group} lower`).toBeGreaterThanOrEqual(0)
          expect(c.board, `${mode} f=${fraction} ${group} board`).toBeGreaterThan(0)
        }
        const pillowLimit = fraction === 1 ? -0.015 : -0.025
        expect(clearances.head!.pillow, `${mode} f=${fraction} head pillow`).toBeGreaterThanOrEqual(pillowLimit)
        expect(clearances.hair!.pillow, `${mode} f=${fraction} hair pillow`).toBeGreaterThanOrEqual(pillowLimit)
      }
    }

    guest.update(home, bed.roomId, 'sleep', undefined, 0, 0.5, duvets, undefined, 0)
    expect(guest.root.getObjectByName('head')!.getWorldPosition(new Vector3()).distanceTo(flatSleepHead)).toBeLessThan(1e-6)

    guest.update(home, bed.roomId, 'awake', undefined, 1, 0.5, duvets)
    expect(guest.root.getObjectByName('head')!.getWorldPosition(new Vector3()).distanceTo(awakeHead)).toBeLessThan(1e-6)
  }
  finally {
    loader.mockRestore()
    guest.dispose()
    kit.dispose()
  }
})


