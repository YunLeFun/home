import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { FurnitureSpec } from '~/constants/scene3d'
import type { BuiltFurniture } from './furniture'
import type { Kit } from './kit'

const black = '#222630'
const stone = '#20242a'
const steel = '#a2acb0'
const ivory = '#fffdf3'
const mint = '#62d4c7'
const red = '#e44843'
const yellow = '#ffc02e'
const half = Math.PI / 2

// Build in local metres, with the fronts facing +Z. Batch the small opaque
// details per piece so that a drawer pull doesn't cost an extra draw call.
function parts(kit: Kit) {
  const object = new THREE.Group()
  const metal = kit.material(steel, { metalness: 0.46, roughness: 0.33 })
  const glass = kit.material('#b8dada', { transparent: true, opacity: 0.39, roughness: 0.18, side: THREE.DoubleSide })
  glass.depthWrite = false
  const add = (geometry: THREE.BufferGeometry, color: string | THREE.Material, x: number, y: number, z: number) => {
    const material = typeof color === 'string' ? color === steel ? metal : kit.material(color) : color
    const mesh = kit.mesh(geometry, material, x, y, z, !material.transparent)
    object.add(mesh)
    return mesh
  }
  const box = (x: number, y: number, z: number, w: number, h: number, d: number, color: string | THREE.Material, radius = 0) => {
    const geometry = radius ? kit.roundedBox(w, h, d, radius) : kit.custom('kitchen-cube', () => new THREE.BoxGeometry())
    const part = add(geometry, color, x, y, z)
    if (!radius)
      part.scale.set(w, h, d)
    return part
  }
  const round = (x: number, y: number, z: number, r: number, h: number, color: string | THREE.Material, bottom = r) =>
    add(kit.cylinder(r, bottom, h, 20), color, x, y, z)
  const ring = (x: number, y: number, z: number, r: number, tube: number, color: string) =>
    add(kit.torus(r, tube, 2 * Math.PI, 6, 24), color, x, y, z)
  const wire = (points: [number, number, number][], r: number, color: string) => {
    const curve = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)))
    return add(kit.track(new THREE.TubeGeometry(curve, 20, r, 6)), color, 0, 0, 0)
  }
  function finish() {
    const batches = new Map<THREE.MeshStandardMaterial, THREE.BufferGeometry[]>()
    for (const mesh of [...object.children]) {
      if (!(mesh instanceof THREE.Mesh) || mesh.material.transparent || mesh.material.map || mesh.material.emissive.getHex())
        continue
      const material = mesh.material === metal ? metal : kit.material('#ffffff')
      const geometry: THREE.BufferGeometry = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone()
      mesh.updateMatrix()
      geometry.applyMatrix4(mesh.matrix)
      if (material !== metal) {
        const count = geometry.getAttribute('position').count
        const colors = new Float32Array(count * 3)
        for (let i = 0; i < count; i++)
          mesh.material.color.toArray(colors, i * 3)
        geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
      }
      const group = batches.get(material) ?? []
      group.push(geometry)
      batches.set(material, group)
      object.remove(mesh)
    }
    for (const [material, group] of batches) {
      const combined = kit.track(mergeGeometries(group))
      const paint = material === metal ? metal : kit.track(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55 }))
      object.add(kit.mesh(combined, paint))
      for (const geometry of group)
        geometry.dispose()
    }
  }
  return { kit, object, box, round, ring, wire, glass, finish }
}

type Parts = ReturnType<typeof parts>

