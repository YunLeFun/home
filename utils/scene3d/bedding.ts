import * as THREE from 'three'
import type { BeddingFormId, BeddingSkinId } from '~/types'
import { BEDDING_FORMS, BEDDING_SKINS, type BeddingFormMeta, type BeddingSkinMeta } from '~/constants/bedding'
import type { Kit } from './kit'
import { PALETTE } from './kit'

export { BEDDING_FORMS, BEDDING_SKINS }
export type { BeddingFormMeta, BeddingSkinMeta }

export const pillowOffset = 0.22
export const pillowDepth = 0.36

export type ConcreteBeddingSkinId = Exclude<BeddingSkinId, 'default'>

export interface BeddingController {
  defaultSkin: ConcreteBeddingSkinId
  explicitSkin: ConcreteBeddingSkinId | null
  applySkin: (skin: ConcreteBeddingSkinId) => void
}

type PlaidBand = readonly [start: number, width: number, color: string, alpha: number]

interface PlaidSpec {
  base: string
  foldBase: string
  bands: readonly PlaidBand[]
  foldBands: readonly PlaidBand[]
}

const PLAID_SPECS: Record<Exclude<ConcreteBeddingSkinId, 'warm-cream'>, PlaidSpec> = {
  'olive-tartan': {
    base: '#faf7ec',
    foldBase: '#f7f5e9',
    bands: [
      [14, 13, '#314663', 0.85],
      [37, 6, '#314663', 0.92],
      [57, 6, '#314663', 0.92],
      [101, 47, '#828f41', 0.66],
      [168, 14, '#8a995d', 0.53],
      [233, 41, '#847f75', 0.4],
      [310, 58, '#354e68', 0.8],
      [397, 8, '#243951', 0.87],
      [417, 7, '#243951', 0.9],
      [457, 19, '#828652', 0.66],
    ],
    foldBands: [[0, 64, '#273b52', 0.75]],
  },
  'christmas-plaid': {
    base: '#f6efe0',
    foldBase: '#f7f2e7',
    bands: [
      [18, 56, '#9c2d2e', 0.78],
      [88, 10, '#e3be5c', 0.75],
      [118, 42, '#1e543c', 0.76],
      [178, 8, '#173f2d', 0.86],
      [226, 52, '#a93435', 0.72],
      [296, 12, '#f5eee0', 0.62],
      [330, 60, '#1f573d', 0.72],
      [408, 8, '#e3be5c', 0.72],
      [436, 44, '#8e2829', 0.82],
    ],
    foldBands: [[0, 52, '#8d2a2a', 0.68]],
  },
  'winter-frost': {
    base: '#eff5fb',
    foldBase: '#f4f8fc',
    bands: [
      [16, 44, '#6d94ba', 0.58],
      [78, 8, '#466c94', 0.78],
      [148, 52, '#a7c6e3', 0.52],
      [228, 12, '#ffffff', 0.65],
      [284, 58, '#5c84ad', 0.6],
      [364, 10, '#466c94', 0.72],
      [432, 46, '#9ec0df', 0.54],
    ],
    foldBands: [[0, 56, '#567da6', 0.58]],
  },
}

function drawPlaid(c: CanvasRenderingContext2D, spec: PlaidSpec, isFold: boolean) {
  c.fillStyle = isFold ? spec.foldBase : spec.base
  c.fillRect(0, 0, 512, 512)
  const bands = isFold ? spec.foldBands : spec.bands
  const step = isFold ? 128 : 512
  for (let axis = 0; axis < 2; axis++) {
    for (let offset = 0; offset < 512; offset += step) {
      for (const [start, width, color, alpha] of bands) {
        c.globalAlpha = alpha
        c.fillStyle = color
        c.fillRect(start + offset, 0, width, 512)
      }
    }
    c.translate(512, 0)
    c.rotate(Math.PI / 2)
  }
  c.globalAlpha = 0.12
  c.fillStyle = '#fff'
  for (let i = 0; i < 512; i += 4) {
    c.fillRect(i, 0, 1, 512)
    c.fillRect(0, i, 512, 1)
  }
  // Shadow the gaps between the warp and weft.
  c.globalAlpha = 0.055
  c.fillStyle = '#182334'
  for (let i = 2; i < 512; i += 4) {
    c.fillRect(i, 0, 1, 512)
    c.fillRect(0, i, 512, 1)
  }
}

/**
 * Create a duvet material for the requested fabric skin. Woven skins use
 * procedural canvas textures with subtle bump mapping; `warm-cream` stays solid.
 */
export function createBeddingMaterial(
  kit: Kit,
  skin: ConcreteBeddingSkinId,
  isFold: boolean,
  doubleSided = false,
): THREE.MeshStandardMaterial {
  if (skin === 'warm-cream') {
    return kit.material(isFold ? PALETTE.duvetFold : PALETTE.duvet, {
      roughness: 0.95,
      ...(doubleSided ? { side: THREE.DoubleSide } : {}),
    })
  }
  const spec = PLAID_SPECS[skin]
  const fabric = kit.canvasTexture(512, 512, c => drawPlaid(c, spec, isFold))
  fabric.wrapS = fabric.wrapT = THREE.RepeatWrapping
  const material = kit.ownMaterial('#ffffff', {
    map: fabric,
    roughness: 0.94,
    ...(doubleSided ? { side: THREE.DoubleSide } : {}),
  })
  material.bumpMap = fabric
  material.bumpScale = 0.0045
  return material
}

