import * as THREE from 'three'
import type { Kit } from '../kit'

export interface SnowfieldOptions {
  /** Rectangular horizontal footprint (used for home dioramas). */
  bounds?: { x0: number, x1: number, z0: number, z1: number }
  /** Circular horizontal footprint (used for studio turntables). */
  radial?: { minRadius: number, maxRadius: number }
  /** Vertical ceiling height in metres where flakes wrap back to the top. */
  height: number
  count?: number
  size?: number
  opacity?: number
  minSpeed?: number
  maxSpeed?: number
  /** Horizontal drift amplitude in metres. */
  sway?: number
}

export interface ParticleField {
  object: THREE.Points | THREE.LineSegments
  update: (dt: number, time: number, reducedMotion: boolean) => void
}

/** Soft radial snowflake sprite texture, tracked by `kit`. Safe in SSR/Node. */
export function createSnowflakeTexture(kit: Kit) {
  if (typeof document === 'undefined')
    return null
  return kit.canvasTexture(48, 48, (ctx) => {
    const gradient = ctx.createRadialGradient(24, 24, 0, 24, 24, 24)
    gradient.addColorStop(0, '#ffffff')
    gradient.addColorStop(0.4, '#ffffffed')
    gradient.addColorStop(1, '#ffffff00')
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, 48, 48)
  })
}

/**
 * Reusable drifting 3D snowfield with raycasting disabled so scene interaction
 * is never blocked. Supports rectangular rooms and circular studio stages.
 */
export function createSnowfield(kit: Kit, options: SnowfieldOptions): ParticleField {
  const count = options.count ?? 204
  const minSpeed = options.minSpeed ?? 0.14
  const maxSpeed = options.maxSpeed ?? 0.34
  const sway = options.sway ?? 0.155
  const { height } = options
  const map = createSnowflakeTexture(kit)

  const flakes = Array.from({ length: count }, () => {
    let x: number
    let z: number
    if (options.radial) {
      const angle = Math.random() * Math.PI * 2
      const radius = THREE.MathUtils.randFloat(options.radial.minRadius, options.radial.maxRadius)
      x = Math.cos(angle) * radius
      z = Math.sin(angle) * radius
    }
    else {
      const b = options.bounds ?? { x0: -2, x1: 2, z0: -2, z1: 2 }
      x = THREE.MathUtils.randFloat(b.x0, b.x1)
      z = THREE.MathUtils.randFloat(b.z0, b.z1)
    }
    return {
      x,
      y: Math.random() * height,
      z,
      speed: THREE.MathUtils.randFloat(minSpeed, maxSpeed),
    }
  })

  const geometry = kit.track(new THREE.BufferGeometry())
  const positions = new THREE.BufferAttribute(new Float32Array(3 * flakes.length), 3).setUsage(THREE.DynamicDrawUsage)
  geometry.setAttribute('position', positions)

  const material = kit.track(new THREE.PointsMaterial({
    size: options.size ?? 0.082,
    map,
    transparent: true,
    opacity: options.opacity ?? 0.87,
    depthWrite: false,
  }))

  const object = new THREE.Points(geometry, material)
  object.name = 'Snowfield'
  object.frustumCulled = false
  object.raycast = () => {}

  function update(dt: number, time: number, reducedMotion: boolean) {
    if (reducedMotion)
      return
    for (let i = 0; i < flakes.length; i++) {
      const flake = flakes[i]!
      flake.y -= dt * flake.speed
      if (flake.y < 0)
        flake.y += height * Math.ceil(-flake.y / height)
      const phase = i * 2.4 + time * (0.38 + flake.speed)
      positions.setXYZ(
        i,
        flake.x + sway * Math.sin(phase),
        flake.y,
        flake.z + sway * 0.55 * Math.cos(phase),
      )
    }
    positions.needsUpdate = true
  }

  update(0, 0, false)
  return { object, update }
}

export interface RainfieldOptions {
  bounds: { x0: number, x1: number, z0: number, z1: number }
  height: number
  count?: number
  opacity?: number
}

export function createRainfield(kit: Kit, options: RainfieldOptions): ParticleField {
  const { bounds, height, count = 220, opacity = 0.42 } = options
  const drops = Array.from({ length: count }, () => ({
    x: THREE.MathUtils.randFloat(bounds.x0, bounds.x1),
    y: Math.random() * height,
    z: THREE.MathUtils.randFloat(bounds.z0, bounds.z1),
    speed: THREE.MathUtils.randFloat(3.2, 4.8),
  }))
  const geometry = kit.track(new THREE.BufferGeometry())
  const positions = new THREE.Float32BufferAttribute(count * 6, 3).setUsage(THREE.DynamicDrawUsage)
  geometry.setAttribute('position', positions)
  const material = kit.track(new THREE.LineBasicMaterial({
    color: '#cfe4f8',
    transparent: true,
    opacity,
    depthWrite: false,
  }))
  const object = new THREE.LineSegments(geometry, material)
  object.name = 'Rainfield'
  object.frustumCulled = false
  object.raycast = () => {}

  function update(dt: number, _time: number, reducedMotion: boolean) {
    if (reducedMotion)
      return
    for (let i = 0; i < drops.length; i++) {
      const drop = drops[i]!
      const distance = dt * drop.speed
      drop.y -= distance
      drop.x -= distance * (0.055 / 0.32)
      if (drop.y < 0)
        drop.y += height * Math.ceil(-drop.y / height)
      if (drop.x < bounds.x0)
        drop.x += bounds.x1 - bounds.x0
      positions.setXYZ(2 * i, drop.x, drop.y, drop.z)
      positions.setXYZ(2 * i + 1, drop.x - 0.055, drop.y - 0.32, drop.z)
    }
    positions.needsUpdate = true
  }

  update(0, 0, false)
  return { object, update }
}
