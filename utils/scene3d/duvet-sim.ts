import type * as THREE from 'three'
import type { SmartBedResidentPose } from './smart-bed'
import { bedPointToBackrest, clampSmartBedFraction, sdRoundedBox2D, SMART_BED_SPEC } from './smart-bed'

/**
 * Lightweight hybrid duvet simulation for the master bedroom smart bed:
 * 1. Stage 1 — 3-phase thick-quilt procedural folding & unfolding animation
 *    (flatten/tuck overhangs -> half fold toward foot -> compact foot bundle).
 * 2. Stage 2 — 16×14 proxy PBD cloth solver with structural/shear/bend
 *    constraints, smooth C1 smart-bed + resident body collisions, and
 *    automatic energy-sleep so the scene preserves on-demand rendering.
 */
export const DUVET_SIM_GRID = { cols: 16, rows: 14 } as const

const PROXY_X0 = -0.76
const PROXY_X1 = 0.76
const PROXY_Z0 = -0.42
const PROXY_Z1 = 1.04
const PROXY_COLS = DUVET_SIM_GRID.cols
const PROXY_ROWS = DUVET_SIM_GRID.rows
const PROXY_COUNT = PROXY_COLS * PROXY_ROWS
const PROXY_DX = (PROXY_X1 - PROXY_X0) / (PROXY_COLS - 1)
const PROXY_DZ = (PROXY_Z1 - PROXY_Z0) / (PROXY_ROWS - 1)

const CLOTH_PAD = 0.055
const FOLD_DURATION = 1.45
const SETTLE_SPEED_LIMIT = 0.015
const SETTLE_CALM_DURATION = 0.25
const SETTLE_HARD_CAP = 2.5

export interface DuvetBodySphere {
  x: number
  y: number
  z: number
  r: number
}

export interface DuvetResidentBodyCollider {
  spheres: readonly DuvetBodySphere[]
  head?: DuvetBodySphere
}

export interface DuvetSimInput {
  dt: number
  smartBedFraction: number
  tuckAmount: number
  residentBody: DuvetResidentBodyCollider | null
  reducedMotion: boolean
}

export interface MasterDuvetSimOptions {
  quilt: THREE.Mesh
  fold: THREE.Mesh
  lining?: THREE.Mesh | null
  quiltNeat?: Float32Array
  foldNeat?: Float32Array
  bespokeDrape: boolean
  initiallyFolded?: boolean
}

export interface MasterDuvetSim {
  readonly foldProgress: number
  readonly foldTarget: number
  readonly isFolded: boolean
  readonly asleep: boolean
  readonly settledVersion: number
  readonly canFold: boolean
  readonly ownsMesh: boolean
  setFoldTarget: (target: number, immediate?: boolean) => void
  toggleFold: (immediate?: boolean) => boolean
  impulse: (bedLocalX: number, bedLocalZ: number, strength?: number) => void
  refresh: () => void
  step: (input: DuvetSimInput) => boolean
  getProxyParticle: (col: number, row: number) => { x: number, y: number, z: number }
  sampleSurfaceY: (bedLocalX: number, bedLocalZ: number) => number
}

function clamp01(value: number): number {
  if (!Number.isFinite(value) || value <= 0)
    return 0
  return Math.min(1, value)
}

function smoothstep(value: number, edge0: number, edge1: number): number {
  const t = Math.max(0, Math.min(1, (value - edge0) / (edge1 - edge0)))
  return t * t * (3 - 2 * t)
}

/**
 * Compute 4 bed-local body collider spheres covering Xiao Yun's lower chest,
 * pelvis, thighs/knees, and lower legs (excluding her head/face behind the collar).
 */
export function buildResidentDuvetColliders(
  pose: SmartBedResidentPose,
  basePosX: number,
  scale: number,
  breath = 0,
): DuvetResidentBodyCollider {
  const hipsModelY = 0.488
  const sinS = Math.sin(pose.slope)
  const cosS = Math.cos(pose.slope)
  const hipsY = pose.posY + scale * hipsModelY * sinS
  const hipsZ = pose.posZ - scale * hipsModelY * cosS

  const chestMy = 0.66
  const chestMz = 0.04 + breath * 0.012
  const chestY = pose.posY + scale * (chestMy * sinS + chestMz * cosS)
  const chestZ = pose.posZ + scale * (-chestMy * cosS + chestMz * sinS)

  const pelvisMz = 0.03
  const pelvisY = hipsY + scale * pelvisMz * cosS
  const pelvisZ = hipsZ + scale * pelvisMz * sinS

  const legAngle = pose.slope + pose.hipFlex
  const l1 = 0.215 * scale
  const kneeY = hipsY - l1 * Math.sin(legAngle)
  const kneeZ = hipsZ + l1 * Math.cos(legAngle)

  const shinAngle = legAngle + pose.kneeFlex
  const l2 = 0.195 * scale
  const shinY = kneeY - l2 * Math.sin(shinAngle)
  const shinZ = kneeZ + l2 * Math.cos(shinAngle)

  const headMy = 1.12
  const headMz = 0.04
  const headY = pose.posY + scale * (headMy * sinS + headMz * cosS)
  const headZ = pose.posZ + scale * (-headMy * cosS + headMz * sinS)

  return {
    spheres: [
      { x: basePosX, y: chestY, z: chestZ, r: 0.17 * scale },
      { x: basePosX, y: pelvisY, z: pelvisZ, r: 0.16 * scale },
      { x: basePosX, y: kneeY, z: kneeZ, r: 0.14 * scale },
      { x: basePosX, y: shinY, z: shinZ, r: 0.12 * scale },
    ],
    head: { x: basePosX, y: headY, z: headZ, r: 0.32 * scale },
  }
}

