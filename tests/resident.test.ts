import { readFileSync } from 'node:fs'
import type { Mesh } from 'three'
import { Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { expect, it, vi } from 'vitest'
import { makeDuvet } from '~/utils/scene3d/bedding'
import { Kit } from '~/utils/scene3d/kit'
import { resolveHomeLayout } from '~/utils/scene3d/layout'
import { loadResident } from '~/utils/scene3d/resident'

it('rests on the rotated bed, breathes under the fold and wakes without retaining the sleeping pose', async () => {
  const bytes = readFileSync('public/scene/xiaoyun.glb')
  const gltf = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '')
  const loader = vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockResolvedValueOnce(gltf)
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
