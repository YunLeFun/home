import asset from '../../scripts/xiaoyun/asset.json'
import * as THREE from 'three'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import type { ResolvedHome } from './layout'
import { furnitureFootprint } from './layout'
import { pillowDepth, pillowOffset } from './bedding'
import { roomBounds } from './projection'

export type Activity = 'awake' | 'warm' | 'sleep' | 'ride'

// Prefer a clear spot near the front. Compute only when the layout or room changes.
function standingSpot(home: ResolvedHome, roomId: string) {
  const { x0, x1, z0, z1 } = roomBounds(home.template, roomId)
  const obstacles = home.furniture.filter(f => f.roomId === roomId && f.kind !== 'rug').map(f => furnitureFootprint(f))
  const cx = (x0 + x1) / 2
  const cz = (z0 + z1) / 2
  const result = new THREE.Vector3(cx, 0.02, cz)
  let score = Infinity
  for (let z = z1 - 0.46; z > z0 + 0.38; z -= 0.15) {
    for (let x = x0 + 0.4; x < x1 - 0.36; x += 0.15) {
      const cost = Math.abs(x - cx) + Math.abs(z - z1 + (roomId==='home-living'?2.86:0.78)) * 1.3
      if (cost >= score || obstacles.some(o => o && x > o.x0 - 0.35 && x < o.x1 + 0.35 && z > o.z0 - 0.35 && z < o.z1 + 0.35))
        continue
      result.set(x, 0.025, z)
      score = cost
    }
  }
  return score < Infinity ? result : null
}

