import * as THREE from 'three'
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import type { WarmerProfile } from '~/devices/hand-warmer/outline'
import { cloud, sleeve } from '~/devices/hand-warmer/outline'
import type { DeviceTone } from '~/devices/types'
import type { ChristmasTreeLightMode, ChristmasTreePalette, DeviceKind } from '~/types'
import { buildChristmasTree } from './christmas-tree'
import type { Kit } from './kit'
import { PALETTE, TONE_COLORS } from './kit'

/** What a device model shows; derived from the device's state. */
export interface DeviceVisual {
  brightness?: number
  kelvin?: number
  active: boolean
  tone: DeviceTone
  /** Fan speed, 1 to 3. */
  speed?: number
  oscillating?: boolean
  /** Short reading shown on the device, such as the AC's target temperature. */
  display?: string
  /** Christmas tree light effect mode. */
  lightMode?: ChristmasTreeLightMode
  /** Christmas tree ornament & gift color palette. */
  palette?: ChristmasTreePalette
  /** Whether the Christmas tree star topper is shown. */
  topper?: boolean
  /** Whether snow dust sits on the Christmas tree boughs. */
  snowDust?: boolean
}

export interface DeviceModel {
  setDeskLamp?: (enabled: boolean) => void
  kind: DeviceKind
  object: THREE.Group
  /** Where the hotspot sits, in the model's local space. */
  anchor: THREE.Vector3
  light?: THREE.PointLight
  setVisual: (visual: DeviceVisual) => void
  setVideoTexture?: (texture: THREE.VideoTexture | null) => void
  /**
   * Whether the model has steady ambient motion that can render at the throttled ambient rate.
   */
  ambient?: () => boolean
  /**
   * Advance the model's own motion.
   *
   * @returns Whether the model is still moving
   */
  update: (dt: number, time: number, reducedMotion: boolean) => boolean
}

function approach(current: number, target: number, dt: number, rate: number) {
  return current + (target - current) * (1 - Math.exp(-dt * rate))
}

function toneColor(tone: DeviceTone) {
  return TONE_COLORS[tone] ?? TONE_COLORS.idle
}

function glowMaterial(kit: Kit, color: string) {
  return kit.ownMaterial(color, { roughness: 0.4, emissive: color, emissiveIntensity: 0 })
}

/** Three tapered streams share a mesh and leave nearby wall devices pickable. */
function outletAir(kit: Kit, flap: THREE.Group, flapLength: number) {
  const segments = 16
  const verticesPerStream = (segments + 1) * 3
  const positions = new THREE.Float32BufferAttribute(new Float32Array(3 * verticesPerStream * 3), 3)
  positions.setUsage(THREE.DynamicDrawUsage)
  const colors = []
  const indices = []
  for (let stream = 0; stream < 3; stream++) {
    for (let step = 0; step <= segments; step++) {
      const t = step / segments
      const alpha = Math.min(1, t * 7) * (1 - t * t)
      // A bright centre and transparent edges keep the air soft against walls and screens.
      colors.push(1, 1, 1, 0, 1, 1, 1, alpha, 1, 1, 1, 0)
      if (step < segments) {
        for (let side = 0; side < 2; side++) {
          const left = stream * verticesPerStream + step * 3 + side
          indices.push(left, left + 3, left + 1, left + 1, left + 3, left + 4)
        }
      }
    }
  }
  const geometry = kit.track(new THREE.BufferGeometry())
  geometry.setIndex(indices)
  geometry.setAttribute('position', positions)
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4))
  const material = kit.track(new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide }))
  const mesh = new THREE.Mesh(geometry, material)
  mesh.frustumCulled = false
  mesh.visible = false
  mesh.raycast = () => {}

  function shape(heating: boolean, time: number) {
    // The air passes over the blade from inside the outlet. Local +Z faces the room.
    const up = Math.cos(flap.rotation.x)
    const forward = Math.sin(flap.rotation.x)
    const lipY = flap.position.y + flapLength * 0.6 * up + 0.018
    const lipZ = flap.position.z + flapLength * 0.6 * forward
    let vertex = 0
    for (let lane = -1; lane <= 1; lane++) {
      for (let step = 0; step <= segments; step++) {
        const t = step / segments
        const wave = heating ? Math.sin(t * 7 - time * 1.8 + lane * 0.5) * 0.075 : Math.sin(t * 3 - time * 1.3) * 0.025
        const x = lane * (0.28 + 0.12 * t) + wave * t
        const travel = t * (lane === 0 ? 0.74 : 0.59)
        const y = lipY + travel * up - 0.12 * t * t
        const z = lipZ + travel * forward
        const halfWidth = 0.075 * (1 - t * t)
        positions.setXYZ(vertex++, x - halfWidth, y, z)
        positions.setXYZ(vertex++, x, y, z)
        positions.setXYZ(vertex++, x + halfWidth, y, z)
      }
    }
    positions.needsUpdate = true
  }
  return { mesh, material, shape }
}

