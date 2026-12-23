import * as THREE from 'three'
import type { ChristmasTreeLightMode, ChristmasTreePalette } from '~/types'
import type { DeviceModel } from './devices'
import type { Kit } from './kit'
import { at } from './kit'
import { festiveBell, festiveInstances, giftBox, satinBow } from './props/festive'

const tau = 2 * Math.PI
const palettes = {
  classic: ['#d13b34', '#eab749', '#f8e6bd', '#fff1da', '#bd3034', '#ffd27d'],
  frost: ['#68b4e8', '#d7e4f2', '#f7fbff', '#233e70', '#bdcfe3', '#bbdfff'],
  pastel: ['#f399b3', '#8fdcc2', '#ffe192', '#d5bdf2', '#ffbea5', '#ffcfb2'],
} as const

// Sweep a closed radial profile, sharing the seam normals across the last flute.
function sculpt(kit: Kit, sides: number, rows: number, sample: (angle: number, row: number) => THREE.Vector3) {
  const vertices: number[] = []
  const indices: number[] = []
  for (let row = 0; row < rows; row++) {
    for (let i = 0; i < sides; i++) {
      vertices.push(...sample(tau * i / sides, row).toArray())
      if (!row)
        continue
      const a = row * sides + i
      const b = row * sides + (i + 1) % sides
      indices.push(a - sides, b - sides, a, b - sides, b, a)
    }
  }
  const geometry = kit.track(new THREE.BufferGeometry())
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}

function polar(angle: number, radius: number, y: number) {
  return new THREE.Vector3(Math.sin(angle) * radius, y, Math.cos(angle) * radius)
}

function base(kit: Kit, object: THREE.Group, trim: THREE.Material, cloth: THREE.Material) {
  const hem = (a: number) => polar(a, 0.442 + 0.018 * Math.cos(16 * a), 0.014 + 0.005 * Math.cos(16 * a))
  const skirt = sculpt(kit, 128, 6, (a, i) => {
    const p = hem(a)
    const t = [0, 0.96, 1, 0.986, 0.56, 0][i]!
    return p.multiplyScalar(t).setY([0, 0, p.y, p.y + 0.008, 0.034 + 0.005 * Math.sin(16 * a), 0.042][i]!)
  })
  object.add(kit.mesh(skirt, cloth))
  const edge = new THREE.CatmullRomCurve3(Array.from({ length: 128 }, (_, i) => hem(i * tau / 128)), true)
  object.add(kit.mesh(kit.track(new THREE.TubeGeometry(edge, 192, 0.005, 6, true)), trim))
  const profile = [[0, 0.036], [0.113, 0.036], [0.125, 0.05], [0.156, 0.195], [0.164, 0.203], [0.164, 0.225], [0.15, 0.23], [0, 0.21]] as const
  const pot = sculpt(kit, 120, profile.length, (a, i) => {
    const [r, y] = profile[i]!
    return polar(a, r + (i === 2 || i === 3 ? 0.005 * Math.cos(a * 20) : 0), y)
  })
  object.add(kit.mesh(pot, kit.material('#c56748', { roughness: 0.48 })))
  const lip = kit.mesh(kit.torus(0.162, 0.005), trim, 0, 0.216)
  lip.rotation.x = Math.PI / 2
  const bark = sculpt(kit, 60, 6, (a, i) => polar(a, 0.068 - i * 0.005 + 0.004 * Math.sin(13 * a + i * 0.4) + 0.002 * Math.cos(21 * a), 0.21 + i * 0.06))
  object.add(lip, kit.mesh(bark, kit.material('#805039')))
}

