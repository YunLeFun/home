/**
 * Single source of truth for the master bedroom motorized smart bed
 * (`home-bedroom-a-bed`) geometry, colliders, and articulated resident pose solver.
 *
 * All dimensions are in metres in bed-local coordinates:
 * - +Y is up
 * - -Z faces the headboard; +Z faces the foot / TV cart
 */
export const SMART_BED_SPEC = {
  bedId: 'home-bedroom-a-bed',
  pivotY: 0.345,
  pivotZ: -0.28,
  maxAngle: 0.78,
  backrestDeck: {
    cy: 0.082,
    cz: -0.33,
    w: 1.51,
    h: 0.222,
    d: 0.66,
    hy: 0.111,
    hz: 0.33,
    radius: 0.06,
  },
  mintPillow: {
    x: -0.32,
    cy: 0.59 - 0.345,
    cz: -0.67 - (-0.28),
    w: 0.643,
    h: 0.119,
    d: 0.395,
    hy: 0.0595,
    hz: 0.1975,
    radius: 0.057,
    rotY: -0.06,
  },
  lowerMattress: {
    cy: 0.418,
    cz: 0.375,
    w: 1.51,
    h: 0.235,
    d: 1.31,
    hy: 0.1175,
    hz: 0.655,
    radius: 0.06,
  },
  headboardFrontZ: -0.855,
} as const

export interface SmartBedColliderSample {
  sdDeck: number
  sdPillow: number
  sdLower: number
  sdHeadboard: number
  minSurfaceSD: number
}

export interface SmartBedResidentPoseInput {
  baseY: number
  baseZ: number
  baseSlope: number
  scale: number
  fraction: number
}

export interface SmartBedResidentPose {
  fraction: number
  angle: number
  posY: number
  posZ: number
  slope: number
  hipFlex: number
  kneeFlex: number
  footFlex: number
  hemFlex: number
  hairPush: number
  armForward: number
  armSpread: number
  forearmFlex: number
}

export function clampSmartBedFraction(fraction: number): number {
  const n = Number(fraction)
  if (!Number.isFinite(n) || n <= 0)
    return 0
  return Math.min(1, n)
}

export function smartBedBackrestAngle(fraction: number): number {
  return clampSmartBedFraction(fraction) * SMART_BED_SPEC.maxAngle
}

/**
 * Transform a bed-local (y, z) point into backrest-local coordinates
 * around the motorized hinge pivot.
 */
export function bedPointToBackrest(y: number, z: number, angle: number): { yl: number, zl: number } {
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  const dy = y - SMART_BED_SPEC.pivotY
  const dz = z - SMART_BED_SPEC.pivotZ
  return {
    yl: dy * cos + dz * sin,
    zl: -dy * sin + dz * cos,
  }
}

export function sdRoundedBox2D(
  y: number,
  z: number,
  cy: number,
  cz: number,
  hy: number,
  hz: number,
  r: number,
): number {
  const qy = Math.abs(y - cy) - (hy - r)
  const qz = Math.abs(z - cz) - (hz - r)
  return Math.hypot(Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qy, qz), 0) - r
}

function gradRoundedBox2D(
  y: number,
  z: number,
  cy: number,
  cz: number,
  hy: number,
  hz: number,
  r: number,
): { ny: number, nz: number } {
  const eps = 1e-4
  const dy = sdRoundedBox2D(y + eps, z, cy, cz, hy, hz, r) - sdRoundedBox2D(y - eps, z, cy, cz, hy, hz, r)
  const dz = sdRoundedBox2D(y, z + eps, cy, cz, hy, hz, r) - sdRoundedBox2D(y, z - eps, cy, cz, hy, hz, r)
  const len = Math.hypot(dy, dz) || 1
  return { ny: dy / len, nz: dz / len }
}

/**
 * Evaluate signed distances (in metres, negative = penetrating) from a bed-local
 * (y, z) point to the motorized backrest mattress, mint pillow, stationary lower
 * mattress, and headboard front plane.
 */
export function sampleSmartBedCollider(y: number, z: number, fraction: number): SmartBedColliderSample {
  const angle = smartBedBackrestAngle(fraction)
  const { yl, zl } = bedPointToBackrest(y, z, angle)
  const { backrestDeck, mintPillow, lowerMattress, headboardFrontZ } = SMART_BED_SPEC
  const sdDeck = sdRoundedBox2D(yl, zl, backrestDeck.cy, backrestDeck.cz, backrestDeck.hy, backrestDeck.hz, backrestDeck.radius)
  const sdPillow = sdRoundedBox2D(yl, zl, mintPillow.cy, mintPillow.cz, mintPillow.hy, mintPillow.hz, mintPillow.radius)
  const sdLower = sdRoundedBox2D(y, z, lowerMattress.cy, lowerMattress.cz, lowerMattress.hy, lowerMattress.hz, lowerMattress.radius)
  const sdHeadboard = z - headboardFrontZ
  return {
    sdDeck,
    sdPillow,
    sdLower,
    sdHeadboard,
    minSurfaceSD: Math.min(sdDeck, sdPillow, sdLower, sdHeadboard),
  }
}

function smoothstep01(value: number, edge: number): number {
  const t = Math.max(0, Math.min(1, value / edge))
  return t * t * (3 - 2 * t)
}

/**
 * Solve Xiao Yun's bed-local root position, torso inclination, and procedural
 * joint rotations against the articulated smart bed colliders so she reclines,
 * slides, bends her hips/knees, and sweeps her hair forward without clipping.
 */