function applyPatternUVs(geometry: THREE.BufferGeometry, width: number, depth: number, offsetZ: number, tileSize: number) {
  const pos = geometry.getAttribute('position')
  const uv = geometry.getAttribute('uv')
  if (!uv)
    return
  for (let i = 0; i < pos.count; i++)
    uv.setXY(i, (pos.getX(i) + width * 0.5) / tileSize, (pos.getZ(i) + offsetZ + depth * 0.5) / tileSize)
  uv.needsUpdate = true
}

// A rounded box has no interior vertices on its flat faces. Subdivide the
// fabric so a local rise can fade out before reaching the edges of the bed.
export function makeDuvet(
  kit: Kit,
  w: number,
  d: number,
  options: { skin?: BeddingSkinId, form?: BeddingFormId } = {},
) {
  const form: BeddingFormId = options.form ?? 'neat'
  const initialSkin: ConcreteBeddingSkinId = options.skin && options.skin !== 'default' ? options.skin : 'warm-cream'
  const seam = form === 'folded' ? d * 0.62 : d * 0.38 - 0.02
  const quiltDepth = form === 'folded' ? d * 0.34 : d * 0.62
  const foldDepth = form === 'folded' ? d * 0.28 : 0.22
  const foldY = form === 'folded' ? 0.665 : 0.6
  const foldStart = form === 'folded' ? seam + 0.03 : seam - 0.15
  const materialCache = new Map<string, THREE.MeshStandardMaterial>()

  function getMaterial(skin: ConcreteBeddingSkinId, isFold: boolean) {
    const key = `${skin}:${isFold}`
    let mat = materialCache.get(key)
    if (!mat) {
      mat = createBeddingMaterial(kit, skin, isFold, false)
      materialCache.set(key, mat)
    }
    return mat
  }

  function panel(width: number, height: number, depth: number, y: number, start: number, isFold: boolean) {
    const geometry = kit.track(new THREE.BoxGeometry(width, height, depth, Math.ceil(width / 0.033), 6, Math.ceil(depth / 0.028)))
    const positions = geometry.getAttribute('position')
    const radius = height * 0.46
    const inner = new THREE.Vector3(width, height, depth).multiplyScalar(0.5).addScalar(-radius)
    const min = inner.clone().negate()
    const p = new THREE.Vector3()
    const center = new THREE.Vector3()
    const raised = positions.clone()
    const offsetZ = start + depth / 2 - d / 2
    for (let i = 0; i < positions.count; i++) {
      p.fromBufferAttribute(positions, i)
      center.copy(p).clamp(min, inner)
      p.sub(center).setLength(radius).add(center)

      if (form === 'draped') {
        const x = p.x
        const z = p.z + offsetZ
        const ripple = 0.012 * Math.sin(x * 11 + z * 5) + 0.008 * Math.cos(z * 14 - x * 7)
        const sideOverhang = Math.max(0, Math.abs(x) - (width * 0.46))
        const footOverhang = Math.max(0, z - (d * 0.46))
        const drape = (sideOverhang + footOverhang) * 0.65
        p.y += ripple + (isFold ? 0.015 : 0) - drape
      }

      positions.setXYZ(i, p.x, p.y, p.z)

      // Draw the fold up to the shoulders, even on a longer double bed.
      const x = p.x + w * pillowOffset
      const across = 1 - THREE.MathUtils.smoothstep(Math.abs(x), 0.2, Math.min(0.43, w * 0.28))
      const distance = start + depth / 2 + p.z
      const pull = (seam - 0.795) * across * (1 - THREE.MathUtils.smoothstep(distance, seam, d - 0.3))
      const z = distance - pull
      const lift = form === 'folded'
        ? across * 0.045 * Math.sin((distance / d) * Math.PI)
        : across * (0.264 - 0.11 * THREE.MathUtils.smoothstep(z, 0.77, 1.1))
          * (1 - THREE.MathUtils.smoothstep(z, 1.14, 1.49))
      raised.setXYZ(i, p.x, p.y + lift, p.z - pull)
    }
    geometry.setAttribute('position', raised)
    geometry.computeVertexNormals()
    geometry.morphAttributes.normal = [geometry.getAttribute('normal').clone()]
    geometry.setAttribute('position', positions)
    geometry.computeVertexNormals()
    geometry.morphAttributes.position = [raised]
    applyPatternUVs(geometry, width, depth, offsetZ, isFold ? 0.315 : 0.455)
    return kit.mesh(geometry, getMaterial(initialSkin, isFold), 0, y, offsetZ)
  }

  const quilt = panel(
    form === 'folded' ? w - 0.06 : w - 0.02,
    form === 'folded' ? 0.16 : 0.13,
    quiltDepth,
    form === 'folded' ? 0.585 : 0.56,
    seam,
    false,
  )
  const fold = panel(
    form === 'folded' ? w - 0.1 : w + 0.01,
    form === 'folded' ? 0.11 : 0.09,
    foldDepth,
    foldY,
    foldStart,
    true,
  )

  function tuck(amount: number) {
    quilt.morphTargetInfluences![0] = amount
    fold.morphTargetInfluences![0] = amount
  }

  function applySkin(skin: ConcreteBeddingSkinId) {
    quilt.material = getMaterial(skin, false)
    fold.material = getMaterial(skin, true)
  }

  return { quilt, fold, tuck, applySkin }
}