function counter({ box, round, ring, wire }: Parts) {
  box(0, 0.06, -0.02, 2.21, 0.12, 0.47, black)
  box(0, 0.474, -0.015, 2.24, 0.75, 0.51, '#9daba8')
  for (let i = 0; i < 6; i++) {
    const x = (i - 2.5) * 0.373
    box(x, 0.476, 0.247, 0.365, 0.74, 0.03, '#dfebe5', 0.009)
    box(x, 0.798, 0.268, 0.36, 0.018, 0.019, steel)
  }
  for (let i = 0; i < 4; i++)
    round(0.058 + i * 0.165, 0.833, 0.265, 0.014, 0.008, black).rotation.x = half
  box(0, 0.872, 0, 2.26, 0.056, 0.56, stone, 0.011)
  box(0, 0.934, -0.264, 2.26, 0.07, 0.023, black)
  // Stainless double sink, gooseneck tap, draining basket and soap.
  box(-0.742, 0.905, 0.012, 0.745, 0.013, 0.43, steel, 0.006)
  for (const [x, width] of [[-0.915, 0.357], [-0.559, 0.304]] as const) {
    box(x, 0.912, 0.012, width, 0.012, 0.371, '#52616a', 0.006)
    box(x, 0.919, 0.012, width - 0.035, 0.005, 0.328, '#809298')
    round(x, 0.924, 0.01, 0.026, 0.008, '#3c4954')
  }
  wire([[-0.73, 0.91, -0.19], [-0.73, 1.2, -0.19], [-0.73, 1.28, -0.09], [-0.73, 1.2, 0.01]], 0.014, steel)
  round(-0.73, 0.96, -0.19, 0.029, 0.1, steel)
  round(-1.008, 0.97, 0.09, 0.115, 0.092, yellow, 0.071)
  round(-1.008, 1.017, 0.09, 0.105, 0.004, '#d89021')
  box(-0.464, 1.008, -0.179, 0.13, 0.21, 0.093, yellow, 0.021)
  box(-0.464, 0.996, -0.13, 0.12, 0.07, 0.005, '#ff742b')
  round(-0.49, 1.13, -0.18, 0.016, 0.045, ivory)
  box(-0.509, 1.158, -0.18, 0.068, 0.01, 0.023, yellow)
  box(-0.224, 0.908, 0.139, 0.263, 0.015, 0.21, mint, 0.006)
  round(-0.245, 0.981, -0.124, 0.088, 0.16, ivory)
  round(-0.245, 1.062, -0.124, 0.077, 0.005, black)
  ring(-0.342, 0.99, -0.123, 0.046, 0.01, ivory)
  // Two cast iron pan supports on one black glass hob.
  box(0.282, 0.916, 0.025, 0.697, 0.032, 0.445, '#10141d', 0.012)
  for (const x of [0.111, 0.453]) {
    round(x, 0.944, 0, 0.122, 0.026, '#505059')
    round(x, 0.96, 0, 0.074, 0.025, '#191b22')
    ring(x, 0.983, 0, 0.108, 0.012, black).rotation.x = half
    for (let i = 0; i < 4; i++) {
      const a = i * half
      box(x + Math.sin(a) * 0.094, 0.987, Math.cos(a) * 0.094, 0.014, 0.043, 0.074, black).rotation.y = a
    }
    round(x < 0.2 ? 0.231 : 0.333, 0.956, 0.189, 0.026, 0.04, steel)
  }
  // Red packets propped against the backsplash.
  for (const x of [0.221, 0.36]) {
    box(x, 1.017, -0.165, 0.126, 0.175, 0.064, red, 0.014).rotation.x = -0.2
    box(x, 1.02, -0.132, 0.089, 0.062, 0.006, ivory).rotation.x = -0.2
    box(x, 1.101, -0.182, 0.124, 0.014, 0.036, '#a22435')
  }
  // Kettle, porcelain saucer and ivory rice cooker.
  round(0.708, 1.035, -0.127, 0.083, 0.261, ivory, 0.096)
  ring(0.602, 1.055, -0.12, 0.066, 0.014, ivory)
  round(0.708, 1.17, -0.127, 0.082, 0.013, '#ccd4d3')
  round(0.745, 0.918, 0.137, 0.103, 0.028, '#ced6b3', 0.064)
  box(0.966, 1.025, -0.04, 0.292, 0.235, 0.337, '#f8e9ce', 0.045)
  box(0.966, 1.16, -0.04, 0.299, 0.054, 0.342, ivory, 0.022)
  box(0.966, 1.048, 0.13, 0.124, 0.075, 0.009, '#d3ccba')
  box(0.966, 1.061, 0.137, 0.057, 0.027, 0.005, black)
}

