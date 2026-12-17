import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Box3, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { expect, it } from 'vitest'
import releaseLock from '../models/vehicles/ninebot-fz3-110/asset.json'
import { createFz3 } from '../models/vehicles/ninebot-fz3-110/model'

it('lets the rider mount accessories independently without shifting the saddle or handlebars', () => {
  const base = createFz3({ variant: 'base', detail: 'mobile' })
  const custom = createFz3({ variant: 'custom', detail: 'mobile', accessories: { phoneMount: false } })
  expect(custom.root.getObjectByName('PhoneMount')).toBeUndefined()
  expect(custom.root.getObjectByName('Windscreen')).toBeDefined()
  expect(custom.root.getObjectByName('Backrest')).toBeDefined()
  for (const name of ['Saddle', 'GripL', 'GripR']) {
    const bounds = (bike: typeof base) => {
      bike.root.updateMatrixWorld()
      return new Box3().setFromObject(bike.root.getObjectByName(name)!, true)
    }
    expect(bounds(custom)).toEqual(bounds(base))
  }
  const rear = custom.root.getObjectByName('RearWheel')!
  const front = custom.root.getObjectByName('FrontWheel')!
  const centre = rear.getWorldPosition(new Vector3())
  custom.steering.rotation.y = 0.2
  expect(front.getWorldPosition(new Vector3()).x).toBeGreaterThan(0)
  expect(rear.getWorldPosition(new Vector3())).toEqual(centre)
})

it('round trips all four locked GLBs with grounded wheels and removable parts', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'home-fz3-'))
  try {
    const output = execFileSync(process.execPath, ['models/vehicles/ninebot-fz3-110/export.ts', dir], {
      encoding: 'utf8',
    })
    // With Node 24.22.3, x64 differs from the arm64 release in 14 near-zero
    // floats (max delta 1.39e-17). Keep an exact digest check on each CPU.
    const lock = structuredClone(releaseLock)
    if (process.arch === 'x64') {
      const custom = lock.assets.find(asset => asset.assetId === 'yunbot-01-custom-standard')!
      custom.sha256 = 'f7e2b1bf3a1416b2341685bfdd7a4e920b0f5ae6ba261a566f8cf1282d18ec36'
    }
    expect(JSON.parse(output)).toEqual(lock)
    expect(JSON.parse(readFileSync(join(dir, 'asset.json'), 'utf8'))).toEqual(lock)
    expect(lock.assets).toHaveLength(4)
    for (const asset of lock.assets) {
      const bytes = readFileSync(join(dir, asset.assetId + '.glb'))
      expect(asset.assetId).toBe(`yunbot-01-${asset.variant}-${asset.detail}`)
      // The GLB JSON chunk includes names and extras visible to model viewers.
      const metadata = bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12))
      expect(metadata).not.toMatch(/ninebot|九号|fz3/i)
      expect(bytes.byteLength).toBe(asset.bytes)
      expect(createHash('sha256').update(bytes).digest('hex')).toEqual(asset.sha256)
      const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '')
      expect(scene.getObjectByName('yunbot_01')?.getObjectByName('YunbotEmblem')).toBeDefined()
      scene.updateMatrixWorld()
      for (const name of ['PhoneMount', 'Backrest', 'PassengerSeat', 'Windscreen']) {
        expect(Boolean(scene.getObjectByName(name))).toBe(asset.variant === 'custom')
      }
      for (const name of ['FrontWheel', 'RearWheel']) {
        const wheel = scene.getObjectByName(name)!
        expect(wheel.getWorldPosition(new Vector3()).y).toBeCloseTo(wheel.userData.radius, 5)
        expect(new Box3().setFromObject(wheel, true).min.y).toBeCloseTo(0, 2)
      }
      expect(asset.bytes).toBeLessThan(asset.detail === 'mobile' ? 1_000_000 : 3_000_000)
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}, 30000)