function airConditioner(kit: Kit): DeviceModel {
  const white = kit.material('#fbfcfd', { roughness: 0.35 })
  const object = new THREE.Group()

  // Draw side sections in (depth, height) and extrude them along the width.
  function section(profile: THREE.Shape, width: number, bevel: number) {
    const geometry = kit.track(new THREE.ExtrudeGeometry(profile, {
      depth: width, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 4, curveSegments: 10,
    }))
    geometry.translate(0, 0, -width / 2)
    geometry.rotateY(-Math.PI / 2)
    return geometry
  }
  const housing = new THREE.Shape()
  housing.moveTo(0.024, 0.15)
  housing.lineTo(0.185, 0.15)
  housing.quadraticCurveTo(0.245, 0.15, 0.245, 0.092)
  housing.lineTo(0.245, -0.035)
  housing.quadraticCurveTo(0.245, -0.053, 0.235, -0.062)
  housing.lineTo(0.159, -0.061)
  housing.lineTo(0.109, -0.142)
  housing.lineTo(0.108, -0.153)
  housing.lineTo(0.024, -0.153)
  housing.closePath()
  object.add(kit.mesh(section(housing, 1.14, 0.019), white))

  const duct = new THREE.Shape()
  duct.moveTo(0.144, -0.15)
  duct.lineTo(0.192, -0.082)
  duct.lineTo(0.235, -0.076)
  duct.lineTo(0.189, -0.094)
  duct.lineTo(0.153, -0.15)
  duct.closePath()
  object.add(kit.mesh(section(duct, 1.025, 0.002), kit.material('#596970'), 0, 0.002, -0.012, false))
  const guide = new THREE.Shape()
  guide.moveTo(0.178, -0.087)
  guide.lineTo(0.217, -0.083)
  guide.quadraticCurveTo(0.203, -0.111, 0.162, -0.134)
  guide.closePath()
  const fin = section(guide, 0.007, 0.001)
  for (const x of [-0.36, -0.12, 0.12, 0.36])
    object.add(kit.mesh(fin, kit.material('#7b898c'), x, 0, -0.012, false))

  const socket = new THREE.Shape()
  socket.moveTo(0.12, -0.058)
  socket.lineTo(0.248, -0.058)
  socket.quadraticCurveTo(0.22, -0.149, 0.16, -0.167)
  socket.quadraticCurveTo(0.13, -0.177, 0.12, -0.15)
  socket.closePath()
  const endCap = section(socket, 0.054, 0.011)
  for (const x of [-0.551, 0.551])
    object.add(kit.mesh(endCap, white, x))

  const pivotZ = 0.151
  const pivotY = -0.16
  const axle = kit.mesh(kit.cylinder(0.012, 0.012, 1.054, 12), kit.material('#acb8bc'), 0, pivotY, pivotZ, false)
  axle.rotation.z = Math.PI / 2
  object.add(axle)

  const louver = new THREE.Group()
  const flapLength = 0.128
  const closedAngle = THREE.MathUtils.degToRad(51)
  const blade = new THREE.Shape()
  blade.moveTo(-0.006, 0)
  blade.quadraticCurveTo(-0.014, 0.058, -0.002, flapLength)
  blade.quadraticCurveTo(0.002, flapLength + 0.002, 0.004, flapLength - 0.003)
  blade.quadraticCurveTo(0.008, 0.055, 0.008, 0)
  blade.closePath()
  louver.position.set(0, pivotY, pivotZ)
  louver.rotation.x = closedAngle
  const vane = kit.mesh(section(blade, 1.018, 0.002), kit.material('#e8eef0', { roughness: 0.46 }))
  // The close-fitting lip sits within a shadow-map texel of the cover.
  vane.receiveShadow = false
  louver.add(vane)
  object.add(louver)
  const led = glowMaterial(kit, TONE_COLORS.idle)
  object.add(kit.mesh(kit.roundedBox(0.078, 0.021, 0.008, 0.003), led, 0.45, 0.06, 0.266, false))

  // Temperature readout drawn on a small canvas.
  const canvas = document.createElement('canvas')
  canvas.width = 128
  canvas.height = 64
  const texture = kit.track(new THREE.CanvasTexture(canvas))
  texture.colorSpace = THREE.SRGBColorSpace
  const screen = kit.ownMaterial('#ffffff', { map: texture, roughness: 0.4, emissive: '#ffffff', emissiveIntensity: 0, transparent: true })
  screen.emissiveMap = texture
  object.add(kit.mesh(kit.plane(0.24, 0.12), screen, 0.24, 0.06, 0.268, false))

  const air = outletAir(kit, louver, flapLength)
  object.add(air.mesh)

  const light = new THREE.PointLight(TONE_COLORS.cool, 0, 2.6, 2)
  light.position.set(0, -0.6, 0.6)
  object.add(light)

  let visual: DeviceVisual = { active: false, tone: 'idle' }
  let flow = 0
  let heating = false
  let shown = ''
  function drawDisplay(text: string) {
    const context = canvas.getContext('2d')
    if (!context)
      return
    context.clearRect(0, 0, canvas.width, canvas.height)
    context.fillStyle = toneColor(visual.tone)
    context.font = '600 44px ui-rounded, "SF Pro Rounded", system-ui, sans-serif'
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    context.fillText(text, 64, 34)
    texture.needsUpdate = true
  }

  return {
    kind: 'air-conditioner',
    object,
    anchor: new THREE.Vector3(0, 0, 0.3),
    light,
    setVisual(next) {
      const toneChanged = visual.tone !== next.tone
      visual = next
      const color = toneColor(next.tone)
      led.color.set(color)
      led.emissive.set(color)
      led.emissiveIntensity = next.active ? 1.4 : 0
      if (next.tone === 'cool' || next.tone === 'heat') {
        heating = next.tone === 'heat'
        air.material.color.set(color)
        light.color.set(color)
      }
      const text = next.active ? (next.display ?? '') : ''
      if (text !== shown || toneChanged) {
        shown = text
        drawDisplay(text)
      }
      screen.emissiveIntensity = next.active ? 1 : 0
      screen.opacity = next.active ? 1 : 0
    },
    update(dt, time, reducedMotion) {
      const on = visual.active && (visual.tone === 'cool' || visual.tone === 'heat')
      const targetAngle = visual.active ? THREE.MathUtils.degToRad(visual.tone === 'heat' ? 127 : 94) : closedAngle
      const turn = approach(louver.rotation.x, targetAngle, dt, 6) - louver.rotation.x
      const angle = louver.rotation.x + THREE.MathUtils.clamp(turn, -dt * 1.6, dt * 1.6)
      louver.rotation.x = angle
      flow = approach(flow, on ? 1 : 0, dt, 3)
      light.intensity = flow * 0.9
      air.material.opacity = flow * 0.8 * THREE.MathUtils.smoothstep(angle, closedAngle + 0.14, closedAngle + 0.55)
      air.mesh.visible = air.material.opacity > 0.01
      if (air.mesh.visible)
        air.shape(heating, reducedMotion ? 0 : time)
      return Math.abs(angle - targetAngle) > 0.002 || Math.abs(flow - (on ? 1 : 0)) > 0.002 || (on && !reducedMotion)
    },
  }
}