function cupboards({ kit, box, round, wire, ring, object }: Parts) {
  const pattern = kit.canvasTexture(256, 384, (ctx) => {
    ctx.fillStyle = mint
    ctx.fillRect(0, 0, 256, 384)
    ctx.strokeStyle = '#c7fff966'
    ctx.lineWidth = 1.6
    for (const [x, y] of [[40, 75], [170, 240], [92, 321]] as const) {
      ctx.beginPath()
      ctx.moveTo(x, y)
      ctx.bezierCurveTo(x - 60, y + 58, x + 68, y + 53, x + 36, y + 128)
      ctx.stroke()
      for (let i = 0; i < 5; i++) {
        const a = i * Math.PI * 0.4
        ctx.beginPath()
        ctx.ellipse(x + 14 * Math.cos(a), y + 14 * Math.sin(a), 16, 8, a, 0, Math.PI * 2)
        ctx.stroke()
      }
    }
  })
  const lacquer = kit.material('#ffffff', { map: pattern, roughness: 0.27 })
  box(0, 0.808, 0, 2.26, 1.62, 0.018, '#fcfaf2')
  for (let i = 1; i < 6; i++)
    box(-1.13 + i * 0.377, 0.808, 0.01, 0.004, 1.615, 0.003, '#c6cece')
  for (const y of [0.32, 0.72, 1.12])
    box(0, y, 0.01, 2.26, 0.004, 0.003, '#c6cece')
  for (let i = 0; i < 5; i++) {
    const x = -0.904 + 0.452 * i
    const bottom = i === 0 ? 1.19 : i === 2 || i === 3 ? 0.91 : 0.74
    const h = 1.56 - bottom
    box(x, bottom + h / 2, 0.156, 0.451, h, 0.305, '#e5eae6')
    box(x, bottom + h / 2, 0.313, 0.442, h - 0.022, 0.018, lacquer, 0.007)
    box(x, bottom, 0.309, 0.448, 0.024, 0.034, steel)
  }
  // Curved glass lip, extractor grille and push buttons.
  box(0.226, 0.826, 0.228, 0.816, 0.136, 0.423, steel, 0.032)
  for (let i = -6; i <= 6; i++) {
    const y = 0.881 - 0.0021 * i * i
    box(0.226 + i * 0.07, y, 0.28, 0.072, 0.013, 0.444, '#36474c').rotation.z = -i * 0.06
    box(0.226 + i * 0.035, 0.75, 0.228, 0.018, 0.018, 0.29, black)
  }
  for (let i = -2; i <= 2; i++)
    round(0.226 + i * 0.042, 0.819, 0.442, 0.011, 0.009, black).rotation.x = half
  box(-0.861, 0.985, 0.07, 0.451, 0.023, 0.048, steel)
  for (const [i, color] of [steel, black, '#c89d65'].entries()) {
    const x = -1.018 + 0.146 * i
    wire([[x, 0.99, 0.088], [x, 0.956, 0.137], [x, 0.75, 0.137]], 0.01, color)
    if (i === 0)
      ring(x, 0.702, 0.137, 0.057, 0.006, color)
    else
      box(x, 0.695, 0.137, 0.075, 0.125, 0.015, color, 0.007)
  }
  box(-0.39, 0.524, 0.075, 0.168, 0.211, 0.105, '#6452a7', 0.018)
  box(-0.39, 0.505, 0.13, 0.139, 0.043, 0.005, '#b5ace8')
  box(-0.39, 0.394, 0.084, 0.114, 0.061, 0.014, ivory).rotation.x = -0.37
  const shade = kit.ownMaterial('#fff6dd', { emissive: '#ffeaab' })
  box(0.226, 0.748, 0.411, 0.56, 0.015, 0.035, shade)
  const light = new THREE.PointLight('#fff0cf', 0, 3.6, 2)
  light.position.set(0.02, 0.73, 0.83)
  object.add(light)
  return { light, shade, intensity: 1.85, minimum: 0.52 }
}

function fridge({ box, round }: Parts, width = 0.54) {
  box(0, 0.81, -0.023, width, 1.54, 0.509, '#afb4b3', 0.019)
  box(0, 0.805, 0.232, width - 0.011, 1.516, 0.015, black)
  for (const y of [0.421, 1.2])
    box(0, y, 0.252, width - 0.005, 0.757, 0.056, '#d2cfc4', 0.019)
  for (const x of [-0.22, 0.22])
    round(x, 0.025, 0.2, 0.029, 0.05, black)
  box(0.178, 1.463, 0.284, 0.118, 0.164, 0.006, '#1983bd')
  for (const [i, color] of ['#59b56d', yellow, '#fa933a', red].entries())
    box(0.17, 1.495 - i * 0.024, 0.289, 0.061 + i * 0.01, 0.019, 0.004, color)
  for (const [x, y, color] of [[-0.093, 1.469, '#d7e68b'], [0.028, 1.5, '#ffaba8'], [0.052, 1.395, black], [-0.053, 1.355, red], [0.137, 1.284, '#7ec87c']] as const) {
    round(x, y, 0.29, color === black ? 0.048 : 0.029, 0.018, color).rotation.x = half
    box(x, y, 0.302, 0.029, 0.008, 0.004, ivory).rotation.z = 0.28
  }
  // White microwave with a perforated door and two dial controls.
  box(-0.023, 1.727, 0.03, 0.458, 0.28, 0.353, ivory, 0.02)
  box(-0.065, 1.729, 0.209, 0.32, 0.204, 0.014, '#bbc4ca', 0.006)
  for (let i = -6; i <= 6; i++)
    box(-0.065, 1.73 + i * 0.014, 0.218, 0.303, 0.004, 0.003, '#dfe4e6')
  for (const y of [1.669, 1.771])
    round(0.148, y, 0.223, 0.029, 0.032, '#ebe8dc').rotation.x = half
}

