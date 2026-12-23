import * as THREE from 'three'
import type { Kit } from '../kit'
import { at } from '../kit'

/** Batch repeated clay details without sharing mutable materials between homes. */
export function festiveInstances(
  kit: Kit,
  parent: THREE.Group,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  poses: THREE.Matrix4[],
) {
  if (!poses.length)
    return
  const batch = kit.track(new THREE.InstancedMesh(geometry, material, poses.length))
  poses.forEach((pose, i) => batch.setMatrixAt(i, pose))
  parent.add(batch)
}

/** Sculpted satin ribbon bow (two tube loops + centre knot). */
export function satinBow(kit: Kit, material: THREE.Material, scale: number) {
  const bow = new THREE.Group()
  const loop = kit.custom('festive-bow-loop', () => {
    const path = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0.042, 0.036, 0),
      new THREE.Vector3(0.067, 0.027, 0.004),
      new THREE.Vector3(0.062, -0.005, 0.006),
      new THREE.Vector3(0.033, -0.01, 0.01),
    ], true)
    return new THREE.TubeGeometry(path, 24, 0.011, 8, true).scale(1, 1, 1.7)
  })
  for (const sign of [-1, 1]) {
    const wing = kit.mesh(loop, material, 0, 0, 0, false)
    wing.rotation.y = sign < 0 ? Math.PI : 0
    bow.add(wing)
  }
  bow.add(kit.mesh(kit.sphere(0.019, 12, 8), material, 0, 0, 0.006, false))
  bow.scale.setScalar(scale)
  return bow
}

/** Velvet ribbon bow with notched trailing tails (for garlands & wreaths). */
export function velvetBow(kit: Kit, scale: number, color = '#c72934') {
  const velvet = kit.material(color, { roughness: 0.67 })
  const bow = satinBow(kit, velvet, scale)
  const tail = kit.custom('velvet-tail', () => {
    const shape = new THREE.Shape()
    shape.moveTo(-0.009, 0)
    shape.quadraticCurveTo(-0.008, -0.04, -0.019, -0.079)
    shape.lineTo(0, -0.064)
    shape.lineTo(0.016, -0.079)
    shape.lineTo(0.009, 0)
    return new THREE.ExtrudeGeometry(shape, { bevelSize: 0.002, bevelThickness: 0.003, bevelSegments: 2, depth: 0.004 })
  })
  for (const sign of [-1, 1]) {
    const ribbon = kit.mesh(tail, velvet, 0, 0, -0.013, false)
    ribbon.rotation.set(-0.17, 0, sign * 0.45)
    bow.add(ribbon)
  }
  return bow
}

export interface GiftBoxOptions {
  w: number
  h: number
  d: number
  paper: THREE.Material
  ribbon: THREE.Material
  bowScale?: number
}

/** Wrapped gift parcel with crossed satin ribbon bands and top bow. */
export function giftBox(kit: Kit, { w, h, d, paper, ribbon, bowScale = 0.68 }: GiftBoxOptions) {
  const parcel = new THREE.Group()
  parcel.add(
    kit.mesh(kit.roundedBox(w, h, d, 0.014), paper, 0, h / 2),
    kit.mesh(kit.roundedBox(w + 0.004, h + 0.004, 0.03, 0.007), ribbon, 0, h / 2),
    kit.mesh(kit.roundedBox(0.03, h + 0.006, d + 0.004, 0.007), ribbon, 0, h / 2),
    at(satinBow(kit, ribbon, bowScale), 0, h + 0.014, 0),
  )
  return parcel
}

/** Turned brass ornament bell with clapper bead. */
export function festiveBell(kit: Kit, bodyMaterial: THREE.Material, clapperMaterial: THREE.Material, scale = 1) {
  const geometry = kit.custom('festive-bell', () => new THREE.LatheGeometry([
    new THREE.Vector2(0, 0.03),
    new THREE.Vector2(0.018, 0.026),
    new THREE.Vector2(0.024, 0.016),
    new THREE.Vector2(0.026, -0.01),
    new THREE.Vector2(0.036, -0.024),
    new THREE.Vector2(0.035, -0.029),
    new THREE.Vector2(0, -0.025),
  ].reverse(), 18))
  const group = new THREE.Group()
  group.add(
    kit.mesh(geometry, bodyMaterial),
    kit.mesh(kit.sphere(0.011, 10, 6), clapperMaterial, 0, -0.031),
  )
  if (scale !== 1)
    group.scale.setScalar(scale)
  return group
}

/** Layered pine greenery strand along a curve, with optional warm fairy bulbs. */
export function pineGreenery(kit: Kit, group: THREE.Group, path: THREE.Curve<THREE.Vector3>, closed: boolean) {
  const count = Math.ceil(path.getLength() / (closed ? 0.036 : 0.061))
  const pine = ['#15533f', '#267458', '#41875e'].map(c => kit.material(c))
  const leaves = pine.map(() => [] as THREE.Matrix4[])
  const lights: THREE.Matrix4[] = []
  const core = kit.track(new THREE.TubeGeometry(path, count, closed ? 0.048 : 0.033, 8, closed))
  group.add(kit.mesh(core, pine[0]!))
  for (let i = 0; i < count; i++) {
    const t = i / count
    const p = path.getPointAt(t)
    const tangent = path.getTangentAt(t)
    const angle = Math.atan2(tangent.y, tangent.x)
    for (const sign of [-1, 1]) {
      const leaf = new THREE.Object3D()
      leaf.position.copy(p)
      leaf.rotation.z = angle
      leaf.translateY(sign * (closed ? 0.035 : 0.021))
      leaf.translateZ(0.015 + 0.009 * Math.sin(i * 5))
      leaf.rotateZ(sign * (0.45 + Math.sin(i) * 0.18))
      leaf.scale.set(0.068, 0.028, 0.034)
      leaf.updateMatrix()
      leaves[(i + sign + 3) % 3]!.push(leaf.matrix)
    }
    if (!closed && i % 3 === 1)
      lights.push(new THREE.Matrix4().setPosition(p.x, p.y + 0.019 * Math.sin(i), 0.056))
  }
  leaves.forEach((poses, i) => festiveInstances(kit, group, kit.sphere(1, 10, 6), pine[i]!, poses))
  if (lights.length)
    festiveInstances(kit, group, kit.sphere(0.022, 10, 6), kit.ownMaterial('#fff1bc', { emissive: '#ffbf48', emissiveIntensity: 1.7 }), lights)
}