function tvPicture(kit: Kit) {
  return kit.canvasTexture(256, 144, (context) => {
    const sky = context.createLinearGradient(0, 0, 0, 144)
    sky.addColorStop(0, '#7fb6ec')
    sky.addColorStop(1, '#e4f0fd')
    context.fillStyle = sky
    context.fillRect(0, 0, 256, 144)
    context.fillStyle = '#fff3c4'
    context.beginPath()
    context.arc(196, 42, 18, 0, Math.PI * 2)
    context.fill()
    context.fillStyle = '#ffffff'
    for (const [x, y, r] of [[56, 40, 14], [74, 34, 18], [94, 42, 13], [140, 64, 10], [154, 58, 13], [168, 64, 9]]) {
      context.beginPath()
      context.arc(x!, y!, r!, 0, Math.PI * 2)
      context.fill()
    }
    context.fillStyle = '#9ccf9f'
    context.beginPath()
    context.moveTo(0, 112)
    context.quadraticCurveTo(70, 70, 150, 108)
    context.quadraticCurveTo(210, 84, 256, 100)
    context.lineTo(256, 144)
    context.lineTo(0, 144)
    context.fill()
    context.fillStyle = '#6fb07a'
    context.beginPath()
    context.moveTo(0, 130)
    context.quadraticCurveTo(110, 96, 256, 126)
    context.lineTo(256, 144)
    context.lineTo(0, 144)
    context.fill()
  })
}

function television(kit: Kit): DeviceModel {
  const object = new THREE.Group()
  object.add(kit.mesh(kit.roundedBox(1.52, 0.9, 0.07, 0.035), kit.material('#2b3342', { roughness: 0.45 }), 0, 0, 0.035))
  const picture = tvPicture(kit)
  const screen = kit.ownMaterial('#121722', { roughness: 0.22, metalness: 0.1, emissive: '#ffffff', emissiveIntensity: 0, map: null })
  screen.emissiveMap = picture
  object.add(kit.mesh(kit.plane(1.42, 0.8), screen, 0, 0.01, 0.0715, false))
  const videoMaterial = kit.track(new THREE.MeshBasicMaterial({ toneMapped: false }))
  const videoScreen = kit.mesh(kit.plane(1.42, 0.8), videoMaterial, 0, 0.01, 0.0725, false)
  videoScreen.visible = false
  object.add(videoScreen)
  const led = glowMaterial(kit, TONE_COLORS.idle)
  object.add(kit.mesh(kit.sphere(0.012, 10, 8), led, 0.66, -0.425, 0.07, false))
  const light = new THREE.PointLight('#cfe4ff', 0, 3.2, 2)
  light.position.set(0, 0, 0.9)
  object.add(light)
  let visual: DeviceVisual = { active: false, tone: 'idle' }
  let power = 0
  return {
    kind: 'television',
    object,
    anchor: new THREE.Vector3(0, 0, 0.1),
    light,
    setVideoTexture(texture) {
      videoMaterial.map = texture
      videoMaterial.needsUpdate = true
      videoScreen.visible = Boolean(texture)
      if (texture) {
        const { videoWidth, videoHeight } = texture.image as HTMLVideoElement
        const ratio = (videoWidth / videoHeight) / (1.42 / 0.8)
        videoScreen.scale.set(Math.min(1, ratio), Math.min(1, 1 / ratio), 1)
      }
    },
    setVisual(next) {
      visual = next
      led.emissive.set(next.active ? TONE_COLORS.active : '#ff6b6b')
      led.emissiveIntensity = 0.9
    },
    update(dt, time, reducedMotion) {
      power = approach(power, visual.active ? 1 : 0, dt, 6)
      const flicker = reducedMotion ? 1 : 0.92 + Math.sin(time * 7.3) * 0.04 + Math.sin(time * 2.1) * 0.04
      screen.emissiveIntensity = videoScreen.visible ? 0 : power * flicker
      screen.color.set(videoScreen.visible || power > 0.5 ? '#000000' : '#121722')
      light.intensity = power * 0.9 * flicker
      return Math.abs(power - (visual.active ? 1 : 0)) > 0.002 || (visual.active && !reducedMotion)
    },
  }
}

/** The ElectricFan blade outline (radius 90 in SVG units, y pointing down). */
function bladeShape() {
  const shape = new THREE.Shape()
  shape.moveTo(0, 10)
  shape.bezierCurveTo(16, 10, 29, 23, 29, 39)
  shape.bezierCurveTo(29, 67.2, 16, 90, 0, 90)
  shape.bezierCurveTo(-16, 90, -29, 67.2, -29, 39)
  shape.bezierCurveTo(-29, 23, -16, 10, 0, 10)
  return shape
}

const FAN_SPIN = [0, 9, 15, 23]