function kitchenRack({ box, round, ring }: Parts, tall: boolean, w = tall ? 0.54 : 0.42) {
  const d = tall ? 0.46 : 0.4
  const h = tall ? 1.64 : 0.84
  for (const x of [-w / 2 + 0.014, w / 2 - 0.014]) {
    for (const z of [-d / 2 + 0.014, d / 2 - 0.014]) {
      box(x, h / 2, z, 0.027, h, 0.027, black)
      if (!tall)
        round(x, 0.038, z, 0.038, 0.024, black).rotation.z = half
    }
  }
  const levels = tall ? [0.063, 0.31, 0.557, 0.851, 1.6] : [0.1, 0.451, 0.816]
  for (const y of levels) {
    box(0, y, 0, w, 0.028, d, black)
    box(0, y, d / 2, w, 0.013, 0.005, '#49505b')
  }
  for (const [i, y] of levels.slice(0, -1).entries()) {
    const x = i % 2 ? -0.044 : 0.046
    round(x, y + 0.075, 0, 0.135, 0.114, i === 0 ? '#dfb653' : i === 1 ? ivory : black, 0.097)
    round(x, y + 0.14, 0, 0.133, 0.016, '#525b63')
    round(x, y + 0.164, 0, 0.029, 0.032, black)
    ring(x, y + 0.15, 0, 0.117, 0.006, steel).rotation.x = half
  }
  if (tall) {
    box(0, 1.171, 0, 0.452, 0.594, 0.428, ivory, 0.025)
    for (const y of [0.968, 1.222])
      box(0, y, 0.215, 0.434, 0.006, 0.005, '#787d7a')
    round(0, 1.122, 0.218, 0.047, 0.009, black).rotation.x = half
    box(0.147, 1.393, 0.216, 0.098, 0.055, 0.005, yellow)
    box(-0.079, 1.794, 0, 0.31, 0.356, 0.327, ivory, 0.057)
    box(-0.079, 1.967, 0, 0.324, 0.042, 0.337, '#edeadf', 0.019)
    box(-0.079, 1.671, 0.165, 0.048, 0.069, 0.013, steel)
    round(0.15, 1.715, 0.08, 0.054, 0.19, '#b0ccc9', 0.044)
    return
  }
  box(0, 0.85, 0, 0.38, 0.033, 0.355, '#10151c', 0.01)
  round(0.139, 0.872, 0.127, 0.027, 0.013, steel)
  round(-0.018, 0.918, -0.027, 0.115, 0.102, ivory)
  round(-0.018, 0.983, -0.027, 0.027, 0.026, black)
  round(-0.018, 0.916, 0.085, 0.025, 0.011, black).rotation.x = half
}

