import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { BALCONY_DOOR } from '~/constants/furniture'
import type { BuiltFurniture } from './furniture'
import type { Kit } from './kit'

// A repeating cell with a warp and a weft. Mipmaps average the threads into
// a dark veil at room scale without aliasing as the camera orbits.
function screenMaterial(kit: Kit, width: number, height: number) {
  const pixels = new Uint8Array(8 * 8 * 4).fill(255)
  for (let i = 0; i < 64; i++)
    pixels[i * 4 + 3] = i % 8 < 2 || i < 16 ? 255 : 0
  const weave = kit.track(new THREE.DataTexture(pixels, 8, 8))
  weave.wrapS = weave.wrapT = THREE.RepeatWrapping
  weave.repeat.set(width / 0.003, height / 0.003)
  weave.magFilter = THREE.LinearFilter
  weave.minFilter = THREE.LinearMipmapLinearFilter
  weave.generateMipmaps = true
  weave.needsUpdate = true
  return kit.material('#14191e', { map: weave, side: THREE.DoubleSide, transparent: true, opacity: 0.92 })
}

type Bar = [x: number, y: number, z: number, width: number, height: number, depth: number]

export function buildBalconyDoor(kit: Kit): BuiltFurniture {
  const { size: { w, h, d }, jamb, leafWidth } = BALCONY_DOOR
  const object = new THREE.Group()
  const aluminium = kit.material('#292f36', { metalness: 0.38, roughness: 0.36 })
  const rubber = kit.material('#12161b', { roughness: 0.86 })
  const silver = kit.material('#d4d7d8', { metalness: 0.52, roughness: 0.32 })
  const brushed = kit.track(new THREE.MeshPhysicalMaterial({
    color: '#dadcde', metalness: 0.52, roughness: 0.34, anisotropy: 0.55, anisotropyRotation: Math.PI / 2,
  }))
  const glass = kit.ownMaterial('#a3c1cd', { side: THREE.DoubleSide, transparent: true, opacity: 0.17, roughness: 0.1 })
  const stile = 0.062
  const bottom = 0.017
  const top = h - 0.042
  const paneHeight = top - bottom - 2 * stile
  const screenWidth = 0.79
  const screen = screenMaterial(kit, screenWidth - 2 * stile, paneHeight)
  glass.depthWrite = screen.depthWrite = false
  glass.forceSinglePass = screen.forceSinglePass = true

  // Batch profiles that move together. A small bevel catches light along the
  // edges of the dark extrusions, including where two stiles overlap.
  function profiles(name: string, bars: Bar[], material = aluminium) {
    const geometry = kit.custom(`balcony-door:${name}`, () => mergeGeometries(bars.map(([x, y, z, width, height, depth]) =>
      new RoundedBoxGeometry(width, height, depth, 1, 0.0015).translate(x, y, z))))
    const mesh = kit.mesh(geometry, material)
    mesh.name = name
    return mesh
  }

  // The curtain folds reach 40.5 mm from the wall centre on the -Z side.
  const inner = w - 2 * jamb
  const pitch = 0.025
  const tracks = [-pitch, 0, pitch]
  object.add(
    profiles('outer-frame', [
      [-(w - jamb) / 2, h / 2, 0, jamb, h, d],
      [(w - jamb) / 2, h / 2, 0, jamb, h, d],
      [0, h - 0.016, 0, inner, 0.032, d],
      [0, 0.005, 0, inner, 0.01, d],
    ]),
    profiles('bottom-tracks', tracks.map(z => [0, 0.0135, z, inner, 0.007, 0.006]), silver),
    profiles('top-tracks', tracks.map(z => [0, h - 0.037, z, inner, 0.01, 0.008])),
  )

  // Flush silver escutcheon with an actual finger recess exposing the dark
  // stile behind it. Both faces clear the adjacent track even when stacked.
  const pull = kit.custom('balcony-door:pull', () => {
    const plate = new THREE.Shape()
    plate.moveTo(-0.015, -0.1).lineTo(0.015, -0.1).lineTo(0.015, 0.1).lineTo(-0.015, 0.1).closePath()
    const slot = new THREE.Path()
    slot.moveTo(-0.008, -0.04).lineTo(-0.008, 0.04).lineTo(0.008, 0.04).lineTo(0.008, -0.04).closePath()
    plate.holes.push(slot)
    return new THREE.ExtrudeGeometry(plate, { depth: 0.001, bevelThickness: 0.0006, bevelSize: 0.0006, bevelSegments: 2 })
  })

  function leaf(name: string, x: number, z: number, pulls: number[], meshScreen = false) {
    const group = new THREE.Group()
    group.name = name
    group.position.set(x, 0, z)
    const width = meshScreen ? screenWidth : leafWidth
    const clear = width - 2 * stile
    const edge = (width - stile) / 2
    const mid = (top + bottom) / 2
    const depth = meshScreen ? 0.014 : 0.018
    group.add(profiles(meshScreen ? 'screen-frame' : 'glass-frame', [
      [-edge, mid, 0, stile, top - bottom, depth],
      [edge, mid, 0, stile, top - bottom, depth],
      [0, top - stile / 2, 0, clear, stile, depth],
      [0, bottom + stile / 2, 0, clear, stile, depth],
    ]))
    if (meshScreen)
      group.add(profiles('screen-crossbar', [[0, 1.055, 0, clear, 0.045, depth]]))
    const seal = meshScreen ? 0 : 0.006
    if (seal) {
      group.add(profiles('glazing-seal', [
        [-(clear - seal) / 2, mid, 0, seal, paneHeight, 0.012],
        [(clear - seal) / 2, mid, 0, seal, paneHeight, 0.012],
        [0, mid + (paneHeight - seal) / 2, 0, clear - 2 * seal, seal, 0.012],
        [0, mid - (paneHeight - seal) / 2, 0, clear - 2 * seal, seal, 0.012],
      ], rubber))
    }
    const pane = kit.mesh(kit.plane(clear - 2 * seal, paneHeight - 2 * seal), meshScreen ? screen : glass, 0, mid, 0, false)
    pane.name = meshScreen ? 'woven-screen' : 'tempered-glass'
    group.add(pane)
    for (const side of pulls) {
      for (const face of [-1, 1]) {
        const handle = kit.mesh(pull, brushed, side * edge, 1.01, face * (depth / 2 + 0.0006))
        handle.name = 'recessed-pull'
        if (face < 0)
          handle.rotation.y = Math.PI
        group.add(handle)
      }
    }
    object.add(group)
    return group
  }

  // Looking south from the lounge, +X is left. The outer panes share the
  // back rail. The centre stacks left and the flyscreen parks on the right.
  const offset = (inner - leafWidth) / 2
  leaf('left-glass', offset, pitch, [-1, 1])
  leaf('right-glass', -offset, pitch, [-1])
  const centre = leaf('centre-glass', offset, 0, [-1, 1])
  const parked = -offset + (leafWidth - screenWidth) / 2
  // Align the screen's leading stile with the centre pull when closed.
  const screenClosed = -(leafWidth + screenWidth) / 2 + stile
  const flyscreen = leaf('right-screen', parked, -pitch, [1], true)
  let open = true
  let progress = 1
  return {
    object,
    door: {
      toggle() { open = !open },
      getOpenFraction() { return progress },
      step(dt, reduced) {
        const target = open ? 1 : 0
        if (progress === target)
          return false
        progress = reduced ? target : THREE.MathUtils.clamp(progress + (open ? dt : -dt) / 0.6, 0, 1)
        const fraction = THREE.MathUtils.smoothstep(progress, 0, 1)
        centre.position.x = offset * fraction
        flyscreen.position.x = THREE.MathUtils.lerp(screenClosed, parked, fraction)
        return true
      },
    },
  }
}