/**
 * 3-phase thick-quilt procedural folding transform in bed-local coordinates:
 * - Phase 1 (0.00..0.28): flatten wrinkles and tuck overhangs toward neat profile
 * - Phase 2 (0.24..0.62): first half-fold over hinge z = 0.42 toward foot
 * - Phase 3 (0.58..1.00): second fold over hinge z = 0.72 into compact foot bundle
 */
export function computeFoldTransform(
  x: number,
  y: number,
  z: number,
  neatX: number,
  neatY: number,
  neatZ: number,
  progress: number,
): { x: number, y: number, z: number } {
  const p = clamp01(progress)
  if (p <= 1e-4)
    return { x, y, z }

  const u1 = smoothstep(p, 0, 0.28)
  const targetZ = Math.max(-0.34, Math.min(0.94, 0.30 + (neatZ - 0.30) * 0.88))
  let cx = x + (neatX * 0.92 - x) * u1
  let cy = y + (Math.max(neatY, 0.54) - y) * u1
  let cz = z + (targetZ - z) * u1

  const u2 = smoothstep(p, 0.24, 0.62)
  if (u2 > 0) {
    const zHinge1 = 0.30
    const hingeY1 = 0.62
    if (cz < zHinge1) {
      const dz = cz - zHinge1
      const dy = cy - hingeY1
      const theta = u2 * Math.PI
      const cosT = Math.cos(theta)
      const sinT = Math.sin(theta)
      cy = hingeY1 + dy * cosT - dz * sinT + 0.04 * (1 - cosT) * 0.5 - 0.02 * sinT * Math.min(1, -dz / 0.6)
      cz = zHinge1 + dy * sinT + dz * cosT
    }
    cx *= 1 - 0.04 * u2
  }

  const u3 = smoothstep(p, 0.58, 1.0)
  if (u3 > 0) {
    const zHinge2 = 0.62
    const hingeY2 = 0.685
    if (cz < zHinge2) {
      const dz = cz - zHinge2
      const dy = cy - hingeY2
      const theta = u3 * Math.PI
      const cosT = Math.cos(theta)
      const sinT = Math.sin(theta)
      cy = hingeY2 + dy * cosT - dz * sinT + 0.03 * (1 - cosT) * 0.5 - 0.014 * sinT * Math.min(1, -dz / 0.35)
      cz = zHinge2 + dy * sinT + dz * cosT
    }
    cx *= 1 - 0.04 * u3
    if (u3 > 0.85)
      cy -= 0.008 * Math.sin(((u3 - 0.85) / 0.15) * Math.PI)
  }

  if (p > 0.25 && cy < 0.538)
    cy = 0.538
  if (p > 0.5 && cz > 0.99)
    cz = 0.99

  return { x: cx, y: cy, z: cz }
}

/** Smooth C1 heightfield for the stationary lower mattress top surface. */
function lowerMattressSurfaceY(x: number, z: number): number {
  const topY = SMART_BED_SPEC.lowerMattress.cy + SMART_BED_SPEC.lowerMattress.hy
  const mask = (1 - smoothstep(Math.abs(x), 0.68, 0.78))
    * smoothstep(z, -0.32, -0.24)
    * (1 - smoothstep(z, 0.96, 1.06))
  if (mask <= 0.01)
    return -Infinity
  return topY * mask + 0.30 * (1 - mask)
}

/** Smooth C1 heightfield for the tilting backrest deck and both pillows in backrest-local space. */
function backrestSurfaceY(x: number, zl: number): number {
  const deckTop = SMART_BED_SPEC.backrestDeck.cy + SMART_BED_SPEC.backrestDeck.hy
  const inX = 1 - smoothstep(Math.abs(x), 0.68, 0.78)
  const inZ = smoothstep(zl, -0.70, -0.60) * (1 - smoothstep(zl, -0.02, 0.06))
  const deckMask = inX * inZ
  if (deckMask <= 0)
    return -Infinity
  const mintMask = (1 - smoothstep(Math.abs(x - SMART_BED_SPEC.mintPillow.x), 0.22, 0.35))
    * (1 - smoothstep(Math.abs(zl - SMART_BED_SPEC.mintPillow.cz), 0.12, 0.23))
  const whiteMask = (1 - smoothstep(Math.abs(x - 0.34), 0.20, 0.32))
    * (1 - smoothstep(Math.abs(zl + 0.37), 0.11, 0.21))
  const h = deckTop + 0.1115 * mintMask + 0.095 * whiteMask
  return h * deckMask + (-0.5) * (1 - deckMask)
}

function spheresDiffer(a: DuvetBodySphere | undefined, b: DuvetBodySphere | undefined, eps: number): boolean {
  if (Boolean(a) !== Boolean(b))
    return true
  if (!a || !b)
    return false
  return Math.abs(a.x - b.x) > eps
    || Math.abs(a.y - b.y) > eps
    || Math.abs(a.z - b.z) > eps
    || Math.abs(a.r - b.r) > eps
}