function cart({ box, round, ring, wire, glass }: Parts) {
  box(0, 0.106, 0, 0.596, 0.051, 0.395, black, 0.019)
  for (const x of [-0.23, 0.23]) {
    for (const z of [-0.144, 0.144])
      round(x, 0.052, z, 0.052, 0.034, '#393c40').rotation.z = half
  }
  wire([[-0.267, 0.13, -0.15], [-0.267, 0.777, -0.15], [-0.267, 0.837, -0.105], [-0.267, 0.837, 0.105], [-0.267, 0.777, 0.15], [-0.267, 0.13, 0.15]], 0.016, steel)
  for (const [i, color] of ['#8e407f', red, '#704194'].entries()) {
    const z = 0.023 * i
    wire([[-0.288, 0.661, z], [-0.283, 0.846, z], [-0.257, 0.862, z], [-0.24, 0.824, z], [-0.227, 0.588, z]], 0.008, color)
  }
  // Gold reusable bag: open rim, straps and crumpled white bags.
  box(-0.091, 0.341, 0, 0.303, 0.42, 0.353, '#bc9256', 0.036)
  box(-0.091, 0.538, 0, 0.315, 0.047, 0.366, '#d3b477', 0.021)
  for (const z of [-0.174, 0.174])
    wire([[-0.181, 0.534, z], [-0.159, 0.406, z], [-0.053, 0.39, z], [0.008, 0.534, z]], 0.011, '#946637')
  for (let i = 0; i < 6; i++)
    box(-0.15 + (i % 2) * 0.119, 0.56, -0.104 + Math.floor(i / 2) * 0.1, 0.117, 0.11, 0.122, i % 2 ? ivory : '#e1e6dc', 0.046).rotation.z = i * 0.7
  round(0.179, 0.29, 0, 0.115, 0.31, glass, 0.089)
  for (let i = 0; i < 20; i++) {
    const angle = i * Math.PI / 10
    box(0.179 + Math.sin(angle) * 0.101, 0.29, Math.cos(angle) * 0.101, 0.005, 0.309, 0.005, '#868988').rotation.set(0.083, angle, 0, 'YXZ')
  }
  for (const y of [0.14, 0.443])
    ring(0.179, y, 0, y > 0.3 ? 0.115 : 0.092, 0.006, steel).rotation.x = half
}

export const FITTED_SLIDING_DOOR_DEFAULT_WIDTH = 0.6
export const SWING_DOOR_DEFAULT_WIDTH = 0.74

function slidingDoor(kit: Kit, track: Parts, { w = FITTED_SLIDING_DOOR_DEFAULT_WIDTH, h = 2.1 }: FurnitureSpec): BuiltFurniture {
  // The rail stays fixed while the single glazed leaf slides along the kitchen side.
  track.box(-w / 2, h - 0.025, 0, 2 * w, 0.05, 0.054, black)
  track.box(-w / 2, 0.006, 0, 2 * w, 0.012, 0.045, steel)
  // The receiving jamb remains clickable from the hall when the leaf is behind the wall.
  track.box(w / 2 + 0.008, h / 2, -0.07, 0.02, h, 0.17, black)
  track.finish()
  const leaf = parts(kit)
  const { box, ring } = leaf
  const edge = w / 2 - 0.016
  const bar = -w * 0.26
  const pane = kit.material('#cee4e4', { transparent: true, opacity: 0.19, roughness: 0.13 })
  pane.depthWrite = false
  box(0, h / 2 - 0.015, 0, w - 0.06, h - 0.15, 0.008, pane)
  for (const x of [-edge, edge])
    box(x, h / 2, 0, 0.032, h - 0.08, 0.036, black)
  for (const y of [0.04, h - 0.07])
    box(0, y, 0, w, 0.052, 0.038, black)
  // Viewed from the living room, the narrow pane is on the right.
  box(bar, h / 2, 0, 0.016, h - 0.12, 0.021, black)
  box(0, 0.96, 0, w - 0.06, 0.016, 0.022, black)
  ring(bar + 0.05, 1.01, -0.018, 0.045, 0.006, black)
  box(edge, 0.96, -0.02, 0.018, 0.25, 0.008, steel)
  leaf.finish()
  leaf.object.name = 'sliding-door-leaf'
  track.object.add(leaf.object)
  let open = false
  let progress = 0
  return {
    object: track.object,
    door: {
      toggle() { open = !open },
      getOpenFraction() { return progress },
      step(dt, reduced) {
        const target = open ? 1 : 0
        if (progress === target)
          return false
        progress = reduced ? target : THREE.MathUtils.clamp(progress + (open ? dt : -dt) / 0.45, 0, 1)
        leaf.object.position.x = -w * THREE.MathUtils.smoothstep(progress, 0, 1)
        return true
      },
    },
  }
}

