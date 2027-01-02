import { dressSet } from './details.mjs'
import * as THREE from 'three'
import { eyeCamera } from './master-views.mjs'
import { partitionLights } from './room-lamps.mjs'
import { ambientLamp, defaultLighting, intensity, type RoomLighting, type Zone } from './home-lights'
import type { HomeThemeId } from '~/composables/home-theme'
import type { SceneWeather } from '~/composables/scene-weather'
import { createRainfield, createSnowfield, type ParticleField } from './props/particles'
import type { ScenePhase } from '~/composables/scene-time'
import type { FurnitureSpec, PlanShell, PlanWall, Scene3DTemplate } from '~/constants/scene3d'
import type { DeviceKind, DevicePlacement, HomePoint, HomeSurface, HomeSurfaceKind, HomeTemplate, SurfaceTarget } from '~/types'
import type { WallMode, WallPanel, WallVisibility } from './apartment-walls'
import type { Activity, loadResident, standingSpot } from './resident'
import { buildDoorColliders, buildRobotDynamicCollider, DOOR_OPEN_THRESHOLD, extractSceneColliders, extractSingleFurnitureColliders } from './colliders'
import {
  buildWalkSpace,
  canPlaceDynamicCollider,
  canTransitionWithoutWallCrossing,
  computeSeatPose,
  findBestRoomSpawn,
  findNearestInteractable,
  findSupportHeight,
  findWalkPath,
  isWalkable,
  JOG_SPEED,
  JUMP_VELOCITY,
  nearestWalkable,
  recoverValidPosition,
  RESIDENT_RADIUS,
  stepCharacter3D,
  STRIDE_LENGTH,
  WALK_SPEED,
  type InteractableDeviceCandidate,
  type ResidentInteractable,
  type WalkPoint,
  type WalkSpace,
} from './resident-walk'
import type { DeviceModel, DeviceVisual } from './devices'
import type { BuiltFurniture, PhaseTargets, SceneLamp } from './furniture'
import type { FurniturePose, FurnitureProblem, ResolvedHome } from './layout'
import type { FloorBounds, Ray3, TabletopSpec, Vec3 } from './projection'
import { HOME_DEVICES } from '~/constants/home'
import { getScene3DTemplate } from '~/utils/floorplan-registry'
import { createPlacementAtPoint, getPointAlongRoute, getRobotRoute, pointInPolygon } from '~/utils/home'
import { apartmentWallKeys, followsWall, insideSide, nearFacade, panelDistance, placedDeviceIsVisible, planPanel, planWallPieces, surfaceIsVisible, wallBlocksView, wallIsVisible } from './apartment-walls'
import type { BeddingController } from './bedding'
import { pillowDepth, pillowOffset } from './bedding'
import { buildResidentDuvetColliders, type DuvetResidentBodyCollider, type MasterDuvetSim } from './duvet-sim'
import { SMART_BED_SPEC, solveSmartBedResidentPose } from './smart-bed'
import { buildChristmasDecor, type ChristmasDecor } from './christmas-decor'
import { buildDevice, buildRobotDock } from './devices'
import { buildFurniture } from './furniture'
import { EDIT_COLORS, Kit, PALETTE, TONE_COLORS } from './kit'
import { carryPoint, furnitureFootprint, furnitureProblem, isMovableFurniture, piecesMovedTo, poseOf, snapFurniture } from './layout'
import { findSurfaceAlongRay, intersectSurfacePlane, isPlan, PLAN3D, planX, planZ, projectFloorPoint, projectPlacement, roomAt, roomBounds, SCENE3D, surfaceCorners, surfaceFrame, worldX } from './projection'

/** A device hotspot projected to canvas pixels. */
export interface ScreenAnchor {
  id: DeviceKind
  x: number
  y: number
  visible: boolean
}

export interface QuiltControlState {
  available: boolean
  folded: boolean
  occupied: boolean
}

export interface HomeScene3DOptions {
  canvas: HTMLCanvasElement
  reducedMotion: boolean
  mobile: boolean
  onProject?: (anchors: ScreenAnchor[]) => void
  onWallVisibilityChange?: (visibility: WallVisibility) => void
  onInteractableChange?: (target: ResidentInteractable | null) => void
  onQuiltStateChange?: (state: QuiltControlState) => void
}

interface PhaseLighting {
  residentTint: string
  hemiSky: string
  hemiGround: string
  hemi: number
  sun: string
  sunIntensity: number
  sky: string
  cloud: string
  beam: number
  lamp: number
}

const PHASE_LIGHTING: Record<ScenePhase, PhaseLighting> = {
  dawn: { residentTint: '#ffe7d8', hemiSky: '#ffe9dc', hemiGround: '#d9bea6', hemi: 1.15, sun: '#ffd2b4', sunIntensity: 1.9, sky: '#f7b9a6', cloud: '#fff1e6', beam: 0.3, lamp: 0.4 },
  day: { residentTint: '#ffffff', hemiSky: '#f1f6ff', hemiGround: '#e6d2b3', hemi: 1.58, sun: '#fff1dc', sunIntensity: 2.12, sky: '#9fcbf3', cloud: '#ffffff', beam: 0.34, lamp: 0 },
  dusk: { residentTint: '#efbb9c', hemiSky: '#ffd9bb', hemiGround: '#c49e86', hemi: 1, sun: '#ffb27a', sunIntensity: 1.7, sky: '#f39a7f', cloud: '#ffe6d3', beam: 0.3, lamp: 0.75 },
  night: { residentTint: '#697fa9', hemiSky: '#8299cc', hemiGround: '#3b3a55', hemi: 0.62, sun: '#a9c2ff', sunIntensity: 0.5, sky: '#162a4a', cloud: '#3b5277', beam: 0.05, lamp: 1 },
}

const CAMERA_DURATION = 760
const PHASE_DURATION = 1400
const FOV = 28
/** Camera elevation; phones look down more steeply to fill a squarer frame. */
const BASE_PITCH = 0.34
const MOBILE_PITCH = 0.52
/** Floor plans are seen from higher up, and a little from the west so east walls face the camera. */
const PLAN_PITCH = 0.92
const PLAN_MOBILE_PITCH = 1.02
const PLAN_YAW = -0.28

interface CameraPose {
  x: number
  y: number
  z: number
  distance: number
  shift: number
  shiftY: number
}

/** A device being dragged to a new spot. */
interface DeviceDrag {
  deviceId: DeviceKind
  /** Where the pointer meets the surface, in plan coordinates. */
  point: HomePoint | null
  /** The placement a drop would make, or null when the spot is not allowed. */
  placement: DevicePlacement | null
  /** Where the pointer meets the surface, in diorama space. */
  position: Vec3 | null
  surfaceKind: HomeSurfaceKind | null
  /** Out of the surface under the pointer. */
  normal: Vec3 | null
}

/** A piece of furniture being dragged to a new spot. */
interface FurnitureDrag {
  id: string
  /** From the pointer's spot on the floor to the centre of the piece. */
  grab: { x: number, z: number }
  pose: FurniturePose | null
  problem: FurnitureProblem | null
}

interface SurfaceOverlay {
  surface: HomeSurface
  object: THREE.Group
  fill: THREE.MeshBasicMaterial
  edge: THREE.MeshBasicMaterial
}

interface DeviceEntry {
  model: DeviceModel
  holder: THREE.Group
  scale: number
  lift: number
  heading: number
}

function isShown(object: THREE.Object3D) {
  for (let node: THREE.Object3D | null = object; node; node = node.parent) {
    if (!node.visible)
      return false
  }
  return true
}

function easeOutQuart(progress: number) {
  return 1 - (1 - progress) ** 4
}

function approach(current: number, target: number, dt: number, rate: number) {
  return current + (target - current) * (1 - Math.exp(-dt * rate))
}

function plankTexture(kit: Kit) {
  const texture = kit.canvasTexture(512, 512, (context) => {
    const planks = 8
    const width = 512 / planks
    for (let index = 0; index < planks; index++) {
      const shade = [0, 6, -4, 3, -7, 5, -2, 4][index]!
      context.fillStyle = `hsl(34 ${54 + shade / 2}% ${72 + shade / 3}%)`
      context.fillRect(index * width, 0, width, 512)
      context.fillStyle = 'rgba(106, 65, 32, 0.16)'
      context.fillRect(index * width, 0, 2, 512)
      for (const y of [0, 256])
        context.fillRect(index * width, y + (index * 97) % 256, width, 1)
      // Periodic curves keep the grain continuous across texture repeats.
      for (let i = 1; i < 15; i++) {
        context.strokeStyle = i % 3 ? 'rgba(106,65,32,0.078)' : 'rgba(255,245,213,0.19)'
        context.beginPath()
        for (let y = 0; y <= 512; y += 4) {
          const t = y * Math.PI / 256
          const bend = 2.2 * Math.sin(t + index) + 1.4 * Math.sin(3 * t + i / 4)
          context.lineTo(index * width + i * 4 + bend, y)
        }
        context.stroke()
      }
    }
  })
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.RepeatWrapping
  return texture
}

/** Floor tile colours of the wet rooms, by room accent: tile and grout. */
const TILE_COLORS = {
  warm: ['#f3ede4', '#e2d8ca'],
  sky: ['#e6f0f9', '#cbdcec'],
  clay: ['#f5e4d2', '#e3cbb2'],
} as const

function tileTexture(kit: Kit, [tile, grout]: readonly [string, string]) {
  const texture = kit.canvasTexture(128, 128, (context) => {
    context.fillStyle = grout
    context.fillRect(0, 0, 128, 128)
    context.fillStyle = tile
    for (const x of [0, 64]) {
      for (const y of [0, 64])
        context.fillRect(x + 1, y + 1, 62, 62)
    }
  })
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.RepeatWrapping
  return texture
}

function fadeTexture(kit: Kit, inner: string, outer: string, radial: boolean) {
  return kit.canvasTexture(128, 128, (context) => {
    const gradient = radial
      ? context.createRadialGradient(64, 64, 0, 64, 64, 64)
      : context.createLinearGradient(0, 0, 0, 128)
    gradient.addColorStop(0, inner)
    gradient.addColorStop(1, outer)
    context.fillStyle = gradient
    context.fillRect(0, 0, 128, 128)
  })
}

/**
 * The 3D diorama of the home: a cut-away dollhouse built from the template,
 * lit by the time of day, with animated devices. It renders on demand and
 * pauses while nothing moves.
 */
export class HomeScene3D {
  setOfficeDoors?: (fraction: number) => void
  officeDoorsOpen = false
  setCurtainFraction?: (left: number, right?: number) => void
  curtainFraction = 0
  setSmartBedFraction?: (fraction: number) => void
  smartBedFraction = 0
  smartBedTarget = 0
  masterDuvetSim?: MasterDuvetSim
  quiltFolded = false
  private masterDuvetTuck = 0
  private masterResidentOnBed = false
  private masterResidentBody: DuvetResidentBodyCollider | null = null
  private wasResidentOnMasterBed = false
  private lastQuiltStateKey = ''
  private masterBedFormKey: string | null = null
  private wasMasterBedVisible = true

  private notifyQuiltState() {
    const state: QuiltControlState = {
      available: Boolean(this.masterDuvetSim?.canFold),
      folded: this.quiltFolded,
      occupied: this.masterResidentOnBed,
    }
    const key = `${state.available}:${state.folded}:${state.occupied}`
    if (key !== this.lastQuiltStateKey) {
      this.lastQuiltStateKey = key
      this.options.onQuiltStateChange?.(state)
    }
  }

  private applyQuiltFoldTarget(folded: boolean, schedule: boolean) {
    if (!this.masterDuvetSim?.canFold)
      return
    if (folded && this.masterResidentOnBed)
      return
    this.quiltFolded = folded
    this.masterDuvetSim.setFoldTarget(folded ? 1 : 0, this.options.reducedMotion)
    this.notifyQuiltState()
    if (schedule)
      this.invalidate()
  }

  setSmartBedTarget(target: number) {
    const next = Math.max(0, Math.min(1, target))
    if (Math.abs(next - this.smartBedTarget) > 1e-4)
      this.masterDuvetSim?.impulse(0, -0.25, 0.12)
    this.smartBedTarget = next
    if (this.options.reducedMotion) {
      this.smartBedFraction = this.smartBedTarget
      this.setSmartBedFraction?.(this.smartBedFraction)
    }
    this.invalidate()
  }

  toggleSmartBed() {
    this.setSmartBedTarget(this.smartBedTarget > 0.5 ? 0 : 1)
  }

  setQuiltFoldTarget(folded: boolean) {
    this.applyQuiltFoldTarget(folded, true)
  }

  toggleQuiltFold() {
    this.setQuiltFoldTarget(!this.quiltFolded)
  }

  tidyMasterBed(): boolean {
    if (!this.masterDuvetSim?.canFold || (!this.quiltFolded && this.masterResidentOnBed))
      return false
    if (this.walkActive && this.walkPosture === 'stand' && this.home) {
      const bed = this.home.furniture.find(item => item.id === SMART_BED_SPEC.bedId)
      if (bed) {
        const dx = bed.x - this.walkPos.x
        const dz = (bed.z ?? 0) - this.walkPos.z
        if (Math.hypot(dx, dz) > 0.05)
          this.walkYaw = Math.atan2(dx, dz)
      }
      this.walkInteract = 1
    }
    this.toggleQuiltFold()
    return true
  }
  get robotCleaning() {return this.robot.cleaning}
  readonly renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private camera = new THREE.PerspectiveCamera(FOV, 2, 0.5, 80)
  private hemi = new THREE.HemisphereLight('#ffffff', '#e6d2b3', 1.3)
  private sun = new THREE.DirectionalLight('#fff3dc', 2.5)
  private templateRoot = new THREE.Group()
  private deviceRoot = new THREE.Group()
  private templateKit = new Kit()
  private furnitureRoot = new THREE.Group()
  private furnitureKit = new Kit()
  private doors = new Map<string, NonNullable<BuiltFurniture['door']>>()
  private duvets = new Map<string, (amount: number) => void>()
  private duvetTuckAmounts = new Map<string, number>()
  private furnitureObjects = new Map<string, THREE.Object3D>()
  private wallObjects = new Map<string, { object: THREE.Group, panel: WallPanel }>()
  private wallMode: WallMode = 'auto'
  private manualWalls: WallVisibility = {}
  private wallVisibility: WallVisibility = {}
  private wallCamera = new THREE.Vector3(Number.NaN, 0, 0)
  private surfaceWalls = new Map<string, string>()
  private wallSightlines: Vec3[] = []
  private overlayKit = new Kit()
  private deviceKit = new Kit()
  private decorRoot = new THREE.Group()
  private decorKit = new Kit()
  private decor: ChristmasDecor | null = null
  private weather: SceneWeather = 'clear'
  private weatherRoot = new THREE.Group()
  private weatherKit = new Kit()
  private weatherField: ParticleField | null = null
  private weatherDt = 0
  private theme: HomeThemeId = 'default'
  private phaseTargets: PhaseTargets
  private lamps: SceneLamp[] = []
  private roomLighting: RoomLighting = defaultLighting

  setRoomLighting(next: RoomLighting) {
    this.roomLighting = next
    this.applyLighting(this.current)
    this.invalidate()
  }
  private ticks: Array<(time: number) => void> = []
  private devices = new Map<DeviceKind, DeviceEntry>()
  private televisionTexture: THREE.VideoTexture | null = null
  private televisionFrame: number | undefined
  private dock: THREE.Object3D
  private route: THREE.Line | null = null
  private raycaster = new THREE.Raycaster()
  /** Placement overlay; kept out of picking. */
  private editRoot = new THREE.Group()
  private surfaceOverlays: SurfaceOverlay[] = []
  private marker: THREE.Group
  private markerMaterials: THREE.MeshBasicMaterial[]
  private editing = false
  private drag: DeviceDrag | null = null
  private furnitureDrag: FurnitureDrag | null = null
  private selectedFurniture: string | null = null
  /** Footprint of the selected or dragged piece. */
  private footprint: THREE.Group
  private footprintMaterials: THREE.MeshBasicMaterial[]
  private options: HomeScene3DOptions

  private home: ResolvedHome | null = null
  private template: HomeTemplate | null = null
  private templateSpec: Scene3DTemplate | null = null
  private placements: DevicePlacement[] = []
  private focusRoomId: string | null = null
  private overview = true
  private selected: DeviceKind | null = null
  private hovered: DeviceKind | null = null
  private insetRight = 0
  private insetBottom = 0
  private resident?: Awaited<ReturnType<typeof loadResident>>
  private standingSpotFn?: typeof standingSpot
  private showResident = false
  private walkMode = false
  private walkActive = false
  private walkPos: WalkPoint = { x: 0, z: 0 }
  private walkYaw = 0
  private walkSpeed = 0
  private walkBlend = 0
  private walkPhase = 0
  private walkInput = { x: 0, y: 0, sprint: false }
  private walkPath: WalkPoint[] = []
  private walkSpace: WalkSpace | null = null
  private walkMarker: THREE.Group
  private walkMarkerMaterials: THREE.MeshBasicMaterial[]
  private walkCamDir = new THREE.Vector3()
  private walkY = 0
  private walkVy = 0
  private walkGrounded = true
  private walkAir = 0
  private walkLand = 0
  private walkInteract = 0
  private lastBaseColliderKey = ''
  private lastBedColliderKey = ''
  private lastDuvetSettledVersion = 0
  private walkPosture: 'stand' | 'sit' | 'lie' = 'stand'
  private walkSeatY = 0
  private walkAnchor: FurnitureSpec | null = null
  private walkReturnPos: WalkPoint | null = null
  private walkReturnY = 0
  private walkStallTime = 0
  private walkStallDist = Infinity
  private walkReplanned = false
  private nearbyInteractable: ResidentInteractable | null = null
  private lastInteractableKey = ''
  private deviceActive = new Map<DeviceKind, boolean>()
  private cooling = false
  private lightOff = false
  private lampOn = false
  private robot = { cleaning: false, progress: 0, at: 0 }

