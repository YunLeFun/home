import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import type { LocalModelFormat, LocalModelStats } from '~/types'

export interface LocalModelScene3DOptions {
  canvas: HTMLCanvasElement
  reducedMotion: boolean
  onCameraMove?: (moved: boolean) => void
}

const TARGET_SPAN = 6

function disposeObjectTree(
  root: THREE.Object3D,
  exclude?: { materials?: ReadonlySet<THREE.Material>, textures?: ReadonlySet<THREE.Texture> },
): void {
  const geometries = new Set<THREE.BufferGeometry>()
  const materials = new Set<THREE.Material>()
  const textures = new Set<THREE.Texture>()

  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.Line || obj instanceof THREE.Points) {
      geometries.add(obj.geometry)
      const list = Array.isArray(obj.material) ? obj.material : [obj.material]
      for (const material of list) {
        if (!material)
          continue
        if (!exclude?.materials?.has(material))
          materials.add(material)
        for (const value of Object.values(material)) {
          if (value instanceof THREE.Texture && !exclude?.textures?.has(value))
            textures.add(value)
        }
      }
    }
  })

  textures.forEach(texture => texture.dispose())
  materials.forEach(material => material.dispose())
  geometries.forEach(geometry => geometry.dispose())
}

function createShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 128
  canvas.height = 128
  const context = canvas.getContext('2d')!
  const gradient = context.createRadialGradient(64, 64, 0, 64, 64, 64)
  gradient.addColorStop(0, 'rgba(30, 50, 80, 0.3)')
  gradient.addColorStop(1, 'rgba(30, 50, 80, 0)')
  context.fillStyle = gradient
  context.fillRect(0, 0, 128, 128)
  return new THREE.CanvasTexture(canvas)
}

export class LocalModelScene3D {
  readonly renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private camera = new THREE.PerspectiveCamera(34, 2, 0.1, 120)
  private controls: OrbitControls
  private pmremGenerator: THREE.PMREMGenerator
  private envTarget: THREE.WebGLRenderTarget
  private hemi = new THREE.HemisphereLight('#f1f6ff', '#e6d2b3', 1.45)
  private sun = new THREE.DirectionalLight('#fff2dc', 2.05)
  private fill = new THREE.DirectionalLight('#cfe2ff', 0.55)
  private modelGroup = new THREE.Group()
  private plinthGroup = new THREE.Group()
  private plinthMaterial: THREE.MeshStandardMaterial
  private plinthEdgeMaterial: THREE.MeshStandardMaterial
  private shadowTexture: THREE.CanvasTexture
  private mixer: THREE.AnimationMixer | null = null
  private action: THREE.AnimationAction | null = null
  private defaultCameraPos = new THREE.Vector3(6.2, 4.6, 6.2)
  private defaultTarget = new THREE.Vector3(0, 1.1, 0)
  private options: LocalModelScene3DOptions
  private rafId: number | null = null
  private dirty = true
  private paused = false
  private disposed = false
  private autoRotate = false
  private playing = true
  private hasAnimations = false
  private lastTick = 0
  private moved = false

