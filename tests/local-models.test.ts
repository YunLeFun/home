import { BoxGeometry, Mesh, MeshBasicMaterial, Scene } from 'three'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  formatFileSize,
  isLocalModelId,
  LOCAL_MODEL_ID_PREFIX,
  MAX_LOCAL_MODEL_BYTES,
  sanitizeModelName,
  validateLocalModelFile,
} from '~/utils/local-models'

function createMinimalGlbBytes(version = 2): Uint8Array {
  const json = JSON.stringify({
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name: 'TinyRoom' }],
  })
  const encoder = new TextEncoder()
  const rawJson = encoder.encode(json)
  const paddedLen = Math.ceil(rawJson.byteLength / 4) * 4
  const totalLen = 12 + 8 + paddedLen
  const buffer = new ArrayBuffer(totalLen)
  const view = new DataView(buffer)
  view.setUint32(0, 0x46546C67, true)
  view.setUint32(4, version, true)
  view.setUint32(8, totalLen, true)
  view.setUint32(12, paddedLen, true)
  view.setUint32(16, 0x4E4F534A, true)
  const out = new Uint8Array(buffer)
  out.set(rawJson, 20)
  for (let i = rawJson.byteLength; i < paddedLen; i += 1)
    out[20 + i] = 0x20
  return out
}

describe('local 3D model helpers and validation', () => {
  it('validates GLB magic/version and self-contained GLTF files while rejecting external URIs', () => {
    const validGlb = createMinimalGlbBytes(2)
    expect(validateLocalModelFile('my-cozy-room.glb', validGlb)).toEqual({
      ok: true,
      format: 'glb',
      defaultName: 'my-cozy-room',
    })

    const badVersion = createMinimalGlbBytes(1)
    expect(validateLocalModelFile('old.glb', badVersion).ok).toBe(false)
    expect(validateLocalModelFile('broken.glb', new Uint8Array([1, 2, 3, 4])).ok).toBe(false)
    expect(validateLocalModelFile('empty.glb', new Uint8Array(0)).ok).toBe(false)
    expect(validateLocalModelFile('room.obj', validGlb).ok).toBe(false)

    const oversized = { byteLength: MAX_LOCAL_MODEL_BYTES + 1 } as Uint8Array
    expect(validateLocalModelFile('huge.glb', oversized).ok).toBe(false)

    const inlineGltf = new TextEncoder().encode(JSON.stringify({
      asset: { version: '2.0' },
      buffers: [{ uri: 'data:application/octet-stream;base64,AAAA', byteLength: 3 }],
      images: [{ uri: 'data:image/png;base64,AAAA' }],
    }))
    expect(validateLocalModelFile('inline.gltf', inlineGltf)).toEqual({
      ok: true,
      format: 'gltf',
      defaultName: 'inline',
    })

    const externalBinGltf = new TextEncoder().encode(JSON.stringify({
      asset: { version: '2.0' },
      buffers: [{ uri: 'scene.bin', byteLength: 100 }],
    }))
    const externalRes = validateLocalModelFile('external.gltf', externalBinGltf)
    expect(externalRes.ok).toBe(false)
    if (!externalRes.ok)
      expect(externalRes.error).toContain('.glb')
  })

  it('formats sizes, sanitizes model names, and identifies local model ids', () => {
    expect(isLocalModelId(`${LOCAL_MODEL_ID_PREFIX}abc`)).toBe(true)
    expect(isLocalModelId(LOCAL_MODEL_ID_PREFIX)).toBe(false)
    expect(isLocalModelId('my-home')).toBe(false)

    expect(formatFileSize(0)).toBe('0 B')
    expect(formatFileSize(512)).toBe('512 B')
    expect(formatFileSize(2048)).toBe('2.0 KB')
    expect(formatFileSize(3 * 1024 * 1024)).toBe('3.0 MB')

    expect(sanitizeModelName('  我的   3D 小家  ')).toBe('我的 3D 小家')
    expect(sanitizeModelName('   ')).toBe('我的 3D 小家')
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('parses an exported GLB and single-file GLTF cleanly with GLTFLoader', async () => {
    vi.stubGlobal('ProgressEvent', Event)
    vi.stubGlobal('FileReader', class {
      result: string | ArrayBuffer | null = null
      onloadend: (() => void) | null = null
      async readAsArrayBuffer(blob: Blob) {
        this.result = await blob.arrayBuffer()
        this.onloadend?.()
      }

      async readAsDataURL(blob: Blob) {
        const bytes = Buffer.from(await blob.arrayBuffer())
        const mime = blob.type || 'application/octet-stream'
        this.result = `data:${mime};base64,${bytes.toString('base64')}`
        this.onloadend?.()
      }
    })

    const scene = new Scene()
    const box = new Mesh(new BoxGeometry(2, 1.5, 2), new MeshBasicMaterial({ color: '#9fcbf3' }))
    box.name = 'RoomBox'
    scene.add(box)

    const exporter = new GLTFExporter()
    const glbBuffer = await new Promise<ArrayBuffer>((resolve, reject) => {
      exporter.parse(scene, result => resolve(result as ArrayBuffer), reject, { binary: true })
    })
    const glbValidation = validateLocalModelFile('tiny-house.glb', new Uint8Array(glbBuffer))
    expect(glbValidation.ok).toBe(true)
    const parsedGlb = await new GLTFLoader().parseAsync(glbBuffer, '')
    expect(parsedGlb.scene.getObjectByName('RoomBox')).toBeDefined()

    const gltfJson = await new Promise<Record<string, unknown>>((resolve, reject) => {
      exporter.parse(scene, result => resolve(result as Record<string, unknown>), reject, { binary: false })
    })
    const bytes = new TextEncoder().encode(JSON.stringify(gltfJson))
    const validation = validateLocalModelFile('tiny-house.gltf', bytes)
    expect(validation.ok).toBe(true)

    const parsed = await new GLTFLoader().parseAsync(new TextDecoder().decode(bytes), '')
    expect(parsed.scene.getObjectByName('RoomBox')).toBeDefined()
  })
})