export async function loadResident() {
  const { scene: model, animations } = await new GLTFLoader()
    .setMeshoptDecoder(MeshoptDecoder)
    .loadAsync(`/scene/xiaoyun-${asset.version}.glb?v=${asset.sha256.slice(0, 12)}`)
  const root = new THREE.Group()
  const head = model.getObjectByName('head')!
  const sampledHead = head.quaternion.clone()
  const face = model.getObjectByName('Expression') as THREE.Mesh
  const mixer = new THREE.AnimationMixer(model)
  const greeting = THREE.AnimationClip.findByName(animations, 'Hello')
  const wave = greeting ? mixer.clipAction(greeting) : null
  const chest = model.getObjectByName('chest')!
  const restChest = chest.position.clone()
  for (const name of ['Home', 'Original', 'Star']) {
    const clip = model.getObjectByName(`Clip_${name}`)!
    clip.visible = name === 'Home'
    clip.scale.setScalar(1)
  }
  const materials = new Set<THREE.Material>()
  const baseColors = new Map<THREE.MeshBasicMaterial, THREE.Color>()
  model.traverse((part) => {
    if (part instanceof THREE.SkinnedMesh)
      part.frustumCulled = false
    if (!(part instanceof THREE.Mesh))
      return
    part.castShadow = !part.name.startsWith('Ink_')
    for (const material of [part.material].flat()) {
      materials.add(material)
      if (material instanceof THREE.MeshBasicMaterial && !baseColors.has(material))
        baseColors.set(material, material.color.clone())
    }
  })
  // Tint the baked cel shading and ink together, sampling the bedside light at face height.
  const tint = new THREE.Color()
  const facePosition = new THREE.Vector3()
  const lampPosition = new THREE.Vector3()
  function setLighting(ambient: THREE.Color, lamp?: THREE.PointLight) {
    tint.copy(ambient)
    if (lamp && lamp.intensity > 0) {
      const distance = head.getWorldPosition(facePosition).distanceTo(lamp.getWorldPosition(lampPosition))
      const falloff = 1 - THREE.MathUtils.smoothstep(distance, 0, lamp.distance)
      tint.lerp(lamp.color, Math.min(0.55, lamp.intensity * 0.22 * falloff) * (1 - ambient.r))
    }
    for (const [material, base] of baseColors)
      material.color.copy(base).multiply(tint)
  }
  function expression(name: string, amount: number) {
    const index = face.morphTargetDictionary?.[name]
    if (index !== undefined && face.morphTargetInfluences)
      face.morphTargetInfluences[index] = amount
  }
  root.add(model)
  let lastHome: ResolvedHome | undefined
  let lastRoom: string | undefined
  let spot: THREE.Vector3 | null = null
  function update(home: ResolvedHome, room: string, state: Activity, robot: THREE.Object3D | undefined, t: number, pitch: number, duvets: ReadonlyMap<string, (amount: number) => void>) {
    if (lastHome !== home || room !== lastRoom) {
      lastHome = home
      lastRoom = room
      spot = standingSpot(home, room)
    }
    const bed = home.furniture.find(f => f.kind === 'bed')
    const tucked = !!bed && (state === 'warm' || state === 'sleep')
    const sleep = state === 'sleep'
    const ride = state === 'ride' && robot?.visible
    root.visible = Boolean(tucked || ride || spot)
    head.quaternion.copy(sampledHead)
    chest.position.copy(restChest)
    if (tucked) {
      wave?.stop()
    }
    else {
      wave?.play()
      mixer.setTime(t)
    }
    sampledHead.copy(head.quaternion)
    // Pose relative to the current animation sample so repeated draws never accumulate tilt.
    const blink = Math.exp(-(((t % 3.4 - 1.25) / 0.085) ** 2))
    expression('blinkLeft', sleep ? 1 : blink)
    expression('blinkRight', sleep ? 1 : blink)
    expression('close', tucked ? 1 : 0.55)
    expression('lookUp', tucked ? 0 : Math.min(0.9, pitch))
    root.rotation.y = 0
    model.rotation.x = 0
    model.position.set(0, 0, 0)
    model.scale.setScalar(ride ? 0.43 : 0.65)
    if (tucked && bed) {
      const breath = 0.5 - 0.5 * Math.cos(t * Math.PI * 2 / (sleep ? 4.6 : 3.6))
      const w = bed.w ?? 3
      const d = bed.d ?? 2.6
      const bare = bed.variant === 'bare'
      const scale = Math.min(0.58, w * 0.44, d * 0.37)
      root.position.set(bed.x, bed.y ?? 0, bed.z ?? 0)
      root.rotation.y = THREE.MathUtils.degToRad(bed.rotation ?? 0)
      // Rotate around the pillow contact point. The slope lowers the feet
      // onto the mattress while the back of the head rests on the pillow.
      const slope = bare ? 0.13 : 0.31
      model.rotation.x = slope - Math.PI / 2
      model.scale.setScalar(scale)
      model.position.set(bare ? 0 : -w * pillowOffset, bare ? 0.57 : 0.59, -d / 2 + pillowDepth + 0.07 + 1.12 * scale * Math.cos(slope))
      chest.position.z += breath * 0.012
      head.rotateY(sleep ? 0.19 + 0.025 * Math.sin(t * 0.65) : 0.05)
      head.rotateX(sleep ? -0.15 : 0.24)
      duvets.get(bed.id)?.(0.95 + 0.05 * breath)
      return
    }
    head.rotateX(-Math.min(0.42, pitch * 0.52))
    head.rotateZ(0.045 * Math.sin(t * 1.7))
    if (ride && robot) {
      root.position.copy(robot.position)
      root.position.y += 0.13
      root.rotation.y = Math.sin(t * 3) * 0.28
    }
    else if (spot) {
      root.position.copy(spot)
      root.rotation.y = -pitch * 0.15 + Math.sin(t * 0.8) * 0.1
    }
  }
  const santaHat = new THREE.Group()
  santaHat.name = 'SantaHat'
  santaHat.visible = false
  // Meshopt GLB, head-local coordinates. Clip_Home ends at .319, the
  // side buns at .457 and Crown at .532. Keep the brim above the clip.
  santaHat.position.set(0, 0.411, -0.036)
  head.add(santaHat)
  const foretuft = ['Crescent', 'Ink_Crescent'].map(name => model.getObjectByName(name))
    .filter((node): node is THREE.Object3D => !!node)
    .map(node => ({ node, visible: node.visible }))

  // The resident's existing traversal disposes each geometry. Register the
  // two fabrics separately because the GLB material pass has already run.
  const fur = new THREE.MeshStandardMaterial({ color: '#fff8ec', roughness: 0.96 })
  const velvet = new THREE.MeshStandardMaterial({ color: '#ce283c', roughness: 0.88 })
  materials.add(fur)
  materials.add(velvet)
  function hatPart(geometry: THREE.BufferGeometry, material: THREE.Material) {
    const mesh = new THREE.Mesh(geometry, material)
    mesh.castShadow = mesh.receiveShadow = true
    santaHat.add(mesh)
    return mesh
  }
  const cuff = new THREE.TorusGeometry(0.343, 0.07, 16, 144)
  const trim = cuff.getAttribute('position')
  for (let i = 0; i < trim.count; i++) {
    const a = Math.atan2(trim.getY(i), trim.getX(i))
    const fluff = 1 + 0.1 * Math.cos(24 * a)
    const r = 0.343 + (Math.hypot(trim.getX(i), trim.getY(i)) - 0.343) * fluff
    trim.setXYZ(i, r * Math.cos(a), trim.getZ(i) * fluff, -r * Math.sin(a) * 0.97)
  }
  cuff.computeVertexNormals()
  hatPart(cuff, fur)

  const bend = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -0.016, 0), new THREE.Vector3(0, 0.11, 0),
    new THREE.Vector3(0.055, 0.264, 0.015), new THREE.Vector3(0.185, 0.357, 0.037),
    new THREE.Vector3(0.334, 0.324, 0.082), new THREE.Vector3(0.421, 0.17, 0.113),
  ])
  const steps = 48
  const sides = 48
  const cone = new THREE.TubeGeometry(bend, steps, 1, sides)
  const cloth = cone.getAttribute('position')
  const point = new THREE.Vector3()
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    const center = bend.getPointAt(t)
    // Keep the wide base level. Only turn the cross sections once the
    // velvet has narrowed enough to follow the bend without folding over.
    const tilt = 2.68 * THREE.MathUtils.smootherstep(t, 0.27, 1)
    for (let j = 0; j <= sides; j++) {
      const index = i * (sides + 1) + j
      const fold = 1 + 0.027 * Math.sin(16 * Math.PI * j / sides + t * 4)
      const radius = 0.025 + 0.326 * (1 - t) ** 1.65 * fold
      const a = j * Math.PI * 2 / sides
      point.set(Math.cos(a) * Math.cos(tilt), -Math.cos(a) * Math.sin(tilt), Math.sin(a))
      point.multiplyScalar(radius).add(center)
      cloth.setXYZ(index, point.x, point.y, point.z)
    }
  }
  cone.computeVertexNormals()
  hatPart(cone, velvet)
  const pom = hatPart(new THREE.SphereGeometry(0.092, 24, 16), fur)
  pom.position.copy(bend.getPoint(1))
  function setFestive(enabled: boolean) {
    santaHat.visible = enabled
    for (const { node, visible } of foretuft)
      node.visible = visible && !enabled
  }
  function dispose() {
    mixer.stopAllAction()
    mixer.uncacheRoot(model)
    root.removeFromParent()
    root.traverse((o) => {
      if (!(o instanceof THREE.Mesh))
        return
      if (o instanceof THREE.SkinnedMesh)
        o.skeleton.dispose()
      o.geometry.dispose()
    })
    materials.forEach(m => m.dispose())
  }
  return { root, update, setLighting, setFestive, dispose }
}