function foliage(kit: Kit, object: THREE.Group) {
  const snow = new THREE.Group()
  snow.name = 'SnowDust'
  object.add(snow)
  const frost = kit.material('#f5fbff')
  const greens = ['#104a39', '#237355', '#449768'].map(c => new THREE.Color(c))
  const pine = kit.ownMaterial('#ffffff')
  pine.vertexColors = true
  for (let tier = 0; tier < 9; tier++) {
    const crown = Math.max(0, tier - 6)
    const radius = 0.439 - Math.min(tier, 6) * 0.048 - crown * 0.041
    const y = 0.365 + Math.min(tier, 6) * 0.126 + crown * 0.084
    const count = 14 - tier
    const turn = tier * 0.72
    const scale = tier < 6 ? 1 : (1.386 - y) / 0.35
    // Pull the upper shoulders in so the smaller skirts clear the tier below.
    const shoulder = tier < 5 ? 0.78 : tier === 5 || tier === 8 ? 0.68 : 0.55
    // Undercut, rolled lip, then shoulders that tuck under the next skirt.
    const profile = [[0, -0.02], [0.7, -0.025], [0.96, -0.029], [1, 0], [0.96, 0.036], [shoulder, 0.105], [tier < 5 ? 0.45 : shoulder * 0.58, 0.205], [0.1, 0.32], [0, 0.35]] as const
    const sides = count * 12
    const bough = (a: number, r: number, h: number) => {
      const lobe = Math.cos((a - turn) * count + h * 3)
      const wave = Math.sin(3 * a + turn) + 0.55 * Math.cos(5 * a)
      return polar(a, radius * r * (0.95 + 0.06 * lobe + 0.024 * wave), y + scale * (h + r ** 3 * (0.011 * wave - 0.029 * lobe)))
    }
    const colors: number[] = []
    const geometry = sculpt(kit, sides, profile.length, (a, i) => {
      const [r, h] = profile[i]!
      const lobe = Math.cos((a - turn) * count + h * 3)
      const tip = r ** 3
      const color = greens[0]!.clone().lerp(greens[1]!, i < 2 ? 0.1 : 0.88)
        .lerp(greens[2]!, i < 2 ? 0 : tip * (0.45 + lobe * 0.29) + tier * 0.034)
      colors.push(...color.toArray())
      return bough(a, r, h)
    })
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
    object.add(kit.mesh(geometry, pine))

    // Roll snow over the lip, tapering into the valleys between branch tips.
    // Both ends of the cross-section tuck just inside the pine.
    const rim = sculpt(kit, sides, 5, (a, i) => {
      const crest = 0.5 + 0.5 * Math.cos((a - turn) * count)
      const depth = (0.19 + 0.81 * crest) * (0.84 + 0.15 * Math.sin(5 * a + turn)) / Math.sqrt(scale)
      const [r, h] = ([
        [0.976, -0.009 * depth],
        [1.009, -0.007 * depth],
        [1.019, 0.005 * depth],
        [1.007 - 0.019 * depth, 0.022 * depth],
        [0.986 - 0.032 * depth, 0.031 * depth],
      ] as const)[i]!
      return bough(a, r, h)
    })
    snow.add(kit.mesh(rim, frost))
  }
  return snow
}

function gifts(kit: Kit, object: THREE.Group, papers: THREE.Material[], ribbons: THREE.Material[]) {
  const parcels = [
    [-0.307, 0.072, 0.19, 0.19, 0.16, 0.35],
    [-0.152, 0.278, 0.18, 0.12, 0.14, -0.2],
    [0.08, 0.313, 0.19, 0.164, 0.15, 0.14],
    [0.291, 0.128, 0.156, 0.2, 0.155, -0.45],
    [0.236, -0.185, 0.18, 0.13, 0.16, 0.23],
  ] as const
  parcels.forEach(([x, z, w, h, d, angle], i) => {
    const parcel = at(giftBox(kit, { w, h, d, paper: papers[i % 2]!, ribbon: ribbons[i % ribbons.length]! }), x, 0.026, z)
    parcel.rotation.y = angle
    object.add(parcel)
  })
}

