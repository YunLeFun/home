import * as THREE from 'three'
import type { FurnitureSpec } from '~/constants/scene3d'
import { FURNITURE_KINDS } from '~/constants/furniture'
import type { Kit } from './kit'

export function fixture(kit: Kit, spec: FurnitureSpec) {
  const size = FURNITURE_KINDS[spec.kind].size
  const w = spec.w ?? size.w
  const d = spec.d ?? size.d
  const h = spec.h ?? size.h ?? 1
  const object = new THREE.Group()
  const add = (width: number, height: number, depth: number, x: number, y: number, z: number, color: string, radius = 0.012) => {
    const material = color === 'glass' ? kit.material('#acd8df', { transparent: true, opacity: 0.25, roughness: 0.18 }) : kit.material(color)
    const mesh = kit.mesh(kit.roundedBox(width, height, depth, radius), material, x, y, z)
    object.add(mesh)
    return mesh
  }
  const metal = '#849ba5'
  const white = '#fffef5'
  const dark = '#283344'
  const wood = '#ad7350'
  const round = (r: number, depth: number, x: number, y: number, z: number, color: string) => {
    const part = kit.mesh(kit.cylinder(r, r, depth, 32), kit.material(color), x, y, z)
    part.rotation.x = Math.PI / 2
    object.add(part)
    return part
  }
  switch (spec.kind) {
    case 'bathtub':
      add(w, h, d, 0, h / 2, 0, white, 0.13)
      add(w * 0.89, 0.055, d * 0.78, 0, h, 0, '#aec6cb', 0.027)
      add(w * 0.84, 0.04, d * 0.7, 0, h + 0.013, 0, '#c6ebec')
      add(0.04, 0.23, 0.04, w * 0.45, h + 0.09, 0, metal)
      add(0.19, 0.04, 0.04, w * 0.45 - 0.07, h + 0.2, 0, metal)
      add(0.28, 0.04, 0.2, -w * 0.24, h + 0.04, d * 0.45, '#ddb285')
      add(0.28, 0.34, 0.04, -w * 0.24, h - 0.11, d * 0.54, '#ddb285')
      break
    case 'wardrobe':
      add(w, h, d, 0, h / 2, 0, wood, 0.026)
      for (const side of [-1, 1]) {
        add(w * 0.47, h - 0.1, 0.03, side * w * 0.245, h / 2, d / 2, spec.variant === 'plain' ? wood : '#f3ead9')
        add(0.02, 0.31, 0.04, side * 0.05, 1, d / 2 + 0.03, dark)
      }
      break
    case 'radiator':
      for (const y of [0.14, h - 0.06])
        add(w, 0.04, 0.04, 0, y, 0, metal)
      for (let i = 0; i < 12; i++)
        add(w / 14, h - 0.07, d, (i - 5.5) * w / 12, h / 2 + 0.03, 0, white, 0.025)
      break
    case 'tv-panel':
      add(w, h, d, 0, h / 2, 0, wood)
      for (const side of [-1, 1])
        add(w * 0.47, h * 0.72, 0.03, side * w * 0.246, h / 2, d / 2, '#e4c4a0')
      add(0.48, 0.15, 0.05, 0, h + 0.05, 0, dark)
      add(w * 0.85, w * 0.48, 0.06, 0, h + 0.1 + w * 0.24, 0, dark)
      add(w * 0.81, w * 0.44, 0.01, 0, h + 0.1 + w * 0.24, 0.034, '#334e68')
      break
    case 'moving-box':
      add(w, h, d, 0, h / 2, 0, '#c18e57')
      add(w + 0.006, 0.008, 0.06, 0, h, 0, '#edc485')
      add(w * 0.45, h * 0.34, 0.006, w * 0.15, h * 0.6, d / 2, '#ffefd0')
      for (let i = 0; i < 8; i++)
        add(i % 2 ? 0.009 : 0.004, 0.04, 0.004, w * (0.05 + i * 0.03), h * 0.6, d / 2 + 0.003, dark)
      break
    case 'sliding-door':
      for (const y of [0.025, h])
        add(w, 0.048, d, 0, y, 0, '#f3f7fa')
      for (const offset of [-0.48, -0.06]) {
        add(w * 0.41, h, 0.014, w * (offset + 0.21), h / 2, 0, 'glass')
        add(0.035, h, 0.04, w * offset, h / 2, 0, metal)
      }
      add(0.036, h, 0.04, w * 0.36, h / 2, 0, metal)
      add(0.024, 0.28, 0.08, w * 0.33, 1.1, 0.03, dark)
      break
    case 'washer':
      add(w, h, d, 0, h / 2, 0, '#e5e8eb', 0.028)
      add(w * 0.87, h * 0.12, 0.012, 0, h * 0.89, d / 2, metal)
      round(0.038, 0.03, -w * 0.22, h * 0.89, d / 2, white)
      round(w * 0.37, 0.04, 0, h * 0.46, d / 2, metal)
      round(w * 0.29, 0.05, 0, h * 0.46, d / 2, dark)
      round(w * 0.245, 0.012, 0, h * 0.46, d / 2 + 0.023, '#52657b')
      add(0.14, 0.054, 0.012, w * 0.22, h * 0.89, d / 2 + 0.01, dark)
      add(0.048, 0.014, 0.008, w * 0.25, h * 0.89, d / 2 + 0.018, '#86dfdb')
      object.add(kit.mesh(kit.torus(w * 0.229, 0.006, 1.45, 6, 24), kit.material('#9ebdcc'), 0, h * 0.46, d / 2 + 0.031).rotateZ(1.42))
      break
    case 'shower': {
      add(w, 0.03, d, 0, 0.015, 0, '#414352')
      add(0.3, 0.055, 0.12, -0.12, 1, -d / 2 + 0.1, metal)
      add(w * 0.6, 0.34, 0.32, w * 0.22, 2.03, -d / 2 + 0.14, white, 0.1)
      const hose = new THREE.CatmullRomCurve3([[-0.14, 1], [-0.14, 0.62], [-0.33, 0.56], [-0.31, 1.82]].map(([x, y]) => new THREE.Vector3(x, y, -d / 2 + 0.12)))
      object.add(kit.mesh(kit.custom('handheld-hose-' + d, () => new THREE.TubeGeometry(hose, 32, 0.012, 8, false)), kit.material(metal)))
      round(0.089, 0.04, -0.31, 1.82, -d / 2 + 0.13, dark).rotateX(0.45)
      break
    }
    case 'coffee-table': {
      const color = spec.variant === 'orange' ? '#f47233' : '#233879'
      add(w, 0.025, d, 0, h, 0, color)
      for (const side of [-1, 1])
        add(0.023, h, d, side * (w / 2 - 0.011), h / 2, 0, color)
      break
    }
    case 'desk': {
      const dual = spec.variant === 'dual'
      add(w, 0.055, d, 0, h, 0, dual ? '#51392c' : spec.variant === 'bare' ? wood : white)
      for (const side of [-1, 1]) {
        for (const back of [-1, 1])
          add(0.05, h, 0.05, side * (w / 2 - 0.06), h / 2, back * (d / 2 - 0.06), dual ? dark : wood)
        if (dual) {
          const x = side * w * 0.212
          add(0.06, 0.3, 0.05, x, h + 0.17, -0.1, dark)
          add(w * 0.41, 0.41, 0.05, x, h + 0.37, -0.1, '#1f2635').rotation.y = -side * 0.12
        }
      }
      if (dual)
        add(0.5, 0.026, 0.16, 0, h + 0.04, 0.17, dark)
      const seat = spec.variant === 'plain' ? white : dark
      add(0.42, 0.07, 0.42, 0, 0.46, d / 2 + 0.16, seat, 0.035)
      add(0.43, dual ? 0.66 : 0.38, 0.075, 0, dual ? 0.8 : 0.65, d / 2 + 0.35, seat, 0.035).rotation.x = 0.1
      add(0.07, 0.43, 0.07, 0, 0.215, d / 2 + 0.16, metal)
      for (const side of [-1, 1])
        add(0.06, 0.06, 0.52, 0, 0.035, d / 2 + 0.16, metal).rotation.y = side * 0.8
      break
    }
  }
  return { object }
}