function fan(kit: Kit): DeviceModel {
  const white = kit.material('#fbfcfd', { roughness: 0.35 })
  const accent = kit.material(PALETTE.fabricDeep, { roughness: 0.4 })
  const object = new THREE.Group()
  object.add(kit.mesh(kit.cylinder(0.2, 0.22, 0.06, 32), white, 0, 0.03, 0))
  const buttons = [0, 1, 2].map((index) => {
    const material = glowMaterial(kit, TONE_COLORS.cool)
    object.add(kit.mesh(kit.cylinder(0.022, 0.022, 0.02, 12), material, -0.06 + index * 0.06, 0.065, 0.12, false))
    return material
  })
  object.add(kit.mesh(kit.cylinder(0.026, 0.03, 0.78, 14), white, 0, 0.45, 0))

  const head = new THREE.Group()
  head.position.set(0, 0.88, 0)
  object.add(head)
  const tilt = new THREE.Group()
  tilt.rotation.x = -0.08
  head.add(tilt)
  const motor = kit.mesh(kit.sphere(0.1, 24, 16), white, 0, 0, -0.06)
  motor.scale.set(1, 1, 1.3)
  tilt.add(motor)

  const blades = new THREE.Group()
  blades.position.z = 0.06
  const geometry = kit.custom('fan-blade', () => {
    const extruded = new THREE.ExtrudeGeometry(bladeShape(), { depth: 2.4, bevelEnabled: true, bevelThickness: 0.8, bevelSize: 0.8, bevelSegments: 2, curveSegments: 14 })
    extruded.scale(0.0032, 0.0032, 0.0032)
    return extruded
  })
  const bladeMaterial = kit.material('#8cc8ee', { roughness: 0.3, transparent: true, opacity: 0.92 })
  for (let index = 0; index < 3; index++) {
    const pivot = new THREE.Group()
    pivot.rotation.z = (index / 3) * Math.PI * 2
    const blade = new THREE.Mesh(geometry, bladeMaterial)
    blade.castShadow = true
    // Pitch each petal about its own axis, like the 2D skew.
    blade.rotation.y = 0.32
    pivot.add(blade)
    blades.add(pivot)
  }
  blades.add(kit.mesh(kit.sphere(0.045, 18, 12), accent, 0, 0, 0.012))
  tilt.add(blades)

  const cage = kit.material('#e8edf3', { roughness: 0.4, metalness: 0.2 })
  tilt.add(kit.mesh(kit.torus(0.33, 0.012, Math.PI * 2, 8, 64), cage, 0, 0, 0.11, false))
  tilt.add(kit.mesh(kit.torus(0.33, 0.01, Math.PI * 2, 8, 64), cage, 0, 0, 0.0, false))
  tilt.add(kit.mesh(kit.torus(0.17, 0.007, Math.PI * 2, 6, 40), cage, 0, 0, 0.115, false))
  for (let index = 0; index < 8; index++) {
    const spoke = kit.mesh(kit.cylinder(0.005, 0.005, 0.33, 4), cage, 0, 0, 0.115, false)
    spoke.rotation.z = (index / 8) * Math.PI * 2
    spoke.position.set(Math.sin(-spoke.rotation.z) * 0.165, Math.cos(spoke.rotation.z) * 0.165, 0.115)
    tilt.add(spoke)
  }
  tilt.add(kit.mesh(kit.cylinder(0.05, 0.05, 0.02, 20), kit.material(PALETTE.ink, { roughness: 0.4 }), 0, 0, 0.12, false).rotateX(Math.PI / 2))

  let visual: DeviceVisual = { active: false, tone: 'idle' }
  let spin = 0
  let sway = 0
  let swayTime = 0
  return {
    kind: 'fan',
    object,
    anchor: new THREE.Vector3(0, 0.88, 0.12),
    setVisual(next) {
      visual = next
      buttons.forEach((material, index) => {
        material.emissiveIntensity = next.active && (next.speed ?? 1) === index + 1 ? 1.4 : 0
      })
    },
    update(dt, _time, reducedMotion) {
      const target = visual.active && !reducedMotion ? FAN_SPIN[visual.speed ?? 1] ?? 9 : 0
      spin = approach(spin, target, dt, target > spin ? 1.6 : 0.9)
      blades.rotation.z -= spin * dt
      const oscillate = visual.active && Boolean(visual.oscillating) && !reducedMotion
      if (oscillate)
        swayTime += dt
      sway = approach(sway, oscillate ? Math.sin(swayTime * 0.7) * 0.55 : 0, dt, 4)
      head.rotation.y = sway
      return spin > 0.05 || Math.abs(sway) > 0.002 || oscillate
    },
  }
}

/** Extrude a 2D shape with welded smooth normals so curved bevels show no faceted bands. */
function smoothExtrude(
  kit: Kit,
  shape: THREE.Shape,
  options: THREE.ExtrudeGeometryOptions,
  mapUv?: (x: number, y: number, z: number) => [number, number],
) {
  const raw = new THREE.ExtrudeGeometry(shape, options)
  raw.deleteAttribute('normal')
  if (mapUv) {
    const pos = raw.getAttribute('position')
    const uvs = new Float32Array(pos.count * 2)
    for (let index = 0; index < pos.count; index++) {
      const [u, v] = mapUv(pos.getX(index), pos.getY(index), pos.getZ(index))
      uvs[index * 2] = u
      uvs[index * 2 + 1] = v
    }
    raw.setAttribute('uv', new THREE.BufferAttribute(uvs, 2))
  }
  else {
    raw.deleteAttribute('uv')
  }
  const merged = mergeVertices(raw, 1e-5)
  raw.dispose()
  merged.computeVertexNormals()
  return kit.track(merged)
}

