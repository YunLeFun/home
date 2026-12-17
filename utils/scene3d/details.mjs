import { lounge } from './lounge.mjs'
import * as T from 'three'

// Story-specific sets. All coordinates here are local to their parent and measured in metres.
export function dressSet(view, template) {
  const kit = view.furnitureKit
  const root = view.furnitureRoot
  const { id } = template
  if (id === 'my-home') return lounge(T, view, kit, root, box, disk)
  function box(parent, x, y, z, w, h, d, color, radius = 0.004) {
    const material = typeof color === 'string' ? kit.material(color) : color
    const obj = kit.mesh(kit.roundedBox(w, h, d, radius), material, x, y, z)
    parent.add(obj)
    return obj
  }
  function disk(parent, x, y, z, r, h, color) {
    const obj = kit.mesh(kit.cylinder(r, r, h, 32), kit.material(color), x, y, z)
    parent.add(obj)
    return obj
  }
}
