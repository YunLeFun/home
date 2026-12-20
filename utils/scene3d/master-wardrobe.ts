import * as THREE from 'three'
import type { FurnitureSpec } from '~/constants/scene3d'
import { MASTER_WARDROBE } from '~/constants/furniture'
import type { BuiltFurniture } from './furniture'
import type { Kit } from './kit'

export type MasterWardrobeDoorState = 'closed' | 'open-left' | 'open-right'

export interface MasterWardrobeLayout {
  w: number
  d: number
  h: number
  halfW: number
  halfD: number
  endW: number
  endCenterX: number
  mainLeftX: number
  mainW: number
  mainCenterX: number
  panelT: number
  innerLeftX: number
  innerRightX: number
  innerW: number
  innerCenterX: number
  plinthH: number
  trackBottomH: number
  topY: number
  upperBottomY: number
  upperTrackH: number
  upperH: number
  upperCenterY: number
  doorBottomY: number
  doorTopY: number
  doorH: number
  doorCenterY: number
  backT: number
  interiorBackZ: number
  interiorFrontZ: number
  carcassFrontZ: number
  doorT: number
  rearDoorZ: number
  frontDoorZ: number
  upperDoorT: number
  upperDoorZ: number
  overlap: number
  leafW: number
  leftClosedX: number
  rightClosedX: number
  slideDistance: number
}

const SLIDE_DURATION = 0.45
const DOOR_CYCLE: readonly MasterWardrobeDoorState[] = ['closed', 'open-left', 'open-right']
const DOOR_TARGETS: Record<MasterWardrobeDoorState, readonly [number, number]> = {
  'closed': [0, 0],
  'open-left': [1, 0],
  'open-right': [0, 1],
}

export function computeMasterWardrobeLayout(
  w: number = MASTER_WARDROBE.size.w,
  d: number = MASTER_WARDROBE.size.d,
  h: number = MASTER_WARDROBE.size.h,
): MasterWardrobeLayout {
  const halfW = w / 2
  const halfD = d / 2
  const endW = Math.min(0.4, w * 0.24)
  const mainLeftX = -halfW + endW
  const endCenterX = -halfW + endW / 2
  const mainW = w - endW
  const mainCenterX = mainLeftX + mainW / 2

  const panelT = 0.022
  const innerLeftX = mainLeftX + panelT
  const innerRightX = halfW - panelT
  const innerW = innerRightX - innerLeftX
  const innerCenterX = (innerLeftX + innerRightX) / 2

  const plinthH = 0.055
  const trackBottomH = 0.017
  const topY = h - 0.008
  const upperBottomY = Math.round(h * 0.802 * 1000) / 1000
  const upperTrackH = 0.038
  const upperH = topY - upperBottomY
  const upperCenterY = upperBottomY + upperH / 2

  const doorBottomY = plinthH + 0.009
  const doorTopY = upperBottomY - 0.025
  const doorH = doorTopY - doorBottomY
  const doorCenterY = (doorBottomY + doorTopY) / 2

  const backT = 0.016
  const interiorBackZ = -halfD + backT + 0.004
  const upperDoorT = 0.022
  const upperDoorZ = halfD - 0.02
  const carcassFrontZ = upperDoorZ - upperDoorT / 2
  const doorT = 0.022
  const frontDoorZ = carcassFrontZ - 0.01
  const rearDoorZ = frontDoorZ - 0.034
  const interiorFrontZ = rearDoorZ - 0.032

  const overlap = 0.026
  const leafW = innerW / 2 + overlap / 2
  const leftClosedX = innerLeftX + leafW / 2
  const rightClosedX = innerRightX - leafW / 2
  const slideDistance = (innerW - leafW) * 0.94

  return {
    w,
    d,
    h,
    halfW,
    halfD,
    endW,
    endCenterX,
    mainLeftX,
    mainW,
    mainCenterX,
    panelT,
    innerLeftX,
    innerRightX,
    innerW,
    innerCenterX,
    plinthH,
    trackBottomH,
    topY,
    upperBottomY,
    upperTrackH,
    upperH,
    upperCenterY,
    doorBottomY,
    doorTopY,
    doorH,
    doorCenterY,
    backT,
    interiorBackZ,
    interiorFrontZ,
    carcassFrontZ,
    doorT,
    rearDoorZ,
    frontDoorZ,
    upperDoorT,
    upperDoorZ,
    overlap,
    leafW,
    leftClosedX,
    rightClosedX,
    slideDistance,
  }
}