/** A turned disc with smooth rounded top and bottom bevels and flat caps. */
function beveledDisc(kit: Kit, radius: number, height: number, bevelTop: number, bevelBottom = 0, segments = 56) {
  const points: THREE.Vector2[] = [new THREE.Vector2(0, 0)]
  const bottom = Math.min(bevelBottom, radius * 0.45, height * 0.45)
  const top = Math.min(bevelTop, radius * 0.45, height - bottom)
  if (bottom > 0) {
    const steps = 6
    for (let step = 0; step <= steps; step++) {
      const angle = -Math.PI / 2 + (step / steps) * (Math.PI / 2)
      points.push(new THREE.Vector2(radius - bottom + Math.cos(angle) * bottom, bottom + Math.sin(angle) * bottom))
    }
  }
  else {
    points.push(new THREE.Vector2(radius, 0))
  }
  if (top > 0) {
    const steps = 8
    for (let step = 0; step <= steps; step++) {
      const angle = (step / steps) * (Math.PI / 2)
      points.push(new THREE.Vector2(radius - top + Math.cos(angle) * top, height - top + Math.sin(angle) * top))
    }
  }
  else {
    points.push(new THREE.Vector2(radius, height))
  }
  points.push(new THREE.Vector2(0, height))
  const geometry = new THREE.LatheGeometry(points, segments)
  geometry.computeVertexNormals()
  return kit.track(geometry)
}