function topper(kit: Kit, object: THREE.Group) {
  const group = new THREE.Group()
  group.name = 'StarTopper'
  const gold = kit.ownMaterial('#f8c551', { metalness: 0.55, roughness: 0.28, emissive: '#ffac32', emissiveIntensity: 0 })
  const shape = new THREE.Shape()
  for (let i = 0; i < 10; i++) {
    const a = i * tau / 10
    const r = i % 2 ? 0.044 : 0.096
    if (i === 0)
      shape.moveTo(0, r)
    else
      shape.lineTo(Math.sin(a) * r, Math.cos(a) * r)
  }
  shape.closePath()
  const star = kit.track(new THREE.ExtrudeGeometry(shape, { depth: 0.018, bevelThickness: 0.02, bevelSize: 0.006, bevelSegments: 2 }))
  // Emboss both faces with a ridge from the centre to each point.
  const facets: number[] = []
  const outline = shape.getPoints()
  for (const sign of [-1, 1]) {
    for (let i = 0; i < 10; i++) {
      const a = outline[sign > 0 ? i + 1 : i]!
      const b = outline[sign > 0 ? i : i + 1]!
      facets.push(0, 0, sign * 0.052, a.x, a.y, sign * 0.029, b.x, b.y, sign * 0.029)
    }
  }
  const faces = kit.track(new THREE.BufferGeometry())
  faces.setAttribute('position', new THREE.Float32BufferAttribute(facets, 3))
  faces.computeVertexNormals()
  group.add(kit.mesh(faces, gold, 0, 1.458), kit.mesh(star, gold, 0, 1.458, -0.009), kit.mesh(kit.cylinder(0.009, 0.014, 0.1), gold, 0, 1.377))
  const map = typeof document === 'undefined' ? null : kit.canvasTexture(96, 96, (ctx) => {
    const gradient = ctx.createRadialGradient(48, 48, 0, 48, 48, 48)
    gradient.addColorStop(0, '#fff')
    gradient.addColorStop(0.4, '#ffffff65')
    gradient.addColorStop(1, '#ffffff00')
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, 96, 96)
  })
  const halo = kit.track(new THREE.SpriteMaterial({ map, color: '#ffcf68', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }))
  const sprite = at(new THREE.Sprite(halo), 0, 1.458, 0)
  sprite.scale.setScalar(0.43)
  sprite.raycast = () => {}
  group.add(sprite)
  object.add(group)
  return { group, gold, halo }
}

function trimmings(kit: Kit, object: THREE.Group, jewels: THREE.Material[], phases: THREE.Material[], brass: THREE.Material) {
  // Follow the outer boughs, sampling equal arc lengths for the lights.
  const path = new THREE.CatmullRomCurve3(Array.from({ length: 181 }, (_, i) => {
    const t = i / 180
    const y = 0.373 + t * 0.928
    const radius = 0.441 - 0.376 * (y - 0.345) - 0.17 * Math.max(0, y - 1.11)
    return polar(4.5 * tau * t + 0.55, radius, y + 0.013 * Math.sin(40 * t))
  }))
  object.add(kit.mesh(kit.track(new THREE.TubeGeometry(path, 320, 0.008, 7)), jewels[1]!, 0, 0, 0, false))
  const poses = phases.map(() => [] as THREE.Matrix4[])
  const beads: THREE.Matrix4[] = []
  for (let i = 0; i < 54; i++) {
    const p = path.getPointAt((i + 0.5) / 54)
    poses[Math.min(phases.length - 1, Math.floor((p.y - 0.32) * phases.length))]!.push(new THREE.Matrix4().setPosition(p))
    beads.push(new THREE.Matrix4().setPosition(path.getPointAt(i / 54)))
  }
  phases.forEach((material, i) => festiveInstances(kit, object, kit.sphere(0.018, 10, 8), material, poses[i]!))
  festiveInstances(kit, object, kit.sphere(0.011, 10, 6), jewels[2]!, beads)

  const caps: THREE.Matrix4[] = []
  const hooks: THREE.Matrix4[] = []
  const baubles = jewels.map(() => [] as THREE.Matrix4[])
  for (let i = 0; i < 26; i++) {
    const p = path.getPointAt(0.012 + i * 0.037)
    const piece = at(new THREE.Group(), p.x, p.y - 0.055, p.z)
    piece.rotation.y = Math.atan2(p.x, p.z)
    piece.rotation.z = 0.16 * Math.sin(i * 7)
    piece.scale.setScalar(1 - 0.2 * p.y + 0.09 * Math.sin(i * 5))
    piece.updateMatrix()
    if (i % 6 === 2)
      piece.add(satinBow(kit, jewels[0]!, 0.94))
    else if (i % 6 === 4)
      piece.add(festiveBell(kit, jewels[1]!, brass))
    else
      baubles[i % 3]!.push(piece.matrix)
    const capY = i % 6 === 2 ? 0.017 : i % 6 === 4 ? 0.031 : 0.04
    caps.push(piece.matrix.clone().multiply(new THREE.Matrix4().makeTranslation(0, capY, 0)))
    const length = 0.055 / piece.scale.y - capY
    hooks.push(piece.matrix.clone().multiply(new THREE.Matrix4().makeTranslation(0, capY + length / 2, 0))
      .scale(new THREE.Vector3(1, length, 1)))
    if (piece.children.length)
      object.add(piece)
  }
  festiveInstances(kit, object, kit.cylinder(0.01, 0.013, 0.014, 10), brass, caps)
  festiveInstances(kit, object, kit.cylinder(0.003, 0.003, 1, 8), brass, hooks)
  baubles.forEach((poses, i) => festiveInstances(kit, object, kit.sphere(0.039, 18, 12), jewels[i]!, poses))
}

