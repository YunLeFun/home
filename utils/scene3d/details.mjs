import { lounge } from './lounge.mjs'
import * as T from 'three'

// Story-specific sets. All coordinates here are local to their parent and measured in metres.
export function dressSet(view, template) {
  const kit = view.furnitureKit
  const furniture = (i) => view.furnitureObjects.get('piece-' + i)
  const root = view.furnitureRoot
  const { id } = template
  if (id === 'my-home') return lounge(T, view, kit, root, box, disk)
  if (!id.startsWith('video-home-')) return
  function box(parent, x, y, z, w, h, d, color, radius = 0.004) {
    const material = typeof color === 'string' ? kit.material(color) : color
    const obj = kit.mesh(kit.roundedBox(w, h, d, radius), material, x, y, z)
    parent.add(obj)
    return obj
  }
  function disk(parent, x, y, z, r, h, color) {
    const obj = kit.mesh(kit.cylinder(r, r, h, 32), kit.material(color), x, y, z)
    parent.add(obj)
    return obj
  }
  function tile(parent, x, y, z, w, h, yaw, size, color, grout) {
    const pixels = document.createElement('canvas')
    pixels.width = pixels.height = 128
    const g = pixels.getContext('2d')
    g.fillStyle = grout
    g.fillRect(0, 0, 128, 128)
    g.fillStyle = color
    g.fillRect(2, 2, 124, 124)
    const map = kit.track(new T.CanvasTexture(pixels))
    map.wrapS = map.wrapT = T.RepeatWrapping
    map.colorSpace = T.SRGBColorSpace
    map.repeat.set(w / size, h / size)
    const obj = kit.mesh(kit.plane(w, h), kit.material('#ffffff', { map, roughness: 0.41 }), x, y, z)
    obj.rotation.y = yaw
    parent.add(obj)
    return obj
  }
  const metallic = '#98a1a9'
  const dark = '#1a2230'
  const fill = '#faf8ef'
  const panel = '#694530'
  if (id.endsWith('01')) {
    const desk = furniture(3)
    if (!desk) return
    const chair = new T.Group()
    chair.name = 'chair'
    for (const part of desk.children.filter((obj) => obj.name !== 'ground-shadow').slice(-5)) chair.add(part)
    desk.add(chair)
    chair.position.z = -0.18
    const door = new T.Group()
    door.name = 'swing'
    door.position.set(1.1, 0, 1.86)
    box(door, 0, 1.025, -0.42, 0.044, 2.05, 0.84, '#ac754b')
    for (const y of [0.53, 1.5]) box(door, -0.026, y, -0.42, 0.014, 0.82, 0.67, '#ba865e')
    box(door, -0.07, 1, -0.7, 0.12, 0.05, 0.18, metallic)
    root.add(door)
    door.rotation.y = 1.5
    for (const z of [1, 1.86]) box(root, 1.1, 1.04, z, 0.16, 2.08, 0.046, panel)
    box(root, 1.1, 2.08, 1.43, 0.16, 0.06, 0.9, panel)
  }
  if (id.endsWith('02')) {
    const desk = furniture(4)
    if (desk) {
      desk.children[0].material = kit.material('#9b5132')
      for (const x of [-0.392, 0.392]) {
        const screen = new T.Group()
        screen.position.set(x, 1.12, -0.1)
        screen.rotation.y = -Math.sign(x) * 0.12
        desk.add(screen)
        box(screen, 0, 0, 0.031, 0.73, 0.38, 0.008, '#253447')
        box(screen, 0, -0.207, 0.033, 0.73, 0.017, 0.012, dark)
        if (x < 0) {
          box(screen, 0, 0.218, 0.055, 0.56, 0.022, 0.022, dark)
          box(screen, 0, 0.206, 0.06, 0.52, 0.006, 0.014, fill)
        }
      }
      box(desk, 0, 0.787, 0.17, 0.77, 0.011, 0.36, '#265688')
      box(desk, 0.61, 0.787, 0.17, 0.33, 0.01, 0.34, '#26394d')
      box(desk, 0, 0.803, 0.18, 0.47, 0.023, 0.15, dark)
      for (let row = 0; row < 5; row++)
        for (let col = 0; col < 15; col++)
          box(desk, (col - 7) * 0.029, 0.818, 0.124 + row * 0.029, 0.026, 0.014, 0.025, (row + col) % 7 === 0 ? '#c8c4be' : fill)
      box(desk, 0.6, 0.807, 0.17, 0.066, 0.034, 0.106, '#171b25', 0.016)
      box(desk, 0.368, 0.803, 0.02, 0.15, 0.018, 0.21, '#8196a5')
      box(desk, -0.46, 0.846, -0.04, 0.142, 0.13, 0.119, fill, 0.037)
      box(desk, -0.46, 0.825, 0.051, 0.042, 0.121, 0.116, '#e5e2de')
      box(desk, -0.4, 1.337, -0.029, 0.445, 0.006, 0.013, '#fff8d5')
      for (const y of [0.8, 0.846]) box(desk, -0.666, y, 0.148, 0.345, 0.028, 0.224, '#c6cbd1').rotation.y = 0.17
    }
    // Camera at the bathroom door looks west. The cistern and basin share its north wall.
    tile(root, -1, 0.009, 2.1, 1.6, 2.2, 0, 0.32, '#232427', '#686460').rotation.x = -Math.PI / 2
    tile(root, -1.737, 1.19, 2.1, 2.2, 2.38, Math.PI / 2, 0.44, '#bea994', '#cbbb9f')
    tile(root, -1, 1.15, 1.065, 1.6, 2.3, 0, 0.055, '#222638', '#aaa399')
    const spray = furniture(11)
    if (spray) {
      spray.children[0].visible = false
      const pipe = (coords, r, color) => {
        const path = new T.CatmullRomCurve3(coords.map((p) => new T.Vector3(...p)))
        const curve = kit.track(new T.TubeGeometry(path, 36, r, 8, false))
        root.add(kit.mesh(curve, kit.material(color)))
      }
      pipe(
        [
          [-1.61, 1.14, 2.96],
          [-1.55, 0.66, 2.96],
          [-1.55, 0.59, 2.72],
          [-1.58, 1.76, 2.96],
        ],
        0.012,
        '#555150',
      )
      pipe(
        [
          [-1.53, 1.96, 1.15],
          [-1.46, 1.95, 1.1],
          [-1.46, 0.79, 1.1],
        ],
        0.009,
        fill,
      )
      pipe(
        [
          [-1.47, 0.88, 1.1],
          [-1.59, 1.03, 1.13],
          [-1.6, 0.51, 1.12],
        ],
        0.015,
        metallic,
      )
      for (const z of [1.48, 1.74]) disk(root, -1.5, 1.63, z, 0.051, 0.034, '#454348')
      box(root, -1.64, 0.42, 1.575, 0.049, 0.828, 0.049, fill)
      box(root, -1.64, 0.86, 1.575, 0.052, 0.065, 0.052, '#265052')
      spray.children[2].visible = false
      box(root, -1.531, 1.977, 1.66, 0.37, 0.43, 1.09, fill, 0.085)
      for (const z of [1.48, 1.74]) {
        disk(root, -1.487, 1.695, z, 0.032, 0.16, metallic)
        box(root, -1.61, 1.575, z, 0.245, 0.04, 0.04, metallic)
      }
      box(root, -1.7, 0.74, 1.81, 0.091, 0.16, 0.128, metallic)
      disk(root, -1.63, 0.68, 1.812, 0.057, 0.12, fill).rotateX(Math.PI / 2)
      box(root, -1.705, 1.16, 1.64, 0.04, 0.108, 0.12, fill)
      box(root, -1.704, 1.17, 1.64, 0.045, 0.042, 0.06, dark)
      disk(root, -1.17, 0.015, 2.92, 0.057, 0.012, metallic)
    }
    const basin = furniture(13)
    if (basin) {
      basin.children[2].visible = false
      const shape = [
        [0, 0],
        [0.16, 0.001],
        [0.19, 0.035],
        [0.211, 0.139],
        [0.197, 0.14],
        [0.174, 0.046],
        [0.15, 0.025],
        [0, 0.024],
      ]
      const bowl = kit.mesh(
        kit.track(
          new T.LatheGeometry(
            shape.map((p) => new T.Vector2(...p)),
            56,
          ),
        ),
        kit.material(fill),
        0,
        0.816,
        0.025,
      )
      bowl.scale.x = 1.25
      basin.add(bowl)
    }
  }
  if (id.endsWith('03')) {
    const find = (name) => view.furnitureObjects.get(name)
    const slider = furniture(4)
    if (slider) {
      slider.clear()
      const width = template.furniture?.find((o) => o.id === 'piece-4')?.w || 2.06
      for (const y of [0.026, 2.12]) box(slider, 0, y, 0, width, 0.053, 0.134, '#432922')
      for (const sign of [-1, 1]) {
        const leaf = new T.Group()
        leaf.name = sign === -1 ? 'moving-leaf' : 'fixed-leaf'
        leaf.position.set((sign * width) / 4, 0, -sign * 0.031)
        slider.add(leaf)
        box(leaf, 0, 1.07, 0, width / 2 + 0.014, 2.066, 0.05, '#60372a')
        for (const side of [-1, 1]) {
          for (let i = 0; i < 5; i++)
            box(leaf, 0, 0.253 + i * 0.408, side * 0.026, width / 2 - 0.085, 0.4, 0.008, i % 2 ? '#774b37' : '#724331')
          box(leaf, sign * (width / 4 - 0.102), 1.02, side * 0.044, 0.05, 0.295, 0.03, '#231c1b', 0.012)
          box(leaf, sign * (width / 4 - 0.102), 1.02, side * 0.064, 0.018, 0.253, 0.016, '#b29a77')
        }
      }
    }
    const tub = furniture(7)
    if (tub) {
      tub.clear()
      const profile = [
        [0, 0],
        [0.76, 0],
        [0.83, 0.053],
        [0.95, 0.39],
        [1, 0.57],
        [0.99, 0.606],
        [0.89, 0.606],
        [0.86, 0.56],
        [0.72, 0.19],
        [0.6, 0.135],
        [0, 0.135],
      ]
      const shell = kit.mesh(
        kit.track(
          new T.LatheGeometry(
            profile.map((p) => new T.Vector2(...p)),
            72,
          ),
        ),
        kit.material('#fffaf0', { roughness: 0.23 }),
      )
      shell.scale.set(0.81, 1, 0.39)
      tub.add(shell)
      const bathwater = disk(tub, 0, 0.484, 0, 0.672, 0.018, '#a6d8db')
      bathwater.scale.z = 0.48
      disk(tub, 0.757, 0.61, 0, 0.019, 0.3, metallic)
      box(tub, 0.664, 0.752, 0, 0.224, 0.04, 0.041, metallic)
      for (const z of [-0.073, 0.073]) disk(tub, 0.741, 0.626, z, 0.023, 0.052, metallic)
    }
    const glass = kit.material('#93d4dc', { transparent: true, opacity: 0.26, roughness: 0.18, depthWrite: false })
    const trim = '#29434b'
    // Two sides of the toilet enclosure, with the opening facing the centre aisle.
    const wc = new T.Group()
    wc.position.set(1.365, 0, -2.88)
    root.add(wc)
    for (const x of [-0.48, 0.48]) box(wc, x, 1, -0.56, 0.029, 2, 0.029, trim)
    box(wc, -0.48, 1, 0.52, 0.029, 2, 0.029, trim)
    for (const y of [0.025, 1.99]) {
      box(wc, 0, y, -0.56, 0.99, 0.028, 0.03, trim)
      box(wc, -0.48, y, -0.02, 0.03, 0.028, 1.09, trim)
    }
    box(wc, 0, 1, -0.56, 0.939, 1.96, 0.014, glass).castShadow = false
    box(wc, -0.48, 1, -0.02, 0.014, 1.96, 1.052, glass).castShadow = false
    box(wc, -0.51, 1, 0.388, 0.033, 0.28, 0.027, trim)
    for (const z of [-0.37, 0.36]) box(wc, -0.49, 0.955, z, 0.045, 0.027, 0.046, trim)
    // Turned limestone balusters wrap around all three outside edges.
    for (const m of view.templateRoot.children)
      if (
        m.isMesh &&
        m.position.z < -5.43 &&
        m.position.y > 0 &&
        m.position.y < 1.01 &&
        (Math.abs(m.position.x) > 1.92 || m.position.z < -6.55)
      )
        m.visible = false
    const ivory = '#e4d1af'
    const baluster = kit.track(
      new T.LatheGeometry(
        [
          [0.063, 0],
          [0.063, 0.065],
          [0.039, 0.083],
          [0.04, 0.145],
          [0.07, 0.27],
          [0.07, 0.32],
          [0.034, 0.49],
          [0.03, 0.57],
          [0.061, 0.61],
          [0.061, 0.678],
        ].map((p) => new T.Vector2(...p)),
        14,
      ),
    )
    for (const side of [0, -1, 1]) {
      const run = new T.Group(),
        len = side ? 1.18 : 3.84
      run.position.set(side * 1.92, 0, side ? -5.97 : -6.56)
      run.rotation.y = (side * Math.PI) / 2
      root.add(run)
      for (const y of [0.09, 0.925]) box(run, 0, y, 0, len, y < 0.2 ? 0.18 : 0.132, 0.195, ivory, 0.022)
      const count = side ? 6 : 20
      for (let i = 1; i < count; i++) {
        const x = len * (i / count - 0.5)
        if (i === count / 2 && !side) box(run, x, 0.5, 0, 0.18, 0.972, 0.18, '#d4bb95')
        else run.add(kit.mesh(baluster, kit.material(ivory), x, 0.18, 0))
      }
      if (!side)
        for (const x of [-1.92, 1.92]) {
          box(run, x, 0.54, 0, 0.226, 1.08, 0.226, ivory)
          box(run, x, 1.08, 0, 0.272, 0.082, 0.272, '#cfb48b')
          disk(run, x, 1.16, 0, 0.084, 0.115, ivory)
        }
    }
    const cabinet = find('black-cabinet')
    if (cabinet)
      cabinet.children
        .slice(0, 5)
        .forEach((m, i) => (m.material = kit.material(i === 2 || i === 4 ? '#b39a70' : '#25252a', { roughness: 0.41 })))
    const table = find('white-table')
    if (table) {
      table.clear()
      box(table, 0, 0.684, 0, 1.1, 0.052, 0.5, '#fffdfa', 0.018)
      for (const x of [-0.486, 0.486]) for (const z of [-0.192, 0.192]) box(table, x, 0.33, z, 0.048, 0.66, 0.048, '#ece8df')
    }
    const desk = find('peach-desk')
    if (desk) {
      const parts = desk.children.filter((o) => o.name !== 'ground-shadow')
      for (const m of parts.slice(-5)) desk.remove(m)
      parts[0].material = kit.material('#934934', { roughness: 0.39 })
      for (let i = 0; i < 13; i++) box(desk, 0, 0.778, -0.31 + 0.05 * i, 1.772, 0.002, 0.003, i % 2 ? '#874631' : '#9c5537')
      box(desk, 0, 0.783, 0.16, 0.894, 0.006, 0.342, '#3a5070')
      box(desk, 0, 0.795, 0.154, 0.5, 0.018, 0.161, '#8c909b')
      for (let i = -6; i <= 6; i++)
        for (let j = -1; j <= 1; j++) box(desk, i * 0.037, 0.808, 0.154 + j * 0.045, 0.032, 0.012, 0.038, '#e4ded4')
      box(desk, 0.351, 0.801, 0.162, 0.068, 0.036, 0.108, '#202027', 0.016)
      const chair = new T.Group()
      desk.add(chair)
      chair.position.set(0, 0, 0.585)
      chair.rotation.y = -0.17
      const carbon = '#444852'
      disk(chair, 0, 0.265, 0, 0.045, 0.41, carbon)
      for (let i = 0; i < 5; i++) {
        const leg = new T.Group()
        leg.rotation.y = i * Math.PI * 0.4
        chair.add(leg)
        box(leg, 0, 0.104, 0.147, 0.043, 0.036, 0.315, carbon).rotateX(0.13)
        disk(leg, 0, 0.042, 0.283, 0.041, 0.048, carbon).rotateZ(Math.PI / 2)
      }
      box(chair, 0, 0.467, 0, 0.51, 0.064, 0.467, carbon, 0.031)
      const back = new T.Group()
      back.position.set(0, 0.767, 0.227)
      back.rotation.x = 0.14
      chair.add(back)
      const net = kit.material('#252934', { transparent: true, opacity: 0.49 })
      box(back, 0, 0, 0, 0.476, 0.561, 0.021, net, 0.01)
      for (let i = -12; i <= 12; i++) box(back, 0, i * 0.021, 0, 0.464, 0.005, 0.024, '#696d75')
      for (const s of [-1, 1]) {
        box(back, s * 0.227, 0, 0, 0.034, 0.564, 0.046, carbon, 0.016)
        box(back, 0, s * 0.27, 0, 0.455, 0.034, 0.046, carbon, 0.016)
        box(chair, s * 0.273, 0.565, 0.134, 0.034, 0.244, 0.044, carbon)
        box(chair, s * 0.273, 0.689, 0.071, 0.072, 0.042, 0.235, carbon, 0.02)
        box(back, s * 0.067, -0.119, 0.053, 0.03, 0.29, 0.04, carbon).rotateZ(-s * 0.48)
      }
      box(back, 0, -0.127, 0.034, 0.426, 0.055, 0.045, '#363841', 0.018)
    }

    for (const floor of view.templateRoot.children) {
      if (['entry', 'bed'].includes(floor.userData.roomId)) {
        floor.material = kit.material('#423e47', { map: floor.material.map, roughness: 0.38 })
      }
    }
    const counter = furniture(1)
    if (counter) {
      box(counter, 0, 0.442, 0.313, 2.66, 0.87, 0.018, '#252732')
      box(counter, 0, 1.332, -0.244, 2.66, 0.87, 0.04, '#181c25')
      box(counter, 0, 1.995, -0.112, 2.66, 0.46, 0.312, '#3a3331')
      for (const x of [-0.89, 0, 0.89]) box(counter, x, 1.995, 0.052, 0.878, 0.447, 0.025, '#473b36')
      box(counter, 0, 0.921, 0, 2.71, 0.058, 0.64, '#f0e4cc')
      disk(counter, 0.54, 0.95, 0, 0.203, 0.037, metallic)
      disk(counter, 0.54, 0.971, 0, 0.184, 0.014, '#525460')
      disk(counter, 0.54, 1.063, -0.219, 0.016, 0.25, metallic)
      box(counter, 0.54, 1.191, -0.123, 0.029, 0.033, 0.216, metallic)
    }
    const couch = furniture(0)
    couch?.traverse((obj) => {
      if (obj.isMesh && obj.position.y > 0.19) obj.material = kit.material('#e7d7bc')
    })
    box(root, -1.5, 1.055, 2.929, 0.754, 1.94, 0.074, '#987956').rotateX(-0.089)
    box(root, -1.5, 1.055, 2.977, 0.674, 1.85, 0.02, '#bcc9ca').rotateX(-0.089)
    for (const x of [0.42, 1.1]) box(root, x, 1.07, 2.86, 0.069, 2.14, 0.11, panel)
    box(root, 0.76, 2.14, 2.86, 0.75, 0.066, 0.11, panel)
  }
  if (id.endsWith('04')) {
    const door = new T.Group()
    door.name = 'fingerprint'
    root.add(door)
    door.position.set(0.58, 0, 4.18)
    const sideTable = view.furnitureObjects.get('corner-table')
    if (sideTable) {
      box(sideTable, -0.18, 0.638, 0.184, 0.215, 0.155, 0.187, '#b0895a', 0.012)
      box(sideTable, -0.18, 0.721, 0.184, 0.225, 0.021, 0.194, '#d1a87e')
      disk(sideTable, 0.21, 0.667, -0.18, 0.049, 0.212, '#688184')
      disk(sideTable, 0.21, 0.785, -0.18, 0.035, 0.03, '#ece7d4')
      box(sideTable, 0.107, 0.574, 0.205, 0.085, 0.022, 0.161, dark, 0.008).rotateY(0.42)
    }
    const spray = furniture(15)
    if (spray?.children[2]) {
      spray.children[0].visible = spray.children[2].visible = false
      box(spray, -0.165, 1, -0.485, 0.61, 2, 0.044, '#dbd2c1', 0.012)
      box(spray, -0.31, 1.46, -0.42, 0.032, 0.86, 0.035, metallic)
      box(spray, -0.31, 1.75, -0.395, 0.04, 0.032, 0.09, metallic)
      disk(spray, 0.25, 0.009, 0.21, 0.052, 0.012, metallic)
    }
    const short = furniture(14)
    if (short) box(short, 0.599, 1.96, -0.09, 0.19, 0.78, 0.36, '#bb4228', 0.012)
    door.rotation.y = -0.92
    for (const x of [-0.62, 1.46]) {
      for (const z of [2.99, 3.75]) box(root, x, 1.031, z, 0.123, 2.06, 0.059, panel)
      box(root, x, 2.07, 3.37, 0.125, 0.059, 0.82, panel)
    }
    box(door, -0.444, 1.05, 0, 0.884, 2.1, 0.062, panel)
    for (const side of [-1, 1]) {
      const z = side * 0.052
      box(door, -0.779, 1.098, z, 0.109, 0.405, 0.048, dark, 0.019)
      const reader = disk(door, -0.779, 1.221, side * 0.079, 0.035, 0.011, '#68e4cd')
      reader.rotateX(Math.PI / 2)
      disk(door, -0.779, 1.221, side * 0.086, 0.026, 0.012, dark).rotateX(Math.PI / 2)
      box(door, -0.693, 1.04, side * 0.105, 0.235, 0.045, 0.055, metallic, 0.012)
      for (let i = 0; i < 3; i++)
        for (let j = 0; j < 3; j++)
          box(door, -0.779 + 0.024 * (i - 1), 1.161 - j * 0.026, side * 0.078, 0.009, 0.009, 0.005, '#bad6e8')
    }
  }
}