/** A curved pill-shaped strip wrapped around +Z that tapers smoothly into a cylindrical shell. */
function curvedPillStrip(
  kit: Kit,
  baseRadius: number,
  protrusion: number,
  yBottom: number,
  yTop: number,
  halfAngle: number,
  angleSegments = 40,
  profileSegments = 10,
) {
  const positions: number[] = []
  const indices: number[] = []
  const yMid = (yBottom + yTop) / 2
  const halfH = (yTop - yBottom) / 2
  for (let i = 0; i <= angleSegments; i++) {
    const u = i / angleSegments
    const phi = (u * 2 - 1) * halfAngle
    const edge = Math.min(u, 1 - u) * 7
    const endFactor = edge >= 1 ? 1 : Math.sin(edge * Math.PI / 2)
    const sinP = Math.sin(phi)
    const cosP = Math.cos(phi)
    for (let j = 0; j <= profileSegments; j++) {
      const v = j / profileSegments
      const theta = (v - 0.5) * Math.PI
      const y = yMid + Math.sin(theta) * halfH
      const rProfile = Math.cos(theta) ** 0.45
      const r = baseRadius + protrusion * endFactor * rProfile
      positions.push(r * sinP, y, r * cosP)
    }
  }
  const stride = profileSegments + 1
  for (let i = 0; i < angleSegments; i++) {
    for (let j = 0; j < profileSegments; j++) {
      const a = i * stride + j
      const b = a + 1
      const c = a + stride
      const d = c + 1
      indices.push(a, c, b, b, c, d)
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return kit.track(geometry)
}

/** A tube along a curve with smooth spherical end caps (SVG round linecap in 3D). */
function cappedTube(
  kit: Kit,
  curve: THREE.Curve<THREE.Vector3>,
  tubularSegments: number,
  radius: number,
  radialSegments: number,
  material: THREE.Material,
  shadow = false,
) {
  const group = new THREE.Group()
  group.add(kit.mesh(kit.track(new THREE.TubeGeometry(curve, tubularSegments, radius, radialSegments, false)), material, 0, 0, 0, shadow))
  const cap = kit.sphere(radius, Math.max(10, radialSegments), Math.max(8, Math.round(radialSegments * 0.75)))
  for (const t of [0, 1]) {
    const point = curve.getPoint(t)
    group.add(kit.mesh(cap, material, point.x, point.y, point.z, shadow))
  }
  return group
}

/** Subtle vertical rib-knit texture for the hand warmer's cozy yellow sleeve. */
function knitTexture(kit: Kit) {
  const texture = kit.canvasTexture(128, 64, (context) => {
    context.fillStyle = '#ffbe3e'
    context.fillRect(0, 0, 128, 64)
    const ribs = 8
    const width = 128 / ribs
    for (let rib = 0; rib < ribs; rib++) {
      const x = rib * width
      const grad = context.createLinearGradient(x, 0, x + width, 0)
      grad.addColorStop(0, '#f4a92e')
      grad.addColorStop(0.35, '#ffcb5d')
      grad.addColorStop(0.6, '#ffc045')
      grad.addColorStop(1, '#f4a92e')
      context.fillStyle = grad
      context.fillRect(x, 0, width, 64)
      context.strokeStyle = 'rgba(255, 244, 212, 0.2)'
      context.lineWidth = 1
      for (let y = 0; y < 64; y += 8) {
        context.beginPath()
        context.moveTo(x + 3, y)
        context.lineTo(x + width / 2, y + 4)
        context.lineTo(x + width - 3, y)
        context.stroke()
      }
    }
  })
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.RepeatWrapping
  return texture
}

function robotVacuum(kit: Kit): DeviceModel {
  const object = new THREE.Group()
  const white = kit.material('#fbfcfd', { roughness: 0.28 })
  const deck = kit.material('#e6ecf4', { roughness: 0.36 })
  const seam = kit.material('#c8d2df', { roughness: 0.5 })
  const dark = kit.material('#445063', { roughness: 0.55 })
  const bumper = kit.material('#5c6b80', { roughness: 0.45 })
  const sensor = kit.material('#252e3d', { roughness: 0.16, metalness: 0.15 })

  // Recessed under-chassis skirt grounds the robot with a realistic shadow gap.
  object.add(kit.mesh(beveledDisc(kit, 0.242, 0.016, 0.004, 0.004, 48), dark, 0, 0.006, 0))
  // Smoothly beveled main chassis.
  object.add(kit.mesh(beveledDisc(kit, 0.27, 0.072, 0.015, 0.008, 64), white, 0, 0.016, 0))
  // Front bumper wrap and glossy IR obstacle sensor window on the forward (+Z) face.
  object.add(kit.mesh(curvedPillStrip(kit, 0.268, 0.006, 0.022, 0.056, Math.PI * 0.46, 44, 10), bumper, 0, 0, 0))
  object.add(kit.mesh(curvedPillStrip(kit, 0.271, 0.0045, 0.030, 0.048, Math.PI * 0.15, 24, 8), sensor, 0, 0, 0, false))

  // Precision-beveled top service lid set back clearly behind the eyes.
  object.add(kit.mesh(kit.torus(0.184, 0.0026, Math.PI * 2, 10, 64), seam, 0, 0.0885, -0.028, false).rotateX(Math.PI / 2))
  object.add(kit.mesh(beveledDisc(kit, 0.18, 0.011, 0.005, 0, 56), deck, 0, 0.087, -0.028, false))

  // High-segment status light ring around a low-profile central cap.
  const ring = glowMaterial(kit, TONE_COLORS.idle)
  object.add(kit.mesh(kit.torus(0.072, 0.0085, Math.PI * 2, 16, 48), ring, 0, 0.099, -0.038, false).rotateX(Math.PI / 2))
  object.add(kit.mesh(beveledDisc(kit, 0.062, 0.009, 0.004, 0, 36), kit.material('#f6f9fc', { roughness: 0.3 }), 0, 0.097, -0.038, false))

  const eye = kit.material(PALETTE.ink, { roughness: 0.22 })
  for (const side of [-1, 1]) {
    const mesh = kit.mesh(kit.sphere(0.019, 24, 16), eye, side * 0.056, 0.091, 0.192, false)
    mesh.scale.set(1, 1.4, 0.5)
    object.add(mesh)
  }

  // Spinning three-arm side brush with a round hub and gently swept bristles.
  const brush = new THREE.Group()
  brush.position.set(0.19, 0.012, 0.17)
  brush.add(kit.mesh(beveledDisc(kit, 0.022, 0.01, 0.003, 0.002, 20), bumper, 0, -0.004, 0, false))
  const bristleMat = kit.material('#8fa0b6', { roughness: 0.65 })
  const bristleCurve = new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(0.016, 0, 0),
    new THREE.Vector3(0.072, 0, 0.012),
    new THREE.Vector3(0.122, 0, 0.003),
  )
  for (let index = 0; index < 3; index++) {
    const arm = new THREE.Group()
    arm.rotation.y = (index / 3) * Math.PI * 2
    arm.add(cappedTube(kit, bristleCurve, 12, 0.0045, 8, bristleMat))
    brush.add(arm)
  }
  object.add(brush)
  let visual: DeviceVisual = { active: false, tone: 'idle' }
  return {
    kind: 'robot-vacuum',
    object,
    anchor: new THREE.Vector3(0, 0.12, 0),
    setVisual(next) {
      visual = next
      const color = toneColor(next.tone)
      ring.emissive.set(color)
      ring.color.set(color)
      ring.emissiveIntensity = next.active ? 1.5 : 0.25
    },
    update(dt, _time, reducedMotion) {
      if (visual.active && !reducedMotion)
        brush.rotation.y += dt * 14
      return visual.active && !reducedMotion
    },
  }
}

function handWarmer(kit: Kit): DeviceModel {
  const object = new THREE.Group()
  const body = kit.ownMaterial('#fff7e9', { roughness: 0.52, emissive: '#ffac64', emissiveIntensity: 0 })
  const knitMap = knitTexture(kit)
  const knit = kit.ownMaterial('#ffffff', { map: knitMap, roughness: 0.92, emissive: '#ff8b2c', emissiveIntensity: 0 })
  const trim = kit.ownMaterial('#ffe4a6', { roughness: 0.72, emissive: '#ffb24a', emissiveIntensity: 0 })

  // Model in icon units and scale down to a balanced diorama palm-warmer proportion (~25.5 × 19.5 cm).
  const shell = new THREE.Group()
  shell.scale.setScalar(0.0046)
  object.add(shell)

  function buildShape(profile: WarmerProfile) {
    const shape = new THREE.Shape()
    shape.moveTo(profile.start[0], -profile.start[1])
    for (const [x1, y1, x2, y2, x, y] of profile.curves)
      shape.bezierCurveTo(x1, -y1, x2, -y2, x, -y)
    shape.closePath()
    return shape
  }

  // Plump pebble-rounded cloud shell (smooth welded normals across deep quarter-ellipse bevels).
  const cloudGeo = smoothExtrude(kit, buildShape(cloud), {
    depth: 6,
    bevelSize: 2.8,
    bevelThickness: 5.2,
    bevelSegments: 10,
    curveSegments: 36,
  })
  shell.add(kit.mesh(cloudGeo, body, -32, 53.3, -3))

  // Snug ribbed cozy sleeve hugging the lower belly and standing flush at y = 0.
  const sleeveGeo = smoothExtrude(
    kit,
    buildShape(sleeve),
    {
      depth: 8.6,
      bevelSize: 1.3,
      bevelThickness: 4.4,
      bevelSegments: 10,
      curveSegments: 36,
    },
    (x, y) => [(x - 16) / 14, (y + 52) / 14],
  )
  shell.add(kit.mesh(sleeveGeo, knit, -32, 53.3, -4.3))

  // Stitched top rim accent matching the 2D icon (front and back).
  for (const z of [8.68, -8.68]) {
    const stitch = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(-12, 8.3, z),
      new THREE.Vector3(0, 5.3, z),
      new THREE.Vector3(12, 8.3, z),
    )
    shell.add(cappedTube(kit, stitch, 24, 0.42, 10, trim))
  }

  // Kawaii face seated cleanly on the front face (z = 8.2).
  const blush = kit.material('#f99583', { roughness: 0.72 })
  const eye = kit.material(PALETTE.ink, { roughness: 0.2 })
  const glint = kit.material('#ffffff', { roughness: 0.15 })
  for (const side of [-1, 1]) {
    const pupil = kit.mesh(kit.sphere(1.55, 20, 14), eye, side * 6, 21.3, 8.22, false)
    pupil.scale.set(1, 1.3, 0.45)
    const sparkle = kit.mesh(kit.sphere(0.4, 12, 8), glint, side * 6 - 0.52, 21.95, 8.8, false)
    sparkle.scale.set(1, 1, 0.45)
    const cheek = kit.mesh(kit.sphere(2.6, 20, 14), blush, side * 11, 17.3, 8.2, false)
    cheek.scale.set(1, 0.62, 0.28)
    shell.add(pupil, sparkle, cheek)
  }
  const smile = new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(-2.1, 17.4, 8.32),
    new THREE.Vector3(0, 15.3, 8.32),
    new THREE.Vector3(2.1, 17.4, 8.32),
  )
  shell.add(cappedTube(kit, smile, 20, 0.62, 12, eye))

  // Molded side strap anchor and draped silicone wrist strap for clear hand-warmer identity.
  const lug = kit.mesh(kit.roundedBox(2.4, 2.8, 3.2, 1.0), kit.material('#eadbc6', { roughness: 0.35, metalness: 0.15 }), 27.2, 16.4, 0)
  shell.add(lug)
  const strapCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(27.8, 16.4, 0.55),
    new THREE.Vector3(31.8, 15.6, 0.9),
    new THREE.Vector3(36.0, 10.6, -0.4),
    new THREE.Vector3(37.2, 3.4, -3.2),
    new THREE.Vector3(33.8, 1.6, -6.2),
    new THREE.Vector3(30.2, 6.2, -4.6),
    new THREE.Vector3(30.4, 13.8, -1.2),
    new THREE.Vector3(27.8, 16.4, -0.55),
  ])
  const strap = kit.mesh(
    kit.track(new THREE.TubeGeometry(strapCurve, 44, 0.92, 12, false)),
    kit.material('#ffd994', { roughness: 0.55 }),
  )
  shell.add(strap)

  // Subtle side power/temp button and status LED dot on the left rim.
  const button = kit.mesh(kit.roundedBox(1.4, 4.6, 2.8, 0.65), kit.material('#efe3d2', { roughness: 0.38 }), -27.5, 16.6, 0, false)
  button.rotation.z = 0.08
  const led = glowMaterial(kit, TONE_COLORS.warm)
  const ledDot = kit.mesh(kit.sphere(0.62, 14, 10), led, -28.2, 16.6, 0, false)
  ledDot.scale.set(0.45, 1, 1)
  shell.add(button, ledDot)

  // Slightly padded invisible raycast proxy keeps overview clicking effortless at the smaller scale.
  const hitProxy = new THREE.Mesh(
    kit.sphere(0.145, 10, 8),
    kit.track(new THREE.MeshBasicMaterial({ visible: false })),
  )
  hitProxy.position.set(0, 0.1, 0)
  object.add(hitProxy)

  const light = new THREE.PointLight('#ffa549', 0, 0.55, 2)
  light.position.set(0, 0.1, 0.04)
  object.add(light)

  let visual: DeviceVisual = { active: false, tone: 'idle' }
  let heat = 0
  return {
    kind: 'hand-warmer',
    object,
    anchor: new THREE.Vector3(0, 0.12, 0.05),
    light,
    setVisual(next) {
      visual = next
    },
    update(dt, time, reducedMotion) {
      heat = approach(heat, visual.active ? 1 : 0, dt, 3)
      const pulse = visual.active && !reducedMotion ? 0.82 + Math.sin(time * 2.4) * 0.18 : 1
      body.emissiveIntensity = heat * 0.45 * pulse
      knit.emissiveIntensity = heat * 0.95 * pulse
      trim.emissiveIntensity = heat * 0.65 * pulse
      led.emissiveIntensity = heat * 1.6 * pulse
      light.intensity = heat * 0.72 * pulse
      return Math.abs(heat - (visual.active ? 1 : 0)) > 0.002 || (visual.active && !reducedMotion)
    },
  }
}