  constructor(options: LocalModelScene3DOptions) {
    this.options = options
    this.renderer = new THREE.WebGLRenderer({
      canvas: options.canvas,
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    })
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.05
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))

    this.pmremGenerator = new THREE.PMREMGenerator(this.renderer)
    const roomEnv = new RoomEnvironment()
    this.envTarget = this.pmremGenerator.fromScene(roomEnv, 0.04)
    roomEnv.dispose()
    this.scene.environment = this.envTarget.texture
    this.scene.environmentIntensity = 0.55

    this.hemi.position.set(0, 12, 0)
    this.sun.position.set(7.5, 11, 6.5)
    this.sun.castShadow = true
    this.sun.shadow.mapSize.set(512, 512)
    this.sun.shadow.camera.near = 1
    this.sun.shadow.camera.far = 30
    this.sun.shadow.camera.left = -6
    this.sun.shadow.camera.right = 6
    this.sun.shadow.camera.top = 6
    this.sun.shadow.camera.bottom = -6
    this.sun.shadow.bias = -0.0005
    this.fill.position.set(-7, 5, -6)

    this.scene.add(this.hemi, this.sun, this.fill, this.plinthGroup, this.modelGroup)

    this.plinthMaterial = new THREE.MeshStandardMaterial({ color: '#f4ece0', roughness: 0.72 })
    this.plinthEdgeMaterial = new THREE.MeshStandardMaterial({ color: '#e2d6c4', roughness: 0.74 })
    this.shadowTexture = createShadowTexture()

    this.controls = new OrbitControls(this.camera, options.canvas)
    this.controls.enableDamping = !options.reducedMotion
    this.controls.dampingFactor = 0.08
    this.controls.maxPolarAngle = Math.PI * 0.495
    this.controls.minDistance = 1.6
    this.controls.maxDistance = 24
    this.controls.autoRotateSpeed = 1.4
    this.controls.addEventListener('change', () => {
      const moved = this.camera.position.distanceTo(this.defaultCameraPos) > 0.08
        || this.controls.target.distanceTo(this.defaultTarget) > 0.08
      if (moved !== this.moved) {
        this.moved = moved
        this.options.onCameraMove?.(moved)
      }
      this.invalidate()
    })

    this.buildPlinth(6.6, 6.6)
    this.setPhase('day')
  }

  private clearPlinth(): void {
    disposeObjectTree(this.plinthGroup, {
      materials: new Set<THREE.Material>([this.plinthMaterial, this.plinthEdgeMaterial]),
      textures: new Set<THREE.Texture>([this.shadowTexture]),
    })
    this.plinthGroup.clear()
  }

  private buildPlinth(spanX: number, spanZ: number): void {
    this.clearPlinth()
    const w = Math.max(4.4, spanX + 0.9)
    const d = Math.max(4.4, spanZ + 0.9)

    const topGeo = new RoundedBoxGeometry(w, 0.3, d, 3, 0.14)
    const topMesh = new THREE.Mesh(topGeo, this.plinthMaterial)
    topMesh.position.set(0, -0.15, 0)
    topMesh.receiveShadow = true

    const edgeGeo = new RoundedBoxGeometry(w + 0.06, 0.06, d + 0.06, 2, 0.03)
    const edgeMesh = new THREE.Mesh(edgeGeo, this.plinthEdgeMaterial)
    edgeMesh.position.set(0, -0.3, 0)

    const shadowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(w + 3.2, d + 3.2),
      new THREE.MeshBasicMaterial({ map: this.shadowTexture, transparent: true, depthWrite: false }),
    )
    shadowPlane.rotation.x = -Math.PI / 2
    shadowPlane.position.set(0.2, -0.34, 0.2)

    this.plinthGroup.add(topMesh, edgeMesh, shadowPlane)
  }

  async loadBuffer(buffer: ArrayBuffer, format: LocalModelFormat): Promise<LocalModelStats> {
    this.clearModel()

    const loader = new GLTFLoader()
    loader.setMeshoptDecoder(MeshoptDecoder)
    const input = format === 'glb' ? buffer : new TextDecoder().decode(buffer)
    const gltf = await loader.parseAsync(input, '')

    const rawScene = gltf.scene || gltf.scenes[0]
    if (!rawScene)
      throw new Error('模型中未检测到可显示的 3D 网格')

    let meshes = 0
    let triangles = 0
    rawScene.traverse((obj) => {
      if (obj instanceof THREE.SkinnedMesh)
        obj.frustumCulled = false
      if (obj instanceof THREE.Mesh) {
        meshes += 1
        obj.castShadow = true
        obj.receiveShadow = true
        const geo = obj.geometry
        if (geo.index)
          triangles += Math.round(geo.index.count / 3)
        else if (geo.attributes.position)
          triangles += Math.round(geo.attributes.position.count / 3)
      }
    })

    if (meshes === 0) {
      disposeObjectTree(rawScene)
      throw new Error('模型中未检测到可显示的 3D 网格')
    }

    rawScene.updateMatrixWorld(true)
    const box = new THREE.Box3().setFromObject(rawScene)
    const size = box.getSize(new THREE.Vector3())
    const center = box.getCenter(new THREE.Vector3())
    const maxDim = Math.max(size.x, size.y, size.z)

    if (!Number.isFinite(maxDim) || maxDim <= 0) {
      disposeObjectTree(rawScene)
      throw new Error('模型包围盒为空，无法计算尺寸')
    }

    const scale = TARGET_SPAN / maxDim
    rawScene.scale.multiplyScalar(scale)
    rawScene.position.set(
      -center.x * scale,
      -box.min.y * scale,
      -center.z * scale,
    )
    rawScene.updateMatrixWorld(true)

    const normBox = new THREE.Box3().setFromObject(rawScene)
    const normSize = normBox.getSize(new THREE.Vector3())

    this.modelGroup.add(rawScene)
    this.buildPlinth(normSize.x, normSize.z)

    if (gltf.animations.length > 0) {
      this.mixer = new THREE.AnimationMixer(rawScene)
      this.action = this.mixer.clipAction(gltf.animations[0]!)
      this.action.play()
      this.action.paused = !this.playing || this.options.reducedMotion
      this.hasAnimations = true
    }
    else {
      this.hasAnimations = false
    }

    const radius = Math.max(normSize.x, normSize.y, normSize.z, 2)
    this.defaultTarget.set(0, Math.max(0.4, normSize.y * 0.42), 0)
    this.defaultCameraPos.set(radius * 1.12, Math.max(2.4, normSize.y * 1.08 + 1.8), radius * 1.24)
    this.controls.target.copy(this.defaultTarget)
    this.camera.position.copy(this.defaultCameraPos)
    this.camera.lookAt(this.defaultTarget)
    this.controls.update()
    this.moved = false
    this.options.onCameraMove?.(false)
    this.lastTick = performance.now()
    this.invalidate()

    return {
      meshes,
      triangles,
      animations: gltf.animations.length,
      dimensions: {
        w: Math.round(size.x * 100) / 100,
        h: Math.round(size.y * 100) / 100,
        d: Math.round(size.z * 100) / 100,
      },
    }
  }

  private clearModel(): void {
    if (this.mixer) {
      this.mixer.stopAllAction()
      this.mixer.uncacheRoot(this.modelGroup)
      this.mixer = null
      this.action = null
    }
    disposeObjectTree(this.modelGroup)
    this.modelGroup.clear()
    this.hasAnimations = false
  }

  setPhase(phase: 'day' | 'night'): void {
    if (phase === 'night') {
      this.hemi.color.set('#8aa4d6')
      this.hemi.groundColor.set('#313850')
      this.hemi.intensity = 0.85
      this.sun.color.set('#bfd4ff')
      this.sun.intensity = 1.05
      this.fill.intensity = 0.45
      this.scene.environmentIntensity = 0.42
      this.renderer.toneMappingExposure = 0.96
      this.plinthMaterial.color.set('#223247')
      this.plinthEdgeMaterial.color.set('#1a2739')
    }
    else {
      this.hemi.color.set('#f1f6ff')
      this.hemi.groundColor.set('#e6d2b3')
      this.hemi.intensity = 1.48
      this.sun.color.set('#fff2dc')
      this.sun.intensity = 2.05
      this.fill.intensity = 0.55
      this.scene.environmentIntensity = 0.58
      this.renderer.toneMappingExposure = 1.06
      this.plinthMaterial.color.set('#f4ece0')
      this.plinthEdgeMaterial.color.set('#e2d6c4')
    }
    this.invalidate()
  }

  setShowPlinth(visible: boolean): void {
    this.plinthGroup.visible = visible
    this.invalidate()
  }

  setAutoRotate(enabled: boolean): void {
    this.autoRotate = enabled && !this.options.reducedMotion
    this.controls.autoRotate = this.autoRotate
    this.invalidate()
  }

  setPlaying(playing: boolean): void {
    this.playing = playing
    if (this.action)
      this.action.paused = !playing || this.options.reducedMotion
    this.lastTick = performance.now()
    this.invalidate()
  }

  setReducedMotion(reduced: boolean): void {
    this.options.reducedMotion = reduced
    this.controls.enableDamping = !reduced
    this.controls.autoRotate = this.autoRotate && !reduced
    if (this.action)
      this.action.paused = !this.playing || reduced
    this.invalidate()
  }

  setPaused(paused: boolean): void {
    this.paused = paused
    if (!paused) {
      this.lastTick = performance.now()
      this.invalidate()
    }
    else if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId)
      this.rafId = null
    }
  }

  resetView(): void {
    this.controls.target.copy(this.defaultTarget)
    this.camera.position.copy(this.defaultCameraPos)
    this.controls.update()
    this.moved = false
    this.options.onCameraMove?.(false)
    this.invalidate()
  }

  resize(width: number, height: number): void {
    if (width <= 0 || height <= 0)
      return
    this.camera.aspect = width / height
    this.camera.updateProjectionMatrix()
    this.renderer.setSize(width, height, false)
    this.invalidate()
  }

  invalidate(): void {
    this.dirty = true
    if (this.disposed || this.paused || this.rafId !== null)
      return
    this.rafId = requestAnimationFrame(this.tick)
  }

  private tick = (now: number): void => {
    this.rafId = null
    if (this.disposed || this.paused)
      return

    const dt = Math.min(0.1, Math.max(0, (now - this.lastTick) / 1000))
    this.lastTick = now

    const animating = this.hasAnimations && this.playing && !this.options.reducedMotion
    if (animating && this.mixer)
      this.mixer.update(dt)

    const controlChanged = this.controls.update()
    if (this.dirty || controlChanged || animating || this.controls.autoRotate) {
      this.dirty = false
      this.renderer.render(this.scene, this.camera)
    }

    if (animating || this.controls.autoRotate || (this.controls.enableDamping && controlChanged))
      this.rafId = requestAnimationFrame(this.tick)
  }

  dispose(): void {
    this.disposed = true
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId)
      this.rafId = null
    }
    this.clearModel()
    this.clearPlinth()
    this.plinthMaterial.dispose()
    this.plinthEdgeMaterial.dispose()
    this.shadowTexture.dispose()
    this.controls.dispose()
    this.envTarget.dispose()
    this.pmremGenerator.dispose()
    this.renderer.dispose()
  }
}