export function buildMasterWardrobe(kit: Kit, spec: FurnitureSpec): BuiltFurniture {
  const layout = computeMasterWardrobeLayout(
    spec.w ?? MASTER_WARDROBE.size.w,
    spec.d ?? MASTER_WARDROBE.size.d,
    spec.h ?? MASTER_WARDROBE.size.h,
  )

  const object = new THREE.Group()
  object.name = MASTER_WARDROBE.sceneName

  const ivory = '#faf7ef'
  const porcelain = '#fffdfa'
  const ash = '#e3dfd3'
  const charcoal = '#252933'
  const black = '#191d26'
  const metal = '#737d85'
  const navy = '#354960'

  const carcassOuterMat = kit.material('#ebe8e2', { roughness: 0.78 })
  const carcassEdgeMat = kit.material('#f2efe9', { roughness: 0.74 })
  const interiorBackMat = kit.material('#e6e3dc', { roughness: 0.85 })
  const upperDoorMat = kit.material('#f8f7f3', { roughness: 0.72 })
  const slidingDoorMat = kit.material('#eee9de', { roughness: 0.26, metalness: 0.04 })
  const trackDarkMat = kit.material('#1d2129', { metalness: 0.45, roughness: 0.36 })
  const trackLipMat = kit.material('#b8c0c6', { metalness: 0.7, roughness: 0.25 })
  const stileMat = kit.material('#262b33', { metalness: 0.45, roughness: 0.38 })
  const inlayMat = kit.material('#1a1e26', { roughness: 0.35 })
  const handleMat = kit.material('#c8cfd4', { metalness: 0.65, roughness: 0.28 })
  const rodMat = kit.material('#d6dce0', { metalness: 0.68, roughness: 0.24 })

  const mesh = (
    parent: THREE.Object3D,
    geometry: THREE.BufferGeometry,
    material: THREE.Material | string,
    x: number,
    y: number,
    z: number,
    shadow = true,
  ) => {
    const resolved = typeof material === 'string' ? kit.material(material) : material
    const part = kit.mesh(geometry, resolved, x, y, z, shadow)
    parent.add(part)
    return part
  }
  const box = (
    parent: THREE.Object3D,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    material: THREE.Material | string,
    radius = 0.004,
  ) => mesh(parent, kit.roundedBox(w, h, d, radius), material, x, y, z)
  const ball = (
    parent: THREE.Object3D,
    x: number,
    y: number,
    z: number,
    rx: number,
    ry: number,
    rz: number,
    material: THREE.Material | string,
  ) => {
    const part = mesh(parent, kit.sphere(1, 20, 14), material, x, y, z)
    part.scale.set(rx, ry, rz)
    return part
  }
  const cylinder = (
    parent: THREE.Object3D,
    x: number,
    y: number,
    z: number,
    r: number,
    h: number,
    material: THREE.Material | string,
    r2 = r,
  ) => mesh(parent, kit.cylinder(r, r2, h, 24), material, x, y, z)
  const bar = (
    parent: THREE.Object3D,
    from: readonly [number, number, number],
    to: readonly [number, number, number],
    r: number,
    material: THREE.Material | string,
  ) => {
    const a = new THREE.Vector3(...from)
    const b = new THREE.Vector3(...to)
    const dir = b.clone().sub(a)
    const mid = a.clone().lerp(b, 0.5)
    const part = cylinder(parent, mid.x, mid.y, mid.z, r, dir.length(), material)
    part.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize())
    return part
  }
  const frame = (parent: THREE.Object3D, name: string, x: number, y: number, z: number, yaw = 0) => {
    const child = new THREE.Group()
    child.name = name
    child.position.set(x, y, z)
    child.rotation.y = yaw
    parent.add(child)
    return child
  }

  // Carcass outer frame and structural partitions.
  const carcass = frame(object, 'WardrobeCarcass', 0, 0, 0)
  const carcassDepth = layout.carcassFrontZ + layout.halfD
  const carcassCenterZ = -layout.halfD + carcassDepth / 2
  const dividerDepth = layout.interiorFrontZ - layout.interiorBackZ
  const dividerCenterZ = (layout.interiorBackZ + layout.interiorFrontZ) / 2
  const lowerClearH = layout.upperBottomY - layout.plinthH

  // Back panel across the main wardrobe body.
  box(carcass, layout.mainCenterX, layout.topY / 2, -layout.halfD + layout.backT / 2, layout.mainW, layout.topY, layout.backT, carcassOuterMat, 0.004)
  // Left and right outer side panels.
  box(carcass, layout.mainLeftX + layout.panelT / 2, layout.topY / 2, carcassCenterZ, layout.panelT, layout.topY, carcassDepth, carcassEdgeMat, 0.005)
  box(carcass, layout.halfW - layout.panelT / 2, layout.topY / 2, carcassCenterZ, layout.panelT, layout.topY, carcassDepth, carcassEdgeMat, 0.005)
  // Bottom plinth and deck.
  box(carcass, layout.mainCenterX, layout.plinthH / 2, carcassCenterZ - 0.005, layout.mainW, layout.plinthH, carcassDepth - 0.01, '#dad6ce', 0.003)
  box(carcass, layout.innerCenterX, layout.plinthH + 0.009, carcassCenterZ, layout.innerW, 0.018, carcassDepth, carcassEdgeMat, 0.003)
  // Horizontal deck separating lower sliding bay from upper overhead cupboards.
  box(carcass, layout.innerCenterX, layout.upperBottomY + 0.009, carcassCenterZ, layout.innerW, 0.018, carcassDepth, carcassEdgeMat, 0.003)
  // Top cap across main body.
  box(carcass, layout.mainCenterX, layout.topY - 0.009, carcassCenterZ, layout.mainW, 0.018, carcassDepth, carcassEdgeMat, 0.004)
  // Upper cupboard vertical center divider.
  box(carcass, layout.mainCenterX, layout.upperCenterY, carcassCenterZ - 0.004, 0.018, Math.max(0.05, layout.upperH - 0.012), carcassDepth - 0.008, carcassOuterMat, 0.003)
  // Interior lower center vertical divider (strictly behind sliding door plane).
  box(carcass, layout.innerCenterX, layout.plinthH + lowerClearH / 2, dividerCenterZ, 0.018, Math.max(0.1, lowerClearH - 0.018), dividerDepth, carcassOuterMat, 0.003)

  // Interior melamine lining, shelves, rods, and garments.
  const interior = frame(object, 'WardrobeInterior', 0, 0, 0)
  const liningH = Math.max(0.2, layout.upperBottomY - layout.upperTrackH - layout.plinthH - layout.trackBottomH)
  const liningY = layout.plinthH + layout.trackBottomH + liningH / 2
  box(interior, layout.innerCenterX, liningY, layout.interiorBackZ - 0.002, layout.innerW - 0.006, liningH, 0.004, interiorBackMat, 0.001)

  const leftBayW = layout.innerW / 2 - 0.014
  const leftBayCenterX = layout.innerLeftX + leftBayW / 2 + 0.002
  const rightBayW = layout.innerW / 2 - 0.014
  const rightBayCenterX = layout.innerCenterX + 0.01 + rightBayW / 2
  const shelfDepth = Math.max(0.18, dividerDepth - 0.01)
  const shelfZ = layout.interiorBackZ + shelfDepth / 2
  const rodZ = Math.min(layout.interiorFrontZ - 0.145, layout.interiorBackZ + shelfDepth * 0.56)

  const hangRod = (centerX: number, y: number, width: number, z: number) => {
    const rodLen = Math.max(0.1, width - 0.012)
    cylinder(interior, centerX, y, z, 0.011, rodLen, rodMat).rotation.z = Math.PI / 2
    for (const side of [-1, 1])
      box(interior, centerX + side * (width / 2 - 0.01), y, z, 0.016, 0.036, 0.03, handleMat, 0.003)
  }

  const hangGarment = (x: number, rodY: number, length: number, thickness: number, depth: number, color: string, sway = 0) => {
    const topY = rodY - 0.025
    // Hanger shoulder bar and hook.
    bar(interior, [x, rodY + 0.004, rodZ], [x, topY - 0.02, rodZ], 0.003, '#b9c0c6')
    box(interior, x, topY - 0.028, rodZ, Math.max(0.018, thickness * 0.55), 0.014, depth * 0.72, '#dfd9cd', 0.005)
    // Garment torso panel kept clear of the sliding doors.
    const garmentDepth = Math.min(depth, Math.max(0.12, (layout.interiorFrontZ - 0.025 - rodZ) * 2))
    const body = box(interior, x, topY - 0.03 - length / 2, rodZ, thickness, length, garmentDepth, color, Math.min(0.022, thickness * 0.35))
    body.rotation.z = sway
  }

  // Left bay: upper hanging rail matching the photo sequence (quilted charcoal vest, dark coats, corduroy, cream hoodie).
  const leftUpperRodY = Math.min(layout.upperBottomY - 0.15, layout.h * 0.738)
  hangRod(leftBayCenterX, leftUpperRodY, leftBayW, rodZ)
  const leftGarments: readonly [string, number, number, number][] = [
    ['#4c5158', 0.62, 0.072, 0.03],
    ['#1d222b', 0.68, 0.068, 0.01],
    ['#272d38', 0.64, 0.062, -0.02],
    ['#6b6658', 0.60, 0.064, 0.015],
    ['#363c46', 0.56, 0.056, -0.01],
    ['#dcd6c8', 0.58, 0.062, -0.025],
  ]
  const leftSpan = Math.max(0.2, leftBayW - 0.14)
  leftGarments.forEach(([color, len, thick, sway], i) => {
    const gx = leftBayCenterX - leftSpan / 2 + (leftSpan * i) / (leftGarments.length - 1)
    hangGarment(gx, leftUpperRodY, len, thick, 0.28, color, sway)
  })

  // Left bay: mid-lower shelf and lower hanging rail.
  const leftShelfY = Math.round(layout.h * 0.415 * 1000) / 1000
  box(interior, leftBayCenterX, leftShelfY, shelfZ, leftBayW, 0.018, shelfDepth, carcassEdgeMat, 0.003)
  const leftLowerRodY = leftShelfY - 0.10
  hangRod(leftBayCenterX, leftLowerRodY, leftBayW, rodZ)
  const lowerPants: readonly [string, number, number][] = [
    ['#2f3540', 0.56, 0.054],
    ['#545a63', 0.54, 0.050],
    ['#3f4a59', 0.58, 0.052],
    ['#b8b0a1', 0.52, 0.048],
  ]
  lowerPants.forEach(([color, len, thick], i) => {
    const gx = leftBayCenterX - leftSpan * 0.42 + (leftSpan * 0.84 * i) / (lowerPants.length - 1)
    hangGarment(gx, leftLowerRodY, len, thick, 0.24, color, (i % 2 ? 0.015 : -0.012))
  })

  // Right bay: upper shelf with folded storage boxes, middle hanging rod, lower shelf + metallic trouser rail + bottom bin.
  const rightUpperShelfY = Math.round(layout.h * 0.614 * 1000) / 1000
  box(interior, rightBayCenterX, rightUpperShelfY, shelfZ, rightBayW, 0.018, shelfDepth, carcassEdgeMat, 0.003)
  box(interior, rightBayCenterX - rightBayW * 0.23, rightUpperShelfY + 0.098, shelfZ - 0.01, Math.min(0.32, rightBayW * 0.42), 0.178, Math.min(0.28, shelfDepth * 0.82), '#d7cfc0', 0.014)
  box(interior, rightBayCenterX + rightBayW * 0.22, rightUpperShelfY + 0.088, shelfZ - 0.01, Math.min(0.30, rightBayW * 0.40), 0.158, Math.min(0.26, shelfDepth * 0.78), '#7992a3', 0.014)

  const rightMidRodY = rightUpperShelfY - 0.10
  hangRod(rightBayCenterX, rightMidRodY, rightBayW, rodZ)
  const rightGarments: readonly [string, number, number][] = [
    ['#3a495c', 0.52, 0.056],
    ['#c9c2b4', 0.50, 0.054],
    ['#4a5d58', 0.54, 0.054],
    ['#e6e2d8', 0.49, 0.052],
  ]
  const rightSpan = Math.max(0.2, rightBayW - 0.18)
  rightGarments.forEach(([color, len, thick], i) => {
    const gx = rightBayCenterX - rightSpan / 2 + (rightSpan * i) / (rightGarments.length - 1)
    hangGarment(gx, rightMidRodY, len, thick, 0.25, color, i % 2 ? -0.01 : 0.01)
  })

  const rightLowerShelfY = Math.round(layout.h * 0.299 * 1000) / 1000
  box(interior, rightBayCenterX, rightLowerShelfY, shelfZ, rightBayW, 0.018, shelfDepth, carcassEdgeMat, 0.003)
  const rightLowerRailY = rightLowerShelfY - 0.10
  hangRod(rightBayCenterX, rightLowerRailY, rightBayW, rodZ + 0.01)
  // Metallic pull-out trouser frame bar glimpsed at lower-right gap in photo.
  box(interior, rightBayCenterX, rightLowerRailY - 0.06, shelfZ + 0.01, rightBayW * 0.82, 0.014, shelfDepth * 0.62, handleMat, 0.004)
  for (let i = -2; i <= 2; i++)
    cylinder(interior, rightBayCenterX + i * (rightBayW * 0.14), rightLowerRailY - 0.06, shelfZ + 0.01, 0.006, shelfDepth * 0.6, rodMat).rotation.x = Math.PI / 2
  // Bottom charcoal storage bin.
  box(interior, rightBayCenterX, layout.plinthH + 0.135, shelfZ, Math.min(0.46, rightBayW * 0.62), 0.23, Math.min(0.3, shelfDepth * 0.84), '#363c48', 0.016)

  // Upper 4-door matte white hinged overhead cupboards with paired brushed-silver handles.
  const upperCupboards = frame(object, 'WardrobeUpperCupboards', 0, 0, 0)
  const upperSeamBackZ = layout.upperDoorZ - layout.upperDoorT / 2 - 0.004
  box(upperCupboards, layout.mainCenterX, layout.upperCenterY, upperSeamBackZ, layout.mainW - 0.01, layout.upperH - 0.01, 0.006, '#2b303a', 0.001)

  const upperGap = 0.005
  const upperDoorW = (layout.mainW - 0.004 - upperGap * 3) / 4
  const upperDoorH = Math.max(0.08, layout.upperH - 0.008)
  const upperFrontFaceZ = layout.upperDoorZ + layout.upperDoorT / 2
  const handleH = Math.min(0.11, upperDoorH * 0.26)
  const handleY = layout.upperCenterY - upperDoorH * 0.04

  for (let i = 0; i < 4; i++) {
    const dx = layout.mainLeftX + 0.002 + upperDoorW / 2 + i * (upperDoorW + upperGap)
    box(upperCupboards, dx, layout.upperCenterY, layout.upperDoorZ, upperDoorW, upperDoorH, layout.upperDoorT, upperDoorMat, 0.004)
    // Paired vertical bar handles on inner meeting edges: [ | | ]  [ | | ].
    const handleSide = i % 2 === 0 ? 1 : -1
    const hx = dx + handleSide * (upperDoorW / 2 - 0.036)
    for (const sy of [-1, 1])
      box(upperCupboards, hx, handleY + sy * (handleH / 2 - 0.012), upperFrontFaceZ + 0.003, 0.008, 0.012, 0.006, handleMat, 0.002)
    box(upperCupboards, hx, handleY, upperFrontFaceZ + 0.0065, 0.009, handleH, 0.005, handleMat, 0.002)
  }

  // Sliding door tracks: dark anodized upper header channel with brushed-silver glint lip, plus lower twin runner rail.
  const tracks = frame(object, 'WardrobeSlidingTracks', 0, 0, 0)
  const trackMidZ = (layout.rearDoorZ + layout.frontDoorZ) / 2
  const upperTrackY = layout.upperBottomY - layout.upperTrackH / 2
  const upperTrackDepth = Math.max(0.068, layout.carcassFrontZ + 0.009 - (layout.rearDoorZ - 0.019))
  box(tracks, layout.innerCenterX, upperTrackY, trackMidZ, layout.innerW, layout.upperTrackH, upperTrackDepth, trackDarkMat, 0.002)
  // Bright metallic front lip matching the photo glint.
  box(
    tracks,
    layout.innerCenterX,
    layout.upperBottomY - layout.upperTrackH + 0.005,
    trackMidZ + upperTrackDepth / 2 + 0.001,
    layout.innerW,
    0.008,
    0.004,
    trackLipMat,
    0.001,
  )
  // Lower twin runner track atop the plinth deck.
  const lowerTrackY = layout.plinthH + layout.trackBottomH / 2
  box(tracks, layout.innerCenterX, lowerTrackY, trackMidZ, layout.innerW, layout.trackBottomH, 0.068, '#252a33', 0.002)
  for (const runnerZ of [layout.rearDoorZ, layout.frontDoorZ])
    box(tracks, layout.innerCenterX, layout.plinthH + layout.trackBottomH + 0.001, runnerZ, layout.innerW - 0.004, 0.003, 0.006, '#8b959e', 0.001)

  // Two glossy warm champagne-ivory sliding doors with charcoal aluminum edge stiles and signature dark vertical center inlay.
  const buildSlidingDoor = (name: string, x: number, z: number) => {
    const leaf = frame(object, name, x, layout.doorCenterY, z)
    const stileW = 0.014
    const stileD = layout.doorT + 0.004
    const railH = 0.01
    const panelW = Math.max(0.05, layout.leafW - stileW * 2)
    const panelH = Math.max(0.05, layout.doorH - railH * 2)
    // Glossy champagne-ivory leaf panel.
    box(leaf, 0, 0, 0, panelW, panelH, layout.doorT, slidingDoorMat, 0.004)
    // Slim dark charcoal vertical edge stiles.
    for (const side of [-1, 1])
      box(leaf, side * (layout.leafW / 2 - stileW / 2), 0, 0, stileW, layout.doorH, stileD, stileMat, 0.002)
    // Thin top and bottom edge rails.
    for (const side of [-1, 1])
      box(leaf, 0, side * (layout.doorH / 2 - railH / 2), 0, panelW + 0.004, railH, layout.doorT + 0.002, stileMat, 0.002)
    // Signature centered vertical dark inlay groove running ~76% down from the top rail.
    const inlayH = layout.doorH * 0.76
    const inlayY = layout.doorH / 2 - railH - inlayH / 2
    box(leaf, 0, inlayY, layout.doorT / 2, 0.009, inlayH, 0.004, inlayMat, 0.001)
    return leaf
  }

  const leftDoor = buildSlidingDoor('WardrobeSlidingDoorLeft', layout.leftClosedX, layout.frontDoorZ)
  const rightDoor = buildSlidingDoor('WardrobeSlidingDoorRight', layout.rightClosedX, layout.rearDoorZ)

  // Left 5-tier open rounded display shelves (kept clear of sliding bay).
  box(carcass, layout.endCenterX, layout.topY / 2, -layout.halfD + 0.012, layout.endW - 0.004, layout.topY, 0.024, ivory, 0.004)
  const end = frame(object, '五层开放端架', layout.endCenterX, 0, 0, -Math.PI / 2)
  const shelfLevels = [0.043, 0.486, 0.947, 1.394, layout.upperBottomY, layout.topY - 0.026]
  for (const y of shelfLevels)
    mesh(end, kit.roundedSlab(layout.d - 0.005, layout.endW, 0.058, 0.026), porcelain, 0, y, 0)

  if (layout.endW >= 0.32 && layout.h >= 2.0) {
    const softToy = (x: number, y: number, z: number, r: number, color: string, accent: string) => {
      ball(end, x, y + r, z, r, r, r * 0.78, color)
      for (const s of [-1, 1]) {
        ball(end, x + s * r * 0.69, y + 1.75 * r, z - 0.01, 0.24 * r, 0.25 * r, 0.16 * r, color)
        ball(end, x + s * r * 0.33, y + 1.08 * r, z + r * 0.725, 0.085 * r, 0.116 * r, 0.066 * r, black)
      }
      ball(end, x, y + 0.81 * r, z + 0.767 * r, r * 0.19, r * 0.13, 0.012, accent)
    }
    const fifthShelfTopY = layout.upperBottomY + 0.026
    softToy(-0.113, fifthShelfTopY, -0.04, 0.119, '#c85e4b', '#efac43')
    softToy(0.111, fifthShelfTopY, 0.061, 0.104, porcelain, charcoal)

    const stripH = 0.036
    const stripY = Math.min(layout.topY + 0.006, layout.h + 0.02 - stripH / 2)
    box(end, 0, stripY, 0.177, Math.min(0.457, layout.d - 0.03), stripH, 0.013, '#f6e0c7')
    for (let i = 0; i < 7; i++)
      ball(end, -0.177 + i * 0.059, stripY - 0.003, 0.185, 0.019, 0.018, 0.004, i % 2 ? navy : '#bd725a')

    // Small frames, stacked books and shelf figures drawn as model details.
    const award = frame(end, '相框', -0.058, 1.62, -0.137)
    award.rotation.x = -0.14
    box(award, 0, 0, 0, 0.296, 0.366, 0.026, '#d7c3a6')
    box(award, 0, 0, 0.014, 0.27, 0.338, 0.008, porcelain)
    for (let i = 0; i < 5; i++)
      box(award, 0, 0.107 - 0.031 * i, 0.02, i ? 0.18 : 0.095, 0.006, 0.002, i ? '#a7a399' : navy)
    box(award, 0, -0.079, 0.021, 0.256, 0.045, 0.003, '#bc6150')
    for (let j = 0; j < 3; j++) {
      const x = [0.147, -0.134, 0.134][j]!
      const y = [1.422, 0.974, 0.512][j]!
      for (let i = 0; i < 3; i++)
        box(end, x, y + 0.018 + 0.034 * i, 0.035, 0.156, 0.034, 0.19, [navy, ash, '#bb7752'][i]!).rotation.y = i * 0.07
    }
    cylinder(end, 0.151, 1.616, 0.03, 0.034, 0.19, black)
    cylinder(end, -0.132, 1.481, 0.134, 0.033, 0.127, '#b69a65')
    softToy(-0.01, 1.42, 0.103, 0.052, '#76b3c0', porcelain)
    softToy(0.012, 0.974, 0.006, 0.071, '#4483a7', '#b24d41')
    softToy(0.149, 0.974, 0.113, 0.042, '#d9afa6', charcoal)
    softToy(-0.128, 0.512, 0.074, 0.067, porcelain, '#dba33d')

    const clock = frame(end, '小圆钟', 0.146, 1.49, 0.128, -0.18)
    cylinder(clock, 0, 0, 0, 0.057, 0.028, '#d5d9d4').rotation.x = Math.PI / 2
    cylinder(clock, 0, 0, 0.016, 0.05, 0.006, porcelain).rotation.x = Math.PI / 2
    bar(clock, [0, 0, 0.02], [-0.016, 0.023, 0.02], 0.002, charcoal)
    bar(clock, [0, 0, 0.02], [0.031, -0.011, 0.02], 0.002, charcoal)
    box(clock, 0, -0.055, 0.003, 0.093, 0.017, 0.046, ash)
    cylinder(end, -0.132, 1.548, 0.134, 0.034, 0.01, '#796854')
    cylinder(end, -0.132, 1.556, 0.134, 0.014, 0.008, '#baa36d')
    box(end, -0.133, 1.477, 0.166, 0.047, 0.056, 0.003, '#f2dca7')
    for (const s of [-1, 1])
      ball(end, s * 0.018 - 0.01, 1.445, 0.133, 0.015, 0.015, 0.023, '#487a97')

    const toy = frame(end, '白底小摆件', -0.126, 1.075, 0.025, 0.12)
    cylinder(toy, 0, 0.005, 0, 0.048, 0.013, ash)
    cylinder(toy, 0, 0.058, 0, 0.021, 0.09, '#272738', 0.04)
    ball(toy, 0, 0.119, 0, 0.043, 0.048, 0.037, charcoal)
    for (const s of [-1, 1]) {
      ball(toy, s * 0.015, 0.12, 0.034, 0.007, 0.005, 0.004, '#ed9f4d')
      bar(toy, [0, 0.068, 0], [s * 0.056, 0.084, 0.014], 0.009, black)
    }
    for (let i = 0; i < 5; i++) {
      const x = -0.182 + i * 0.031
      cylinder(end, x, 0.99, 0.142, 0.015, 0.082, porcelain).rotation.x = Math.PI / 2
      cylinder(end, x, 0.99, 0.183, 0.008, 0.004, metal).rotation.x = Math.PI / 2
    }
    box(end, 0.073, 0.988, 0.144, 0.119, 0.022, 0.081, '#efe7cf')
    box(end, 0.065, 1.007, 0.134, 0.084, 0.016, 0.056, porcelain).rotation.y = 0.24
    cylinder(end, 0.171, 0.641, 0.145, 0.024, 0.246, '#dfc04d')
    cylinder(end, 0.171, 0.783, 0.145, 0.016, 0.039, black)
    box(end, -0.043, 0.188, 0, 0.29, 0.221, 0.294, charcoal, 0.024)
    box(end, -0.043, 0.263, 0.143, 0.266, 0.014, 0.012, '#b7a47d')
  }

  // Three-state bypass sliding door controller: closed -> open-left -> open-right -> closed.
  let stateIndex = 0
  let leftProgress = 0
  let rightProgress = 0
  let targetLeft = 0
  let targetRight = 0

  const applySlide = (left: number, right: number) => {
    leftProgress = THREE.MathUtils.clamp(left, 0, 1)
    rightProgress = THREE.MathUtils.clamp(right, 0, 1)
    leftDoor.position.x = layout.leftClosedX + layout.slideDistance * THREE.MathUtils.smoothstep(leftProgress, 0, 1)
    rightDoor.position.x = layout.rightClosedX - layout.slideDistance * THREE.MathUtils.smoothstep(rightProgress, 0, 1)
  }

  object.userData.wardrobeDoorState = DOOR_CYCLE[stateIndex]
  object.userData.setWardrobeSlide = (left: number, right = 0) => {
    applySlide(left, right)
    targetLeft = leftProgress
    targetRight = rightProgress
  }

  const moveTowards = (current: number, target: number, delta: number) =>
    current < target ? Math.min(target, current + delta) : Math.max(target, current - delta)

  return {
    object,
    door: {
      toggle() {
        stateIndex = (stateIndex + 1) % DOOR_CYCLE.length
        const nextState = DOOR_CYCLE[stateIndex]!
        ;[targetLeft, targetRight] = DOOR_TARGETS[nextState]
        object.userData.wardrobeDoorState = nextState
      },
      step(dt, reduced) {
        if (leftProgress === targetLeft && rightProgress === targetRight)
          return false
        if (reduced) {
          applySlide(targetLeft, targetRight)
          return true
        }
        const delta = Math.max(0, dt) / SLIDE_DURATION
        applySlide(moveTowards(leftProgress, targetLeft, delta), moveTowards(rightProgress, targetRight, delta))
        return true
      },
    },
  }
}
