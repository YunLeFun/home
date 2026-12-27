import { installLamps } from './room-lamps.mjs'
import { furnishMaster } from './master.mjs'
import { dressPhotos } from './photos.mjs'
export function lounge(T, view, kit, root, box, disk) {
  const obj = (id) => view.furnitureObjects.get('home-' + id)
  const put = (x, z) => {
    const g = new T.Group()
    g.position.set(x - 5.3, 0, z - 3.615)
    root.add(g)
    return g
  }
  const dark = '#25282f',
    white = '#f6f3e8',
    silver = '#a8b2b4'
  const steel = kit.material('#a6acae', { metalness: 0.42, roughness: 0.28 })
  const glass = kit.material('#9aafb2', { transparent: true, opacity: 0.4, roughness: 0.15, depthWrite: false })
  const floor = view.templateRoot.children.find((m) => m.userData.roomId === 'home-living')
  if (floor) floor.material = kit.material('#f2ede7', { map: floor.material.map, roughness: 0.29 })
  dressPhotos(T, view, kit, root)
  const sofa = obj('living-sofa')
  sofa?.traverse((m) => {
    if (m.isMesh && m.position.y > 0.18)
      m.material = kit.material(m.position.y > 0.55 ? '#d2c8b9' : '#e5dcce', { roughness: 0.94 })
  })
  if (sofa) {
    box(sofa, 0.72, 0.819, -0.286, 0.39, 0.04, 0.281, '#979695', 0.02)
    box(sofa, 0.72, 0.663, -0.139, 0.39, 0.334, 0.031, '#a5a5a6')
    for (let i = 0; i < 5; i++) box(sofa, -0.91, 0.652, 0.02 + i * 0.057, 0.215, 0.021, 0.055, i % 2 ? '#363842' : '#f1dc95')
  }
  if (sofa) {
    box(sofa, 0.4, 0.815, -0.351, 0.57, 0.308, 0.122, '#bcd0ce', 0.046).rotateX(-0.16)
    box(sofa, -0.89, 0.681, 0.04, 0.262, 0.069, 0.395, '#e6e0cd', 0.028)
  }
  const table = obj('living-table')
  if (table) {
    table.clear()
    disk(table, 0, 0.403, 0, 0.432, 0.025, '#b9b5a6').material = glass
    table.add(kit.mesh(kit.torus(0.43, 0.012, Math.PI * 2, 8, 52), kit.material(dark), 0, 0.408, 0).rotateX(Math.PI / 2))
    for (const a of [0, Math.PI / 2]) {
      const g = new T.Group()
      g.rotation.y = a
      table.add(g)
      box(g, 0, 0.054, 0, 0.82, 0.02, 0.022, dark)
      for (const s of [-1, 1]) box(g, 0.398 * s, 0.205, 0, 0.022, 0.41, 0.022, dark)
    }
    disk(table, 0, 0.47, 0.618, 0.311, 0.041, white)
    for (const x of [-0.21, 0.21]) for (const z of [0.47, 0.77]) box(table, x, 0.23, z, 0.021, 0.46, 0.021, white)
    box(table, -0.052, 0.54, 0.592, 0.168, 0.107, 0.105, '#52aebf')
    box(table, -0.04, 0.604, 0.592, 0.116, 0.049, 0.03, white)
    disk(table, 0.16, 0.518, 0.667, 0.047, 0.058, '#ef994b')
    box(table, 0.212, 0.43, 0.01, 0.058, 0.024, 0.168, dark).rotateY(0.25)
  }
  const dining = obj('dining-table')
  if (dining) {
    dining.clear()
    box(dining, 0, 0.727, 0, 1.12, 0.069, 1.18, '#d7bea4', 0.027)
    for (const x of [-0.49, 0.49]) for (const z of [-0.52, 0.52]) box(dining, x, 0.349, z, 0.052, 0.698, 0.052, white)
    for (const z of [-0.254, 0.254]) {
      for (const x of [-0.87, -0.487]) for (const dz of [-0.158, 0.158]) box(dining, x, 0.23, z + dz, 0.027, 0.46, 0.027, dark)
      box(dining, -0.682, 0.46, z, 0.451, 0.08, 0.405, '#e49a27', 0.037)
      box(dining, -0.88, 0.706, z, 0.064, 0.5, 0.42, z > 0 ? '#656260' : '#f1a325', 0.03).rotateZ(0.13)
    }
    disk(dining, 0.246, 0.782, 0.1, 0.085, 0.034, white)
    box(dining, 0.246, 0.91, 0.1, 0.026, 0.25, 0.027, white)
    const paddle = disk(dining, 0.246, 1.133, 0.1, 0.123, 0.019, '#868681')
    paddle.rotation.x = Math.PI / 2
    box(dining, -0.254, 0.792, -0.19, 0.223, 0.056, 0.131, dark)
  }
  const dock = obj('dock')
  if (dock) {
    dock.clear()
    box(dock, 0, 0.435, 0, 0.478, 0.59, 0.422, '#f1f1e9', 0.041)
    box(dock, 0, 0.36, 0.214, 0.452, 0.027, 0.015, '#abaeaf')
    box(dock, 0, 0.747, 0, 0.48, 0.05, 0.43, white)
    for (const x of [-0.215, 0.215]) box(dock, x, 0.097, 0, 0.042, 0.19, 0.42, white)
    box(dock, 0, 0.859, 0, 0.225, 0.159, 0.034, dark).rotateX(-0.27)
    box(dock, 0, 0.86, 0.019, 0.196, 0.131, 0.012, '#1d536a').rotateX(-0.27)
  }
  const shades = put(4.4, 5.54)
  box(shades, 0, 2.426, 0, 4.084, 0.128, 0.144, white)
  box(shades, 1.91, 2.257, -0.035, 0.081, 0.35, 0.097, silver)
  shades.name = 'motorized-curtains'
  shades.userData.roomId = 'home-living'
  shades.userData.noCollision = true
  view.furnitureObjects.set('motorized-curtains', shades)
  const panels = []
  for (const side of [-1, 1]) {
    const panel = new T.Group()
    panel.position.x = side * 2.014
    shades.add(panel)
    panels.push(panel)
    const a = side === 1 ? -2.018 : 0,
      b = side === 1 ? 0 : 2.018
    const n = Math.ceil((b - a) / 0.091)
    for (let i = 0; i < n; i++)
      box(panel, a + ((i + 0.5) * (b - a)) / n, 1.195, (i % 2) * 0.024, 0.112, 2.35, 0.091, i % 2 ? '#e3dac5' : '#fbf2dc', 0.041)
  }
  view.setCurtainFraction = (fraction, right = fraction) => {
    panels[0].scale.x = 0.16 + 0.84 * fraction
    panels[1].scale.x = 0.16 + 0.84 * right
  }
  view.setCurtainFraction(view.curtainFraction || 0)
  // Dark single-gang 86-type wall switch on the living-room face of the south
  // wall that toggles the balcony simulated light (`balcony` zone).
  const wallSwitch = put(3.08, 5.59)
  wallSwitch.name = 'living-wall-switch'
  wallSwitch.userData.roomId = 'home-living'
  wallSwitch.userData.noCollision = true
  wallSwitch.userData.lightZone = 'balcony'
  wallSwitch.userData.wallKey = view.nearestPlanWall?.(wallSwitch.position.x, wallSwitch.position.z)
  view.furnitureObjects.set('photo-living-wall-switch', wallSwitch)
  const switchBezel = kit.material('#23272e', { roughness: 0.46, metalness: 0.12 })
  const switchKey = kit.material('#2c313a', { roughness: 0.38, metalness: 0.14 })
  const switchLed = kit.ownMaterial('#4c5460', { emissive: '#ffb84d', emissiveIntensity: 0, roughness: 0.35 })
  const switchHitMat = kit.ownMaterial('#000000', { transparent: true, opacity: 0 })
  switchHitMat.depthWrite = false
  const addSwitchPart = (mesh) => {
    mesh.castShadow = false
    return mesh
  }
  const bezel = addSwitchPart(box(wallSwitch, 0, 1.3, -0.0045, 0.086, 0.086, 0.009, switchBezel, 0.002))
  bezel.name = 'living-wall-switch-bezel'
  addSwitchPart(box(wallSwitch, 0, 1.3, -0.01, 0.076, 0.076, 0.004, switchKey, 0.0015))
  const led = kit.mesh(kit.plane(0.016, 0.0024), switchLed, 0, 1.274, -0.0123, false)
  led.rotation.y = Math.PI
  wallSwitch.add(led)
  const hitPad = kit.mesh(kit.roundedBox(0.14, 0.14, 0.018, 0.002), switchHitMat, 0, 1.3, -0.009, false)
  hitPad.name = 'living-wall-switch-hit'
  wallSwitch.add(hitPad)
  const bulbs = []
  const lamp = obj('dining-pendant')
  if (lamp) {
    lamp.clear()
    disk(lamp, 0, 0.297, 0, 0.025, 0.584, silver)
    disk(lamp, 0, 0.055, 0, 0.097, 0.118, silver)
    for (let j = 0; j < 6; j++) {
      const arm = new T.Group()
      arm.rotation.y = (j * Math.PI) / 3
      lamp.add(arm)
      box(arm, 0.186, 0.021, 0, 0.372, 0.028, 0.026, steel)
      disk(arm, 0.361, 0.085, 0, 0.026, 0.129, silver)
      bulbs.push(disk(arm, 0.361, 0.209, 0, 0.077, 0.155, white))
    }
  }
  furnishMaster(T, view, kit, root)
  installLamps(T, view, kit, root, bulbs)
  const balconyLamp = view.lamps.find((lamp) => lamp.zone === 'balcony')
  if (balconyLamp) balconyLamp.shade = switchLed
}