export function buildSwingDoor(kit: Kit, spec: FurnitureSpec): BuiltFurniture {
  const w = spec.w ?? SWING_DOOR_DEFAULT_WIDTH
  const h = spec.h ?? 2.1
  const isWarm = spec.id === 'home-bedroom-b-door'
  const isMaster = spec.id === 'home-bedroom-a-door'
  const frameColor = isWarm ? '#d9cebe' : '#272a32'
  const leafColor = isWarm ? '#f3ece0' : '#3d414c'
  const panelColor = isWarm ? '#e7ddcd' : '#4a4f5c'
  // Master door hinges on the north jamb so the open leaf stays behind the window camera.
  const openAngle = (spec.id === 'home-bathroom-door' || isMaster ? 1 : -1) * Math.PI * 0.47
  const frame = parts(kit)
  // Keep jambs compact when photo trim already wraps the doorway (bathroom).
  if (spec.id !== 'home-bathroom-door') {
    for (const s of [-1, 1])
      frame.box(s * (w / 2 + 0.022), h / 2, 0, 0.044, h, 0.14, frameColor)
    frame.box(0, h + 0.022, 0, w + 0.088, 0.044, 0.14, frameColor)
  }
  else {
    frame.box(-w / 2 - 0.01, h / 2, 0, 0.024, h, 0.13, frameColor)
    frame.box(w / 2 + 0.01, h / 2, 0, 0.024, h, 0.13, frameColor)
  }
  frame.finish()

  const pivot = new THREE.Group()
  pivot.name = 'swing-door-pivot'
  pivot.position.set(isMaster ? w / 2 : -w / 2, 0, 0)
  const leaf = parts(kit)
  const thick = 0.044
  const leafCenterX = isMaster ? -w / 2 : w / 2
  const handleX = isMaster ? -(w - 0.085) : w - 0.085
  const leverX = isMaster ? -(w - 0.13) : w - 0.13
  const hingeX = isMaster ? -0.008 : 0.008
  leaf.box(leafCenterX, h / 2, 0, w - 0.012, h - 0.024, thick, leafColor, 0.006)
  // Recessed molding panels on both faces.
  for (const side of [-1, 1]) {
    for (const [py, ph] of [[0.56, 0.72], [1.46, 0.82]] as const)
      leaf.box(leafCenterX, py, side * (thick / 2 + 0.003), w - 0.18, ph, 0.008, panelColor, 0.004)
    // Backplate and lever handle near the latch edge.
    leaf.box(handleX, 0.98, side * (thick / 2 + 0.008), 0.048, 0.15, 0.014, black, 0.004)
    leaf.box(leverX, 1.0, side * (thick / 2 + 0.028), 0.115, 0.022, 0.022, steel, 0.005)
  }
  // Subtle hinge knuckles along the pivot edge.
  for (const hy of [0.34, 1.05, 1.76])
    leaf.round(hingeX, hy, 0, 0.01, 0.075, steel)
  leaf.finish()
  leaf.object.name = 'swing-door-leaf'
  pivot.add(leaf.object)
  frame.object.add(pivot)

  let open = true
  let progress = 1
  pivot.rotation.y = openAngle

  return {
    object: frame.object,
    door: {
      toggle() { open = !open },
      getOpenFraction() { return progress },
      step(dt, reduced) {
        const target = open ? 1 : 0
        if (progress === target)
          return false
        progress = reduced ? target : THREE.MathUtils.clamp(progress + (open ? dt : -dt) / 0.42, 0, 1)
        pivot.rotation.y = openAngle * THREE.MathUtils.smoothstep(progress, 0, 1)
        return true
      },
    },
  }
}

function kitchenWindow({ box, ring, round }: Parts) {
  const h = 1.22
  const w = 0.69
  box(0, h / 2, 0, w, h, 0.012, '#728b94')
  for (const x of [-w / 2, 0, w / 2])
    box(x, h / 2, 0.012, 0.024, h, 0.027, black)
  for (let i = 0; i <= 8; i++)
    box(0, h * i / 8, 0.018, w, 0.016, 0.018, black)
  ring(0.158, 1.024, 0.042, 0.118, 0.012, steel)
  for (let i = 0; i < 3; i++)
    box(0.158, 1.024, 0.048, 0.028, 0.21, 0.015, steel).rotation.z = i * Math.PI / 3
  round(0.158, 1.024, 0.065, 0.034, 0.022, ivory).rotation.x = half
  round(0.23, 0.109, 0.065, 0.038, 0.213, '#359865')
}

export function buildKitchenPiece(kit: Kit, spec: FurnitureSpec): BuiltFurniture | undefined {
  const p = parts(kit)
  let lamp: BuiltFurniture['lamp']
  switch (spec.kind) {
    case 'counter': counter(p); break
    case 'shelf': lamp = cupboards(p); break
    case 'fridge': fridge(p, spec.w); break
    case 'kitchen-rack': kitchenRack(p, spec.variant === 'tall', spec.w); break
    case 'utility-cart': cart(p); break
    case 'sliding-door': return slidingDoor(kit, p, spec)
    case 'window': kitchenWindow(p); break
    default: return
  }
  p.finish()
  return { object: p.object, lamp }
}