function nightLight(kit: Kit): DeviceModel {
  const object = new THREE.Group()
  const body = new THREE.Group()
  // Slightly trimmer scale sits gracefully on 45–50 cm nightstands while staying clear in overview.
  body.scale.setScalar(0.84)
  object.add(body)

  // Oval turned wooden base with a recessed felt foot and brushed-brass touch dimmer.
  const pad = kit.mesh(beveledDisc(kit, 0.138, 0.006, 0.002, 0.002, 40), kit.material('#5b4838', { roughness: 0.95 }), 0, 0, 0, false)
  pad.scale.z = 0.78
  const base = kit.mesh(beveledDisc(kit, 0.154, 0.048, 0.012, 0.006, 48), kit.material(PALETTE.woodLight, { roughness: 0.58 }), 0, 0.004, 0)
  base.scale.z = 0.78
  const brass = kit.material('#c39d69', { roughness: 0.34, metalness: 0.42 })
  const dimmer = kit.mesh(beveledDisc(kit, 0.019, 0.007, 0.003, 0, 24), brass, 0.088, 0.05, 0.042, false)
  const dimmerLed = glowMaterial(kit, '#ffcf7a')
  const dimmerDot = kit.mesh(kit.sphere(0.005, 12, 8), dimmerLed, 0.088, 0.057, 0.042, false)
  dimmerDot.scale.y = 0.4

  // Flared turned-brass neck cradling the crescent shade.
  const stemPoints = [
    new THREE.Vector2(0, 0.049),
    new THREE.Vector2(0.052, 0.049),
    new THREE.Vector2(0.052, 0.053),
    new THREE.Vector2(0.044, 0.058),
    new THREE.Vector2(0.034, 0.072),
    new THREE.Vector2(0.032, 0.084),
    new THREE.Vector2(0.038, 0.098),
    new THREE.Vector2(0.044, 0.108),
    new THREE.Vector2(0.040, 0.114),
    new THREE.Vector2(0, 0.114),
  ]
  const stemGeo = kit.track(new THREE.LatheGeometry(stemPoints, 36))
  stemGeo.computeVertexNormals()
  const stem = kit.mesh(stemGeo, brass)

  // Smoothly welded blown opal-glass crescent shade.
  const profile = new THREE.Shape()
  profile.moveTo(0.086, 0.47)
  profile.bezierCurveTo(-0.046, 0.49, -0.189, 0.413, -0.20, 0.27)
  profile.bezierCurveTo(-0.222, 0.127, -0.112, 0.05, 0.009, 0.061)
  profile.bezierCurveTo(0.097, 0.061, 0.174, 0.116, 0.207, 0.204)
  profile.bezierCurveTo(0.13, 0.149, 0.02, 0.171, -0.024, 0.248)
  profile.bezierCurveTo(-0.068, 0.336, -0.024, 0.424, 0.086, 0.47)
  const geometry = smoothExtrude(kit, profile, {
    depth: 0.062,
    bevelSize: 0.009,
    bevelThickness: 0.022,
    bevelSegments: 10,
    curveSegments: 42,
  })
  const glass = kit.ownMaterial('#f7edda', { roughness: 0.42, emissive: '#ffcb79', emissiveIntensity: 0 })
  const shade = kit.mesh(geometry, glass, 0, 0.016, -0.031)

  body.add(pad, base, dimmer, dimmerDot, stem, shade)
  const desk = new THREE.Group()
  desk.name = '主卧米家台灯'
  desk.rotation.y = Math.PI
  desk.visible = false
  object.add(desk)
  const enamel = kit.material('#fafaf6', { roughness: .4 })
  const joint = kit.material('#b4b4ae')
  desk.add(
    kit.mesh(kit.cylinder(.079,.081,.024,36),enamel,0,.012,0),
    kit.mesh(kit.cylinder(.016,.016,.017,24),enamel,0,.032,.039),
    kit.mesh(kit.cylinder(.009,.011,.408,18),enamel,0,.223,-.048),
    kit.mesh(kit.cylinder(.013,.013,.025,18),joint,0,.429,-.048).rotateZ(Math.PI/2),
    kit.mesh(kit.roundedBox(.029,.022,.325,.009),enamel,0,.398,.106).rotateX(.2),
    kit.mesh(kit.roundedBox(.02,.006,.225,.003),glass,0,.376,.149).rotateX(.2),
  )
  const wire = new THREE.CatmullRomCurve3([new THREE.Vector3(0,.36,-.048),
    new THREE.Vector3(0,.427,-.084),new THREE.Vector3(0,.452,-.043),new THREE.Vector3(0,.422,.02)])
  desk.add(kit.mesh(kit.track(new THREE.TubeGeometry(wire,16,.0023,6,false)),kit.material('#c23822')))
  let level = 1
  const warm = new THREE.Color('#ffbd76'), cool = new THREE.Color('#f6faff')

  const light = new THREE.PointLight('#ffcb8c', 0, 2.8, 2)
  light.position.set(0, 0.27, 0.08)
  object.add(light)

  let lit = false
  let intensity = 0
  return {
    kind: 'night-light',
    object,
    anchor: new THREE.Vector3(-0.04, 0.21, 0.05),
    light,
    setDeskLamp(enabled) {
      body.visible = !enabled
      desk.visible = enabled
      light.position.set(0, enabled ? .335 : .27, enabled ? -.135 : .08)
      if (!enabled) {
        light.color.set('#ffcb8c')
        glass.emissive.set('#ffcb79')
        level = 1
      }
    },
    setVisual(next) {
      lit = next.active
      if (desk.visible) {
        level = THREE.MathUtils.clamp((next.brightness ?? 255) / 255, 0, 1)
        light.color.copy(warm).lerp(cool, THREE.MathUtils.clamp(((next.kelvin ?? 3800)-2700)/3800, 0, 1))
        glass.emissive.copy(light.color)
      }
    },
    update(dt, _time, reducedMotion) {
      const target = Number(lit) * level
      intensity = reducedMotion ? target : approach(intensity, target, dt, 9)
      if (Math.abs(intensity - target) < 0.002)
        intensity = target
      glass.emissiveIntensity = intensity * 1.65
      dimmerLed.emissiveIntensity = intensity * 1.3
      light.intensity = intensity * 2.35
      return intensity !== target
    },
  }
}

