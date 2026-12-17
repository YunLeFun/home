import { createHash } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { createFz3 } from './model.ts'

const dest = process.argv[2]
if (!dest) throw new Error('Usage: node export.ts <output-directory>')
const out = resolve(dest)
await mkdir(out, { recursive: true })
// GLTFExporter reads its two untextured GLB chunks through the browser Blob API.
if (!globalThis.FileReader)
  Object.defineProperty(globalThis, 'FileReader', {
    value: class {
      result?: ArrayBuffer
      onloadend?: () => void
      async readAsArrayBuffer(blob: Blob) {
        this.result = await blob.arrayBuffer()
        this.onloadend?.()
      }
    },
  })
const assets = []
for (const variant of ['base', 'custom'] as const) {
  for (const detail of ['standard', 'mobile'] as const) {
    const { root } = createFz3({ variant, detail })
    const data = await new GLTFExporter().parseAsync(root, { binary: true, trs: true })
    if (!(data instanceof ArrayBuffer)) throw new Error('Expected GLB')
    const { scene } = await new GLTFLoader().parseAsync(data, '')
    for (const node of [
      'yunbot_01',
      'YunbotEmblem',
      'FrontWheel',
      'RearWheel',
      'Steering',
      'Dashboard',
      'TailLamp',
      ...(variant === 'custom' ? ['PassengerSeat', 'Windscreen', 'PhoneMount'] : []),
    ]) {
      if (!scene.getObjectByName(node)) throw new Error('Missing ' + node)
    }
    const bytes = new Uint8Array(data)
    const assetId = 'yunbot-01-' + variant + '-' + detail
    const sha256 = createHash('sha256').update(bytes).digest('hex')
    await writeFile(join(out, assetId + '.glb'), bytes)
    assets.push({ assetId, variant, detail, sha256, bytes: bytes.length })
  }
}
const manifest = JSON.stringify({ version: 2, assets }, null, 2) + '\n'
await writeFile(join(out, 'asset.json'), manifest)
process.stdout.write(manifest)