  private pose: CameraPose = { x: 0, y: 1.3, z: 1.8, distance: 20, shift: 0, shiftY: 0 }
  private poseFrom: CameraPose = { ...this.pose }
  private poseTo: CameraPose = { ...this.pose }
  private poseStartedAt = -Infinity
  private orbit = { yaw: 0, pitch: 0, targetYaw: 0, targetPitch: 0 }
  /** The user's pan, in world x and z, and zoom, as a factor on the framed distance. */
  private view = { x: 0, z: 0, zoom: 1, targetX: 0, targetZ: 0, targetZoom: 1 }

  private phase: ScenePhase = 'day'
  private phaseFrom = this.snapshotLighting(PHASE_LIGHTING.day)
  private phaseTo = this.snapshotLighting(PHASE_LIGHTING.day)
  private phaseStartedAt = -Infinity

  private width = 1
  private height = 1
  private frame = 0
  private last = 0
  private lastRender = 0
  private paused = false
  private disposed = false

  constructor(options: HomeScene3DOptions) {
    this.options = options
    this.renderer = new THREE.WebGLRenderer({ canvas: options.canvas, antialias: true, alpha: true, powerPreference: 'high-performance' })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, options.mobile ? 1.75 : 2))
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.toneMapping = THREE.NeutralToneMapping
    this.renderer.toneMappingExposure = 1.02
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFShadowMap

    this.sun.position.set(-6, 10, 9)
    this.sun.target.position.set(0, 0, 1.6)
    this.sun.castShadow = true
    this.sun.shadow.mapSize.set(options.mobile ? 1024 : 2048, options.mobile ? 1024 : 2048)
    Object.assign(this.sun.shadow.camera, { left: -10, right: 10, top: 7, bottom: -6, near: 1, far: 40 })
    this.sun.shadow.bias = -0.0004
    this.sun.shadow.normalBias = 0.018
    this.sun.shadow.radius = options.mobile ? 2 : 3.5
    this.scene.add(this.hemi, this.sun, this.sun.target, this.templateRoot, this.furnitureRoot, this.deviceRoot, this.decorRoot, this.weatherRoot, this.editRoot)
    this.editRoot.visible = false

    const beam = new THREE.MeshBasicMaterial({
      color: '#fff6dc',
      alphaMap: fadeTexture(this.deviceKit, '#ffffff', '#000000', false),
      transparent: true,
      opacity: 0.3,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    })
    this.phaseTargets = {
      sky: this.deviceKit.track(new THREE.MeshBasicMaterial({ color: '#9fcbf3' })),
      cloud: this.deviceKit.track(new THREE.MeshBasicMaterial({ color: '#ffffff' })),
      beams: [this.deviceKit.track(beam)],
    }
    this.dock = buildRobotDock(this.deviceKit)
    this.dock.visible = false
    this.deviceRoot.add(this.dock)
    this.markerMaterials = [0.9, 0.2].map(opacity => this.deviceKit.track(new THREE.MeshBasicMaterial({ color: EDIT_COLORS.surface, transparent: true, opacity, depthTest: false, depthWrite: false, side: THREE.DoubleSide })))
    this.marker = new THREE.Group()
    this.marker.add(
      new THREE.Mesh(this.deviceKit.custom('marker-ring', () => new THREE.RingGeometry(0.22, 0.28, 48)), this.markerMaterials[0]!),
      new THREE.Mesh(this.deviceKit.custom('marker-disc', () => new THREE.CircleGeometry(0.22, 48)), this.markerMaterials[1]!),
    )
    this.marker.traverse((child) => {
      child.renderOrder = 10
    })
    this.marker.visible = false
    this.editRoot.add(this.marker)
    this.footprintMaterials = [0.16, 0.85].map(opacity => this.deviceKit.track(new THREE.MeshBasicMaterial({ color: EDIT_COLORS.surface, transparent: true, opacity, depthTest: false, depthWrite: false, side: THREE.DoubleSide })))
    this.footprint = new THREE.Group()
    this.footprint.visible = false
    this.footprint.renderOrder = 9
    this.editRoot.add(this.footprint)
    this.walkMarkerMaterials = [0.85, 0.22].map(opacity => this.deviceKit.track(new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity,
      depthWrite: false,
      side: THREE.DoubleSide,
    })))
    this.walkMarker = new THREE.Group()
    this.walkMarker.add(
      new THREE.Mesh(this.deviceKit.custom('walk-marker-ring', () => new THREE.RingGeometry(0.14, 0.19, 36)), this.walkMarkerMaterials[0]!),
      new THREE.Mesh(this.deviceKit.custom('walk-marker-disc', () => new THREE.CircleGeometry(0.14, 36)), this.walkMarkerMaterials[1]!),
    )
    this.walkMarker.rotation.x = -Math.PI / 2
    this.walkMarker.position.y = 0.025
    this.walkMarker.visible = false
    this.walkMarker.renderOrder = 6
    this.scene.add(this.walkMarker)
    this.applyLighting(this.phaseTo)
  }

  // Lighting -----------------------------------------------------------------

  private snapshotLighting(lighting: PhaseLighting) {
    return {
      residentTint: new THREE.Color(lighting.residentTint),
      hemiSky: new THREE.Color(lighting.hemiSky),
      hemiGround: new THREE.Color(lighting.hemiGround),
      hemi: lighting.hemi,
      sun: new THREE.Color(lighting.sun),
      sunIntensity: lighting.sunIntensity,
      sky: new THREE.Color(lighting.sky),
      cloud: new THREE.Color(lighting.cloud),
      beam: lighting.beam,
      lamp: lighting.lamp,
    }
  }

  private current = this.snapshotLighting(PHASE_LIGHTING.day)

  private applyLighting(lighting: ReturnType<HomeScene3D['snapshotLighting']>) {
    this.hemi.color.copy(lighting.hemiSky)
    this.hemi.groundColor.copy(lighting.hemiGround)
    this.hemi.intensity = lighting.hemi
    this.sun.color.copy(lighting.sun)
    this.sun.intensity = lighting.sunIntensity
    this.phaseTargets.sky.color.copy(lighting.sky)
    this.phaseTargets.cloud.color.copy(lighting.cloud)
    for (const beam of this.phaseTargets.beams)
      beam.opacity = lighting.beam
    for (const lamp of this.lamps) {
      const level = lamp.zone ? intensity(lamp.zone, this.roomLighting, lighting.lamp) : Math.max(lamp.minimum ?? 0, lighting.lamp)
      lamp.light.intensity = lamp.intensity * level
      lamp.shade.emissiveIntensity = lamp.zone ? level * 1.2 : lighting.lamp * 0.9
    }
    this.current = lighting
  }

  private phaseTargetFor(phase: ScenePhase) {
    const base = this.snapshotLighting(PHASE_LIGHTING[phase])
    if (phase === 'night' && this.theme === 'christmas') {
      base.hemiSky.set('#7ca3bd')
      base.hemiGround.set('#28373e')
      base.hemi = 0.68
      base.sky.set('#0f242c')
      base.cloud.set('#3e5a6b')
    }
    const night = phase === 'night'
    if (this.weather === 'cloudy') {
      base.sunIntensity *= 0.56
      base.sky.lerp(new THREE.Color(night ? '#182842' : '#b9c8d8'), night ? 0.5 : 0.42)
      base.beam *= 0.2
    }
    else if (this.weather === 'rain') {
      base.sunIntensity *= 0.36
      base.hemi *= 0.86
      base.sky.lerp(new THREE.Color(night ? '#111e33' : '#8ba4be'), night ? 0.6 : 0.58)
      base.beam = 0
    }
    else if (this.weather === 'snow') {
      base.sunIntensity *= 0.8
      base.hemi *= 1.04
      base.sky.lerp(new THREE.Color(night ? '#11223c' : '#dde9f6'), night ? 0.5 : 0.48)
      base.beam *= 0.35
    }
    base.lamp = ambientLamp(phase, this.weather)
    return base
  }

  setWeather(weather: SceneWeather) {
    if (weather === this.weather)
      return
    this.weather = weather
    this.rebuildWeather()
    this.setPhase(this.phase, true)
    this.invalidate()
  }

  private rebuildWeather() {
    this.weatherRoot.clear()
    this.weatherKit.dispose()
    this.weatherKit = new Kit()
    this.weatherField = null
    this.weatherDt = 0
    if (!this.home || (this.weather !== 'snow' && this.weather !== 'rain'))
      return
    const { template } = this.home
    const { x0, x1, z0, z1 } = roomBounds(template, null)
    const bounds = { x0: x0 - 0.4, x1: x1 + 0.4, z0: z0 - 0.4, z1: z1 + 0.4 }
    const height = (isPlan(template) ? PLAN3D.height : SCENE3D.height) + 0.92
    this.weatherField = this.weather === 'snow'
      ? createSnowfield(this.weatherKit, { bounds, height, count: 204, size: 0.082, opacity: 0.87 })
      : createRainfield(this.weatherKit, { bounds, height, count: 220, opacity: 0.42 })
    this.weatherRoot.add(this.weatherField.object)
  }

  /** Toggle the festive theme (`default` ↔ `christmas`). */
  setTheme(theme: HomeThemeId) {
    if (theme === this.theme)
      return
    this.theme = theme
    this.resident?.setFestive(theme === 'christmas')
    this.rebuildDecor()
    this.applyThemeBedding()
    this.setPhase(this.phase, true)
    this.invalidate()
  }

  private applyThemeBedding() {
    for (const object of this.furnitureObjects.values()) {
      const bedding = object.userData.bedding as BeddingController | undefined
      if (!bedding)
        continue
      const targetSkin = bedding.explicitSkin ?? (this.theme === 'christmas' ? 'christmas-plaid' : bedding.defaultSkin)
      bedding.applySkin(targetSkin)
    }
    if (this.home?.template.id === 'my-home')
      partitionLights(THREE, this.furnitureRoot, true)
  }

  private rebuildDecor() {
    this.decorRoot.clear()
    this.decorKit.dispose()
    this.decorKit = new Kit()
    this.decor = null
    if (this.theme !== 'christmas' || !this.home)
      return
    this.decor = buildChristmasDecor(this.decorKit, this.home)
    this.decorRoot.add(this.decor.object)
    for (const child of this.decor.object.children) {
      if (child.userData.balconyRail)
        continue
      if (typeof child.userData.surfaceId === 'string') {
        child.userData.wallKey = this.surfaceWalls.get(child.userData.surfaceId)
      }
      else if (child.userData.wallSide === 'back' && typeof child.userData.roomId === 'string') {
        child.userData.wallKey = apartmentWallKeys(this.home.template, child.userData.roomId)?.back
      }
      else if (isPlan(this.home.template)) {
        child.userData.wallKey = this.nearestPlanWall(child.position.x, child.position.z)
      }
    }
    this.updateDecorVisibility()
    partitionLights(THREE, this.decorRoot, this.home.template.id === 'my-home')
  }

  private updateDecorVisibility() {
    if (!this.decor)
      return
    for (const child of this.decor.object.children) {
      if (child.userData.balconyRail) {
        child.visible = !this.roomView || this.focusRoomId === 'home-balcony'
        continue
      }
      const key = child.userData.wallKey as string | undefined
      const roomHidden = this.roomView && typeof child.userData.roomId === 'string' && child.userData.roomId !== this.focusRoomId
      child.visible = !roomHidden && (!key || wallIsVisible(key, this.wallVisibility))
    }
  }

  /** Re-light the diorama for a time of day. */
  setPhase(phase: ScenePhase, immediate = false) {
    if (phase === this.phase && !immediate)
      return
    this.phase = phase
    this.phaseFrom = {
      ...this.current,
      residentTint: this.current.residentTint.clone(),
      hemiSky: this.current.hemiSky.clone(),
      hemiGround: this.current.hemiGround.clone(),
      sun: this.current.sun.clone(),
      sky: this.current.sky.clone(),
      cloud: this.current.cloud.clone(),
    }
    this.phaseTo = this.phaseTargetFor(phase)
    if (immediate || this.options.reducedMotion) {
      this.applyLighting(this.phaseTo)
      this.phaseStartedAt = -Infinity
    }
    else {
      this.phaseStartedAt = performance.now()
    }
    this.invalidate()
  }

  private stepPhase(now: number) {
    if (!Number.isFinite(this.phaseStartedAt))
      return false
    const progress = Math.min(1, (now - this.phaseStartedAt) / PHASE_DURATION)
    const t = easeOutQuart(progress)
    const from = this.phaseFrom
    const to = this.phaseTo
    const mix = (a: number, b: number) => a + (b - a) * t
    this.applyLighting({
      residentTint: from.residentTint.clone().lerp(to.residentTint, t),
      hemiSky: from.hemiSky.clone().lerp(to.hemiSky, t),
      hemiGround: from.hemiGround.clone().lerp(to.hemiGround, t),
      hemi: mix(from.hemi, to.hemi),
      sun: from.sun.clone().lerp(to.sun, t),
      sunIntensity: mix(from.sunIntensity, to.sunIntensity),
      sky: from.sky.clone().lerp(to.sky, t),
      cloud: from.cloud.clone().lerp(to.cloud, t),
      beam: mix(from.beam, to.beam),
      lamp: mix(from.lamp, to.lamp),
    })
    if (progress >= 1)
      this.phaseStartedAt = -Infinity
    return progress < 1
  }

  // Template -----------------------------------------------------------------

  private get tabletops(): Record<string, TabletopSpec> {
    return this.home?.tabletops ?? {}
  }

  /**
   * Show a home: build its rooms when the template changes, and its
   * furniture, tabletops and routes whenever the user rearranges it.
   */
  setHome(home: ResolvedHome) {
    const previous = this.home
    if (previous === home)
      return
    this.home = home
    this.template = home.template
    const template = home.template
    const spec = getScene3DTemplate(template.id)
    const templateChanged = previous?.template.id !== template.id || this.templateSpec !== spec
    if (templateChanged) {
      this.rebuildWeather()
      this.templateSpec = spec
      this.drag = null
      this.templateRoot.clear()
      this.wallObjects.clear()
      this.surfaceWalls.clear()
      this.wallVisibility = {}
      this.templateKit.dispose()
      this.templateKit = new Kit()
      if (spec.plan)
        this.buildPlanShell(template, spec.plan)
      else
        this.buildShell(template)
      this.updateRoomClip()
      this.updateWallSightlines()
      this.sun.target.position.set(0, 0, isPlan(template) ? 0 : 1.6)
    }
    if (previous?.furniture !== home.furniture || templateChanged) {
      this.walkSpace = null
      this.buildFurniture(template, home.furniture, !templateChanged)
      if (templateChanged) {
        this.smartBedFraction = 0
        this.smartBedTarget = 0
        this.quiltFolded = false
        this.masterBedFormKey = null
        this.wasMasterBedVisible = true
        this.walkActive = false
        this.walkPath = []
        this.walkSpeed = 0
        this.walkBlend = 0
        this.walkMarker.visible = false
        this.resetWalkExtras()
      }
      else if (this.walkActive) {
        if (this.walkPosture !== 'stand' && this.walkAnchor) {
          const updated = home.furniture.find(item => item.id === this.walkAnchor!.id)
          if (!updated)
            this.standUpResident()
          else if (this.walkPosture === 'sit') {
            if (updated.kind === 'sofa' || updated.kind === 'bay-seat') {
              const pose = computeSeatPose(updated)
              this.walkAnchor = updated
              this.walkPos = { x: pose.x, z: pose.z }
              this.walkSeatY = pose.y
              this.walkYaw = pose.yaw
            }
            else {
              this.standUpResident()
            }
          }
          else {
            this.walkAnchor = updated
          }
        }
      }
    }
    this.updateWallVisibility(true)
    this.furnitureDrag = null
    if (this.selectedFurniture && !home.furniture.some(item => item.id === this.selectedFurniture))
      this.selectedFurniture = null
    this.showFootprint()
    this.buildSurfaceOverlays(template)
    this.updateRoute()
    this.setPlacements(this.placements)
    if (templateChanged || (this.theme === 'christmas' && previous?.furniture !== home.furniture))
      this.rebuildDecor()
    if (templateChanged)
      this.reframe(true)
  }

  private buildFurniture(template: HomeTemplate, furniture: FurnitureSpec[], preserveDoors = false) {
    const prevDoorOpen = new Map<string, boolean>()
    if (preserveDoors) {
      for (const [doorId, door] of this.doors) {
        if (typeof door.getOpenFraction === 'function')
          prevDoorOpen.set(doorId, door.getOpenFraction() >= DOOR_OPEN_THRESHOLD)
      }
    }
    this.furnitureRoot.clear()
    this.furnitureKit.dispose()
    this.furnitureKit = new Kit()
    this.furnitureObjects.clear()
    this.doors.clear()
    this.duvets.clear()
    this.duvetTuckAmounts.clear()
    this.lamps = []
    this.ticks = []
    const ceiling = isPlan(template) ? PLAN3D.height : SCENE3D.height
    const kit = this.furnitureKit
    const contact = kit.track(new THREE.MeshBasicMaterial({
      map: fadeTexture(kit, 'rgba(47, 31, 37, 0.41)', 'rgba(47, 31, 37, 0)', true),
      transparent: true,
      depthWrite: false,
    }))
    const movable = new Set(furniture.filter(isMovableFurniture).map(item => item.id))
    for (const item of furniture) {
      const built = buildFurniture(this.furnitureKit, item, this.phaseTargets, ceiling, template.id === 'my-home')
      if (!item.y && !item.on && item.w && item.d && !['window', 'sliding-door', 'rug', 'shower'].includes(item.kind)) {
        const shade = new THREE.Mesh(kit.plane(item.w * 1.55 + 0.2, item.d * 1.55 + 0.2), contact)
        shade.name = 'ground-shadow'
        shade.position.y = 0.009
        shade.rotation.x = -Math.PI / 2
        shade.raycast = () => {}
        built.object.add(shade)
      }
      built.object.position.set(item.x, item.y ?? 0, item.z ?? 0)
      built.object.rotation.y = THREE.MathUtils.degToRad(item.rotation ?? 0)
      built.object.userData.roomId = item.roomId
      if (followsWall(item)) {
        built.object.userData.wallKey = isPlan(template)
          ? this.nearestPlanWall(item.x, item.z ?? 0)
          : apartmentWallKeys(template, item.roomId)?.back
      }
      // A lamp on a console picks the console.
      const owner = item.on ?? item.id
      if (movable.has(owner))
        built.object.userData.furnitureId = owner
      built.object.userData.flat = item.kind === 'rug'
      this.furnitureRoot.add(built.object)
      this.furnitureObjects.set(item.id, built.object)
      if (built.door) {
        built.object.userData.doorId = item.id
        const prevOpen = prevDoorOpen.get(item.id)
        if (prevOpen !== undefined && typeof built.door.getOpenFraction === 'function') {
          const curOpen = built.door.getOpenFraction() >= DOOR_OPEN_THRESHOLD
          if (curOpen !== prevOpen) {
            built.door.toggle()
            built.door.step(1, true)
          }
        }
        this.doors.set(item.id, built.door)
      }
      if (built.tuck) {
        const rawTuck = built.tuck
        this.duvets.set(item.id, (amount: number) => {
          this.duvetTuckAmounts.set(item.id, amount)
          rawTuck(amount)
        })
      }
      if (built.lamp) {
        if (template.id === 'my-home' && item.id === 'home-kitchen-cupboards') built.lamp.zone = 'kitchen'
        if (template.id === 'my-home' && item.id === 'home-dining-pendant') built.lamp.zone = 'lounge'
        this.lamps.push(built.lamp)
      }
      if (built.tick)
        this.ticks.push(built.tick)
    }
    const masterBedSpec = furniture.find(item => item.id === SMART_BED_SPEC.bedId)
    const nextBedFormKey = masterBedSpec ? `${template.id}:${masterBedSpec.form ?? 'default'}` : null
    const preserveFold = Boolean(this.quiltFolded && nextBedFormKey !== null && nextBedFormKey === this.masterBedFormKey)
    this.masterBedFormKey = nextBedFormKey
    this.setSmartBedFraction = undefined
    this.masterDuvetSim = undefined
    this.masterDuvetTuck = 0
    this.masterResidentOnBed = false
    this.masterResidentBody = null
    this.wasResidentOnMasterBed = false
    dressSet(this,template)
    const sim = this.masterDuvetSim as MasterDuvetSim | undefined
    if (sim) {
      if (preserveFold && sim.canFold)
        sim.setFoldTarget(1, true)
      const originalTuck = this.duvets.get(SMART_BED_SPEC.bedId)
      this.duvets.set(SMART_BED_SPEC.bedId, (amount: number) => {
        this.masterDuvetTuck = amount
        if (!sim.ownsMesh)
          originalTuck?.(amount)
      })
    }
    this.quiltFolded = Boolean(sim?.isFolded)
    this.lastDuvetSettledVersion = sim?.settledVersion ?? 0
    this.notifyQuiltState()
    this.applyThemeBedding()
    for (const tick of this.ticks)
      tick(0)
    this.applyLighting(this.current)
  }

  setWallVisibility(mode: WallMode, manual: WallVisibility) {
    this.wallMode = mode
    this.manualWalls = manual
    this.updateWallVisibility(true)
    this.invalidate()
  }

  private nearestPlanWall(x: number, z: number) {
    let nearest: string | undefined
    let distance = 0.25
    for (const [key, { panel }] of this.wallObjects) {
      const gap = panelDistance(panel, x, z)
      if (gap < distance) {
        nearest = key
        distance = gap
      }
    }
    return nearest
  }

  /** Cut the neighbouring rooms out of a close-up, including the foreground furniture. */
  private updateRoomClip() {
    for (const child of this.templateRoot.children) {
      if (child.userData.balconyRail)
        child.visible = !this.roomView || this.focusRoomId === 'home-balcony'
      if (child.userData.plinth || child.userData.planFloor)
        child.visible = !this.roomView || child.userData.roomId === this.focusRoomId
    }
    this.updateDecorVisibility()
    const template = this.template
    if (!template || !this.roomView) {
      this.renderer.clippingPlanes = []
      return
    }
    const { x0, x1, z0, z1 } = roomBounds(template, this.focusRoomId)
    const edge = PLAN3D.wall / 2 + 0.016
    this.renderer.clippingPlanes = [
      new THREE.Plane(new THREE.Vector3(1, 0, 0), edge - x0),
      new THREE.Plane(new THREE.Vector3(-1, 0, 0), x1 + edge),
      new THREE.Plane(new THREE.Vector3(0, 0, 1), edge - z0),
      new THREE.Plane(new THREE.Vector3(0, 0, -1), z1 + edge),
    ]
  }

  private visibleSurface(surface: HomeSurface) {
    return (!this.roomView || surface.roomId === this.focusRoomId)
      && (!this.template || surfaceIsVisible(this.template, surface, this.wallVisibility))
  }

  private updateWallSightlines() {
    this.wallCamera.x = Number.NaN
    const template = this.template
    if (!template || !this.wallObjects.size) {
      this.wallSightlines = []
      return
    }
    if (isPlan(template)) {
      const centres = template.rooms.filter(room => !this.roomView || room.id === this.focusRoomId).map(room => ({
        x: planX(room.x + room.width / 2, template.width),
        z: planZ(room.y + room.height / 2, template.height),
      }))
      for (const { panel } of this.wallObjects.values())
        panel.inside = insideSide(panel, centres)
    }
    this.wallSightlines = template.rooms
      .filter(room => this.overview || !this.focusRoomId || room.id === this.focusRoomId)
      .flatMap((room) => {
        const { x0, x1, z0, z1 } = roomBounds(template, room.id)
        const centre = { x: (x0 + x1) / 2, y: 0.95, z: (z0 + z1) / 2 }
        // A centre ray alone misses the near wall at steep viewing angles.
        if (isPlan(template)) {
          const outline = this.templateSpec?.plan?.outlines?.[room.id]
          const samples: Vec3[] = []
          const dx = Math.min(0.35, (x1 - x0) / 4)
          const dz = Math.min(0.35, (z1 - z0) / 4)
          for (const x of [x0 + dx, centre.x, x1 - dx]) {
            for (const z of [z0 + dz, centre.z, z1 - dz]) {
              if (!outline || pointInPolygon({ x: x / PLAN3D.scale + template.width / 2, y: z / PLAN3D.scale + template.height / 2 }, outline))
                samples.push({ x, y: 0.65, z })
            }
          }
          return samples.length ? samples : [centre]
        }
        // A narrow wet room can have a clear centre while its fixtures are
        // behind a divider. Keep the fittings at either end in view too.
        return room.tiled
          ? [centre, { x: x0 + 0.24, y: 0.80, z: 0.3 }, { x: x1 - 0.24, y: 0.8, z: 0.3 }]
          : [centre]
      })
  }

  private updateWallVisibility(force = false) {
    if (!this.home || !this.wallObjects.size)
      return false
    if (!force && this.wallCamera.equals(this.camera.position))
      return false
    this.wallCamera.copy(this.camera.position)
    const yaw = this.baseYaw + this.orbit.yaw
    const direction = { x: Math.sin(yaw), z: Math.cos(yaw) }
    const auto = this.wallMode === 'auto' || isPlan(this.home.template)
    let updated: Record<string, boolean | undefined> | undefined
    for (const [key, { panel }] of this.wallObjects) {
      const hidden = this.wallVisibility[key] === false
      // The bay recess is behind the south wall, not an obstruction.
      const bayFront = this.roomView && this.focusRoomId === 'home-bedroom-a'
        && key === this.furnitureObjects.get('photo-master-ac')?.userData.wallKey && direction.z < -.04
      const visible = this.insideMaster || bayFront ? true : auto
        ? !nearFacade(panel, direction, hidden) && !this.wallSightlines.some(target => wallBlocksView(panel, this.camera.position, target, hidden))
        : wallIsVisible(key, this.manualWalls)
      if (visible !== this.wallVisibility[key])
        (updated ??= { ...this.wallVisibility })[key] = visible
    }
    if (!updated && !force)
      return false
    if (updated) {
      for (const [id, key] of this.surfaceWalls)
        updated[`surface-${id}`] = updated[key]
      this.wallVisibility = updated
    }
    for (const [key, { object, panel }] of this.wallObjects) {
      const visible = wallIsVisible(key, this.wallVisibility)
      // Leave a low floor outline so adjoining rooms and door gaps stay legible.
      const sill = panel.tangent ? 0.16 : object.userData.partition ? 0.55 : 0
      const cut = !visible && auto && sill > 0
      object.visible = visible || cut
      object.scale.y = cut ? sill / panel.height : 1
      if (panel.tangent) {
        for (const child of object.children) {
          if (child.userData.lintel)
            child.visible = visible
        }
      }
    }
    for (const object of this.furnitureObjects.values()) {
      const key = object.userData.wallKey
      object.userData.setEyeView?.(this.insideMaster)
      object.visible = (!this.roomView || object.userData.roomId === this.focusRoomId)
        && (!key || wallIsVisible(key, this.wallVisibility))
        && (!object.userData.eyeOnly || this.insideMaster)
    }
    this.updateDecorVisibility()
    if (updated)
      this.options.onWallVisibilityChange?.(this.wallVisibility)
    return true
  }

  private wallGroup(key: string | undefined, panel: WallPanel) {
    const group = new THREE.Group()
    this.templateRoot.add(group)
    if (key)
      this.wallObjects.set(key, { object: group, panel })
    return group
  }

  /** Keep the low section visible. The upper wall and sliding door lift
   * away with the facade, exposing the fittings from the front. */
  private buildHallWall(facade: THREE.Group, x0: number, x1: number, door: { at: number, width: number, depth: number }, paint: THREE.Material, trim: THREE.Material) {
    const kit = this.templateKit
    const start = x0 + door.at / 100
    const end = start + door.width / 100
    const z = door.depth / 100
    const cut = 0.45
    const top = SCENE3D.height
    const oak = kit.material(PALETTE.wood)
    for (const [a, b] of [[x0, start], [end, x1]] as const) {
      this.templateRoot.add(
        kit.mesh(kit.roundedBox(b - a, cut, 0.12, 0.012), paint, (a + b) / 2, cut / 2, z),
        kit.mesh(kit.roundedBox(b - a, 0.035, 0.15, 0.01), trim, (a + b) / 2, cut, z),
      )
      facade.add(kit.mesh(kit.roundedBox(b - a, top - cut, 0.12, 0.012), paint, (a + b) / 2, (cut + top) / 2, z))
    }
    for (const jamb of [start, end]) {
      this.templateRoot.add(kit.mesh(kit.roundedBox(0.04, cut + 0.03, 0.16, 0.008), oak, jamb, cut / 2, z))
      facade.add(kit.mesh(kit.roundedBox(0.04, 2.12 - cut, 0.16, 0.008), oak, jamb, (2.12 + cut) / 2, z))
    }
    this.templateRoot.add(kit.mesh(kit.roundedBox(end - start, 0.014, 0.14, 0.005), oak, (start + end) / 2, 0.007, z))
    facade.add(
      kit.mesh(kit.roundedBox(end - start, top - 2.12, 0.12, 0.012), paint, (start + end) / 2, (top + 2.12) / 2, z),
      kit.mesh(kit.roundedBox(end - start + 0.06, 2.1, 0.045, 0.01), kit.material(PALETTE.woodLight), (start + end) / 2, 1.06, z - 0.11),
      kit.mesh(kit.roundedBox(0.025, 0.26, 0.025, 0.01), kit.material(PALETTE.ink), start + 0.065, 1, z - 0.14),
    )
  }

  private buildShell(template: HomeTemplate) {
    const kit = this.templateKit
    const accents = getScene3DTemplate(template.id).rooms
    const { depth, height, outerWallInset } = SCENE3D
    const left = worldX(outerWallInset, template.width)
    const right = worldX(template.width - outerWallInset, template.width)
    const wall = 0.16
    const trim = kit.material(PALETTE.trim, { roughness: 0.6 })
    const accentColor = { warm: PALETTE.wallWarm, sky: PALETTE.wallSky, clay: PALETTE.wallClay }

    // A rounded plinth so the home reads as a model on the table.
    const plinthWidth = right - left + wall * 2 + 0.5
    this.templateRoot.add(kit.mesh(kit.roundedBox(plinthWidth, 0.34, depth + 0.7, 0.14), kit.material(PALETTE.plinth, { roughness: 0.7 }), 0, -0.33, depth / 2 - 0.05))
    this.templateRoot.add(kit.mesh(kit.roundedBox(plinthWidth + 0.04, 0.05, depth + 0.74, 0.025), kit.material(PALETTE.plinthEdge, { roughness: 0.7 }), 0, -0.48, depth / 2 - 0.05, false))
    const shadow = new THREE.Mesh(kit.plane(plinthWidth + 3, depth + 3.4), kit.track(new THREE.MeshBasicMaterial({
      map: fadeTexture(kit, 'rgba(30, 50, 80, 0.32)', 'rgba(30, 50, 80, 0)', true),
      transparent: true,
      depthWrite: false,
    })))
    shadow.rotation.x = -Math.PI / 2
    shadow.position.set(0.3, -0.52, depth / 2 + 0.2)
    this.templateRoot.add(shadow)

    const floorTexture = plankTexture(kit)
    floorTexture.repeat.set((right - left) / 1.6, 1)
    const floor = kit.mesh(kit.custom(`floor:${right - left}`, () => new THREE.BoxGeometry(right - left, 0.16, depth)), kit.material('#ffffff', { roughness: 0.78, map: floorTexture }), (left + right) / 2, -0.08, depth / 2)
    floor.castShadow = false
    this.templateRoot.add(floor)

    template.rooms.forEach((room, index) => {
      const x0 = Math.max(left, worldX(room.x, template.width))
      const x1 = Math.min(right, worldX(room.x + room.width, template.width))
      const width = x1 - x0
      const color = accentColor[accents[room.id] ?? 'warm']
      const keys = apartmentWallKeys(template, room.id)
      const backGroup = this.wallGroup(keys?.back, { axis: 'z', inside: 1, position: 0, start: x0, end: x1, height })
      const roomDepth = roomBounds(template, room.id).z1
      if (room.tiled) {
        const tile = tileTexture(kit, TILE_COLORS[accents[room.id] ?? 'warm'])
        tile.repeat.set(width / 1.2, roomDepth / 1.2)
        const surface = kit.mesh(kit.plane(width, roomDepth), kit.material('#ffffff', { map: tile, roughness: 0.48 }), (x0 + x1) / 2, 0.003, roomDepth / 2, false)
        surface.rotation.x = -Math.PI / 2
        surface.userData.roomId = room.id
        this.templateRoot.add(surface)
      }
      const panel = kit.custom(`wall:${width}`, () => new THREE.BoxGeometry(width, height, wall))
      const paint = kit.material(color, { roughness: 0.92 })
      const back = kit.mesh(panel, paint, (x0 + x1) / 2, height / 2, -wall / 2)
      if (room.hallDoor && room.tiled) {
        const tile = tileTexture(kit, ['#cde5e7', '#e8f0ef'])
        tile.repeat.set(width / 0.72, height / 1.06)
        back.material = kit.material('#ffffff', { map: tile, roughness: 0.4 })
        const lamp = kit.material('#fff6db', { emissive: '#ffebba', emissiveIntensity: 1.6 })
        backGroup.add(kit.mesh(kit.roundedBox(0.64, 0.055, 0.12, 0.025), lamp, x0 + 0.55, 2.07, 0.06, false))
      }
      back.castShadow = false
      back.userData.roomId = room.id
      backGroup.add(back)
      const capLeft = index === 0 ? x0 - 0.01 : x0
      const capRight = index === template.rooms.length - 1 ? x1 + 0.01 : x1
      const capWidth = capRight - capLeft
      const capCenterX = (capLeft + capRight) / 2
      backGroup.add(kit.mesh(kit.roundedBox(width, 0.1, 0.03, 0.012), trim, (x0 + x1) / 2, 0.05, 0.015, false))
      backGroup.add(kit.mesh(kit.roundedBox(capWidth, 0.06, wall + 0.04, 0.02), trim, capCenterX, height + 0.03, -wall / 2, false))
      if (keys) {
        const frontGroup = this.wallGroup(keys.front, { axis: 'z', inside: -1, position: depth, start: x0, end: x1, height })
        if (room.hallDoor)
          this.buildHallWall(frontGroup, x0, x1, room.hallDoor, paint, trim)
        const z = depth + wall / 2
        if (room.id === 'living-room') {
          // The entry opens into the dining end of the living room.
          const doorX = worldX(147, template.width)
          const a = doorX - 0.47
          const b = doorX + 0.47
          for (const [start, end] of [[x0, a], [b, x1]] as const)
            frontGroup.add(kit.mesh(kit.roundedBox(end - start, height, wall, 0.008), paint, (start + end) / 2, height / 2, z))
          frontGroup.add(
            kit.mesh(kit.roundedBox(b - a, height - 2.16, wall, 0.008), paint, doorX, (height + 2.16) / 2, z),
            kit.mesh(kit.roundedBox(0.92, 2.14, 0.09, 0.012), kit.material(PALETTE.wood), doorX, 1.07, z),
            kit.mesh(kit.roundedBox(0.16, 0.035, 0.16, 0.01), kit.material(PALETTE.ink), doorX + 0.31, 1.06, z),
          )
        }
        else {
          frontGroup.add(kit.mesh(panel, paint, (x0 + x1) / 2, height / 2, z))
        }
        frontGroup.add(kit.mesh(kit.roundedBox(capWidth, 0.06, wall + 0.04, 0.02), trim, capCenterX, height + 0.03, z, false))
      }
      if (index > 0) {
        const length = Math.min(roomDepth, roomBounds(template, template.rooms[index - 1]!.id).z1)
        const partition = this.wallGroup(keys?.left, { axis: 'x', position: x0, start: 0, end: length, height })
        const dividerHeight = height + 0.001
        const dividerLength = Math.max(0.01, length - 0.004)
        const divider = kit.mesh(kit.custom(`divider:${dividerLength.toFixed(4)}`, () => new THREE.BoxGeometry(0.118, dividerHeight, dividerLength)), kit.material(PALETTE.wallWarm, { roughness: 0.92 }), x0, 0.001 + dividerHeight / 2, length / 2)
        partition.userData.partition = true
        divider.castShadow = false
        partition.add(divider, kit.mesh(kit.roundedBox(0.156, 0.056, length + 0.016, 0.02), trim, x0, height + 0.03, length / 2, false))
      }
    })
    const leftKey = apartmentWallKeys(template, template.rooms[0]?.id ?? null)?.left
    const rightKey = apartmentWallKeys(template, template.rooms.at(-1)?.id ?? null)?.right
    for (const [edge, offset, key] of [[left, -wall / 2, leftKey], [right, wall / 2, rightKey]] as const) {
      const x = edge + offset
      const group = this.wallGroup(key, { axis: 'x', inside: edge === left ? 1 : -1, position: edge, start: 0, end: depth, height })
      const sideHeight = height + 0.001
      const sideLength = depth + wall - 0.004
      const side = kit.mesh(kit.custom(`side:${sideLength.toFixed(4)}`, () => new THREE.BoxGeometry(wall - 0.002, sideHeight, sideLength)), kit.material(PALETTE.wallWarm, { roughness: 0.92 }), x, 0.001 + sideHeight / 2, depth / 2 - wall / 2)
      group.add(side, kit.mesh(kit.roundedBox(wall + 0.036, 0.056, depth + wall + 0.016, 0.02), trim, x, height + 0.03, depth / 2 - wall / 2, false))
    }
  }

  /**
   * Build a floor plan template: a plinth, each room's floor in its true
   * place, and the walls the plan draws, cut away where they would hide a
   * room from the camera.
   */
  private buildPlanShell(template: HomeTemplate, plan: PlanShell) {
    const kit = this.templateKit
    const accents = getScene3DTemplate(template.id).rooms
    const width = template.width * PLAN3D.scale
    const depth = template.height * PLAN3D.scale
    const toWorld = (point: HomePoint) => new THREE.Vector2(planX(point.x, template.width), planZ(point.y, template.height))

    const plinthWidth = width + 0.6
    const plinthDepth = depth + 0.6
    const base = new THREE.Group()
    base.userData.plinth = true
    this.templateRoot.add(base)
    base.add(kit.mesh(kit.roundedBox(plinthWidth, 0.34, plinthDepth, 0.14), kit.material(PALETTE.plinth, { roughness: 0.7 }), 0, -0.33, 0))
    base.add(kit.mesh(kit.roundedBox(plinthWidth + 0.04, 0.05, plinthDepth + 0.04, 0.025), kit.material(PALETTE.plinthEdge, { roughness: 0.7 }), 0, -0.48, 0, false))
    const shadow = new THREE.Mesh(kit.plane(plinthWidth + 3, plinthDepth + 3), kit.track(new THREE.MeshBasicMaterial({
      map: fadeTexture(kit, 'rgba(30, 50, 80, 0.32)', 'rgba(30, 50, 80, 0)', true),
      transparent: true,
      depthWrite: false,
    })))
    shadow.rotation.x = -Math.PI / 2
    shadow.position.set(0.3, -0.52, 0.3)
    base.add(shadow)

    // Floors: planks, or tiles in the wet rooms. Texture coordinates are in metres.
    const planks = plankTexture(kit)
    planks.repeat.set(1 / 1.6, 1 / 4.4)
    const plankMaterial = kit.material('#ffffff', { roughness: 0.78, map: planks })
    const tileMaterials = new Map<string, THREE.Material>()
    const tileMaterial = (accent: keyof typeof TILE_COLORS) => {
      let material = tileMaterials.get(accent)
      if (!material) {
        const texture = tileTexture(kit, TILE_COLORS[accent])
        texture.repeat.set(1 / 1.2, 1 / 1.2)
        material = kit.material('#ffffff', { roughness: 0.5, map: texture })
        tileMaterials.set(accent, material)
      }
      return material
    }
    const addFloor = (key: string, outline: HomePoint[], material: THREE.Material, roomId?: string) => {
      const geometry = kit.custom(`plan-floor:${key}`, () => {
        const shape = new THREE.Shape(outline.map(toWorld))
        const extruded = new THREE.ExtrudeGeometry(shape, { depth: 0.16, bevelEnabled: false })
        extruded.rotateX(Math.PI / 2)
        return extruded
      })
      const floor = kit.mesh(geometry, material)
      floor.castShadow = false
      floor.userData.planFloor = true
      if (roomId)
        floor.userData.roomId = roomId
      this.templateRoot.add(floor)
    }
    for (const room of template.rooms) {
      const outline = plan.outlines?.[room.id] ?? [
        { x: room.x, y: room.y },
        { x: room.x + room.width, y: room.y },
        { x: room.x + room.width, y: room.y + room.height },
        { x: room.x, y: room.y + room.height },
      ]
      const material = plan.tiled?.includes(room.id) ? tileMaterial(accents[room.id] ?? 'warm') : plankMaterial
      addFloor(room.id, outline, material, room.id)
    }

    plan.walls.forEach((wall, wallIndex) => this.buildPlanWall(wall, toWorld, { wallIndex, allWalls: plan.walls }))
    for (const surface of template.surfaces) {
      if (surface.kind !== 'wall' || !surface.run)
        continue
      const middle = toWorld(surface.run[0]).lerp(toWorld(surface.run[1]), 0.5)
      const key = this.nearestPlanWall(middle.x, middle.y)
      if (key)
        this.surfaceWalls.set(surface.id, key)
    }
  }

  private buildPlanWall(
    wall: PlanWall,
    toWorld: (point: HomePoint) => THREE.Vector2,
    context?: { wallIndex: number, allWalls: readonly PlanWall[] },
  ) {
    const kit = this.templateKit
    const kind = wall.height ?? 'full'
    const thickness: number = PLAN3D.wall
    // A cut facade becomes the far wall after a half-turn. Keep its full geometry.
    const height = PLAN3D.height
    const paint = kit.material(PALETTE.wallWarm, { roughness: 0.92 })
    // Cut walls show their section, like a drawing.
    const cap = kind === 'cut' ? kit.material(PALETTE.plinthEdge, { roughness: 0.7 }) : kit.material(PALETTE.trim, { roughness: 0.6 })
    const glass = kit.material('#cfe6f7', { roughness: 0.1, transparent: true, opacity: 0.32 })
    const railTop = kit.material(PALETTE.trim, { roughness: 0.6 })
    for (const segment of planWallPieces(wall, toWorld, thickness, height, 2.1, context)) {
      const start = new THREE.Vector2(segment.start.x, segment.start.y)
      const end = new THREE.Vector2(segment.end.x, segment.end.y)
      const group = kind === 'rail'
        ? this.templateRoot
        : this.wallGroup(`plan-${this.wallObjects.size}`, planPanel(start, end, height))
      for (const spec of segment.pieces) {
        const material = spec.kind === 'cap' || spec.kind === 'rail-base'
          ? cap
          : spec.kind === 'rail-glass'
            ? glass
            : spec.kind === 'rail-top'
              ? railTop
              : paint
        const along = (spec.from + spec.to) / 2
        const mesh = kit.mesh(kit.custom(`plan-wall:${(spec.to - spec.from).toFixed(3)}:${(spec.y1 - spec.y0).toFixed(3)}:${spec.depth.toFixed(4)}`, () => new THREE.BoxGeometry(spec.to - spec.from, spec.y1 - spec.y0, spec.depth)), material)
        mesh.position.set(segment.start.x + Math.cos(segment.angle) * along, (spec.y0 + spec.y1) / 2, segment.start.y + Math.sin(segment.angle) * along)
        mesh.rotation.y = -segment.angle
        if (kind === 'rail' && this.template?.id === 'my-home')
          mesh.userData.balconyRail = true
        if (spec.kind === 'lintel')
          mesh.userData.lintel = true
        else if (spec.kind === 'body')
          mesh.castShadow = kind === 'full'
        else if (spec.kind === 'cap' || spec.kind === 'rail-glass')
          mesh.castShadow = false
        group.add(mesh)
      }
    }
  }

  // Devices ------------------------------------------------------------------

  private entry(kind: DeviceKind) {
    let entry = this.devices.get(kind)
    if (!entry) {
      const model = buildDevice(this.deviceKit, kind)
      model.setVideoTexture?.(this.televisionTexture)
      const holder = new THREE.Group()
      holder.userData.deviceId = kind
      // Hidden until a placement puts it in a room.
      holder.visible = false
      holder.add(model.object)
      this.deviceRoot.add(holder)
      entry = { model, holder, scale: 1, lift: 0, heading: 0 }
      this.devices.set(kind, entry)
    }
    return entry
  }

  /** Move devices to their placements. */
  setPlacements(placements: DevicePlacement[]) {
    this.placements = placements
    if (!this.template)
      return
    this.layoutDevices()
    this.syncRobotToRoute(0, false)
    partitionLights(THREE, this.deviceRoot, this.template.id === 'my-home')
    this.updateRoute()
    this.walkSpace = null
    if (this.walkActive && this.walkPosture === 'stand' && this.home) {
      const space = this.ensureWalkSpace()
      if (space) {
        this.syncDynamicColliders(space)
        const snapped = recoverValidPosition(space, this.walkPos.x, this.walkPos.z, this.walkY, this.walkGrounded)
        if (snapped) {
          this.walkPos = snapped
        }
        else if (this.walkY > 0.02) {
          const floorSnapped = recoverValidPosition(space, this.walkPos.x, this.walkPos.z, 0, true)
          if (floorSnapped) {
            this.walkPos = floorSnapped
            this.walkY = 0
            this.walkVy = 0
            this.walkGrounded = true
          }
        }
      }
    }
    this.invalidate()
  }

  setTelevisionVideo(video: HTMLVideoElement | null) {
    const previous = this.televisionTexture?.image as HTMLVideoElement | undefined
    if (this.televisionFrame !== undefined)
      previous?.cancelVideoFrameCallback(this.televisionFrame)
    this.televisionFrame = undefined
    this.televisionTexture?.dispose()
    const texture = video ? new THREE.VideoTexture(video) : null
    if (texture) {
      texture.colorSpace = THREE.SRGBColorSpace
      texture.needsUpdate = true
    }
    this.televisionTexture = texture
    this.devices.get('television')?.model.setVideoTexture?.(texture)
    if (video?.requestVideoFrameCallback) {
      const renderFrame = () => {
        this.invalidate()
        this.televisionFrame = video.requestVideoFrameCallback(renderFrame)
      }
      this.televisionFrame = video.requestVideoFrameCallback(renderFrame)
    }
    this.invalidate()
  }

  private layoutDevices() {
    const template = this.template
    if (!template)
      return
    const tabletops = this.tabletops
    const drag = this.drag
    const carried = this.carriedTabletop()
    const placed = new Set<DeviceKind>()
    const put = (kind: DeviceKind, position: Vec3, surfaceKind: HomeSurfaceKind, normal: Vec3, rotation: number) => {
      const entry = this.entry(kind)
      entry.model.setDeskLamp?.(template.id === 'my-home')
      placed.add(kind)
      entry.holder.visible = true
      entry.holder.position.set(position.x, position.y, position.z)
      // Wall devices face out of their wall; the rest turn with the placement.
      const heading = surfaceKind === 'wall' ? Math.atan2(normal.x, normal.z) : -THREE.MathUtils.degToRad(rotation)
      entry.heading = heading
      entry.holder.rotation.y = heading
      entry.holder.userData.base = position
    }
    for (const placement of this.placements) {
      if (placement.deviceId === drag?.deviceId && (drag.placement || drag.position))
        continue
      const surface = template.surfaces.find(item => item.id === placement.surfaceId)
      if (!placedDeviceIsVisible(surface, this.roomView ? this.focusRoomId : null))
        continue
      const projected = projectPlacement(template, placement, tabletops)
      if (!projected)
        continue
      // A device on a tabletop rides along with the piece being dragged.
      if (carried && placement.surfaceId === carried.surfaceId) {
        const at = carryPoint(projected.position, carried.from, carried.to)
        projected.position = { ...projected.position, x: at.x, z: at.z }
      }
      const cart = this.furnitureObjects.get('home-tv-cart')
      if (cart && placement.deviceId === 'television' && placement.surfaceId === 'home-bedroom-a-wall') {
        const heading = cart.rotation.y
        const normal = { x:Math.sin(heading), y:0, z:Math.cos(heading) }
        put('television', {x:cart.position.x+normal.x*.028, y:1.18, z:cart.position.z+normal.z*.028}, 'wall', normal, 0)
        continue
      }
      put(placement.deviceId, projected.position, projected.surfaceKind, projected.normal, placement.rotation)
    }
    this.marker.visible = false
    if (drag) {
      const rotation = this.placements.find(item => item.deviceId === drag.deviceId)?.rotation ?? 0
      const projected = drag.placement && projectPlacement(template, drag.placement, tabletops)
      const position = projected?.position ?? (drag.position && this.clampToDiorama(drag.position))
      const surfaceKind = projected?.surfaceKind ?? drag.surfaceKind
      const normal = projected?.normal ?? drag.normal
      if (position && surfaceKind && normal) {
        put(drag.deviceId, position, surfaceKind, normal, rotation)
        this.showMarker(position, surfaceKind, normal, Boolean(projected))
      }
    }
    for (const [kind, entry] of this.devices) {
      if (!placed.has(kind))
        entry.holder.visible = false
    }
  }

  private clampToDiorama(position: Vec3): Vec3 {
    const template = this.template
    if (!template)
      return position
    const bounds = roomBounds(template, null)
    return {
      x: THREE.MathUtils.clamp(position.x, bounds.x0, bounds.x1),
      y: THREE.MathUtils.clamp(position.y, 0, isPlan(template) ? PLAN3D.height : SCENE3D.height),
      z: THREE.MathUtils.clamp(position.z, bounds.z0, bounds.z1),
    }
  }

  // Placement ----------------------------------------------------------------

  private buildSurfaceOverlays(template: HomeTemplate) {
    for (const overlay of this.surfaceOverlays)
      this.editRoot.remove(overlay.object)
    // Tabletops move with their furniture, so overlays are rebuilt rather than cached.
    this.overlayKit.dispose()
    this.overlayKit = new Kit()
    const tabletops = this.tabletops
    const kit = this.overlayKit
    this.surfaceOverlays = template.surfaces.map((surface) => {
      // Lift each overlay just clear of what it lies on: wall, rug or tabletop.
      const { normal } = surfaceFrame(template, surface, tabletops[surface.id])
      const lift = surface.kind === 'wall' ? 0.014 - SCENE3D.wallOffset : surface.kind === 'floor' ? 0.032 : 0.008
      const corners = surfaceCorners(template, surface, tabletops[surface.id])
        .map(corner => new THREE.Vector3(corner.x + normal.x * lift, corner.y + normal.y * lift, corner.z + normal.z * lift))
      const [a, b, c, d] = corners as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3]
      // A solid border band reads better than a 1 px WebGL line at any size.
      const at = (u: number, v: number) => a.clone().lerp(b, u).lerp(d.clone().lerp(c, u), v)
      const iu = 0.05 / a.distanceTo(b)
      const iv = 0.05 / a.distanceTo(d)
      const inner = [at(iu, iv), at(1 - iu, iv), at(1 - iu, 1 - iv), at(iu, 1 - iv)]
      const band = corners.flatMap((corner, index) => {
        const next = (index + 1) % 4
        return [corner, corners[next]!, inner[next]!, corner, inner[next]!, inner[index]!]
      })
      const material = (opacity: number) => kit.track(new THREE.MeshBasicMaterial({ color: EDIT_COLORS.surface, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide }))
      const fill = material(0.1)
      const edge = material(0.5)
      const area = new THREE.Mesh(kit.custom(`surface:${surface.id}`, () => new THREE.BufferGeometry().setFromPoints([0, 1, 2, 0, 2, 3].map(index => inner[index]!))), fill)
      const outline = new THREE.Mesh(kit.custom(`surface-edge:${surface.id}`, () => new THREE.BufferGeometry().setFromPoints(band)), edge)
      const object = new THREE.Group()
      object.add(area, outline)
      object.renderOrder = 2
      this.editRoot.add(object)
      return { surface, object, fill, edge }
    })
    this.styleSurfaceOverlays(0)
  }

  /** Light the surfaces the selected (or dragged) device can go on. */
  private styleSurfaceOverlays(time: number) {
    const focus = this.drag?.deviceId ?? this.selected
    const pulse = focus && !this.options.reducedMotion ? (Math.sin(time * 3.6) + 1) / 2 : 0
    for (const overlay of this.surfaceOverlays) {
      overlay.object.visible = (!focus || overlay.surface.accepts.includes(focus))
        && this.visibleSurface(overlay.surface)
      overlay.fill.opacity = focus ? 0.16 + pulse * 0.14 : 0.1
      overlay.edge.opacity = focus ? 0.9 : 0.5
    }
  }

  private showMarker(position: Vec3, surfaceKind: HomeSurfaceKind, normal: Vec3, valid: boolean) {
    const wall = surfaceKind === 'wall'
    // Just clear of the wall face, or of the floor or tabletop.
    const lift = wall ? 0.02 - SCENE3D.wallOffset : 0.036
    this.marker.visible = true
    this.marker.position.set(position.x + normal.x * lift, position.y + normal.y * lift, position.z + normal.z * lift)
    if (wall)
      this.marker.rotation.set(0, Math.atan2(normal.x, normal.z), 0)
    else
      this.marker.rotation.set(-Math.PI / 2, 0, 0)
    for (const material of this.markerMaterials)
      material.color.set(valid ? EDIT_COLORS.surface : EDIT_COLORS.invalid)
  }

  /** Show where devices can go, for editing the layout. */
  setEditing(editing: boolean) {
    if (editing === this.editing)
      return
    this.editing = editing
    this.editRoot.visible = editing
    if (editing) {
      this.walkInput = { x: 0, y: 0, sprint: false }
      this.walkPath = []
      this.walkSpeed = 0
      this.walkBlend = 0
      this.walkMarker.visible = false
      this.resetWalkExtras()
    }
    else {
      this.endDrag()
      this.endFurnitureDrag()
    }
    this.styleSurfaceOverlays(performance.now() / 1000)
    this.invalidate()
  }

  private rayAt(x: number, y: number): Ray3 {
    this.camera.updateMatrixWorld()
    this.raycaster.setFromCamera(new THREE.Vector2(x / this.width * 2 - 1, -(y / this.height) * 2 + 1), this.camera)
    const { origin, direction } = this.raycaster.ray
    return { origin: { x: origin.x, y: origin.y, z: origin.z }, direction: { x: direction.x, y: direction.y, z: direction.z } }
  }

  /**
   * The surface point under a point of the canvas, on a surface that accepts
   * the device. Feed it to the placement rules to place the device there.
   *
   * @param deviceId - Device being placed
   * @param x - Canvas x in CSS pixels
   * @param y - Canvas y in CSS pixels
   * @returns The surface and the point on its sheet, or null when no surface is under the pointer
   */
  surfacePointAt(deviceId: DeviceKind, x: number, y: number): SurfaceTarget | null {
    const template = this.template
    if (!template)
      return null
    const hit = findSurfaceAlongRay(template, deviceId, this.rayAt(x, y), this.tabletops, surface => this.visibleSurface(surface))
    return hit && { surfaceId: hit.surface.id, point: hit.point }
  }

  /**
   * Preview a device dragged to a point of the canvas: it moves to where a
   * drop would put it, or follows the pointer with a warning marker when the
   * spot is not allowed.
   *
   * @param deviceId - Device being dragged
   * @param x - Canvas x in CSS pixels
   * @param y - Canvas y in CSS pixels
   * @returns The surface point and whether a drop there would place the device
   */
  dragDevice(deviceId: DeviceKind, x: number, y: number): { target: SurfaceTarget | null, valid: boolean } {
    const template = this.template
    if (!template)
      return { target: null, valid: false }
    const tabletops = this.tabletops
    const hit = findSurfaceAlongRay(template, deviceId, this.rayAt(x, y), tabletops, surface => this.visibleSurface(surface))
    const rotation = this.placements.find(item => item.deviceId === deviceId)?.rotation ?? 0
    const placement = hit ? createPlacementAtPoint(template, deviceId, hit.point, this.placements, rotation, hit.surface.id) : null
    this.drag = {
      deviceId,
      point: hit?.point ?? null,
      placement,
      position: hit?.position ?? null,
      surfaceKind: hit?.surface.kind ?? null,
      normal: hit ? surfaceFrame(template, hit.surface, tabletops[hit.surface.id]).normal : null,
    }
    this.layoutDevices()
    this.styleSurfaceOverlays(performance.now() / 1000)
    this.invalidate()
    return { target: hit && { surfaceId: hit.surface.id, point: hit.point }, valid: Boolean(placement) }
  }

  /** End a drag preview and put the device back on its placement. */
  endDrag() {
    if (!this.drag)
      return
    this.drag = null
    this.layoutDevices()
    this.styleSurfaceOverlays(performance.now() / 1000)
    this.invalidate()
  }

  // Furniture -----------------------------------------------------------------

  /** The tabletop of the piece being dragged, and how the piece moves. */
  private carriedTabletop() {
    const drag = this.furnitureDrag
    const spec = drag?.pose && this.home?.furniture.find(item => item.id === drag.id)
    if (!drag?.pose || !spec)
      return null
    const surfaceId = spec.tabletop ?? `${spec.id}-top`
    return { surfaceId, from: poseOf(spec), to: drag.pose }
  }

  /** Outline the selected or dragged piece's footprint on the floor. */
  private showFootprint() {
    const drag = this.furnitureDrag
    const id = drag?.id ?? this.selectedFurniture
    const spec = id ? this.home?.furniture.find(item => item.id === id) : undefined
    const bounds = spec && furnitureFootprint(spec, drag?.pose ?? poseOf(spec))
    for (const child of this.footprint.children)
      (child as THREE.Mesh).geometry.dispose()
    this.footprint.clear()
    this.footprint.visible = Boolean(bounds)
    if (!bounds)
      return
    const y = 0.04
    const corner = (x: number, z: number) => new THREE.Vector3(x, y, z)
    const outer = [corner(bounds.x0, bounds.z0), corner(bounds.x1, bounds.z0), corner(bounds.x1, bounds.z1), corner(bounds.x0, bounds.z1)]
    const band = Math.min(0.05, (bounds.x1 - bounds.x0) / 4, (bounds.z1 - bounds.z0) / 4)
    const inner = [corner(bounds.x0 + band, bounds.z0 + band), corner(bounds.x1 - band, bounds.z0 + band), corner(bounds.x1 - band, bounds.z1 - band), corner(bounds.x0 + band, bounds.z1 - band)]
    const edge = outer.flatMap((point, index) => {
      const next = (index + 1) % 4
      return [point, outer[next]!, inner[next]!, point, inner[next]!, inner[index]!]
    })
    const fill = new THREE.Mesh(new THREE.BufferGeometry().setFromPoints([0, 1, 2, 0, 2, 3].map(index => inner[index]!)), this.footprintMaterials[0])
    const outline = new THREE.Mesh(new THREE.BufferGeometry().setFromPoints(edge), this.footprintMaterials[1])
    fill.renderOrder = 9
    outline.renderOrder = 9
    this.footprint.add(fill, outline)
    for (const material of this.footprintMaterials)
      material.color.set(drag?.problem ? EDIT_COLORS.invalid : EDIT_COLORS.surface)
  }

  /** Outline a piece of furniture as selected, or none. */
  setFurnitureSelection(id: string | null) {
    if (id === this.selectedFurniture)
      return
    this.selectedFurniture = id
    this.showFootprint()
    this.invalidate()
  }

  /** Set the pieces of a drag at a pose, or back where they stand. */
  private poseFurniture(id: string, pose: FurniturePose | null) {
    const home = this.home
    if (!home)
      return
    const pieces = pose ? piecesMovedTo(home, id, pose) : home.furniture.filter(item => item.id === id || item.on === id)
    for (const piece of pieces) {
      const object = this.furnitureObjects.get(piece.id)
      object?.position.set(piece.x, piece.y ?? 0, piece.z ?? 0)
      object?.rotation.set(0, THREE.MathUtils.degToRad(piece.rotation ?? 0), 0)
    }
  }

  /**
   * Preview a piece of furniture dragged to a point of the canvas. It slides
   * over the floor of its room on the furniture grid; its footprint turns red
   * where it cannot stand.
   *
   * @param id - Piece being dragged
   * @param x - Canvas x in CSS pixels
   * @param y - Canvas y in CSS pixels
   * @returns Where a drop would put it and why it cannot go there, if it cannot
   */
  dragFurniture(id: string, x: number, y: number): { pose: FurniturePose | null, problem: FurnitureProblem | null } {
    const home = this.home
    const spec = home?.furniture.find(item => item.id === id)
    if (!home || !spec)
      return { pose: null, problem: 'fixed' }
    const template = home.template
    const floor = template.surfaces.find(surface => surface.kind === 'floor' && surface.roomId === spec.roomId)
      ?? template.surfaces.find(surface => surface.kind === 'floor')
    const hit = floor && intersectSurfacePlane(template, floor, this.rayAt(x, y))
    if (!hit)
      return { pose: this.furnitureDrag?.pose ?? null, problem: this.furnitureDrag?.problem ?? 'outside' }
    if (this.furnitureDrag?.id !== id)
      this.furnitureDrag = { id, grab: { x: spec.x - hit.position.x, z: (spec.z ?? 0) - hit.position.z }, pose: null, problem: null }
    const drag = this.furnitureDrag
    const pose = { x: snapFurniture(hit.position.x + drag.grab.x), z: snapFurniture(hit.position.z + drag.grab.z), rotation: poseOf(spec).rotation }
    drag.pose = pose
    drag.problem = furnitureProblem(home, this.placements, spec, pose)
    this.poseFurniture(id, pose)
    this.showFootprint()
    this.layoutDevices()
    this.invalidate()
    return { pose, problem: drag.problem }
  }

  /** End a furniture drag and put the piece back where it stands. */
  endFurnitureDrag() {
    const drag = this.furnitureDrag
    if (!drag)
      return
    this.furnitureDrag = null
    this.poseFurniture(drag.id, null)
    this.showFootprint()
    this.layoutDevices()
    this.syncRobotToRoute(0, false)
    this.invalidate()
  }

  /** Show each device's state. */
  wakeResident() {
    this.lightOff = false
  }

  private resetOrdinaryDuvets() {
    let changed = false
    for (const [id, tuck] of this.duvets) {
      if (id === SMART_BED_SPEC.bedId && this.masterDuvetSim?.ownsMesh)
        continue
      if ((this.duvetTuckAmounts.get(id) ?? 0) > 1e-4) {
        tuck(0)
        changed = true
      }
    }
    if (changed)
      this.walkSpace = null
  }

  private baseColliderKey(): string {
    const states: string[] = [
      `office:${this.officeDoorsOpen ? 1 : 0}`,
    ]
    const ordinaryIds = [...this.duvetTuckAmounts.keys()]
      .filter(id => !(id === SMART_BED_SPEC.bedId && this.masterDuvetSim?.ownsMesh))
      .sort()
    for (const id of ordinaryIds) {
      const amount = this.duvetTuckAmounts.get(id) ?? 0
      states.push(`tuck:${id}:${amount > 0.05 ? 1 : 0}`)
    }
    for (const [id, door] of this.doors) {
      const open = (door.getOpenFraction?.() ?? 0) >= DOOR_OPEN_THRESHOLD
      states.push(`${id}:${open ? 1 : 0}`)
    }
    return states.join('|')
  }

  private bedColliderKey(): string {
    return `bed:${Math.round(this.smartBedFraction * 20)}|quilt:${this.quiltFolded ? 1 : 0}|fp:${Math.round((this.masterDuvetSim?.foldProgress ?? 0) * 10)}|duvet:${this.masterDuvetSim?.settledVersion ?? 0}`
  }

  private syncDynamicColliders(space: WalkSpace) {
    const robot = this.devices.get('robot-vacuum')
    const robotCollider = this.robot.cleaning
      ? buildRobotDynamicCollider(
          robot?.holder.position.x ?? 0,
          robot?.holder.position.z ?? 0,
          Boolean(robot?.holder.visible),
        )
      : null
    space.dynamicColliders = robotCollider ? [robotCollider] : []
  }

  private reconcileResidentSupport(space: WalkSpace) {
    if (!this.walkActive || this.walkPosture !== 'stand' || !this.walkGrounded || !this.home)
      return
    const validateR = RESIDENT_RADIUS - 0.004
    if (isWalkable(space, this.walkPos.x, this.walkPos.z, validateR, this.walkY, true, true))
      return
    const liftedY = findSupportHeight(space, this.walkPos.x, this.walkPos.z, this.walkY, 0.6)
    if (liftedY > this.walkY + 0.005 && isWalkable(space, this.walkPos.x, this.walkPos.z, validateR, liftedY, true, true)) {
      this.walkY = liftedY
      this.walkVy = 0
      this.walkGrounded = true
      return
    }
    const rec = recoverValidPosition(space, this.walkPos.x, this.walkPos.z, this.walkY, true)
    if (rec) {
      this.walkPos = rec
      return
    }
    if (liftedY > 0.02) {
      const liftedRec = recoverValidPosition(space, this.walkPos.x, this.walkPos.z, liftedY, true)
      if (liftedRec) {
        this.walkPos = liftedRec
        this.walkY = liftedY
        this.walkVy = 0
        this.walkGrounded = true
        return
      }
    }
    const overlapsVacuum = space.colliders.some((c) => {
      if (c.id !== 'device:robot-vacuum')
        return false
      const cx = (c.x0 + c.x1) / 2
      const cz = (c.z0 + c.z1) / 2
      const cr = Math.max(c.x1 - c.x0, c.z1 - c.z0) / 2
      const limit = cr + validateR
      return (this.walkPos.x - cx) ** 2 + (this.walkPos.z - cz) ** 2 < limit * limit
    })
    if (overlapsVacuum) {
      const vacuumExemptSpace: WalkSpace = {
        ...space,
        grid: null,
        colliders: space.colliders.filter(c => c.id !== 'device:robot-vacuum'),
      }
      const step = 0.06
      const angles = 24
      for (let rad = step; rad <= 0.9 + 1e-6; rad += step) {
        let best: WalkPoint | null = null
        let bestDist = Infinity
        for (let i = 0; i < angles; i++) {
          const a = (i / angles) * Math.PI * 2
          const cx = this.walkPos.x + Math.cos(a) * rad
          const cz = this.walkPos.z + Math.sin(a) * rad
          if (!isWalkable(space, cx, cz, validateR, this.walkY, true, true))
            continue
          if (!canTransitionWithoutWallCrossing(vacuumExemptSpace, this.walkPos.x, this.walkPos.z, cx, cz, this.walkY, true, true))
            continue
          const d = Math.hypot(cx - this.walkPos.x, cz - this.walkPos.z)
          if (d < bestDist) {
            bestDist = d
            best = { x: cx, z: cz }
          }
        }
        if (best) {
          this.walkPos = best
          return
        }
      }
    }
    const room = roomAt(this.home.template, { x: this.walkPos.x, y: 0, z: this.walkPos.z }) ?? this.currentResidentRoom()
    const fallback = findBestRoomSpawn(space, this.walkPos, room)
    if (fallback && canTransitionWithoutWallCrossing(space, this.walkPos.x, this.walkPos.z, fallback.x, fallback.z, 0, false, true)) {
      this.walkPos = fallback
      this.walkY = 0
      this.walkVy = 0
      this.walkGrounded = true
    }
  }

  private ensureWalkSpace(reconcile = true): WalkSpace | null {
    if (!this.home)
      return null
    const restrictRoomId = this.roomView ? this.focusRoomId : null
    const baseKey = this.baseColliderKey()
    const bedKey = this.bedColliderKey()
    let refreshed = false
    if (
      !this.walkSpace
      || this.walkSpace.home !== this.home
      || this.walkSpace.restrictRoomId !== restrictRoomId
      || baseKey !== this.lastBaseColliderKey
    ) {
      const sceneColliders = extractSceneColliders({
        home: this.home,
        restrictRoomId,
        furnitureRoot: this.furnitureRoot,
        furnitureObjects: this.furnitureObjects,
        devices: this.devices,
        dock: this.dock,
        doors: this.doors,
        robotCleaning: this.robot.cleaning,
      })
      this.walkSpace = buildWalkSpace(this.home, restrictRoomId, {
        sceneColliders,
        placements: this.placements,
        robotCleaning: this.robot.cleaning,
      })
      this.lastBaseColliderKey = baseKey
      this.lastBedColliderKey = bedKey
      refreshed = true
    }
    else if (bedKey !== this.lastBedColliderKey) {
      const bedSpec = this.home.furniture.find(item => item.id === SMART_BED_SPEC.bedId)
      const bedObj = bedSpec ? this.furnitureObjects.get(bedSpec.id) : undefined
      if (bedSpec && bedObj && (!restrictRoomId || bedSpec.roomId === restrictRoomId)) {
        const nextBed = extractSingleFurnitureColliders(bedSpec, bedObj)
        const updated = this.walkSpace.colliders
          .filter(c => c.id !== SMART_BED_SPEC.bedId)
          .concat(nextBed)
        this.walkSpace = buildWalkSpace(this.home, restrictRoomId, {
          sceneColliders: updated,
          placements: this.placements,
          robotCleaning: this.robot.cleaning,
        })
      }
      this.lastBedColliderKey = bedKey
      refreshed = true
    }
    if (refreshed && this.walkSpace && reconcile) {
      this.syncDynamicColliders(this.walkSpace)
      this.reconcileResidentSupport(this.walkSpace)
    }
    return this.walkSpace
  }

  private currentResidentRoom(): string {
    const template = this.home!.template
    return (!this.overview && this.focusRoomId) || template.defaultRoomId || template.rooms[0]!.id
  }

  private initWalkOrigin() {
    if (!this.walkActive)
      this.resetOrdinaryDuvets()
    const space = this.ensureWalkSpace()
    if (!space || !this.home)
      return
    this.syncDynamicColliders(space)
    if (this.walkActive) {
      const snapped = recoverValidPosition(space, this.walkPos.x, this.walkPos.z, this.walkY, this.walkGrounded)
      if (snapped) {
        this.walkPos = snapped
        return
      }
    }
    const room = this.currentResidentRoom()
    const rootPos = this.resident?.root.position
    const spot = this.standingSpotFn?.(this.home, room)
    const preferred = rootPos ? { x: rootPos.x, z: rootPos.z } : (spot ? { x: spot.x, z: spot.z } : null)
    const connected = findBestRoomSpawn(space, preferred, room)
      ?? findBestRoomSpawn(space, preferred, null)
    if (rootPos && connected && isWalkable(space, rootPos.x, rootPos.z) && Math.hypot(connected.x - rootPos.x, connected.z - rootPos.z) <= 0.12) {
      this.walkPos = { x: rootPos.x, z: rootPos.z }
      this.walkYaw = this.resident?.root.rotation.y ?? 0
      return
    }
    if (connected)
      this.walkPos = connected
    this.walkYaw = 0
  }

  private resetWalkExtras() {
    this.walkY = 0
    this.walkVy = 0
    this.walkGrounded = true
    this.walkAir = 0
    this.walkLand = 0
    this.walkInteract = 0
    this.walkPosture = 'stand'
    this.walkSeatY = 0
    this.walkAnchor = null
    this.walkReturnPos = null
    this.walkReturnY = 0
    this.walkStallTime = 0
    this.walkStallDist = Infinity
    this.walkReplanned = false
    this.notifyInteractable(null)
  }

  private notifyInteractable(target: ResidentInteractable | null) {
    this.nearbyInteractable = target
    const key = target ? `${target.id}:${target.actionLabel}` : ''
    if (key !== this.lastInteractableKey) {
      this.lastInteractableKey = key
      this.options.onInteractableChange?.(target)
    }
  }

  private refreshNearbyInteractable() {
    if (!this.walkActive || !this.showResident || !this.resident || this.editing || !this.home) {
      this.notifyInteractable(null)
      return
    }
    if (this.walkPosture !== 'stand') {
      const isLie = this.walkPosture === 'lie'
      this.notifyInteractable({
        id: 'stand-up',
        kind: isLie ? 'bed' : 'seat',
        label: '小云',
        actionLabel: isLie ? '起床' : '起身',
        x: this.walkPos.x,
        z: this.walkPos.z,
      })
      return
    }
    const deviceCandidates: InteractableDeviceCandidate[] = []
    for (const [deviceId, entry] of this.devices) {
      if (!entry.holder.visible)
        continue
      const pos = entry.holder.position
      deviceCandidates.push({
        deviceId,
        name: HOME_DEVICES[deviceId].name,
        x: pos.x,
        z: pos.z,
        active: this.deviceActive.get(deviceId) ?? false,
      })
    }
    const curtainObj = this.furnitureObjects.get('motorized-curtains')
    const curtainPos = curtainObj ? { x: curtainObj.position.x, z: curtainObj.position.z } : null
    const binaryDoors = new Set<string>()
    const openDoors = new Set<string>()
    for (const [doorId, door] of this.doors) {
      if (typeof door.getOpenFraction === 'function') {
        binaryDoors.add(doorId)
        if (door.getOpenFraction() >= DOOR_OPEN_THRESHOLD)
          openDoors.add(doorId)
      }
    }
    const target = findNearestInteractable({
      home: this.home,
      pos: this.walkPos,
      yaw: this.walkYaw,
      restrictRoomId: this.roomView ? this.focusRoomId : null,
      doors: new Set(this.doors.keys()),
      binaryDoors,
      openDoors,
      hasOfficeDoors: Boolean(this.setOfficeDoors),
      officeDoorsOpen: this.officeDoorsOpen,
      hasCurtain: Boolean(this.setCurtainFraction),
      curtainPos,
      devices: deviceCandidates,
    })
    this.notifyInteractable(target)
  }

  standUpResident() {
    if (this.walkPosture === 'stand')
      return
    this.resetOrdinaryDuvets()
    const space = this.ensureWalkSpace()
    const desired = this.walkReturnPos ?? this.walkPos
    const actualRoom = this.walkAnchor?.roomId
      ?? (this.home ? roomAt(this.home.template, { x: desired.x, y: 0, z: desired.z }) : null)
      ?? this.currentResidentRoom()
    let targetY = 0
    if (space) {
      this.syncDynamicColliders(space)
      if (this.walkReturnY > 0.02) {
        const elevatedSupport = findSupportHeight(space, desired.x, desired.z, this.walkReturnY, 0.05)
        const elevatedSnapped = elevatedSupport > 0.02
          ? recoverValidPosition(space, desired.x, desired.z, elevatedSupport, true)
          : null
        if (elevatedSnapped) {
          this.walkPos = elevatedSnapped
          targetY = elevatedSupport
        }
      }
      if (targetY === 0) {
        const snapped = recoverValidPosition(space, desired.x, desired.z, 0, true)
          ?? findBestRoomSpawn(space, desired, actualRoom)
          ?? (this.walkAnchor ? findBestRoomSpawn(space, { x: this.walkAnchor.x, z: this.walkAnchor.z ?? 0 }, actualRoom) : null)
          ?? nearestWalkable(space, desired, 1.2)
        if (snapped)
          this.walkPos = snapped
      }
    }
    else {
      this.walkPos = { ...desired }
    }
    this.walkPosture = 'stand'
    this.walkSeatY = 0
    this.walkY = targetY
    this.walkVy = 0
    this.walkGrounded = true
    this.walkAnchor = null
    this.walkReturnPos = null
    this.walkReturnY = 0
    this.refreshNearbyInteractable()
    this.invalidate()
  }

  jumpResident() {
    if (!this.showResident || !this.resident || this.editing || !this.home)
      return
    this.lightOff = false
    if (!this.walkActive) {
      this.initWalkOrigin()
      this.walkActive = true
    }
    if (this.walkPosture !== 'stand')
      this.standUpResident()
    if (this.walkGrounded && this.walkVy <= 0) {
      this.walkVy = JUMP_VELOCITY
      this.walkGrounded = false
      this.walkLand = 0
      this.invalidate()
    }
  }

  interactResident(): ResidentInteractable | null {
    if (!this.walkActive || !this.showResident || !this.resident || this.editing || !this.home)
      return null
    if (this.walkPosture !== 'stand') {
      const kind = this.walkPosture === 'lie' ? 'bed' : 'seat'
      const actionLabel = this.walkPosture === 'lie' ? '起床' : '起身'
      this.standUpResident()
      return { id: 'stand-up', kind, label: '小云', actionLabel, x: this.walkPos.x, z: this.walkPos.z }
    }
    this.refreshNearbyInteractable()
    const target = this.nearbyInteractable
    if (!target)
      return null
    if (target.kind !== 'seat' && target.kind !== 'bed') {
      const dx = target.x - this.walkPos.x
      const dz = target.z - this.walkPos.z
      if (Math.hypot(dx, dz) > 0.05)
        this.walkYaw = Math.atan2(dx, dz)
    }
    if (target.kind === 'seat') {
      const ownerId = target.furnitureId ?? target.id
      const spec = this.home.furniture.find(item => item.id === ownerId) ?? null
      const pose = target.seatPose ?? (spec ? computeSeatPose(spec) : null)
      if (!pose)
        return null
      this.walkReturnPos = { ...this.walkPos }
      this.walkReturnY = this.walkY
      this.walkPos = { x: pose.x, z: pose.z }
      this.walkSeatY = pose.y
      this.walkYaw = pose.yaw
      this.walkPosture = 'sit'
      this.walkAnchor = spec
      this.walkPath = []
      this.walkSpeed = 0
      this.walkBlend = 0
      this.walkY = 0
      this.walkVy = 0
      this.walkAir = 0
      this.walkMarker.visible = false
    }
    else if (target.kind === 'bed') {
      const spec = this.home.furniture.find(item => item.id === target.id)
      if (!spec)
        return null
      this.walkReturnPos = { ...this.walkPos }
      this.walkReturnY = this.walkY
      this.walkPosture = 'lie'
      this.walkAnchor = spec
      this.walkPath = []
      this.walkSpeed = 0
      this.walkBlend = 0
      this.walkY = 0
      this.walkVy = 0
      this.walkAir = 0
      this.walkMarker.visible = false
    }
    else if (target.kind === 'door') {
      this.walkInteract = 1
      this.toggleDoor(target.id)
    }
    else if (target.kind === 'cabinet') {
      this.walkInteract = 1
      this.officeDoorsOpen = !this.officeDoorsOpen
      this.setOfficeDoors?.(this.officeDoorsOpen ? 1 : 0)
      this.walkSpace = null
    }
    else {
      this.walkInteract = 1
    }
    this.refreshNearbyInteractable()
    this.invalidate()
    return target
  }

  setWalkMode(enabled: boolean) {
    this.walkMode = enabled
    if (enabled) {
      if (this.showResident && this.resident && !this.editing && this.home) {
        this.lightOff = false
        this.initWalkOrigin()
        this.walkActive = true
        this.refreshNearbyInteractable()
      }
    }
    else {
      this.walkActive = false
      this.walkInput = { x: 0, y: 0, sprint: false }
      this.walkPath = []
      this.walkSpeed = 0
      this.walkBlend = 0
      this.walkMarker.visible = false
      this.resetWalkExtras()
    }
    this.invalidate()
  }

  setWalkInput(x: number, y: number, sprint = false) {
    const mag = Math.hypot(x, y)
    if (mag > 1) {
      x /= mag
      y /= mag
    }
    this.walkInput = { x, y, sprint }
    if (x !== 0 || y !== 0) {
      this.walkPath = []
      this.walkMarker.visible = false
      if (this.showResident && this.resident && !this.editing && this.home) {
        this.lightOff = false
        if (!this.walkActive)
          this.initWalkOrigin()
        if (this.walkPosture !== 'stand')
          this.standUpResident()
        this.walkActive = true
      }
    }
    this.invalidate()
  }

  walkToCanvasPoint(canvasX: number, canvasY: number): boolean {
    if (!this.showResident || !this.resident || this.editing || !this.home)
      return false
    const ray = this.rayAt(canvasX, canvasY)
    if (Math.abs(ray.direction.y) < 1e-6)
      return false
    const t = -ray.origin.y / ray.direction.y
    if (t <= 0)
      return false
    const hitPoint = { x: ray.origin.x + ray.direction.x * t, z: ray.origin.z + ray.direction.z * t }
    if (!this.walkActive || this.walkPosture === 'lie')
      this.resetOrdinaryDuvets()
    const space = this.ensureWalkSpace()
    if (!space)
      return false
    this.lightOff = false
    if (!this.walkActive)
      this.initWalkOrigin()
    if (this.walkPosture !== 'stand')
      this.standUpResident()
    this.syncDynamicColliders(space)
    const path = findWalkPath(space, this.walkPos, hitPoint, this.walkY, space.dynamicColliders.length > 0)
    if (!path || path.length === 0)
      return false
    this.walkActive = true
    this.walkPath = path
    this.walkStallTime = 0
    this.walkStallDist = Math.hypot(path[0]!.x - this.walkPos.x, path[0]!.z - this.walkPos.z)
    this.walkReplanned = false
    const goal = path[path.length - 1]!
    this.walkMarker.position.set(goal.x, 0.028, goal.z)
    this.walkMarker.visible = true
    this.invalidate()
    return true
  }

  async setResident(show: boolean) {
    this.showResident = show
    if (!show) {
      this.walkActive = false
      this.walkMode = false
      this.walkInput = { x: 0, y: 0, sprint: false }
      this.walkPath = []
      this.walkSpeed = 0
      this.walkBlend = 0
      this.walkMarker.visible = false
      this.resetWalkExtras()
    }
    if (show && !this.resident) {
      const { loadResident, standingSpot } = await import('./resident')
      const guest = await loadResident()
      if (this.disposed || this.resident) {
        guest.dispose()
        return
      }
      this.resident = guest
      this.standingSpotFn = standingSpot
      guest.setFestive(this.theme === 'christmas')
      this.scene.add(guest.root)
      if (this.walkMode && !this.editing && this.home) {
        this.initWalkOrigin()
        this.walkActive = true
        this.refreshNearbyInteractable()
      }
    }
    this.invalidate()
  }

  private stepWalk(dt: number, time: number): boolean {
    if (!this.walkActive || !this.showResident || !this.resident || this.editing || !this.home) {
      this.walkMarker.visible = false
      this.notifyInteractable(null)
      return false
    }
    const inputMag = Math.hypot(this.walkInput.x, this.walkInput.y)
    if (this.walkPosture !== 'stand') {
      if (inputMag > 0.01 || this.walkPath.length > 0)
        this.standUpResident()
      else {
        this.refreshNearbyInteractable()
        return false
      }
    }
    const space = this.ensureWalkSpace()
    if (!space)
      return false

    let dirX = 0
    let dirZ = 0
    let targetSpeed = 0
    if (inputMag > 0.01) {
      const camDir = this.walkCamDir
      this.camera.getWorldDirection(camDir)
      camDir.y = 0
      if (camDir.lengthSq() < 1e-6)
        camDir.set(0, 0, -1)
      else
        camDir.normalize()
      const rightX = -camDir.z
      const rightZ = camDir.x
      dirX = rightX * this.walkInput.x + camDir.x * this.walkInput.y
      dirZ = rightZ * this.walkInput.x + camDir.z * this.walkInput.y
      const len = Math.hypot(dirX, dirZ)
      if (len > 1e-6) {
        dirX /= len
        dirZ /= len
      }
      targetSpeed = (this.walkInput.sprint ? JOG_SPEED : WALK_SPEED) * Math.min(1, inputMag)
    }
    else if (this.walkPath.length > 0) {
      while (this.walkPath.length > 0) {
        const wp = this.walkPath[0]!
        const dx = wp.x - this.walkPos.x
        const dz = wp.z - this.walkPos.z
        const dist = Math.hypot(dx, dz)
        if (dist < 0.08) {
          if (this.walkPath.length > 1 && !this.walkGrounded && this.walkY > 0.02) {
            dirX = 0
            dirZ = 0
            targetSpeed = 0
            break
          }
          this.walkPath.shift()
          this.walkStallTime = 0
          this.walkStallDist = Infinity
          this.walkReplanned = false
          continue
        }
        dirX = dx / dist
        dirZ = dz / dist
        const isLast = this.walkPath.length === 1
        targetSpeed = isLast && dist < 0.25 ? WALK_SPEED * Math.max(0.35, dist / 0.25) : WALK_SPEED
        break
      }
      if (this.walkPath.length === 0)
        this.walkMarker.visible = false
    }

    if (this.options.reducedMotion) {
      this.walkSpeed = targetSpeed
    }
    else {
      this.walkSpeed = approach(this.walkSpeed, targetSpeed, dt, targetSpeed > this.walkSpeed ? 11 : 14)
    }

    this.syncDynamicColliders(space)

    const dx = this.walkSpeed > 0.01 && (dirX !== 0 || dirZ !== 0) ? dirX * this.walkSpeed * dt : 0
    const dz = this.walkSpeed > 0.01 && (dirX !== 0 || dirZ !== 0) ? dirZ * this.walkSpeed * dt : 0
    const result = stepCharacter3D(space, {
      x: this.walkPos.x,
      y: this.walkY,
      z: this.walkPos.z,
      vy: this.walkVy,
      grounded: this.walkGrounded,
    }, {
      dx,
      dz,
      dt,
    })

    const moved = result.moved
    this.walkPos = { x: result.state.x, z: result.state.z }
    this.walkY = result.state.y
    this.walkVy = result.state.vy
    this.walkGrounded = result.state.grounded
    if (result.landed)
      this.walkLand = 1

    let justReplanned = false
    if (this.walkSpeed > 0.01 && (dirX !== 0 || dirZ !== 0)) {
      if (moved > 1e-5) {
        this.walkPhase += (moved / STRIDE_LENGTH) * Math.PI * 2
        const targetYaw = Math.atan2(dirX, dirZ)
        let delta = targetYaw - this.walkYaw
        delta = Math.atan2(Math.sin(delta), Math.cos(delta))
        this.walkYaw += this.options.reducedMotion ? delta : delta * (1 - Math.exp(-dt * 12))
      }
      else if (this.walkPath.length > 0 && inputMag <= 0.01 && this.walkGrounded) {
        this.walkStallTime += dt
        if (!this.walkReplanned) {
          const goal = this.walkPath.at(-1)!
          const replanned = findWalkPath(space, this.walkPos, goal, this.walkY, space.dynamicColliders.length > 0)
          const nextWp = replanned?.[0]
          if (replanned && nextWp && Math.hypot(nextWp.x - this.walkPos.x, nextWp.z - this.walkPos.z) > 0.06) {
            this.walkPath = replanned
            this.walkReplanned = true
            this.walkStallTime = 0
            this.walkStallDist = Math.hypot(nextWp.x - this.walkPos.x, nextWp.z - this.walkPos.z)
            justReplanned = true
          }
          else {
            this.walkPath = []
            this.walkMarker.visible = false
            this.walkStallTime = 0
            this.walkStallDist = Infinity
            this.walkReplanned = false
          }
        }
        else {
          this.walkPath = []
          this.walkMarker.visible = false
          this.walkStallTime = 0
          this.walkStallDist = Infinity
          this.walkReplanned = false
        }
      }
    }
    if (!justReplanned && this.walkPath.length > 0 && inputMag <= 0.01 && this.walkGrounded) {
      const wp = this.walkPath[0]!
      const wpDist = Math.hypot(wp.x - this.walkPos.x, wp.z - this.walkPos.z)
      if (!Number.isFinite(this.walkStallDist)) {
        this.walkStallDist = wpDist
      }
      else if (wpDist < this.walkStallDist - 0.02) {
        this.walkStallDist = wpDist
        this.walkStallTime = 0
        this.walkReplanned = false
      }
      else {
        this.walkStallTime += dt
        if (this.walkStallTime >= 0.55) {
          const goal = this.walkPath.at(-1)!
          const replanned = !this.walkReplanned
            ? findWalkPath(space, this.walkPos, goal, this.walkY, space.dynamicColliders.length > 0)
            : null
          const nextWp = replanned?.[0]
          if (replanned && nextWp && Math.hypot(nextWp.x - this.walkPos.x, nextWp.z - this.walkPos.z) > 0.06) {
            this.walkPath = replanned
            this.walkReplanned = true
            this.walkStallDist = Math.hypot(nextWp.x - this.walkPos.x, nextWp.z - this.walkPos.z)
          }
          else {
            this.walkPath = []
            this.walkMarker.visible = false
            this.walkReplanned = false
            this.walkStallDist = Infinity
          }
          this.walkStallTime = 0
        }
      }
    }

    const targetAir = !this.walkGrounded ? 1 : 0
    this.walkAir = this.options.reducedMotion ? targetAir : approach(this.walkAir, targetAir, dt, 18)
    if (this.walkAir < 0.005 && targetAir === 0)
      this.walkAir = 0
    this.walkLand = this.options.reducedMotion ? 0 : Math.max(0, this.walkLand - dt * 5.5)
    this.walkInteract = this.options.reducedMotion ? 0 : Math.max(0, this.walkInteract - dt * 2.6)

    const actualSpeed = dt > 0 ? moved / dt : 0
    const targetBlend = Math.min(1, actualSpeed / JOG_SPEED)
    this.walkBlend = this.options.reducedMotion ? targetBlend : approach(this.walkBlend, targetBlend, dt, 10)
    if (this.walkBlend < 0.005 && targetBlend === 0)
      this.walkBlend = 0

    if (this.walkMarker.visible) {
      const pulse = this.options.reducedMotion ? 1 : 1 + 0.08 * Math.sin(time * 5)
      this.walkMarker.scale.setScalar(pulse)
    }

    this.refreshNearbyInteractable()

    return moved > 1e-4
      || inputMag > 0.01
      || this.walkPath.length > 0
      || this.walkBlend > 0.01
      || !this.walkGrounded
      || this.walkVy !== 0
      || this.walkAir > 0.01
      || this.walkLand > 0.01
      || this.walkInteract > 0.01
  }

  private computeMasterResidentBody(bed: FurnitureSpec, t: number, period: number, bedTilt: number): DuvetResidentBodyCollider | null {
    if (bed.variant === 'bare' || bed.id !== SMART_BED_SPEC.bedId)
      return null
    const w = bed.w ?? 3
    const d = bed.d ?? 2.6
    const scale = Math.min(0.58, w * 0.44, d * 0.37)
    const baseSlope = 0.31
    const basePosX = -w * pillowOffset
    const basePosY = 0.59
    const basePosZ = -d / 2 + pillowDepth + 0.07 + 1.12 * scale * Math.cos(baseSlope)
    const breath = 0.5 - 0.5 * Math.cos((t * Math.PI * 2) / period)
    const pose = solveSmartBedResidentPose({
      baseY: basePosY,
      baseZ: basePosZ,
      baseSlope,
      scale,
      fraction: bedTilt,
    })
    return buildResidentDuvetColliders(pose, basePosX, scale, breath)
  }

  private stepResident(time: number) {
    const guest = this.resident
    this.masterDuvetTuck = 0
    this.masterResidentOnBed = false
    this.masterResidentBody = null
    if (!guest) {
      if (this.wasResidentOnMasterBed) {
        this.wasResidentOnMasterBed = false
        this.masterDuvetSim?.impulse(-0.33, -0.1, 0.25)
      }
      this.notifyQuiltState()
      return
    }
    for (const tuck of this.duvets.values())
      tuck(0)
    if (!this.showResident || this.editing || !this.home) {
      guest.root.visible = false
      if (this.wasResidentOnMasterBed) {
        this.wasResidentOnMasterBed = false
        this.masterDuvetSim?.impulse(-0.33, -0.1, 0.25)
      }
      this.notifyQuiltState()
      return
    }
    const vacuum = this.devices.get('robot-vacuum')?.holder
    const template = this.home.template
    const room = this.currentResidentRoom()
    const bedTilt = this.setSmartBedFraction ? this.smartBedFraction : 0
    const animTime = this.options.reducedMotion ? 0 : time
    if (this.walkActive) {
      if (this.walkPosture === 'lie' && this.walkAnchor?.id === SMART_BED_SPEC.bedId) {
        this.masterResidentOnBed = true
        if (this.quiltFolded)
          this.applyQuiltFoldTarget(false, false)
        this.masterResidentBody = this.computeMasterResidentBody(this.walkAnchor, animTime, 4.2, bedTilt)
      }
      guest.update(
        this.home,
        room,
        'awake',
        vacuum,
        animTime,
        this.basePitch,
        this.duvets,
        {
          x: this.walkPos.x,
          z: this.walkPos.z,
          y: this.walkPosture === 'sit' ? this.walkSeatY : this.walkY,
          yaw: this.walkYaw,
          blend: this.walkBlend,
          phase: this.walkPhase,
          air: this.walkAir,
          airVy: this.walkVy,
          land: this.walkLand,
          posture: this.walkPosture,
          bed: this.walkPosture === 'lie' ? this.walkAnchor : null,
          interact: this.walkInteract,
        },
        bedTilt,
      )
      if (this.wasResidentOnMasterBed && !this.masterResidentOnBed)
        this.masterDuvetSim?.impulse(-0.33, -0.1, 0.25)
      this.wasResidentOnMasterBed = this.masterResidentOnBed
      this.notifyQuiltState()
      const lamp = this.devices.get('night-light')
      let tint = this.current.residentTint
      if (template.id === 'my-home') {
        const here = this.walkPosture === 'lie' && this.walkAnchor
          ? this.walkAnchor.roomId
          : (roomAt(template, { x: this.walkPos.x, y: 0, z: this.walkPos.z }) ?? room)
        const zone = here === 'home-bedroom-a' ? 'main' : here === 'home-bedroom-b' ? 'second' : here === 'home-living' ? 'lounge' : undefined
        const source = zone && this.lamps.find(l => l.zone === zone)
        if (source?.light.intensity && source.intensity > 0) {
          const strength = source.light.intensity / source.intensity
          tint = tint.clone().lerp(source.light.color, 0.79 * strength * (1 - tint.r))
        }
      }
      guest.setLighting(tint, lamp?.holder.visible ? lamp.model.light : undefined)
      return
    }
    const ride = this.robot.cleaning && vacuum?.visible && this.robot.progress < 0.32
    const sleep = this.lightOff || (this.phase === 'night')
    const state: Activity = sleep ? 'sleep' : ride ? 'ride' : this.cooling ? 'warm' : 'awake'
    const primaryBed = this.home.furniture.find(item => item.kind === 'bed')
    if (primaryBed && primaryBed.id === SMART_BED_SPEC.bedId && (state === 'sleep' || state === 'warm')) {
      this.masterResidentOnBed = true
      if (this.quiltFolded)
        this.applyQuiltFoldTarget(false, false)
      this.masterResidentBody = this.computeMasterResidentBody(primaryBed, animTime, sleep ? 4.6 : 3.6, bedTilt)
    }
    guest.update(this.home, room, state, vacuum, animTime, this.basePitch, this.duvets, undefined, bedTilt)
    if (this.wasResidentOnMasterBed && !this.masterResidentOnBed)
      this.masterDuvetSim?.impulse(-0.33, -0.1, 0.25)
    this.wasResidentOnMasterBed = this.masterResidentOnBed
    this.notifyQuiltState()
    const lamp = this.devices.get('night-light')
    let tint = this.current.residentTint
    if (template.id === 'my-home') {
      const here = sleep || state === 'warm' ? this.home.furniture.find(item => item.kind === 'bed')?.roomId : room
      const zone = here === 'home-bedroom-a' ? 'main' : here === 'home-bedroom-b' ? 'second' : here === 'home-living' ? 'lounge' : undefined
      const source = zone && this.lamps.find(l => l.zone === zone)
      if (source?.light.intensity && source.intensity > 0) {
        const strength = source.light.intensity / source.intensity
        tint = tint.clone().lerp(source.light.color, .79 * strength * (1 - tint.r))
      }
    }
    guest.setLighting(tint, lamp?.holder.visible ? lamp.model.light : undefined)
  }

  setVisuals(visuals: Partial<Record<DeviceKind, DeviceVisual>>) {
    this.cooling = Boolean(visuals['air-conditioner']?.active)
    const nextLamp = Boolean(visuals['night-light']?.active)
    if (nextLamp !== this.lampOn) {
      this.lightOff = !nextLamp
      this.lampOn = nextLamp
    }
    for (const [kind, visual] of Object.entries(visuals) as Array<[DeviceKind, DeviceVisual]>) {
      this.deviceActive.set(kind, Boolean(visual.active))
      this.entry(kind).model.setVisual(visual)
    }
    this.refreshNearbyInteractable()
    this.invalidate()
  }

  /** Follow the robot vacuum's cleaning progress, extrapolated between updates. */
  setRobot(cleaning: boolean, progress: number) {
    const changed = cleaning !== this.robot.cleaning
    this.robot = { cleaning, progress, at: performance.now() }
    if (changed) {
      this.updateRoute()
      if (!cleaning) {
        this.syncRobotToRoute(0, false)
        this.walkSpace = null
        if (this.walkActive && this.walkPosture === 'stand' && this.home)
          this.ensureWalkSpace()
      }
      else {
        this.walkSpace = null
        this.syncRobotToRoute(0)
      }
    }
    this.invalidate()
  }

  private robotRoute(): HomePoint[] {
    const template = this.template
    const placement = this.placements.find(item => item.deviceId === 'robot-vacuum')
    if (!template || !placement?.surfaceId)
      return []
    return getRobotRoute(template, placement)
  }

  private updateRoute() {
    if (this.route) {
      this.deviceRoot.remove(this.route)
      this.route.geometry.dispose()
      ;(this.route.material as THREE.Material).dispose()
      this.route = null
    }
    const template = this.template
    const robot = this.devices.get('robot-vacuum')
    this.dock.visible = Boolean(this.robot.cleaning && robot?.holder.visible)
    if (robot?.holder.userData.base) {
      const base = robot.holder.userData.base as { x: number, z: number }
      const z = base.z - 0.32
      this.dock.position.set(base.x, 0, template && isPlan(template) ? z : Math.max(0.08, z))
    }
    const points = this.robotRoute()
    if (!template || !this.robot.cleaning || points.length < 2)
      return
    const geometry = new THREE.BufferGeometry().setFromPoints(points.map((point) => {
      const p = projectFloorPoint(template, point)
      return new THREE.Vector3(p.x, 0.012, p.z)
    }))
    const line = new THREE.Line(geometry, new THREE.LineDashedMaterial({ color: TONE_COLORS.cool, dashSize: 0.12, gapSize: 0.1, transparent: true, opacity: 0.75 }))
    line.computeLineDistances()
    this.route = line
    this.deviceRoot.add(line)
  }

  private syncRobotToRoute(dt: number, guardResident = true): boolean {
    const entry = this.devices.get('robot-vacuum')
    const template = this.template
    if (!entry || !template || !entry.holder.visible)
      return false
    const base = entry.holder.userData.base as { x: number, y: number, z: number } | undefined
    if (!this.robot.cleaning || !base || this.drag?.deviceId === 'robot-vacuum') {
      if (base)
        entry.holder.position.set(base.x, base.y, base.z)
      entry.holder.rotation.y = entry.heading
      return false
    }
    const route = this.robotRoute()
    if (route.length < 2)
      return false
    const now = performance.now()
    const elapsed = this.options.reducedMotion || dt <= 0 ? 0 : (now - this.robot.at) / 30_000
    const progress = (this.robot.progress + elapsed) % 1
    const current = getPointAlongRoute(route, progress)
    const next = getPointAlongRoute(route, (progress + 0.004) % 1)
    if (!current || !next)
      return false
    const point = projectFloorPoint(template, current)
    const ahead = projectFloorPoint(template, next)
    let builtSpace = false
    const finalizeBuiltSpace = () => {
      if (builtSpace && this.walkSpace) {
        this.syncDynamicColliders(this.walkSpace)
        this.reconcileResidentSupport(this.walkSpace)
      }
    }
    if (guardResident && this.walkActive && this.walkPosture === 'stand' && this.walkY <= 0.15) {
      const prevSpace = this.walkSpace
      const space = this.walkSpace ?? this.ensureWalkSpace(false)
      builtSpace = !prevSpace && Boolean(space)
      const candidate = buildRobotDynamicCollider(point.x, point.z, true)
      if (space && candidate && !canPlaceDynamicCollider(space, candidate, {
        x: this.walkPos.x,
        y: this.walkY,
        z: this.walkPos.z,
        vy: this.walkVy,
        grounded: this.walkGrounded,
      })) {
        if (dt <= 0) {
          entry.holder.position.set(base.x, base.y, base.z)
          entry.holder.rotation.y = entry.heading
          finalizeBuiltSpace()
          return false
        }
        finalizeBuiltSpace()
        this.robot.at = now
        return !this.options.reducedMotion
      }
    }
    if (dt > 0) {
      this.robot.progress = progress
      this.robot.at = now
    }
    entry.holder.position.set(point.x, 0, point.z)
    finalizeBuiltSpace()
    const heading = Math.atan2(ahead.x - point.x, ahead.z - point.z)
    if (dt > 0) {
      let delta = heading - entry.holder.rotation.y
      delta = Math.atan2(Math.sin(delta), Math.cos(delta))
      entry.holder.rotation.y += delta * (1 - Math.exp(-dt * 10))
    }
    else {
      entry.holder.rotation.y = heading
    }
    return true
  }

  private stepRobot(dt: number) {
    if (!this.syncRobotToRoute(dt))
      return false
    if (this.route) {
      const material = this.route.material as THREE.LineDashedMaterial
      material.opacity = 0.55 + Math.sin(performance.now() / 300) * 0.15
    }
    return !this.options.reducedMotion
  }

  private stepDevices(dt: number, time: number) {
    let busy = this.stepRobot(dt)
    for (const [kind, entry] of this.devices) {
      if (!entry.holder.visible)
        continue
      busy = entry.model.update(dt, time, this.options.reducedMotion) || busy
      const selected = this.selected === kind
      const hovered = this.hovered === kind
      const scale = selected ? 1.08 : hovered ? 1.05 : 1
      const lift = selected ? 0.05 : hovered ? 0.025 : 0
      if (this.options.reducedMotion) {
        entry.scale = scale
        entry.lift = lift
      }
      else {
        entry.scale = approach(entry.scale, scale, dt, 14)
        entry.lift = approach(entry.lift, lift, dt, 14)
      }
      entry.holder.scale.setScalar(entry.scale)
      entry.model.object.position.y = entry.lift
      busy = busy || Math.abs(entry.scale - scale) > 0.001 || Math.abs(entry.lift - lift) > 0.0005
    }
    return busy
  }

  /** Emphasise the selected and hovered devices. */
  setSelection(selected: DeviceKind | null, hovered: DeviceKind | null = this.hovered) {
    this.selected = selected
    this.hovered = hovered
    this.styleSurfaceOverlays(performance.now() / 1000)
    this.invalidate()
  }

  // Camera -------------------------------------------------------------------

  /** Frame a room, or the whole home when `roomId` is null. */
  setFocus(roomId: string | null, overview: boolean) {
    if (roomId === this.focusRoomId && overview === this.overview)
      return
    const yaw = this.baseYaw
    const pitch = this.basePitch
    this.focusRoomId = roomId
    this.overview = overview
    this.walkSpace = null
    this.walkPath = []
    this.walkMarker.visible = false
    // Start the transition at the previous bearing even if the new room faces another way.
    this.orbit.yaw += yaw - this.baseYaw
    this.orbit.pitch += pitch - this.basePitch
    this.updateRoomClip()
    this.updateWallSightlines()
    this.updateWallVisibility(true)
    this.layoutDevices()
    this.syncRobotToRoute(0, false)
    if (this.walkActive && this.roomView && this.home && roomId) {
      this.resetWalkExtras()
      const space = this.ensureWalkSpace()
      if (space)
        this.syncDynamicColliders(space)
      const spot = this.standingSpotFn?.(this.home, roomId)
      const next = space && findBestRoomSpawn(space, spot ? { x: spot.x, z: spot.z } : null, roomId)
      if (next)
        this.walkPos = next
    }
    this.resetView()
  }

  /**
   * Follow the reduced motion preference: no ambient animation or easing,
   * and frames only render when something changes.
   */
  setReducedMotion(reduced: boolean) {
    if (reduced === this.options.reducedMotion)
      return
    this.options.reducedMotion = reduced
    if (reduced) {
      this.pose = { ...this.poseTo }
      this.poseStartedAt = -Infinity
      this.applyLighting(this.phaseTo)
      this.phaseStartedAt = -Infinity
    }
    this.invalidate()
  }

  /** Switch between the phone and desktop camera. */
  setMobile(mobile: boolean) {
    if (mobile === this.options.mobile)
      return
    this.options.mobile = mobile
    this.reframe(true)
  }

  /** Frame the home clear of controls without changing the canvas or its picking coordinates. */
  setInsets(right: number, bottom: number) {
    if (right === this.insetRight && bottom === this.insetBottom)
      return
    this.insetRight = right
    this.insetBottom = bottom
    this.reframe(false)
  }

  /** Turn the diorama, from a pointer drag in CSS pixels. */
  rotateBy(dx: number, dy: number) {
    if (this.insideMaster) {
      this.orbit.targetYaw = THREE.MathUtils.clamp(this.orbit.targetYaw + dx * .0038, -.83, .83)
      this.orbit.targetPitch = THREE.MathUtils.clamp(this.orbit.targetPitch - dy * .003, -.5, .53)
      this.invalidate()
      return
    }
    const yaw = this.orbit.targetYaw - dx * 0.0045
    // Shift both ends of the easing interval together across each revolution.
    const turn = 2 * Math.PI
    const offset = Math.trunc(yaw / turn) * turn
    this.orbit.targetYaw = yaw - offset
    this.orbit.yaw -= offset
    this.orbit.targetPitch = THREE.MathUtils.clamp(this.orbit.targetPitch + dy * 0.003, -0.24, 0.42)
    this.invalidate()
  }

  /**
   * Slide the view over the home, from a pointer drag in CSS pixels: the
   * floor under the pointer follows it.
   */
  panBy(dx: number, dy: number) {
    if (this.insideMaster) return this.rotateBy(dx, dy)
    const template = this.template
    if (!template)
      return
    const yaw = this.baseYaw + this.orbit.targetYaw
    const pitch = this.basePitch + this.orbit.targetPitch
    const distance = this.poseTo.distance * this.view.targetZoom
    const perPixel = 2 * distance * Math.tan(THREE.MathUtils.degToRad(FOV / 2)) / this.height
    // Screen right and screen up, laid on the floor.
    const right = { x: Math.cos(yaw), z: -Math.sin(yaw) }
    const away = { x: -Math.sin(yaw), z: -Math.cos(yaw) }
    const along = perPixel / Math.max(0.35, Math.sin(pitch))
    const bounds = roomBounds(template, null)
    const centre = { x: (bounds.x0 + bounds.x1) / 2 - this.poseTo.x, z: (bounds.z0 + bounds.z1) / 2 - this.poseTo.z }
    const reachX = (bounds.x1 - bounds.x0) / 2 + 1
    const reachZ = (bounds.z1 - bounds.z0) / 2 + 1
    this.view.targetX = THREE.MathUtils.clamp(this.view.targetX - right.x * dx * perPixel + away.x * dy * along, centre.x - reachX, centre.x + reachX)
    this.view.targetZ = THREE.MathUtils.clamp(this.view.targetZ - right.z * dx * perPixel + away.z * dy * along, centre.z - reachZ, centre.z + reachZ)
    this.invalidate()
  }

  /** Move the camera closer (factor below 1) or further away. */
  zoomBy(factor: number) {
    this.view.targetZoom = THREE.MathUtils.clamp(this.view.targetZoom * factor, this.insideMaster ? .62 : .35, this.insideMaster ? 1.15 : 1.6)
    this.invalidate()
  }

  /** Back to the framed view of the room or home. */
  resetView() {
    const turn = 2 * Math.PI
    const offset = Math.round(this.orbit.yaw / turn) * turn
    this.orbit.yaw -= offset
    this.orbit.targetYaw = 0
    this.orbit.targetPitch = 0
    Object.assign(this.view, { targetX: 0, targetZ: 0, targetZoom: 1 })
    this.reframe(false)
  }

  private bedroomView: 'plan' | 'door' | 'window' = 'plan'
  private get insideMaster() {
    return this.bedroomView !== 'plan' && !!this.roomView && this.focusRoomId === 'home-bedroom-a' && this.template?.id === 'my-home'
  }

  setBedroomView(mode: 'plan' | 'door' | 'window') {
    if (this.bedroomView === mode) return
    this.bedroomView = mode
    Object.assign(this.orbit, { yaw: 0, pitch: 0, targetYaw: 0, targetPitch: 0 })
    Object.assign(this.view, { x: 0, z: 0, zoom: 1, targetX: 0, targetZ: 0, targetZoom: 1 })
    this.reframe(true)
    this.updateWallVisibility(true)
    this.layoutDevices()
  }

  private get roomView() {
    return !this.overview && this.focusRoomId ? this.templateSpec?.roomViews?.[this.focusRoomId] : undefined
  }

  /** Camera elevation for the template and screen. */
  private get basePitch() {
    if (this.roomView)
      return this.roomView.pitch
    if (this.template && isPlan(this.template))
      return this.options.mobile ? PLAN_MOBILE_PITCH : PLAN_PITCH
    return this.options.mobile ? MOBILE_PITCH : BASE_PITCH
  }

  /** Camera turn for the template. */
  private get baseYaw() {
    if (this.roomView)
      return this.roomView.yaw
    return this.template && isPlan(this.template) ? PLAN_YAW : 0
  }

  private framePose(): CameraPose {
    const template = this.template
    // Only the visible height changes. Keep the horizontal field of view unchanged.
    const visible = Math.max(1, this.height - this.insetBottom)
    const aspect = this.width / visible
    const tan = Math.tan(THREE.MathUtils.degToRad(FOV / 2)) * visible / this.height
    const usable = Math.max(0.4, 1 - this.insetRight / this.width)
    if (template && isPlan(template))
      return this.framePlan(roomBounds(template, this.overview ? null : this.focusRoomId), aspect, tan, usable)
    const extent = template ? roomBounds(template, this.overview ? null : this.focusRoomId) : { x0: -8, x1: 8 }
    const width = extent.x1 - extent.x0 + (this.overview ? 0.9 : this.options.mobile ? 0.5 : 1.6)
    const pitch = this.basePitch
    const visibleHeight = SCENE3D.height * Math.cos(pitch) + SCENE3D.depth * Math.sin(pitch) + 1.1
    // Leave room for the overlay by narrowing the usable width.
    const distance = Math.max(width / 2 / (tan * aspect * usable), visibleHeight / 2 / tan) + SCENE3D.depth * 0.45
    return {
      x: (extent.x0 + extent.x1) / 2,
      y: 1.2,
      z: SCENE3D.depth * 0.42,
      distance,
      shift: this.insetRight / 2,
      shiftY: this.insetBottom / 2,
    }
  }

  /** Frame an area of a floor plan, seen from above and a little to the west. */
  private framePlan(bounds: FloorBounds, aspect: number, tan: number, usable: number): CameraPose {
    const margin = this.roomView?.margin ?? (this.overview ? 0.7 : this.options.mobile ? 0.8 : 1.8)
    const pitch = this.basePitch
    const yaw = this.baseYaw
    // The footprint as the turned camera sees it.
    const spanX = bounds.x1 - bounds.x0 + margin
    const spanZ = bounds.z1 - bounds.z0 + margin
    const cos = Math.abs(Math.cos(yaw))
    const sin = Math.abs(Math.sin(yaw))
    const across = spanX * cos + spanZ * sin
    const along = spanX * sin + spanZ * cos
    const visibleHeight = along * Math.sin(pitch) + PLAN3D.height * Math.cos(pitch)
    const distance = Math.max(across / 2 / (tan * aspect * usable), visibleHeight / 2 / tan) + along * 0.2
    return {
      x: (bounds.x0 + bounds.x1) / 2,
      y: this.roomView?.height ?? (this.overview ? 1.15 : 0.6),
      z: (bounds.z0 + bounds.z1) / 2 + (this.roomView ? 0 : 0.15),
      distance: this.overview && !this.options.mobile ? distance * 1.09 : distance,
      shift: this.insetRight / 2,
      shiftY: this.insetBottom / 2,
    }
  }

  private reframe(immediate: boolean) {
    this.poseTo = this.framePose()
    if (immediate || this.options.reducedMotion) {
      this.pose = { ...this.poseTo }
      this.poseStartedAt = -Infinity
    }
    else {
      this.poseFrom = { ...this.pose }
      this.poseStartedAt = performance.now()
    }
    this.invalidate()
  }

  private stepCamera(now: number, dt: number) {
    let busy = false
    if (Number.isFinite(this.poseStartedAt)) {
      const progress = Math.min(1, (now - this.poseStartedAt) / CAMERA_DURATION)
      const t = easeOutQuart(progress)
      const from = this.poseFrom
      const to = this.poseTo
      this.pose = {
        x: from.x + (to.x - from.x) * t,
        y: from.y + (to.y - from.y) * t,
        z: from.z + (to.z - from.z) * t,
        distance: from.distance + (to.distance - from.distance) * t,
        shift: from.shift + (to.shift - from.shift) * t,
        shiftY: from.shiftY + (to.shiftY - from.shiftY) * t,
      }
      if (progress >= 1)
        this.poseStartedAt = -Infinity
      busy = progress < 1
    }
    const orbit = this.orbit
    const view = this.view
    if (this.options.reducedMotion) {
      orbit.yaw = orbit.targetYaw
      orbit.pitch = orbit.targetPitch
      Object.assign(view, { x: view.targetX, z: view.targetZ, zoom: view.targetZoom })
    }
    else {
      orbit.yaw = approach(orbit.yaw, orbit.targetYaw, dt, 9)
      orbit.pitch = approach(orbit.pitch, orbit.targetPitch, dt, 9)
      view.x = approach(view.x, view.targetX, dt, 14)
      view.z = approach(view.z, view.targetZ, dt, 14)
      view.zoom = approach(view.zoom, view.targetZoom, dt, 12)
      busy = busy || Math.abs(orbit.yaw - orbit.targetYaw) > 0.0005 || Math.abs(orbit.pitch - orbit.targetPitch) > 0.0005
        || Math.abs(view.x - view.targetX) > 0.001 || Math.abs(view.z - view.targetZ) > 0.001 || Math.abs(view.zoom - view.targetZoom) > 0.0005
    }
    if (this.insideMaster) {
      eyeCamera(THREE, this, this.bedroomView)
      return busy
    }
    this.camera.fov = FOV
    this.camera.near = .5
    const yaw = this.baseYaw + orbit.yaw
    const pitch = this.basePitch + orbit.pitch
    const x = this.pose.x + view.x
    const z = this.pose.z + view.z
    const { y, shift } = this.pose
    const distance = this.pose.distance * view.zoom
    this.camera.position.set(
      x + Math.sin(yaw) * Math.cos(pitch) * distance,
      y + Math.sin(pitch) * distance,
      z + Math.cos(yaw) * Math.cos(pitch) * distance,
    )
    this.camera.lookAt(x, y, z)
    this.camera.setViewOffset(this.width, this.height, shift, this.pose.shiftY, this.width, this.height)
    return busy
  }

  // Rendering ----------------------------------------------------------------

  /** Match the canvas size in CSS pixels. */
  resize(width: number, height: number) {
    this.width = Math.max(1, width)
    this.height = Math.max(1, height)
    this.renderer.setSize(this.width, this.height, false)
    this.camera.aspect = this.width / this.height
    this.camera.updateProjectionMatrix()
    this.reframe(true)
  }

  /** Stop rendering while hidden. */
  setPaused(paused: boolean) {
    this.paused = paused
    if (!paused)
      this.invalidate()
  }

  /** Request a frame. */
  invalidate() {
    if (this.frame || this.disposed || this.paused)
      return
    this.frame = requestAnimationFrame(this.loop)
  }

  private loop = (now: number) => {
    this.frame = 0
    if (this.disposed || this.paused)
      return
    const dt = this.last ? Math.min(0.05, (now - this.last) / 1000) : 1 / 60
    this.last = now
    const time = now / 1000
    let busy = this.stepCamera(now, dt)
    const wallsChanged = this.updateWallVisibility()
    busy = this.stepPhase(now) || busy
    busy = this.stepDevices(dt, time) || busy
    busy = this.stepWalk(dt, time) || busy
    for (const [doorId, door] of this.doors) {
      const wasOpen = (door.getOpenFraction?.() ?? 0) >= DOOR_OPEN_THRESHOLD
      busy = door.step(dt, this.options.reducedMotion) || busy
      if (wasOpen
        && (door.getOpenFraction?.() ?? 0) < DOOR_OPEN_THRESHOLD
        && this.walkActive
        && this.walkPosture === 'stand'
        && !this.canSafelyCloseDoor(doorId)) {
        door.toggle()
        busy = true
      }
    }
    if (this.walkSpace && this.baseColliderKey() !== this.lastBaseColliderKey) {
      this.walkSpace = null
      if (this.walkActive && this.walkPosture === 'stand')
        busy = true
    }
    else if (this.walkSpace && this.lastBedColliderKey !== '' && this.bedColliderKey() !== this.lastBedColliderKey) {
      this.lastBedColliderKey = ''
      if (this.walkActive && this.walkPosture === 'stand')
        busy = true
    }
    if (Math.abs(this.smartBedFraction - this.smartBedTarget) > 0.002) {
      this.smartBedFraction = this.options.reducedMotion
        ? this.smartBedTarget
        : approach(this.smartBedFraction, this.smartBedTarget, dt, 2.8)
      if (Math.abs(this.smartBedFraction - this.smartBedTarget) <= 0.002)
        this.smartBedFraction = this.smartBedTarget
      this.setSmartBedFraction?.(this.smartBedFraction)
      if (this.smartBedFraction === this.smartBedTarget)
        this.lastBedColliderKey = ''
      busy = busy || this.smartBedFraction !== this.smartBedTarget
    }
    const masterBedObj = this.furnitureObjects.get(SMART_BED_SPEC.bedId)
    const masterBedVisible = !masterBedObj || isShown(masterBedObj)
    busy = busy || Boolean(masterBedVisible && this.masterDuvetSim && !this.masterDuvetSim.asleep)
    const video = this.televisionTexture?.image as HTMLVideoElement | undefined
    busy = busy || Boolean(video && !video.requestVideoFrameCallback && !video.paused)
    const pulsing = this.editing && Boolean(this.drag ?? this.selected)
    const deviceAmbient = [...this.devices.values()].some(entry => entry.holder.visible && entry.model.ambient?.())
    const ambient = !this.options.reducedMotion && (this.ticks.length > 0 || pulsing || (this.showResident && !!this.resident) || Boolean(this.weatherField) || deviceAmbient)
    if (this.weatherField)
      this.weatherDt = Math.min(0.1, this.weatherDt + dt)
    // Ambient motion alone runs at a calmer 30 fps.
    if (busy || wallsChanged || !ambient || now - this.lastRender > 32) {
      if (ambient) {
        for (const tick of this.ticks)
          tick(time)
      }
      this.weatherField?.update(this.weatherDt || dt, time, this.options.reducedMotion)
      this.weatherDt = 0
      if (this.decor && this.theme === 'christmas')
        this.decor.update(dt, time, this.options.reducedMotion)
      if (this.editing)
        this.styleSurfaceOverlays(time)
      this.stepResident(time)
      if (this.masterDuvetSim) {
        if (masterBedVisible) {
          if (!this.wasMasterBedVisible)
            this.masterDuvetSim.refresh()
          const duvetBusy = this.masterDuvetSim.step({
            dt,
            smartBedFraction: this.smartBedFraction,
            tuckAmount: this.masterDuvetTuck,
            residentBody: this.masterResidentOnBed ? this.masterResidentBody : null,
            reducedMotion: this.options.reducedMotion,
          })
          const settledVersion = this.masterDuvetSim.settledVersion
          if (settledVersion !== this.lastDuvetSettledVersion) {
            this.lastDuvetSettledVersion = settledVersion
            this.lastBedColliderKey = ''
          }
          busy = busy || duvetBusy
        }
        this.wasMasterBedVisible = masterBedVisible
      }
      this.renderer.render(this.scene, this.camera)
      this.lastRender = now
      this.project()
    }
    if ((busy || ambient) && !this.frame)
      this.frame = requestAnimationFrame(this.loop)
    else if (!busy && !ambient)
      this.last = 0
  }

  private project() {
    const callback = this.options.onProject
    if (!callback)
      return
    const anchors: ScreenAnchor[] = []
    const vector = new THREE.Vector3()
    for (const [id, entry] of this.devices) {
      if (!entry.holder.visible) {
        anchors.push({ id, x: 0, y: 0, visible: false })
        continue
      }
      vector.copy(entry.model.anchor)
      entry.model.object.localToWorld(vector)
      vector.project(this.camera)
      anchors.push({
        id,
        x: (vector.x + 1) / 2 * this.width,
        y: (1 - vector.y) / 2 * this.height,
        visible: vector.z < 1 && Math.abs(vector.x) < 1.05 && Math.abs(vector.y) < 1.05,
      })
    }
    callback(anchors)
  }

  private canSafelyCloseDoor(id: string): boolean {
    if (!this.home)
      return true
    const space = this.ensureWalkSpace()
    if (!space)
      return true
    this.syncDynamicColliders(space)
    const syntheticDoors = new Map<string, { getOpenFraction: () => number }>()
    for (const [doorId, door] of this.doors)
      syntheticDoors.set(doorId, { getOpenFraction: () => (doorId === id ? 0 : (door.getOpenFraction?.() ?? 0)) })
    const closedSpace: WalkSpace = {
      ...space,
      grid: null,
      colliders: space.colliders
        .filter(c => c.kind !== 'door')
        .concat(buildDoorColliders(this.home, syntheticDoors, space.restrictRoomId)),
      dynamicColliders: space.dynamicColliders,
    }
    return isWalkable(closedSpace, this.walkPos.x, this.walkPos.z, RESIDENT_RADIUS - 0.004, this.walkY, true, this.walkGrounded)
      || recoverValidPosition(closedSpace, this.walkPos.x, this.walkPos.z, this.walkY, this.walkGrounded, true) !== null
  }

  toggleDoor(id: string) {
    const handle = this.doors.get(id)
    if (!handle)
      return
    if ((handle.getOpenFraction?.() ?? 0) >= DOOR_OPEN_THRESHOLD && this.walkActive && this.walkPosture === 'stand' && !this.canSafelyCloseDoor(id))
      return
    handle.toggle()
    this.invalidate()
  }

  /**
   * Find what lies under a point of the canvas.
   *
   * @param x - Canvas x in CSS pixels
   * @param y - Canvas y in CSS pixels
   * @returns The device, door or movable piece of furniture under the point, and the room it falls in
   */
  pick(x: number, y: number): { doorId?: string, lightZone?: Zone, deviceId: DeviceKind | null, furnitureId: string | null, roomId: string | null, resident?: boolean } {
    const pointer = new THREE.Vector2(x / this.width * 2 - 1, -(y / this.height) * 2 + 1)
    this.raycaster.setFromCamera(pointer, this.camera)
    const residentRoot = !this.editing && this.showResident && this.resident?.root.visible ? this.resident.root : null
    const targets: THREE.Object3D[] = residentRoot
      ? [residentRoot, this.deviceRoot, this.furnitureRoot, this.templateRoot]
      : [this.deviceRoot, this.furnitureRoot, this.templateRoot]
    // Raycasting ignores visibility; skip devices hidden because they are not placed.
    const first = this.raycaster.intersectObjects(targets, true).find(item => isShown(item.object)
      && this.renderer.clippingPlanes.every(plane => plane.distanceToPoint(item.point) >= 0))
    if (!first || !this.template)
      return { deviceId: null, furnitureId: null, roomId: null }
    if (residentRoot) {
      let node: THREE.Object3D | null = first.object
      while (node) {
        if (node === residentRoot)
          return { deviceId: null, furnitureId: null, roomId: roomAt(this.template, first.point), resident: true }
        node = node.parent
      }
    }
    const owner = (object: THREE.Object3D) => {
      let node: THREE.Object3D | null = object
      while (node && !node.userData.deviceId && !node.userData.furnitureId && !node.userData.doorId && !node.userData.lightZone)
        node = node.parent
      return node
    }
    let picked = owner(first.object)
    // Rugs lie under tables and sofas: a press on the rug just beside one
    // means the piece, which is what people reach for.
    if (picked?.userData.flat && this.home) {
      const near = this.home.furniture.find((item) => {
        const bounds = item.kind !== 'rug' && item.roomId === picked!.userData.roomId && isMovableFurniture(item) ? furnitureFootprint(item) : null
        const reach = 0.15
        return bounds && first.point.x > bounds.x0 - reach && first.point.x < bounds.x1 + reach && first.point.z > bounds.z0 - reach && first.point.z < bounds.z1 + reach
      })
      if (near)
        picked = this.furnitureObjects.get(near.id) ?? picked
    }
    if (this.editing && picked?.userData.deviceId==='television' && this.furnitureObjects.has('home-tv-cart') && this.placements.some(p=>p.deviceId==='television'&&p.surfaceId==='home-bedroom-a-wall'))
      return {deviceId:null,furnitureId:'home-tv-cart',roomId:roomAt(this.template,first.point)}
    return {
      doorId: picked?.userData.doorId,
      lightZone: picked?.userData.lightZone as Zone | undefined,
      deviceId: (picked?.userData.deviceId as DeviceKind | undefined) ?? null,
      furnitureId: (picked?.userData.furnitureId as string | undefined) ?? null,
      roomId: roomAt(this.template, first.point),
    }
  }

  dispose() {
    this.disposed = true
    cancelAnimationFrame(this.frame)
    this.setTelevisionVideo(null)
    this.updateRouteDispose()
    this.templateKit.dispose()
    this.furnitureKit.dispose()
    this.overlayKit.dispose()
    for (const child of this.footprint.children)
      (child as THREE.Mesh).geometry.dispose()
    this.deviceKit.dispose()
    this.decorKit.dispose()
    this.weatherKit.dispose()
    this.resident?.dispose()
    this.renderer.dispose()
    if (!this.renderer.getContext().isContextLost())
      this.renderer.forceContextLoss()
  }

  private updateRouteDispose() {
    if (!this.route)
      return
    this.route.geometry.dispose()
    ;(this.route.material as THREE.Material).dispose()
    this.route = null
  }
}
