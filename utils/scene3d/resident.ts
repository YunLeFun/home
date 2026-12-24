import asset from '../../scripts/xiaoyun/asset.json'
import * as THREE from 'three'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import type { FurnitureSpec } from '~/constants/scene3d'
import type { ResolvedHome } from './layout'
import { furnitureFootprint } from './layout'
import { pillowDepth, pillowOffset } from './bedding'
import { roomBounds } from './projection'
import { SMART_BED_SPEC, solveSmartBedResidentPose } from './smart-bed'

export type Activity = 'awake' | 'warm' | 'sleep' | 'ride'

export interface ResidentWalkState {
  x: number
  z: number
  y?: number
  yaw: number
  /** 0 = standing idle in walk mode, ~0.62 = walking, 1 = jogging */
  blend: number
  /** Gait phase in radians, accumulated from distance moved. */
  phase: number
  /** 0..1 airborne factor for jump pose. */
  air?: number
  /** m/s vertical velocity while airborne. */
  airVy?: number
  /** 0..1 soft landing cushion impulse. */
  land?: number
  posture?: 'stand' | 'sit' | 'lie'
  bed?: FurnitureSpec | null
  /** 0..1 brief right-arm reach/tap gesture. */
  interact?: number
}

interface BoneSnapshot {
  bone: THREE.Bone
  restPos: THREE.Vector3
  restQuat: THREE.Quaternion
}

interface RigBone {
  bone: THREE.Bone
  restPos: THREE.Vector3
  restQuat: THREE.Quaternion
  axisX: THREE.Vector3
  axisY: THREE.Vector3
  axisZ: THREE.Vector3
}