/** A charging dock for the robot vacuum. */
export function buildRobotDock(kit: Kit) {
  const object = new THREE.Group()
  object.add(kit.mesh(kit.roundedBox(0.4, 0.3, 0.14, 0.05), kit.material('#fbfcfd', { roughness: 0.32 }), 0, 0.15, 0))
  object.add(kit.mesh(kit.roundedBox(0.36, 0.02, 0.2, 0.008), kit.material('#5c6b80', { roughness: 0.48 }), 0, 0.01, 0.12))
  const contact = kit.material('#d2dae4', { roughness: 0.25, metalness: 0.6 })
  for (const side of [-1, 1])
    object.add(kit.mesh(kit.roundedBox(0.032, 0.006, 0.055, 0.002), contact, side * 0.06, 0.021, 0.13, false))
  object.add(kit.mesh(kit.sphere(0.014, 16, 12), kit.ownMaterial(TONE_COLORS.active, { emissive: TONE_COLORS.active, emissiveIntensity: 1.2 }), 0, 0.24, 0.072, false))
  return object
}

/**
 * Build the 3D model of a built-in device.
 *
 * @param kit - Resource kit for device models
 * @param kind - Device kind
 * @returns The model with its animation hooks
 */
export function buildDevice(kit: Kit, kind: DeviceKind): DeviceModel {
  switch (kind) {
    case 'air-conditioner': return airConditioner(kit)
    case 'television': return television(kit)
    case 'fan': return fan(kit)
    case 'robot-vacuum': return robotVacuum(kit)
    case 'hand-warmer': return handWarmer(kit)
    case 'night-light': return nightLight(kit)
    case 'christmas-tree': return buildChristmasTree(kit)
  }
}
