import * as THREE from 'three'
import { FURNITURE_KINDS } from '~/constants/furniture'
import type { FurnitureSpec } from '~/constants/scene3d'
import type { Kit } from './kit'

/** A glass enclosure. Origin is at the centre of the tray, facing +Z. */
export function buildShower(kit: Kit, spec: FurnitureSpec) {
  const defaults = FURNITURE_KINDS.shower.size
  const w = spec.w ?? defaults.w
  const d = spec.d ?? defaults.d
  const h = spec.h ?? defaults.h!
  const result = new THREE.Group()
  // Model once in metres and scale all fittings together for imported plans.
  const x = 0.48
  const z = 0.60
  const metal = kit.material('#45616e', { roughness: 0.31, metalness: 0.44 })
  const chrome = kit.material('#c7dbe0', { roughness: 0.26, metalness: 0.56 })
  const glass = kit.material('#88d8e3', { transparent: true, opacity: 0.23, roughness: 0.14, side: THREE.DoubleSide })
  glass.depthWrite = false
  const box = (width: number, height: number, depth: number, material: THREE.Material, px: number, py: number, pz: number) => {
    const mesh = kit.mesh(kit.roundedBox(width, height, depth, 0.008), material, px, py, pz, false)
    result.add(mesh)
    return mesh
  }
  box(1, 0.05, 1.24, kit.material('#e3f4f4'), 0, 0.025, 0)
  box(0.56, 0.006, 0.045, metal, 0, 0.053, -0.46)
  // Fixed screens, overlapping sliding panels, header and recessed handle.
  for (const side of [-x, x]) {
    box(0.012, 2.04, 1.2, glass, side, 1.08, 0)
    for (const end of [-z, z])
      box(0.024, 2.08, 0.024, metal, side, 1.07, end)
    for (const level of [0.06, 2.1])
      box(0.026, 0.032, 1.22, metal, side, level, 0)
  }
  for (const level of [0.06, 2.1])
    box(0.97, 0.032, 0.028, metal, 0, level, z)
  box(0.49, 2.02, 0.014, glass, 0.23, 1.08, z)
  box(0.49, 2.02, 0.014, glass, -0.23, 1.08, z - 0.025)
  box(0.016, 2.02, 0.018, chrome, 0.018, 1.08, z - 0.025)
  box(0.025, 0.30, 0.04, metal, -0.046, 1.05, z - 0.006)
  // Thermostatic bar, riser and rain head on the back wall.
  box(0.34, 0.055, 0.08, metal, -0.01, 1.02, -0.52)
  box(0.028, 0.99, 0.028, metal, 0, 1.51, -0.535)
  box(0.028, 0.028, 0.38, metal, 0, 2, -0.35)
  result.add(kit.mesh(kit.cylinder(0.145, 0.145, 0.04, 24), metal, 0, 1.968, -0.17))
  result.add(kit.mesh(kit.cylinder(0.132, 0.132, 0.012, 24), chrome, 0, 1.946, -0.17))
  box(0.16, 0.036, 0.32, chrome, 0.38, 1.30, -0.28)
  for (const [offset, color] of [[-0.34, '#75bdbb'], [-0.22, '#f2c27f']] as const) {
    result.add(kit.mesh(kit.cylinder(0.042, 0.042, 0.17, 12), kit.material(color), 0.38, 1.40, offset))
    box(0.04, 0.03, 0.04, chrome, 0.38, 1.50, offset)
  }
  result.scale.set(w, h / 2.12, d / 1.24)
  return result
}