export function buildChristmasTree(kit: Kit): DeviceModel {
  const object = new THREE.Group()
  object.name = 'christmas-tree'
  const jewels = palettes.classic.slice(0, 3).map((c, i) => kit.ownMaterial(c, { roughness: 0.23, metalness: i === 1 ? 0.56 : 0.18 }))
  const papers = [kit.ownMaterial('#fff1da'), kit.ownMaterial('#bd3034')]
  const brass = kit.material('#eab749', { metalness: 0.64, roughness: 0.33 })
  const phases = Array.from({ length: 10 }, () => kit.ownMaterial('#fff2c7', { emissive: '#ffbb50', emissiveIntensity: 0 }))
  base(kit, object, jewels[1]!, papers[1]!)
  const snow = foliage(kit, object)
  gifts(kit, object, papers, [jewels[0]!, jewels[1]!])
  trimmings(kit, object, jewels, phases, brass)
  const star = topper(kit, object)
  const light = kit.track(new THREE.PointLight('#ffd27d', 0, 4, 1.5))
  light.position.set(0, 0.98, 0.68)
  object.add(light)
  let target = 0
  let power = 0
  let mode: ChristmasTreeLightMode = 'warm'
  const paints = [...jewels, ...papers]
  return {
    kind: 'christmas-tree',
    object,
    anchor: new THREE.Vector3(0, 1.05, 0.28),
    light,
    setVisual(visual) {
      target = visual.active ? 1 : 0
      mode = visual.lightMode ?? 'warm'
      const palette: ChristmasTreePalette = visual.palette ?? 'classic'
      const colors = palettes[palette]
      paints.forEach((paint, i) => paint.color.set(colors[i]!))
      light.color.set(colors[5])
      snow.visible = visual.snowDust !== false
      star.group.visible = visual.topper !== false
    },
    ambient() {
      return target > 0 && mode !== 'warm'
    },
    update(dt, time, reducedMotion) {
      power = reducedMotion ? target : THREE.MathUtils.damp(power, target, 7, dt)
      if (Math.abs(power - target) < 0.001)
        power = target
      const t = reducedMotion ? 0 : time
      phases.forEach((bulb, i) => {
        let glow = 1.65
        bulb.color.set(mode === 'aurora' ? '#b2a8a0' : '#fff2c7')
        bulb.emissive.set('#ffb844')
        if (mode === 'twinkle')
          glow = 0.5 + 2.8 * (0.5 + 0.5 * Math.sin(t * (3 + i * 0.21) + i * 2.4)) ** 4
        if (mode === 'breathe')
          glow = 1.28 + 0.95 * Math.sin(t * 1.45 - i * 0.24)
        if (mode === 'aurora')
          bulb.emissive.setHSL((i / phases.length - t * 0.082 + 1) % 1, 0.87, 0.55).lerp(jewels[i % 3]!.color, 0.28)
        bulb.emissiveIntensity = glow * power
      })
      star.gold.emissiveIntensity = star.group.visible ? power * 0.85 : 0
      star.halo.opacity = star.gold.emissiveIntensity * 0.75
      light.intensity = power * 1.05
      return !reducedMotion && power !== target
    },
  }
}
