import * as THREE from 'three'
import type { Kit } from './kit'
import { PALETTE } from './kit'

export const pillowOffset = 0.22
export const pillowDepth = 0.36

// A rounded box has no interior vertices on its flat faces. Subdivide the
// fabric so a local rise can fade out before reaching the edges of the bed.
export function makeDuvet(kit: Kit, w: number, d: number) {
  const seam = d * 0.38 - 0.02
  function panel(width: number, height: number, depth: number, y: number, start: number, color: string) {
    const geometry = kit.track(new THREE.BoxGeometry(width, height, depth, Math.ceil(width / 0.033), 6, Math.ceil(depth / 0.028)))
    const positions = geometry.getAttribute('position')
    const radius = height * 0.46
    const inner = new THREE.Vector3(width, height, depth).multiplyScalar(0.5).addScalar(-radius)
    const min = inner.clone().negate()
    const p = new THREE.Vector3()
    const center = new THREE.Vector3()
    const raised = positions.clone()
    for (let i = 0; i < positions.count; i++) {
      p.fromBufferAttribute(positions, i)
      center.copy(p).clamp(min, inner)
      p.sub(center).setLength(radius).add(center)
      positions.setXYZ(i, p.x, p.y, p.z)

      // Draw the fold up to the shoulders, even on a longer double bed.
      const x = p.x + w * pillowOffset
      const across = 1 - THREE.MathUtils.smoothstep(Math.abs(x), 0.2, Math.min(0.43, w * 0.28))
      const distance = start + depth / 2 + p.z
      const pull = (seam - 0.795) * across * (1 - THREE.MathUtils.smoothstep(distance, seam, d - 0.3))
      const z = distance - pull
      const lift = across * (0.264 - 0.11 * THREE.MathUtils.smoothstep(z, 0.77, 1.1))
        * (1 - THREE.MathUtils.smoothstep(z, 1.14, 1.49))
      raised.setXYZ(i, p.x, p.y + lift, p.z - pull)
    }
    geometry.setAttribute('position', raised)
    geometry.computeVertexNormals()
    geometry.morphAttributes.normal = [geometry.getAttribute('normal').clone()]
    geometry.setAttribute('position', positions)
    geometry.computeVertexNormals()
    geometry.morphAttributes.position = [raised]
    return kit.mesh(geometry, kit.material(color, { roughness: 0.95 }), 0, y, start + depth / 2 - d / 2)
  }
  const quilt = panel(w - 0.02, 0.13, d * 0.62, 0.56, seam, PALETTE.duvet)
  const fold = panel(w + 0.01, 0.09, 0.22, 0.6, seam - 0.15, PALETTE.duvetFold)
  function tuck(amount: number) {
    quilt.morphTargetInfluences![0] = amount
    fold.morphTargetInfluences![0] = amount
  }
  return { quilt, fold, tuck }
}