function residentBodyMovedSignificantly(a: DuvetResidentBodyCollider | null, b: DuvetResidentBodyCollider | null): boolean {
  if (Boolean(a) !== Boolean(b))
    return true
  if (!a || !b || a.spheres.length !== b.spheres.length)
    return false
  if (spheresDiffer(a.head, b.head, 0.012))
    return true
  for (let i = 0; i < a.spheres.length; i++) {
    if (spheresDiffer(a.spheres[i], b.spheres[i], 0.012))
      return true
  }
  return false
}

function sameResidentBody(a: DuvetResidentBodyCollider | null, b: DuvetResidentBodyCollider | null): boolean {
  if (a === b)
    return true
  if (!a || !b || a.spheres.length !== b.spheres.length)
    return false
  if (spheresDiffer(a.head, b.head, 1e-3))
    return false
  for (let i = 0; i < a.spheres.length; i++) {
    if (spheresDiffer(a.spheres[i], b.spheres[i], 1e-3))
      return false
  }
  return true
}

function cloneResidentBody(body: DuvetResidentBodyCollider | null): DuvetResidentBodyCollider | null {
  if (!body)
    return null
  return {
    spheres: body.spheres.map(s => ({ x: s.x, y: s.y, z: s.z, r: s.r })),
    head: body.head ? { x: body.head.x, y: body.head.y, z: body.head.z, r: body.head.r } : undefined,
  }
}

interface PartSnapshot {
  mesh: THREE.Mesh
  offsetY: number
  offsetZ: number
  count: number
  restPos: Float32Array
  neatPos: Float32Array
  tuckedDelta: Float32Array
  seatedDelta: Float32Array
  u: Float32Array
  v: Float32Array
}

function snapshotPart(mesh: THREE.Mesh, neatSource?: Float32Array): PartSnapshot {
  const geo = mesh.geometry
  const posAttr = geo.getAttribute('position')
  const count = posAttr.count
  const restPos = new Float32Array(posAttr.array)
  const neatPos = neatSource && neatSource.length === restPos.length ? new Float32Array(neatSource) : new Float32Array(restPos)
  const morph0 = geo.morphAttributes.position?.[0]
  const morph1 = geo.morphAttributes.position?.[1]
  const tuckedDelta = new Float32Array(restPos.length)
  const seatedDelta = new Float32Array(restPos.length)
  const u = new Float32Array(count)
  const v = new Float32Array(count)
  const offsetY = mesh.position.y
  const offsetZ = mesh.position.z

  for (let i = 0; i < count; i++) {
    const i3 = i * 3
    const rx = restPos[i3]!
    const ry = restPos[i3 + 1]!
    const rz = restPos[i3 + 2]!
    if (morph0) {
      tuckedDelta[i3] = morph0.getX(i) - rx
      tuckedDelta[i3 + 1] = morph0.getY(i) - ry
      tuckedDelta[i3 + 2] = morph0.getZ(i) - rz
    }
    if (morph1) {
      seatedDelta[i3] = morph1.getX(i) - rx
      seatedDelta[i3 + 1] = morph1.getY(i) - ry
      seatedDelta[i3 + 2] = morph1.getZ(i) - rz
    }
    const bx = rx
    const bz = rz + offsetZ
    u[i] = clamp01((bx - PROXY_X0) / (PROXY_X1 - PROXY_X0))
    v[i] = clamp01((bz - PROXY_Z0) / (PROXY_Z1 - PROXY_Z0))
  }

  return { mesh, offsetY, offsetZ, count, restPos, neatPos, tuckedDelta, seatedDelta, u, v }
}

/**
 * Create the hybrid duvet controller for the master bedroom smart bed.
 * At construction time it only snapshots geometry attributes and never mutates
 * mesh positions or morph target influences until `step()` is called.
 */
