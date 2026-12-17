import * as T from 'three'

// A desk-sized interpretation of the Pazhou tower, looking down from the river side.
// Keep the open crown and the stacked terraces legible at 250 px high.
export function createOfficeTower() {
  const world = new T.Scene()
  const materials = new Map<number, T.MeshStandardMaterial>()
  const cube = new T.BoxGeometry()
  const leaf = new T.IcosahedronGeometry(1, 1)
  function part(shape: T.BufferGeometry, color: number, x: number, y: number, z: number, w: number, h: number, d: number) {
    if (!materials.has(color)) {
      materials.set(color, new T.MeshStandardMaterial({ color, roughness: 0.58 }))
    }
    const m = new T.Mesh(shape, materials.get(color)!)
    m.scale.set(w, h, d)
    m.position.set(x, y, z)
    m.castShadow = m.receiveShadow = true
    world.add(m)
    return m
  }
  const box = (...v: [number, number, number, number, number, number, number]) => part(cube, ...v)
  const cream = 0xfff2db, frost = 0xd2eaff, steel = 0x264568, gold = 0xffbc61
  function deck(y: number, w: number, d: number) {
    box(steel, 0, y - 0.09, 0, w - 0.12, 0.16, d - 0.14)
    box(frost, 0, y, 0, w, 0.125, d)
    box(cream, 0, y + 0.031, d / 2, w, 0.075, 0.05)
  }
  function tree(x: number, y: number, z: number, s: number) {
    box(0x885537, x, y + s * 0.47, z, 0.11*s, s, 0.11*s)
    part(leaf, 0x218277, x, y + s * 0.78, z, 0.39*s, 0.44*s, 0.39*s)
    part(leaf, 0x84cd83, x - 0.08*s, y + s, z + 0.05*s, 0.34*s, 0.37*s, 0.34*s)
  }
  // Plaza, pilotis, recessed lobby and warm entry steps.
  deck(0.14, 6.3, 4.3)
  box(0x378baf, 0, 0.66, 0, 4.74, 0.93, 2.55)
  for (let i = -3; i <= 3; i++) {
    box(i ? 0x8dd9ee : gold, i*0.62, 0.66, 1.29, 0.555, 0.8, 0.05)
    box(cream, i*0.84, 0.66, 1.62, 0.105, 0.92, 0.11)
  }
  for (const s of [-1, 1]) {
    tree(s*2.59, 0.21, 1.37, 0.92)
    tree(s*2.03, 0.21, 1.71, 0.54)
    tree(s*2.69, 0.21, -0.72, 0.7)
  }
  box(cream, 0, 0.245, 1.93, 1.44, 0.09, 0.52)
  box(cream, 0, 0.34, 1.79, 1.26, 0.105, 0.45)
  deck(1.17, 5.93, 3.91)
  box(steel, 0, 4.64, -0.76, 2.23, 6.88, 1.24)
  for (let tier = 0; tier < 4; tier++) {
    const y = 1.17 + 1.78*tier
    const rows = tier === 3 ? 2 : 3
    const h = rows*0.405
    box(0x548cb6, 0, y+0.88, -0.105, 1.25, 0.21, 0.58)
    for (const s of [-1, 1]) {
      const x = s*1.335
      for (const z of [-1.06, 0.96]) box(0x6388a3, s*1.96, y+0.865, z, 0.13, 1.74, 0.13)
      box(steel, x, y+0.29+h/2, -0.04, 1.74, h+0.14, 2.54)
      box(cream, s*0.47, y+0.87, 1.22, 0.071, 1.33, 0.105)
      for (let j=0; j<rows; j++) {
        const by = y+0.29+(j+0.5)*0.405
        const tint = [0x448bc1,0x60b4df,0x90d9ee][j]!
        box(tint, x, by, 1.25, 1.69, 0.34, 0.105)
        box(0x4073a4, s*2.22, by, -0.04, 0.08, 0.34, 2.53)
        for (let i=-1; i<=1; i++) {
          if ((i+2*j+3*tier+s+8)%7===0)
            box(gold, x+i*0.54, by, 1.319, 0.48, 0.28, 0.035)
        }
      }
      for (const offset of [-0.27,0.27])
        box(0xa4cee2, x+offset, y+0.29+h/2, 1.319, 0.028, h, 0.034)
      for (let i=-2;i<=2;i++)
        box(frost, s*2.275, y+0.29+h/2, i*0.52, 0.065, h, 0.052)
      box(0x37967c, s*1.51, y+0.14, 1.47, 1.35, 0.16, 0.28)
      tree(s*1.98, y+0.13, 1.45, 0.39)
    }
    if (tier < 3) deck(y+1.78, 4.96, 3.59)
  }
  // Roof skylight, framed by projecting eaves.
  for (const s of [-1,1]) {
    box(frost, s*1.54, 8.29, 0, 1.98, 0.22, 3.73)
    box(frost, 0, 8.29, s*1.5, 1.1, 0.22, 0.73)
    box(0x80b7d9, s*1.52, 8.415, -0.12, 1.57, 0.045, 2.84)
  }
  // A projecting canopy and warm, recessed glass doors, with no signage.
  box(steel, 0, 1.035, 1.95, 2.18, 0.125, 0.92)
  box(frost, 0, 1.12, 1.95, 2.24, 0.075, 0.94)
  const strip = box(0xffdc96, 0, 1.026, 2.418, 2.08, 0.066, 0.026)
  strip.material.emissive.setHex(0xffa943)
  strip.material.emissiveIntensity = 0.55
  for (const side of [-1,1]) {
    box(cream, side*0.81, 0.635, 2.03, 0.078, 0.78, 0.09)
    box(0xffd28a, side*0.285, 0.66, 1.71, 0.52, 0.64, 0.045)
  }
  world.add(new T.HemisphereLight(0xf4fbff,0xb6cbeb,1.86))
  const sun = new T.DirectionalLight(0xffebd2,2.32)
  sun.position.set(-6,12,9)
  sun.castShadow = true
  sun.target.position.y = 4
  Object.assign(sun.shadow.camera,{left:-7,right:7,top:7,bottom:-7,near:0.5,far:31})
  sun.shadow.mapSize.set(1024,1024)
  sun.shadow.normalBias = 0.018
  world.add(sun,sun.target)
  return world
}