export function solveSmartBedResidentPose(input: SmartBedResidentPoseInput): SmartBedResidentPose {
  const { baseY, baseZ, baseSlope, scale } = input
  const f = clampSmartBedFraction(input.fraction)
  if (f <= 1e-4) {
    return {
      fraction: 0,
      angle: 0,
      posY: baseY,
      posZ: baseZ,
      slope: baseSlope,
      hipFlex: 0,
      kneeFlex: 0,
      footFlex: 0,
      hemFlex: 0,
      hairPush: 0,
      armForward: 0,
      armSpread: 0,
      forearmFlex: 0,
    }
  }

  const angle = f * SMART_BED_SPEC.maxAngle
  const hipsModelY = 0.488
  const flatHipsY = baseY + scale * hipsModelY * Math.sin(baseSlope)
  const flatHipsZ = baseZ - scale * hipsModelY * Math.cos(baseSlope)
  let hipsY = flatHipsY + 0.045 * f
  let hipsZ = flatHipsZ + 0.193 * Math.sin(angle) * 0.38
  const slope = baseSlope + angle * 0.78

  const enforce = smoothstep01(f, 0.16)
  const upperSpheres = [
    { dy: 0.0, dz: -0.10, r: 0.10 * scale, cushion: 0.0 },
    { dy: 0.23, dz: -0.14, r: 0.11 * scale, cushion: 0.0 },
    { dy: 0.64, dz: -0.13, r: 0.24 * scale, cushion: 0.01 },
    { dy: 0.83, dz: -0.10, r: 0.20 * scale, cushion: 0.01 },
  ] as const

  const { backrestDeck, mintPillow, lowerMattress, headboardFrontZ } = SMART_BED_SPEC
  const cosA = Math.cos(angle)
  const sinA = Math.sin(angle)
  const sinS = Math.sin(slope)
  const cosS = Math.cos(slope)

  for (let iter = 0; iter < 10; iter++) {
    let pushY = 0
    let pushZ = 0
    for (const sp of upperSpheres) {
      const wy = hipsY + scale * (sp.dy * sinS + sp.dz * cosS)
      const wz = hipsZ + scale * (-sp.dy * cosS + sp.dz * sinS)
      const { yl, zl } = bedPointToBackrest(wy, wz, angle)

      // 1. Backrest mattress deck (hard collider)
      const sdDeck = sdRoundedBox2D(yl, zl, backrestDeck.cy, backrestDeck.cz, backrestDeck.hy, backrestDeck.hz, backrestDeck.radius) - sp.r
      if (sdDeck < 0) {
        const g = gradRoundedBox2D(yl, zl, backrestDeck.cy, backrestDeck.cz, backrestDeck.hy, backrestDeck.hz, backrestDeck.radius)
        const ny = g.ny * cosA - g.nz * sinA
        const nz = g.ny * sinA + g.nz * cosA
        pushY = Math.max(pushY, ny * (-sdDeck) * enforce)
        pushZ = Math.max(pushZ, nz * (-sdDeck) * enforce)
      }

      // 2. Mint pillow (soft cushion allowance up to 1 cm)
      const sdPillow = sdRoundedBox2D(yl, zl, mintPillow.cy, mintPillow.cz, mintPillow.hy, mintPillow.hz, mintPillow.radius) - (sp.r - sp.cushion)
      if (sdPillow < 0) {
        const g = gradRoundedBox2D(yl, zl, mintPillow.cy, mintPillow.cz, mintPillow.hy, mintPillow.hz, mintPillow.radius)
        const ny = g.ny * cosA - g.nz * sinA
        const nz = g.ny * sinA + g.nz * cosA
        pushY = Math.max(pushY, ny * (-sdPillow) * enforce)
        pushZ = Math.max(pushZ, nz * (-sdPillow) * enforce)
      }

      // 3. Stationary lower mattress (hard collider)
      const sdLower = sdRoundedBox2D(wy, wz, lowerMattress.cy, lowerMattress.cz, lowerMattress.hy, lowerMattress.hz, lowerMattress.radius) - sp.r
      if (sdLower < 0) {
        const g = gradRoundedBox2D(wy, wz, lowerMattress.cy, lowerMattress.cz, lowerMattress.hy, lowerMattress.hz, lowerMattress.radius)
        pushY = Math.max(pushY, Math.max(0, g.ny * (-sdLower) * enforce))
        pushZ = Math.max(pushZ, Math.max(0, g.nz * (-sdLower) * enforce))
      }

      // 4. Headboard front plane
      const sdBoard = wz - headboardFrontZ - sp.r
      if (sdBoard < 0)
        pushZ = Math.max(pushZ, (-sdBoard) * enforce)
    }
    if (pushY < 1e-4 && pushZ < 1e-4)
      break
    hipsY += pushY
    hipsZ += pushZ
  }

  const posY = hipsY - scale * hipsModelY * sinS
  const posZ = hipsZ + scale * hipsModelY * cosS
  const deltaSlope = slope - baseSlope
  const hipsRise = hipsY - flatHipsY
  const legReachAngle = Math.min(0.45, Math.max(0, hipsRise / (0.38 * scale)))
  const hipFlex = -(deltaSlope - legReachAngle * 0.55)
  const kneeFlex = 0.22 * f + legReachAngle * 0.55
  const footFlex = 0.12 * f
  const hemFlex = hipFlex * 0.55
  const hairPush = 0.72 * Math.sqrt(f)
  const armForward = -0.22 * f
  const armSpread = 0.15 * f
  const forearmFlex = -0.35 * f

  return {
    fraction: f,
    angle,
    posY,
    posZ,
    slope,
    hipFlex,
    kneeFlex,
    footFlex,
    hemFlex,
    hairPush,
    armForward,
    armSpread,
    forearmFlex,
  }
}