export function createMasterDuvetSim(options: MasterDuvetSimOptions): MasterDuvetSim {
  const { quilt, fold, lining = null, bespokeDrape, initiallyFolded = false } = options
  const canFold = !initiallyFolded

  const parts: PartSnapshot[] = [
    snapshotPart(quilt, options.quiltNeat),
    snapshotPart(fold, options.foldNeat),
  ]

  const liningRestPos = lining ? lining.position.clone() : null
  const liningRestScale = lining ? lining.scale.clone() : null

  // Build 16×14 proxy particle grid.
  const restX = new Float32Array(PROXY_COUNT)
  const restY = new Float32Array(PROXY_COUNT)
  const restZ = new Float32Array(PROXY_COUNT)
  const targetX = new Float32Array(PROXY_COUNT)
  const targetY = new Float32Array(PROXY_COUNT)
  const targetZ = new Float32Array(PROXY_COUNT)
  const posX = new Float32Array(PROXY_COUNT)
  const posY = new Float32Array(PROXY_COUNT)
  const posZ = new Float32Array(PROXY_COUNT)
  const prevX = new Float32Array(PROXY_COUNT)
  const prevY = new Float32Array(PROXY_COUNT)
  const prevZ = new Float32Array(PROXY_COUNT)
  const startX = new Float32Array(PROXY_COUNT)
  const startY = new Float32Array(PROXY_COUNT)
  const startZ = new Float32Array(PROXY_COUNT)
  const pin = new Float32Array(PROXY_COUNT)

  const tuckDeltaX = new Float32Array(PROXY_COUNT)
  const tuckDeltaY = new Float32Array(PROXY_COUNT)
  const tuckDeltaZ = new Float32Array(PROXY_COUNT)
  const seatedDeltaX = new Float32Array(PROXY_COUNT)
  const seatedDeltaY = new Float32Array(PROXY_COUNT)
  const seatedDeltaZ = new Float32Array(PROXY_COUNT)
  const sampleWeight = new Float32Array(PROXY_COUNT)

  for (let r = 0; r < PROXY_ROWS; r++) {
    for (let c = 0; c < PROXY_COLS; c++) {
      const i = r * PROXY_COLS + c
      const x = PROXY_X0 + c * PROXY_DX
      const z = PROXY_Z0 + r * PROXY_DZ
      const overhangX = Math.max(0, Math.abs(x) - 0.72)
      const overhangZ = Math.max(0, z - 0.99)
      const baseY = 0.60 - (overhangX + overhangZ) * 0.45
      restX[i] = targetX[i] = posX[i] = prevX[i] = x
      restY[i] = targetY[i] = posY[i] = prevY[i] = baseY
      restZ[i] = targetZ[i] = posZ[i] = prevZ[i] = z
      const footAnchor = Math.max(0, (z - 0.72) / 0.32)
      const sideAnchor = Math.max(0, (x - 0.45) / 0.31)
      pin[i] = Math.min(0.65, 0.08 + footAnchor * 0.45 + sideAnchor * 0.2)
    }
  }

  // Average morph deltas onto the nearest proxy particles so the PBD target surface
  // tracks tucked breathing and smart-bed seated rise cleanly.
  for (const part of parts) {
    for (let i = 0; i < part.count; i++) {
      const i3 = i * 3
      const col = Math.round(part.u[i]! * (PROXY_COLS - 1))
      const row = Math.round(part.v[i]! * (PROXY_ROWS - 1))
      const pIdx = row * PROXY_COLS + col
      tuckDeltaX[pIdx] = (tuckDeltaX[pIdx] ?? 0) + part.tuckedDelta[i3]!
      tuckDeltaY[pIdx] = (tuckDeltaY[pIdx] ?? 0) + part.tuckedDelta[i3 + 1]!
      tuckDeltaZ[pIdx] = (tuckDeltaZ[pIdx] ?? 0) + part.tuckedDelta[i3 + 2]!
      seatedDeltaX[pIdx] = (seatedDeltaX[pIdx] ?? 0) + part.seatedDelta[i3]!
      seatedDeltaY[pIdx] = (seatedDeltaY[pIdx] ?? 0) + part.seatedDelta[i3 + 1]!
      seatedDeltaZ[pIdx] = (seatedDeltaZ[pIdx] ?? 0) + part.seatedDelta[i3 + 2]!
      sampleWeight[pIdx] = (sampleWeight[pIdx] ?? 0) + 1
    }
  }
  for (let i = 0; i < PROXY_COUNT; i++) {
    const w = sampleWeight[i]!
    if (w > 0) {
      tuckDeltaX[i] = tuckDeltaX[i]! / w
      tuckDeltaY[i] = tuckDeltaY[i]! / w
      tuckDeltaZ[i] = tuckDeltaZ[i]! / w
      seatedDeltaX[i] = seatedDeltaX[i]! / w
      seatedDeltaY[i] = seatedDeltaY[i]! / w
      seatedDeltaZ[i] = seatedDeltaZ[i]! / w
    }
  }

  // Build flat-array structural (0.8), shear (0.4), and 2-hop bend (0.25) constraints.
  const cA: number[] = []
  const cB: number[] = []
  const cL: number[] = []
  const cK: number[] = []
  const addConstraint = (a: number, b: number, stiffness: number) => {
    cA.push(a)
    cB.push(b)
    cL.push(Math.hypot(restX[a]! - restX[b]!, restY[a]! - restY[b]!, restZ[a]! - restZ[b]!))
    cK.push(stiffness)
  }
  for (let r = 0; r < PROXY_ROWS; r++) {
    for (let c = 0; c < PROXY_COLS; c++) {
      const i = r * PROXY_COLS + c
      if (c + 1 < PROXY_COLS)
        addConstraint(i, i + 1, 0.8)
      if (r + 1 < PROXY_ROWS)
        addConstraint(i, i + PROXY_COLS, 0.8)
      if (c + 1 < PROXY_COLS && r + 1 < PROXY_ROWS) {
        addConstraint(i, i + PROXY_COLS + 1, 0.4)
        addConstraint(i + 1, i + PROXY_COLS, 0.4)
      }
      if (c + 2 < PROXY_COLS)
        addConstraint(i, i + 2, 0.25)
      if (r + 2 < PROXY_ROWS)
        addConstraint(i, i + 2 * PROXY_COLS, 0.25)
    }
  }
  const caArr = new Int32Array(cA)
  const cbArr = new Int32Array(cB)
  const clArr = new Float32Array(cL)
  const ckArr = new Float32Array(cK)
  const constraintCount = caArr.length

  let foldProgress = initiallyFolded ? 1 : 0
  let foldTarget = initiallyFolded ? 1 : 0
  let asleep = true
  let settledVersion = 0
  let dirty = false
  let pendingImpulse = false
  let calmTimer = 0
  let activeTime = 0
  let lastFraction = 0
  let lastTuck = 0
  let lastBody: DuvetResidentBodyCollider | null = null
  const touched = new Uint8Array(PROXY_COUNT)
  const settledDeltaX = new Float32Array(PROXY_COUNT)
  const settledDeltaY = new Float32Array(PROXY_COUNT)
  const settledDeltaZ = new Float32Array(PROXY_COUNT)

  function captureSettled() {
    for (let i = 0; i < PROXY_COUNT; i++) {
      settledDeltaX[i] = posX[i]! - targetX[i]!
      settledDeltaY[i] = posY[i]! - targetY[i]!
      settledDeltaZ[i] = posZ[i]! - targetZ[i]!
    }
    settledVersion++
  }
  let meshOwned = false

  function wake() {
    asleep = false
    dirty = true
    calmTimer = 0
    activeTime = 0
  }

  function updateTargets(smartBedFraction: number, tuckAmount: number) {
    for (let i = 0; i < PROXY_COUNT; i++) {
      targetX[i] = restX[i]! + tuckAmount * tuckDeltaX[i]! + smartBedFraction * seatedDeltaX[i]!
      targetY[i] = restY[i]! + tuckAmount * tuckDeltaY[i]! + smartBedFraction * seatedDeltaY[i]!
      targetZ[i] = restZ[i]! + tuckAmount * tuckDeltaZ[i]! + smartBedFraction * seatedDeltaZ[i]!
    }
  }

  function resolveCollisions(angle: number, body: DuvetResidentBodyCollider | null, recordTouch: boolean) {
    const cosA = Math.cos(angle)
    const sinA = Math.sin(angle)
    const { pivotY, pivotZ, headboardFrontZ } = SMART_BED_SPEC
    const spheres = body?.spheres

    for (let i = 0; i < PROXY_COUNT; i++) {
      let x = posX[i]!
      let y = posY[i]!
      let z = posZ[i]!
      let hit = false

      const ly = lowerMattressSurfaceY(x, z)
      if (y < ly + CLOTH_PAD) {
        y = ly + CLOTH_PAD
        hit = true
      }

      const dy = y - pivotY
      const dz = z - pivotZ
      const yl = dy * cosA + dz * sinA
      const zl = -dy * sinA + dz * cosA
      const by = backrestSurfaceY(x, zl)
      if (yl < by + CLOTH_PAD) {
        const push = (by + CLOTH_PAD) - yl
        y += push * cosA
        z += push * sinA
        hit = true
      }

      if (z < headboardFrontZ + CLOTH_PAD) {
        z = headboardFrontZ + CLOTH_PAD
        hit = true
      }

      if (spheres) {
        const matBase = SMART_BED_SPEC.lowerMattress.cy + SMART_BED_SPEC.lowerMattress.hy + CLOTH_PAD
        for (let bi = 0; bi < spheres.length; bi++) {
          const sp = spheres[bi]!
          const minR = sp.r + CLOTH_PAD
          const sx = x - sp.x
          const sz = z - sp.z
          const horiz = Math.hypot(sx, sz)
          const coverRadius = minR * 1.2
          if (horiz < coverRadius) {
            const u = 1 - horiz / coverRadius
            const bell = u * u * (3 - 2 * u)
            const coverY = matBase + Math.max(0, sp.y + minR - matBase) * bell
            if (y < coverY) {
              y = coverY
              hit = true
            }
          }
          const sy = y - sp.y
          const dist = Math.hypot(sx, sy, sz)
          if (sy > 0 && dist < minR && dist > 1e-6) {
            const scale = (minR - dist) / dist
            x += sx * scale
            y += sy * scale
            z += sz * scale
            hit = true
          }
        }
      }

      posX[i] = x
      posY[i] = y
      posZ[i] = z
      if (recordTouch && hit)
        touched[i] = 1
    }
  }

  function solveConstraints() {
    for (let ci = 0; ci < constraintCount; ci++) {
      const a = caArr[ci]!
      const b = cbArr[ci]!
      const ex = posX[b]! - posX[a]!
      const ey = posY[b]! - posY[a]!
      const ez = posZ[b]! - posZ[a]!
      const dist = Math.hypot(ex, ey, ez)
      if (dist < 1e-6)
        continue
      const corr = ((dist - clArr[ci]!) / dist) * 0.5 * ckArr[ci]!
      posX[a] = posX[a]! + ex * corr
      posY[a] = posY[a]! + ey * corr
      posZ[a] = posZ[a]! + ez * corr
      posX[b] = posX[b]! - ex * corr
      posY[b] = posY[b]! - ey * corr
      posZ[b] = posZ[b]! - ez * corr
    }
  }

  function stepCloth(dt: number, fraction: number, body: DuvetResidentBodyCollider | null): number {
    const h = Math.min(Math.max(dt, 1 / 120), 1 / 30)
    const angle = fraction * SMART_BED_SPEC.maxAngle
    const damping = 0.78
    startX.set(posX)
    startY.set(posY)
    startZ.set(posZ)
    touched.fill(0)

    for (let i = 0; i < PROXY_COUNT; i++) {
      const vx = (posX[i]! - prevX[i]!) * damping
      const vy = (posY[i]! - prevY[i]!) * damping
      const vz = (posZ[i]! - prevZ[i]!) * damping
      prevX[i] = posX[i]!
      prevY[i] = posY[i]!
      prevZ[i] = posZ[i]!
      const k = pin[i]!
      posX[i] = posX[i]! + vx + (targetX[i]! - posX[i]!) * k
      posY[i] = posY[i]! + vy - 2.6 * h * h + (targetY[i]! - posY[i]!) * k
      posZ[i] = posZ[i]! + vz + (targetZ[i]! - posZ[i]!) * k
    }

    for (let iter = 0; iter < 4; iter++) {
      solveConstraints()
      resolveCollisions(angle, body, iter === 3)
    }

    // Contact friction keeps particles resting against pillows/mattress/body from jittering.
    for (let i = 0; i < PROXY_COUNT; i++) {
      if (touched[i]) {
        prevX[i] = prevX[i]! + (posX[i]! - prevX[i]!) * 0.35
        prevY[i] = prevY[i]! + (posY[i]! - prevY[i]!) * 0.35
        prevZ[i] = prevZ[i]! + (posZ[i]! - prevZ[i]!) * 0.35
      }
    }

    let maxMove = 0
    for (let i = 0; i < PROXY_COUNT; i++) {
      const move = Math.hypot(posX[i]! - startX[i]!, posY[i]! - startY[i]!, posZ[i]! - startZ[i]!) / h
      if (move > maxMove)
        maxMove = move
    }
    return maxMove
  }

  function settleStatic(fraction: number, body: DuvetResidentBodyCollider | null) {
    const angle = fraction * SMART_BED_SPEC.maxAngle
    posX.set(targetX)
    posY.set(targetY)
    posZ.set(targetZ)
    for (let iter = 0; iter < 12; iter++) {
      solveConstraints()
      resolveCollisions(angle, body, false)
    }
    prevX.set(posX)
    prevY.set(posY)
    prevZ.set(posZ)
  }

  function sampleProxyDelta(u: number, v: number): { dx: number, dy: number, dz: number } {
    const fx = u * (PROXY_COLS - 1)
    const fz = v * (PROXY_ROWS - 1)
    const c0 = Math.min(PROXY_COLS - 2, Math.floor(fx))
    const r0 = Math.min(PROXY_ROWS - 2, Math.floor(fz))
    const tx = fx - c0
    const tz = fz - r0

    const i00 = r0 * PROXY_COLS + c0
    const i10 = i00 + 1
    const i01 = i00 + PROXY_COLS
    const i11 = i01 + 1

    const w00 = (1 - tx) * (1 - tz)
    const w10 = tx * (1 - tz)
    const w01 = (1 - tx) * tz
    const w11 = tx * tz

    const dx = w00 * (posX[i00]! - targetX[i00]!)
      + w10 * (posX[i10]! - targetX[i10]!)
      + w01 * (posX[i01]! - targetX[i01]!)
      + w11 * (posX[i11]! - targetX[i11]!)
    const dy = w00 * (posY[i00]! - targetY[i00]!)
      + w10 * (posY[i10]! - targetY[i10]!)
      + w01 * (posY[i01]! - targetY[i01]!)
      + w11 * (posY[i11]! - targetY[i11]!)
    const dz = w00 * (posZ[i00]! - targetZ[i00]!)
      + w10 * (posZ[i10]! - targetZ[i10]!)
      + w01 * (posZ[i01]! - targetZ[i01]!)
      + w11 * (posZ[i11]! - targetZ[i11]!)
    return { dx, dy, dz }
  }

  function applyToMeshes(tuckAmount: number, smartBedFraction: number, body: DuvetResidentBodyCollider | null) {
    meshOwned = true
    const clothWeight = canFold ? 1 - smoothstep(foldProgress, 0, 0.22) : 1
    const activeFold = canFold ? foldProgress : 0
    const matBase = SMART_BED_SPEC.lowerMattress.cy + SMART_BED_SPEC.lowerMattress.hy + 0.03
    const head = body?.head

    for (const part of parts) {
      const influences = part.mesh.morphTargetInfluences
      if (influences) {
        if (influences.length > 0)
          influences[0] = 0
        if (influences.length > 1)
          influences[1] = 0
      }

      const posAttr = part.mesh.geometry.getAttribute('position')
      const arr = posAttr.array as Float32Array
      const { restPos, neatPos, tuckedDelta, seatedDelta, offsetY, offsetZ, u, v, count } = part

      for (let i = 0; i < count; i++) {
        const i3 = i * 3
        const delta = sampleProxyDelta(u[i]!, v[i]!)
        let bx = restPos[i3]! + tuckAmount * tuckedDelta[i3]! + smartBedFraction * seatedDelta[i3]! + delta.dx * clothWeight
        let by = restPos[i3 + 1]! + tuckAmount * tuckedDelta[i3 + 1]! + smartBedFraction * seatedDelta[i3 + 1]! + delta.dy * clothWeight + offsetY
        let bz = restPos[i3 + 2]! + tuckAmount * tuckedDelta[i3 + 2]! + smartBedFraction * seatedDelta[i3 + 2]! + delta.dz * clothWeight + offsetZ

        if (activeFold > 0) {
          const folded = computeFoldTransform(
            bx,
            by,
            bz,
            neatPos[i3]!,
            neatPos[i3 + 1]! + offsetY,
            neatPos[i3 + 2]! + offsetZ,
            activeFold,
          )
          bx = folded.x
          by = folded.y
          bz = folded.z
          if (smartBedFraction > 1e-4) {
            const angle = smartBedFraction * SMART_BED_SPEC.maxAngle
            const cosA = Math.cos(angle)
            const sinA = Math.sin(angle)
            const { yl, zl } = bedPointToBackrest(by, bz, angle)
            const surfaceY = backrestSurfaceY(bx, zl) + 0.025
            if (yl < surfaceY) {
              const push = surfaceY - yl
              by += push * cosA
              bz += push * sinA
            }
            const post = bedPointToBackrest(by, bz, angle)
            const { backrestDeck } = SMART_BED_SPEC
            const sdDeck = sdRoundedBox2D(post.yl, post.zl, backrestDeck.cy, backrestDeck.cz, backrestDeck.hy, backrestDeck.hz, backrestDeck.radius)
            if (sdDeck < 0.004) {
              const eps = 1e-4
              const gy = sdRoundedBox2D(post.yl + eps, post.zl, backrestDeck.cy, backrestDeck.cz, backrestDeck.hy, backrestDeck.hz, backrestDeck.radius)
                - sdRoundedBox2D(post.yl - eps, post.zl, backrestDeck.cy, backrestDeck.cz, backrestDeck.hy, backrestDeck.hz, backrestDeck.radius)
              const gz = sdRoundedBox2D(post.yl, post.zl + eps, backrestDeck.cy, backrestDeck.cz, backrestDeck.hy, backrestDeck.hz, backrestDeck.radius)
                - sdRoundedBox2D(post.yl, post.zl - eps, backrestDeck.cy, backrestDeck.cz, backrestDeck.hy, backrestDeck.hz, backrestDeck.radius)
              const gl = Math.hypot(gy, gz) || 1
              const ny = (gy / gl) * cosA - (gz / gl) * sinA
              const nz = (gy / gl) * sinA + (gz / gl) * cosA
              const push = 0.004 - sdDeck
              by += ny * push
              bz += nz * push
            }
            if (bz < SMART_BED_SPEC.headboardFrontZ + 0.02)
              bz = SMART_BED_SPEC.headboardFrontZ + 0.02
          }
          // Keep unfolding cloth strictly above the resident's body spheres.
          if (body) {
            for (let bi = 0; bi < body.spheres.length; bi++) {
              const sp = body.spheres[bi]!
              const minR = sp.r + 0.04
              const coverRadius = minR * 1.2
              const horiz = Math.hypot(bx - sp.x, bz - sp.z)
              if (horiz < coverRadius) {
                const uu = 1 - horiz / coverRadius
                const bell = uu * uu * (3 - 2 * uu)
                const coverY = matBase + Math.max(0, sp.y + minR - matBase) * bell
                if (by < coverY)
                  by = coverY
              }
            }
          }
        }

        // Keep rendered duvet cuff strictly clear of the resident's face/head sphere.
        if (head) {
          const sx = bx - head.x
          const sy = by - head.y
          const sz = bz - head.z
          const distSq = sx * sx + sy * sy + sz * sz
          const rSq = head.r * head.r
          if (distSq < rSq) {
            const dx = sx * 0.25
            const dy = Math.min(-0.6, sy)
            const dz = Math.max(0.75, sz)
            const dl = Math.hypot(dx, dy, dz) || 1
            const ux = dx / dl
            const uy = dy / dl
            const uz = dz / dl
            const b = sx * ux + sy * uy + sz * uz
            const c = distSq - rSq
            const t = -b + Math.sqrt(Math.max(0, b * b - c))
            bx += ux * t
            by += uy * t
            bz += uz * t
          }
        }

        arr[i3] = bx
        arr[i3 + 1] = by - offsetY
        arr[i3 + 2] = bz - offsetZ
      }

      posAttr.needsUpdate = true
      part.mesh.geometry.computeVertexNormals()
      part.mesh.geometry.computeBoundingSphere()
      if (part.mesh.geometry.boundingBox)
        part.mesh.geometry.computeBoundingBox()
    }

    if (lining && bespokeDrape && liningRestPos && liningRestScale) {
      const u1 = smoothstep(activeFold, 0, 0.28)
      lining.visible = activeFold < 0.28
      lining.scale.set(
        liningRestScale.x * (1 - 0.35 * u1),
        liningRestScale.y * (1 - 0.35 * u1),
        liningRestScale.z * (1 - 0.35 * u1),
      )
      lining.position.set(
        liningRestPos.x,
        liningRestPos.y + 0.05 * u1,
        liningRestPos.z - 0.14 * u1,
      )
    }
  }

  function impulse(bedLocalX: number, bedLocalZ: number, strength = 0.25) {
    if (!Number.isFinite(strength) || Math.abs(strength) < 1e-6)
      return
    for (let i = 0; i < PROXY_COUNT; i++) {
      const distSq = (posX[i]! - bedLocalX) ** 2 + (posZ[i]! - bedLocalZ) ** 2
      const falloff = Math.exp(-distSq / 0.22)
      const dy = strength * falloff * 0.025
      prevY[i] = prevY[i]! - dy
    }
    pendingImpulse = true
    wake()
  }

  function setFoldTarget(target: number, immediate = false) {
    if (!canFold)
      return
    const clamped = clamp01(target)
    if (immediate) {
      foldTarget = clamped
      foldProgress = clamped
      wake()
      return
    }
    if (Math.abs(clamped - foldTarget) > 1e-4) {
      foldTarget = clamped
      wake()
    }
  }

  function toggleFold(immediate = false): boolean {
    if (!canFold)
      return initiallyFolded
    const next = foldTarget < 0.5
    setFoldTarget(next ? 1 : 0, immediate)
    return next
  }

  function refresh() {
    dirty = true
  }

  function step(input: DuvetSimInput): boolean {
    const fraction = clampSmartBedFraction(input.smartBedFraction)
    const tuck = clamp01(input.tuckAmount)
    const body = input.residentBody
    const dt = Math.min(Math.max(Number(input.dt) || 1 / 60, 1 / 120), 0.05)

    const majorChanged = Math.abs(fraction - lastFraction) > 1e-4
      || Math.abs(tuck - lastTuck) > 0.08
      || residentBodyMovedSignificantly(body, lastBody)
      || (canFold && Math.abs(foldProgress - foldTarget) > 1e-4)
      || pendingImpulse

    const breathChanged = !majorChanged
      && (Math.abs(tuck - lastTuck) > 1e-4 || !sameResidentBody(body, lastBody))

    if (majorChanged) {
      lastFraction = fraction
      lastTuck = tuck
      lastBody = cloneResidentBody(body)
      pendingImpulse = false
      wake()
    }
    else if (breathChanged && asleep && !dirty) {
      lastTuck = tuck
      lastBody = cloneResidentBody(body)
      updateTargets(fraction, tuck)
      if (!canFold || foldProgress < 0.999) {
        // Reconstruct from immutable settled snapshot so breathing never drifts permanently.
        for (let i = 0; i < PROXY_COUNT; i++) {
          posX[i] = targetX[i]! + settledDeltaX[i]!
          posY[i] = targetY[i]! + settledDeltaY[i]!
          posZ[i] = targetZ[i]! + settledDeltaZ[i]!
        }
        resolveCollisions(fraction * SMART_BED_SPEC.maxAngle, body, false)
        prevX.set(posX)
        prevY.set(posY)
        prevZ.set(posZ)
      }
      applyToMeshes(tuck, fraction, body)
      return false
    }

    if (asleep && !dirty)
      return false

    updateTargets(fraction, tuck)

    const prevFoldProgress = foldProgress
    if (canFold) {
      if (input.reducedMotion) {
        foldProgress = foldTarget
      }
      else if (Math.abs(foldProgress - foldTarget) > 1e-4) {
        const delta = dt / FOLD_DURATION
        if (foldProgress < foldTarget)
          foldProgress = Math.min(foldTarget, foldProgress + delta)
        else
          foldProgress = Math.max(foldTarget, foldProgress - delta)
        if (Math.abs(foldProgress - foldTarget) <= 1e-4)
          foldProgress = foldTarget
      }
      else {
        foldProgress = foldTarget
      }
    }

    // Soft cushion landing impulse when unfolding finishes opening.
    if (canFold && !input.reducedMotion && prevFoldProgress > 0.05 && foldProgress <= 0.05)
      impulse(0, 0.2, -0.35)

    if (input.reducedMotion) {
      settleStatic(fraction, body)
      captureSettled()
      applyToMeshes(tuck, fraction, body)
      dirty = false
      asleep = true
      calmTimer = 0
      activeTime = 0
      return false
    }

    let maxMove = 0
    if (!canFold || foldProgress < 0.999)
      maxMove = stepCloth(dt, fraction, body)

    applyToMeshes(tuck, fraction, body)
    dirty = false
    activeTime += dt

    const foldDone = !canFold || Math.abs(foldProgress - foldTarget) <= 1e-4
    if (foldDone && canFold && foldProgress >= 0.999) {
      prevX.set(posX)
      prevY.set(posY)
      prevZ.set(posZ)
      captureSettled()
      asleep = true
      calmTimer = 0
      return false
    }

    if (foldDone && maxMove < SETTLE_SPEED_LIMIT)
      calmTimer += dt
    else
      calmTimer = 0

    if (foldDone && (calmTimer >= SETTLE_CALM_DURATION || activeTime >= SETTLE_HARD_CAP)) {
      prevX.set(posX)
      prevY.set(posY)
      prevZ.set(posZ)
      captureSettled()
      asleep = true
      calmTimer = 0
      return false
    }

    return true
  }

  function getProxyParticle(col: number, row: number): { x: number, y: number, z: number } {
    const c = Math.max(0, Math.min(PROXY_COLS - 1, Math.round(col)))
    const r = Math.max(0, Math.min(PROXY_ROWS - 1, Math.round(row)))
    const i = r * PROXY_COLS + c
    return { x: posX[i]!, y: posY[i]!, z: posZ[i]! }
  }

  function sampleSurfaceY(bedLocalX: number, bedLocalZ: number): number {
    const u = clamp01((bedLocalX - PROXY_X0) / (PROXY_X1 - PROXY_X0))
    const v = clamp01((bedLocalZ - PROXY_Z0) / (PROXY_Z1 - PROXY_Z0))
    const fx = u * (PROXY_COLS - 1)
    const fz = v * (PROXY_ROWS - 1)
    const c0 = Math.min(PROXY_COLS - 2, Math.floor(fx))
    const r0 = Math.min(PROXY_ROWS - 2, Math.floor(fz))
    const tx = fx - c0
    const tz = fz - r0
    const i00 = r0 * PROXY_COLS + c0
    const i10 = i00 + 1
    const i01 = i00 + PROXY_COLS
    const i11 = i01 + 1
    const y0 = posY[i00]! * (1 - tx) + posY[i10]! * tx
    const y1 = posY[i01]! * (1 - tx) + posY[i11]! * tx
    const y = y0 * (1 - tz) + y1 * tz
    return meshOwned ? y : Math.max(y, 0.54)
  }

  return {
    get foldProgress() { return foldProgress },
    get foldTarget() { return foldTarget },
    get isFolded() { return foldTarget >= 0.5 },
    get asleep() { return asleep },
    get settledVersion() { return settledVersion },
    get canFold() { return canFold },
    get ownsMesh() { return meshOwned },
    setFoldTarget,
    toggleFold,
    impulse,
    refresh,
    step,
    getProxyParticle,
    sampleSurfaceY,
  }
}