// Prefer a clear spot near the front. Compute only when the layout or room changes.
export function standingSpot(home: ResolvedHome, roomId: string) {
  const { x0, x1, z0, z1 } = roomBounds(home.template, roomId)
  const obstacles = home.furniture.filter(f => f.roomId === roomId && f.kind !== 'rug').map(f => furnitureFootprint(f))
  const cx = (x0 + x1) / 2
  const cz = (z0 + z1) / 2
  const result = new THREE.Vector3(cx, 0.02, cz)
  let score = Infinity
  for (let z = z1 - 0.46; z > z0 + 0.38; z -= 0.15) {
    for (let x = x0 + 0.4; x < x1 - 0.36; x += 0.15) {
      const cost = Math.abs(x - cx) + Math.abs(z - z1 + (roomId === 'home-living' ? 2.86 : 0.78)) * 1.3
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
  model.updateMatrixWorld(true)

  const boneSnapshots: BoneSnapshot[] = []
  model.traverse((node) => {
    if (node instanceof THREE.Bone) {
      boneSnapshots.push({
        bone: node,
        restPos: node.position.clone(),
        restQuat: node.quaternion.clone(),
      })
    }
  })

  const tmpQuat = new THREE.Quaternion()
  function rigBone(name: string): RigBone | null {
    const node = model.getObjectByName(name)
    if (!(node instanceof THREE.Bone))
      return null
    const invWorld = node.getWorldQuaternion(new THREE.Quaternion()).invert()
    return {
      bone: node,
      restPos: node.position.clone(),
      restQuat: node.quaternion.clone(),
      axisX: new THREE.Vector3(1, 0, 0).applyQuaternion(invWorld).normalize(),
      axisY: new THREE.Vector3(0, 1, 0).applyQuaternion(invWorld).normalize(),
      axisZ: new THREE.Vector3(0, 0, 1).applyQuaternion(invWorld).normalize(),
    }
  }

  function resetSkeleton() {
    for (const snap of boneSnapshots) {
      snap.bone.position.copy(snap.restPos)
      snap.bone.quaternion.copy(snap.restQuat)
    }
  }

  function applyCharacterRot(rig: RigBone | null, rx = 0, ry = 0, rz = 0) {
    if (!rig)
      return
    rig.bone.quaternion.copy(rig.restQuat)
    if (rx) {
      tmpQuat.setFromAxisAngle(rig.axisX, rx)
      rig.bone.quaternion.multiply(tmpQuat)
    }
    if (ry) {
      tmpQuat.setFromAxisAngle(rig.axisY, ry)
      rig.bone.quaternion.multiply(tmpQuat)
    }
    if (rz) {
      tmpQuat.setFromAxisAngle(rig.axisZ, rz)
      rig.bone.quaternion.multiply(tmpQuat)
    }
  }

  const rig = {
    hips: rigBone('hips'),
    spine: rigBone('spine'),
    chest: rigBone('chest'),
    head: rigBone('head'),
    leftUpperLeg: rigBone('leftUpperLeg'),
    rightUpperLeg: rigBone('rightUpperLeg'),
    leftLowerLeg: rigBone('leftLowerLeg'),
    rightLowerLeg: rigBone('rightLowerLeg'),
    leftFoot: rigBone('leftFoot'),
    rightFoot: rigBone('rightFoot'),
    leftUpperArm: rigBone('leftUpperArm'),
    rightUpperArm: rigBone('rightUpperArm'),
    leftLowerArm: rigBone('leftLowerArm'),
    rightLowerArm: rigBone('rightLowerArm'),
    leftHem: rigBone('leftHem'),
    rightHem: rigBone('rightHem'),
    hairBack: rigBone('hairBack'),
    hairBackEnd: rigBone('hairBackEnd'),
    leftFan: rigBone('leftFan'),
    rightFan: rigBone('rightFan'),
    ahoge: rigBone('ahoge'),
  }

  const head = model.getObjectByName('head')!
  const restHead = head.quaternion.clone()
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
  let skeletonDirty = false

  function poseOnBed(
    bed: FurnitureSpec,
    t: number,
    options: {
      sleep: boolean
      blink: number
      walkLie: boolean
      duvets: ReadonlyMap<string, (amount: number) => void>
      smartBedFraction: number
    },
  ) {
    resetSkeleton()
    skeletonDirty = true
    const period = options.walkLie ? 4.2 : options.sleep ? 4.6 : 3.6
    const breath = 0.5 - 0.5 * Math.cos(t * Math.PI * 2 / period)
    const w = bed.w ?? 3
    const d = bed.d ?? 2.6
    const bare = bed.variant === 'bare'
    const scale = Math.min(0.58, w * 0.44, d * 0.37)
    const baseSlope = bare ? 0.13 : 0.31
    const basePosX = bare ? 0 : -w * pillowOffset
    const basePosY = bare ? 0.57 : 0.59
    const basePosZ = -d / 2 + pillowDepth + 0.07 + 1.12 * scale * Math.cos(baseSlope)
    const effectiveFraction = !bare && bed.id === SMART_BED_SPEC.bedId ? options.smartBedFraction : 0
    const pose = solveSmartBedResidentPose({
      baseY: basePosY,
      baseZ: basePosZ,
      baseSlope,
      scale,
      fraction: effectiveFraction,
    })

    root.position.set(bed.x, bed.y ?? 0, bed.z ?? 0)
    root.rotation.y = THREE.MathUtils.degToRad(bed.rotation ?? 0)
    model.rotation.set(pose.slope - Math.PI / 2, 0, 0)
    model.scale.setScalar(scale)
    model.position.set(basePosX, pose.posY, pose.posZ)

    if (pose.fraction > 0) {
      applyCharacterRot(rig.leftUpperLeg, pose.hipFlex)
      applyCharacterRot(rig.rightUpperLeg, pose.hipFlex)
      applyCharacterRot(rig.leftLowerLeg, pose.kneeFlex)
      applyCharacterRot(rig.rightLowerLeg, pose.kneeFlex)
      applyCharacterRot(rig.leftFoot, pose.footFlex)
      applyCharacterRot(rig.rightFoot, pose.footFlex)
      applyCharacterRot(rig.leftHem, pose.hemFlex)
      applyCharacterRot(rig.rightHem, pose.hemFlex)
      applyCharacterRot(rig.leftUpperArm, pose.armForward, 0, -pose.armSpread)
      applyCharacterRot(rig.rightUpperArm, pose.armForward, 0, pose.armSpread)
      applyCharacterRot(rig.leftLowerArm, pose.forearmFlex)
      applyCharacterRot(rig.rightLowerArm, pose.forearmFlex)
      applyCharacterRot(rig.hairBack, -pose.hairPush)
      applyCharacterRot(rig.hairBackEnd, -pose.hairPush * 0.45)
      applyCharacterRot(rig.leftFan, -pose.hairPush * 0.6)
      applyCharacterRot(rig.rightFan, -pose.hairPush * 0.6)
    }

    if (rig.chest)
      rig.chest.bone.position.z = rig.chest.restPos.z + breath * 0.012

    const headPitch = options.sleep
      ? -0.15 * (1 - pose.fraction) ** 2
      : 0.24 * (1 - pose.fraction * 0.65)
    const headYaw = options.sleep
      ? (0.19 + 0.025 * Math.sin(t * 0.65)) * (1 - pose.fraction * 0.35)
      : 0.05 + (options.walkLie ? 0.025 * Math.sin(t * 0.65) : 0)
    applyCharacterRot(rig.head, headPitch, headYaw, 0)

    expression('blinkLeft', options.sleep ? 1 : options.blink)
    expression('blinkRight', options.sleep ? 1 : options.blink)
    expression('close', 1)
    expression('lookUp', 0)
    expression('browUp', 0)
    options.duvets.get(bed.id)?.(0.95 + 0.05 * breath)
  }

  function update(
    home: ResolvedHome,
    room: string,
    state: Activity,
    robot: THREE.Object3D | undefined,
    t: number,
    pitch: number,
    duvets: ReadonlyMap<string, (amount: number) => void>,
    walk?: ResidentWalkState,
    smartBedFraction = 0,
  ) {
    if (lastHome !== home || room !== lastRoom) {
      lastHome = home
      lastRoom = room
      spot = standingSpot(home, room)
    }

    if (walk) {
      skeletonDirty = true
      wave?.stop()
      root.visible = true
      const blink = Math.exp(-(((t % 3.4 - 1.25) / 0.085) ** 2))

      if (walk.posture === 'lie' && walk.bed) {
        poseOnBed(walk.bed, t, {
          sleep: false,
          blink,
          walkLie: true,
          duvets,
          smartBedFraction,
        })
        return
      }

      resetSkeleton()
      expression('browUp', 0)

      model.rotation.set(0, 0, 0)
      model.position.set(0, 0, 0)
      model.scale.setScalar(0.65)
      root.rotation.y = walk.yaw

      if (walk.posture === 'sit') {
        root.position.set(walk.x, walk.y ?? 0.18, walk.z)
        const sway = Math.sin(t * 2.2)
        applyCharacterRot(rig.leftUpperLeg, -1.42, 0.06, 0)
        applyCharacterRot(rig.rightUpperLeg, -1.42, -0.06, 0)
        applyCharacterRot(rig.leftLowerLeg, 1.36 + 0.06 * Math.sin(t * 2.2 + 0.5))
        applyCharacterRot(rig.rightLowerLeg, 1.36 + 0.06 * Math.sin(t * 2.2 - 0.5))
        applyCharacterRot(rig.leftFoot, 0.12)
        applyCharacterRot(rig.rightFoot, 0.12)
        applyCharacterRot(rig.spine, 0.03)
        if (rig.chest)
          rig.chest.bone.position.z = rig.chest.restPos.z + 0.004 * Math.sin(t * 2.1)
        applyCharacterRot(rig.leftUpperArm, -0.26, 0, -0.24)
        applyCharacterRot(rig.rightUpperArm, -0.26, 0, 0.24)
        applyCharacterRot(rig.leftLowerArm, -0.52)
        applyCharacterRot(rig.rightLowerArm, -0.52)
        applyCharacterRot(rig.leftHem, -0.75)
        applyCharacterRot(rig.rightHem, -0.75)
        applyCharacterRot(rig.head, -Math.min(0.24, pitch * 0.25), 0.05 * Math.sin(t * 0.9), 0.03 * sway)
        expression('blinkLeft', blink)
        expression('blinkRight', blink)
        expression('close', 0.45)
        expression('lookUp', Math.min(0.6, pitch * 0.6))
        return
      }

      root.position.set(walk.x, 0.025 + (walk.y ?? 0), walk.z)

      const b = THREE.MathUtils.clamp(walk.blend, 0, 1)
      const air = THREE.MathUtils.clamp(walk.air ?? 0, 0, 1)
      const land = THREE.MathUtils.clamp(walk.land ?? 0, 0, 1)
      const vy = THREE.MathUtils.clamp((walk.airVy ?? 0) / 3.5, -1, 1)
      const interact = THREE.MathUtils.clamp(walk.interact ?? 0, 0, 1)
      const reach = Math.sin(interact * Math.PI)
      const gw = 1 - air
      const s = Math.sin(walk.phase)
      const c = Math.cos(walk.phase)
      const mix = (a: number, target: number, k: number) => a + (target - a) * k

      if (rig.hips) {
        const walkBob = b * gw * (Math.abs(c) * 0.024 - 0.015)
        const landDip = -0.045 * land * gw
        rig.hips.bone.position.y = rig.hips.restPos.y + walkBob + landDip
        applyCharacterRot(rig.hips, 0, -s * 0.12 * b * gw, c * 0.04 * b * gw)
      }

      const walkLeftKnee = Math.max(0, Math.cos(walk.phase + 0.25)) * 0.72 * b + 0.04 * b
      const walkRightKnee = Math.max(0, -Math.cos(walk.phase + 0.25)) * 0.72 * b + 0.04 * b
      const leftUpperLegX = mix(-s * 0.48 * b - 0.22 * land, -0.38, air)
      const rightUpperLegX = mix(s * 0.48 * b - 0.22 * land, -0.18, air)
      const leftKnee = mix(walkLeftKnee + 0.34 * land, 0.62, air)
      const rightKnee = mix(walkRightKnee + 0.34 * land, 0.44, air)
      const leftFootX = mix((-s * 0.14 - walkLeftKnee * 0.35) * b, 0.22, air)
      const rightFootX = mix((s * 0.14 - walkRightKnee * 0.35) * b, 0.22, air)
      applyCharacterRot(rig.leftUpperLeg, leftUpperLegX)
      applyCharacterRot(rig.rightUpperLeg, rightUpperLegX)
      applyCharacterRot(rig.leftLowerLeg, leftKnee)
      applyCharacterRot(rig.rightLowerLeg, rightKnee)
      applyCharacterRot(rig.leftFoot, leftFootX)
      applyCharacterRot(rig.rightFoot, rightFootX)

      applyCharacterRot(rig.spine, (0.05 * b + 0.04 * b * b + 0.08 * land) * gw - 0.04 * vy * air)
      applyCharacterRot(rig.chest, 0.03 * b * gw, s * 0.09 * b * gw)
      if (rig.chest)
        rig.chest.bone.position.z = rig.chest.restPos.z + (1 - b) * gw * 0.004 * Math.sin(t * 2.1)

      const leftArmX = mix(s * 0.44 * b, -0.35, air)
      const leftArmZ = mix(-0.26, 0.52, air)
      const rightArmX = mix(-s * 0.44 * b, -0.35, air) - 0.95 * reach
      const rightArmZ = mix(0.26, -0.52, air)
      applyCharacterRot(rig.leftUpperArm, leftArmX, 0, leftArmZ)
      applyCharacterRot(rig.rightUpperArm, rightArmX, 0, rightArmZ)
      applyCharacterRot(rig.leftLowerArm, mix(-0.18 - Math.max(0, -s) * 0.24 * b, -0.32, air))
      applyCharacterRot(rig.rightLowerArm, mix(-0.18 - Math.max(0, s) * 0.24 * b, -0.32, air) - 0.35 * reach)

      const skirtFloat = -0.22 * Math.max(0, -vy) * air + 0.1 * Math.max(0, vy) * air
      applyCharacterRot(rig.leftHem, -Math.max(0, s) * 0.24 * b * gw - 0.03 * b * gw + skirtFloat)
      applyCharacterRot(rig.rightHem, -Math.max(0, -s) * 0.24 * b * gw - 0.03 * b * gw + skirtFloat)
      const hairPitch = (0.08 * b + Math.abs(c) * 0.06 * b) * gw + (0.14 - 0.12 * vy) * air
      const hairRoll = s * 0.04 * b * gw
      applyCharacterRot(rig.hairBack, hairPitch, 0, hairRoll)
      applyCharacterRot(rig.hairBackEnd, hairPitch * 0.7, 0, hairRoll * 0.6)
      applyCharacterRot(rig.leftFan, (0.07 * b + Math.abs(c) * 0.05 * b) * gw + 0.1 * air, 0, hairRoll)
      applyCharacterRot(rig.rightFan, (0.07 * b + Math.abs(c) * 0.05 * b) * gw + 0.1 * air, 0, hairRoll)
      applyCharacterRot(rig.ahoge, 0.12 * b * gw * Math.sin(walk.phase * 2) - 0.22 * vy * air)

      applyCharacterRot(
        rig.head,
        -0.06 * b * gw - Math.min(0.28, pitch * 0.3) * (1 - b * 0.5) - 0.08 * air,
        0,
        0.035 * Math.sin(t * 1.7) * (1 - b * 0.4),
      )

      expression('blinkLeft', blink)
      expression('blinkRight', blink)
      expression('close', 0.55 - 0.3 * air)
      expression('browUp', 0.35 * air)
      expression('lookUp', Math.min(0.7, pitch) * (1 - b * 0.5))
      return
    }

    const bed = home.furniture.find(f => f.kind === 'bed')
    const tucked = !!bed && (state === 'warm' || state === 'sleep')
    const sleep = state === 'sleep'
    const ride = state === 'ride' && robot?.visible
    const blink = Math.exp(-(((t % 3.4 - 1.25) / 0.085) ** 2))
    root.visible = Boolean(tucked || ride || spot)
    if (tucked && bed) {
      wave?.stop()
      poseOnBed(bed, t, {
        sleep,
        blink,
        walkLie: false,
        duvets,
        smartBedFraction,
      })
      return
    }

    if (skeletonDirty) {
      resetSkeleton()
      sampledHead.copy(restHead)
      expression('browUp', 0)
      skeletonDirty = false
    }

    head.quaternion.copy(sampledHead)
    chest.position.copy(restChest)
    wave?.play()
    mixer.setTime(t)
    sampledHead.copy(head.quaternion)
    // Pose relative to the current animation sample so repeated draws never accumulate tilt.
    expression('blinkLeft', blink)
    expression('blinkRight', blink)
    expression('close', 0.55)
    expression('lookUp', Math.min(0.9, pitch))
    root.rotation.y = 0
    model.rotation.x = 0
    model.position.set(0, 0, 0)
    model.scale.setScalar(ride ? 0.43 : 0.65)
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
