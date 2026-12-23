import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
export function dressPhotos(T, view, kit, root) {
  const anchors = new Map([
    ['office', [442, 43, 0]],
    ['glass-cabinet', [622, 49, 270]],
    ['shoes', [256, 105, 90]],
    ['drawers', [187, 190, 90]],
    ['printer', [618, 131, 270]],
    ['laptop', [526, 125, 0]],
    ['bath-vanity', [50, 294, 180]],
    ['bath-toilet', [41, 183, 0]],
    ['bath-shower', [131, 189, 0]],
    ['bedroom-b-bed', [888, 115, 0]],
    ['bedroom-b-side-table', [788, 29, 0]],
    ['bedroom-b-wardrobe', [708, 33, 0]],
    ['bedroom-b-bay', [1014, 190.5, 270]],
    ['bedroom-b-rack', [931, 237, 0]],
  ])
  const refs = {
    雕花衣柜: 'bedroom-b-wardrobe',
    三抽床头柜: 'bedroom-b-side-table',
    '奶白弧顶床 · 150 × 200': 'bedroom-b-bed',
    '飘窗 · 石台与灰绿褶帘': 'bedroom-b-bay',
    临时挂衣架: 'bedroom-b-rack',
    双屏升降桌: 'office',
    网背办公椅: 'office',
    奶白玻璃高柜: 'glass-cabinet',
    四层抽屉柜: 'drawers',
    玄关双门鞋柜: 'shoes',
    右侧边桌与打印机: 'printer',
    笔记本推车: 'laptop',
    悬空洗手台与镜柜: 'bath-vanity',
    坐便器与跨厕黑架: 'bath-toilet',
    淋浴与转角架: 'bath-shower',
  }
  const seen = new Set()
  let group,
    offset = 647
  function section(name, x = 0, y = 0, z = 0, turn = 0) {
    const id = name === '柜面收纳' ? (x === 187 ? 'drawers' : 'shoes') : refs[name]
    const parent = id ? view.furnitureObjects.get('home-' + id) : root
    group = new T.Group()
    group.name = name
    if (!parent) return group
    if (id && !seen.has(id)) {
      for (const child of [...parent.children]) if (child.name !== 'ground-shadow') parent.remove(child)
      if (id === 'bedroom-b-bed') {
        delete parent.userData.bedding
        delete parent.userData.beddingForm
      }
      seen.add(id)
    }
    const [cx, cz, yaw] = anchors.get(id) ?? [530, 361.5, 0]
    group.position
      .set((offset + x - cx) / 100, y / 100, (z - cz) / 100)
      .applyAxisAngle(new T.Vector3(0, 1, 0), (-yaw * Math.PI) / 180)
    group.rotation.y = turn - (yaw * Math.PI) / 180
    group.scale.setScalar(0.01)
    parent.add(group)
    return group
  }
  const cream = 0xf5ead4,
    white = 0xfffbf2,
    brass = 0xb28a53,
    oak = 0xc18d60,
    ink = 0x323b42,
    blue = 0x5193ba,
    sage = 0x839e9b
  function mesh(geo, color, x, y, z) {
    const m = new T.Mesh(kit.track(geo), kit.track(new T.MeshStandardMaterial({ color, roughness: 0.83 })))
    m.position.set(x, y, z)
    m.castShadow = m.receiveShadow = true
    group.add(m)
    return m
  }
  function box(x, y, z, w, h, d, color, r = 0) {
    return mesh(r ? new RoundedBoxGeometry(w, h, d, 3, r) : new T.BoxGeometry(w, h, d), color, x, y, z)
  }
  function disc(x, y, z, r, h, color) {
    return mesh(new T.CylinderGeometry(r, r, h, 48), color, x, y, z)
  }
  function line(points, r, c) {
    return mesh(new T.TubeGeometry(new T.CatmullRomCurve3(points.map((p) => new T.Vector3(...p))), 48, r, 8), c, 0, 0, 0)
  }
  function oval(x, y, z, w, h, c, r = 1) {
    line(
      Array.from({ length: 33 }, (_, i) => [x + w * Math.cos((i * Math.PI) / 16), y + h * Math.sin((i * Math.PI) / 16), z]),
      r,
      c,
    )
  }
  section('飘窗 · 石台与灰绿褶帘')
  box(367, 31, 190.5, 80, 62, 111, white)
  box(365, 63, 190.5, 83, 3, 111, 0xb7aa98, 1)
  box(401, 143, 190.5, 3, 155, 110, 0xb1ccde)
  for (let i = 0; i < 22; i++) {
    const h = 153 - (i % 3)
    box(393 + 3 * Math.cos(i * Math.PI), 220 - h / 2, 138 + i * 5, h * 0.064, h, 7, i % 2 ? 0x78928f : 0x93aba6, 3)
  }
  for (let j = 0; j < 2; j++) box(368, 143, 139 + j * 103, 52, 154, 7, sage, 3)
  box(352, 69, 164, 24, 9, 15, 0x89b8c6, 2)
  box(352, 75, 164, 12, 5, 3, white, 1)
  box(357, 79, 220, 26, 30, 37, 0xf1d9b4, 10).rotation.x = -0.2
  section('壁挂空调')
  box(65, 229, 18, 86, 31, 23, white, 5)
  box(65, 219, 29, 79, 6, 3, 0x949894, 1.4)
  disc(97, 234, 29.5, 4, 1, 0x989c9a).rotation.x = Math.PI / 2
  line(
    [
      [108, 224, 17],
      [115, 220, 17],
      [116, 207, 12],
      [115, 200, 7],
    ],
    2,
    0xd3cdbc,
  )
  section('雕花衣柜', 61, 0, 33, 0)
  box(0, 95, 0, 104, 190, 54, cream, 2)
  box(0, 191, 0, 108, 4, 56, white, 1)
  for (const s of [-1, 1]) {
    const x = s * 25.8
    box(x, 97, 28, 51, 179, 3, white, 1)
    oval(x, 131, 30, 18, 46, cream, 1.2)
    oval(x, 68, 30, 12, 7, cream, 1.5)
    box(x, 35, 30, 39, 42, 2, cream, 1)
    disc(s * 6, 68, 32, 1.6, 4, brass).rotation.x = Math.PI / 2
  }
  section('三抽床头柜', 141, 0, 29)
  box(0, 26, 0, 41, 50, 39, cream, 1)
  box(0, 52, 0, 43, 3, 41, white, 1)
  for (let i = 0; i < 3; i++) {
    box(0, 11 + i * 15, 20, 37, 13, 2, white, 1)
    disc(0, 12 + i * 15, 22, 1.4, 3, brass).rotation.x = Math.PI / 2
  }
  section('奶白弧顶床 · 150 × 200', 241, 0, 8)
  for (const s of [-1, 1]) {
    box(s * 72, 63, 4, 5, 126, 7, cream, 1)
    disc(s * 72, 126, 4, 4, 3, white)
    box(s * 36, 85, 5, 67, 38, 4, white, 1)
  }
  box(0, 68, 3, 144, 88, 6, cream, 2)
  const crest = [
    [-72, 112],
    [-52, 115],
    [-32, 123],
    [-23, 121],
    [0, 133],
    [23, 121],
    [32, 123],
    [52, 115],
    [72, 112],
  ]
  line(
    crest.map(([x, y]) => [x, y, 4]),
    2,
    white,
  )
  for (let i = -70; i <= 70; i += 2) {
    const y = 112 + 19 * Math.exp((-i * i) / 520) + 8 * Math.exp(-((Math.abs(i) - 33) ** 2) / 170)
    box(i, (110 + y) / 2, 2.8, 2, Math.max(2, y - 110), 4, cream)
  }
  oval(0, 118, 6, 10, 6, white, 1.4)
  disc(0, 118, 7, 3, 2, brass).rotation.x = Math.PI / 2
  for (const s of [-1, 1]) for (const z of [12, 201]) box(s * 68, 8, z, 7, 16, 7, cream, 1)
  box(0, 23, 107, 150, 19, 200, white, 2)
  box(0, 43, 107, 149, 22, 199, 0xd5c6ad, 5)
  for (const s of [-1, 1]) box(s * 34, 61, 32, 62, 15, 41, s === 1 ? 0xc4d5d1 : white, 7).rotation.y = s * 0.04
  box(0, 58, 133, 152, 10, 151, blue, 5)
  for (let i = 0; i < 12; i++) box(0, 63, 72 + i * 12, 149, 0.6, 0.65, 0x9ac2d7)
  box(0, 65, 69, 153, 8, 24, 0xadd4de, 4)
  box(0, 65, 178, 153, 6, 44, 0xece2cd, 3)
  for (const z of [161, 164, 192, 195]) box(0, 68, z, 150, 0.5, 1.2, sage)
  section('临时挂衣架')
  for (const x of [252, 317]) {
    box(x, 80, 237, 3, 160, 3, white)
    box(x, 3, 237, 4, 6, 37, white)
  }
  box(284, 160, 237, 69, 3, 3, white)
  for (let i = 0; i < 5; i++) box(262 + 10 * i, 111, 237, 8, 85, 38, [sage, white, ink, 0x108f81, cream][i], 4)
  section('床尾杂物')
  disc(201, 50, 232, 10, 100, ink)
  disc(201, 2, 232, 15, 4, ink)
  disc(230, 45, 238, 11, 90, 0x778aaa)
  for (let i = 0; i < 2; i++) box(156, 15 + i * 30, 238, 46, 29, 34, white, 2)
  box(52, 29, 148, 61, 58, 53, oak, 2)
  offset = 0
  const chrome = 0x969fa3,
    red = 0x9a3939,
    walnut = 0x513a33,
    black = 0x20252c
  function bottle(x, y, z, h, c, r = 2.5) {
    disc(x, y + h * 0.43, z, r, h * 0.86, c)
    disc(x, y + h * 0.93, z, r * 0.6, h * 0.14, white)
  }
  function panel(x, y, z, w, h, c = cream) {
    box(x, y, z, w, h, 2, c, 1)
    box(x, y, z + 1, w - 5, h - 5, 1, white, 0.45)
  }
  function ball(x, y, z, a, b, d, c) {
    const m = mesh(new T.SphereGeometry(1, 24, 16), c, x, y, z)
    m.scale.set(a, b, d)
    return m
  }
  section('防盗门与红色地垫')
  box(282.5, 105, 1, 75, 210, 7, ink)
  box(282.5, 106, 5, 65, 197, 3, black)
  for (let x of [254, 304, 309]) box(x, 108, 7, 1.8, 182, 2, ink)
  for (let y of [18, 198]) box(281, y, 7, 56, 2, 2, ink)
  box(259, 99, 9, 4, 26, 4, chrome, 1)
  box(259, 99, 12, 2, 17, 4, ink, 1)
  box(282, 1, 39, 86, 1.6, 59, red, 1)
  for (let x of [257, 306]) for (let s of [-1, 1]) box(x + s * 5, 3, 48, 9, 4, 21, cream, 2)
  section('四层抽屉柜', 187, 0, 190, Math.PI / 2)
  box(0, 49, 0, 80, 98, 36, cream, 1)
  for (let j = 0; j < 4; j++) box(0, 14 + j * 24, j === 2 ? 28 : 19, 79, 22, j === 2 ? 20 : 3, white, 1)
  box(0, 99, 0, 82, 2, 39, oak, 1)
  section('玄关双门鞋柜', 256, 0, 105, Math.PI / 2)
  box(0, 47, 2, 69, 87, 36, cream, 2)
  for (let s of [-1, 1]) {
    panel(s * 17, 40, 21, 33, 63)
    panel(s * 17, 81, 21, 33, 16)
    box(s * 4, 60, 24, 1.6, 11, 3, brass, 0.7)
    disc(s * 17, 81, 24, 1.6, 3, brass).rotation.x = Math.PI / 2
  }
  box(0, 92, 2, 72, 4, 40, white, 1)
  for (const [x, y, z] of [
    [187, 100, 190],
    [256, 94, 105],
  ]) {
    section('柜面收纳', x, y, z, Math.PI / 2)
    for (let i = 0; i < 4; i++) box(-26 + i * 15, 7, -6, 13, 14 + i, 13, [cream, walnut, red, sage][i], 1)
    for (let i = 0; i < 4; i++) bottle(-27 + i * 10, 0, 9, 10 + 3 * i, [white, sage, cream, blue][i])
  }
  section('矮凳与秤')
  mesh(new T.CylinderGeometry(12, 16, 28, 32), 0xd99842, 238, 14, 202)
  box(237, 2, 167, 29, 4, 27, white, 2)
  section('双屏升降桌')
  box(442, 75, 43, 200, 4, 70, walnut, 1)
  for (let x of [355, 529]) {
    box(x, 37, 43, 7, 72, 7, black, 1)
    box(x, 2, 43, 9, 4, 63, black, 1)
  }
  for (let x of [403, 468]) {
    box(x, 108, 27, 64, 38, 4, ink, 1)
    box(x, 108, 29, 62, 36, 1, 0x111821)
    box(x, 88, 24, 5, 21, 4, black)
    box(x, 78, 25, 26, 2, 16, black)
  }
  box(443, 77.5, 59, 87, 1, 31, 0x244253, 1)
  box(436, 79, 59, 43, 2, 15, ink, 1)
  for (let i = 0; i < 12; i++) for (let j = 0; j < 4; j++) box(417 + i * 3.4, 80.5, 54 + j * 3.3, 2.9, 1, 2.8, 0x50565e)
  ball(473, 80, 59, 3, 2, 5, chrome)
  box(520, 91, 28, 32, 28, 30, white, 1)
  for (let j = 0; j < 4; j++) box(520, 81 + j * 6.5, 43, 29, 5.8, 2, 0x686059)
  line(
    [
      [350, 77, 69],
      [349, 119, 48],
      [377, 100, 65],
    ],
    1.4,
    black,
  )
  disc(378, 96, 65, 4, 17, ink).rotation.z = -0.4
  section('洞洞板与外设')
  box(431, 156, 8, 168, 48, 3, white, 1)
  for (let x = 352; x < 514; x += 6) for (let y = 137; y < 179; y += 6) box(x, y, 9.6, 0.65, 2.2, 0.3, chrome)
  box(369, 193, 8, 42, 23, 3, cream, 1)
  line(
    [
      [389, 137, 15],
      [392, 150, 15],
      [403, 150, 15],
      [406, 137, 15],
    ],
    1.3,
    black,
  )
  for (let x of [389, 406]) ball(x, 136, 15, 3, 6, 5, ink)
  box(363, 151, 14, 16, 7, 5, black, 2)
  for (let s of [-1, 1]) ball(363 + s * 7, 148, 14, 3, 5, 3, ink)
  section('网背办公椅', 438, 0, 108, -0.22)
  disc(0, 25, 0, 3, 41, chrome)
  for (let i = 0; i < 5; i++) {
    const a = i * 1.257,
      x = Math.cos(a) * 29,
      z = Math.sin(a) * 29
    line(
      [
        [0, 11, 0],
        [x, 6, z],
      ],
      2,
      ink,
    )
    ball(x, 4, z, 4, 4, 4, black)
  }
  box(0, 48, 0, 51, 9, 47, ink, 4)
  box(0, 80, 22, 50, 57, 7, 0x464c50, 3).rotation.x = 0.1
  box(0, 116, 26, 34, 16, 9, 0x505457, 4)
  for (let s of [-1, 1]) {
    box(28 * s, 53, 0, 4, 29, 4, ink)
    box(28 * s, 68, 0, 8, 4, 27, black, 2)
  }
  const cabinet = section('奶白玻璃高柜', 622, 0, 49, -Math.PI / 2)
  box(0, 102, -16, 80, 204, 3, cream)
  for (let s of [-1, 1]) box(39 * s, 102, 0, 2, 204, 35, cream)
  for (let h of [4, 57, 91, 128, 166, 202]) box(0, h, 0, 78, 3, 35, cream)
  box(0, 205, 0, 83, 4, 37, white, 1)
  for (let j = 0; j < 12; j++) box(-32 + j * 5.6, 104, 0, 5, 23 - (j % 3) * 2, 18, [ink, oak, sage, cream][j % 4])
  for (let j = 0; j < 3; j++) box(-24 + j * 24, 69, 0, 22, 20, 26, j === 1 ? sage : white, 1)
  ball(-24, 212, 0, 5, 6, 5, white)
  ball(-24, 213, 4, 3, 3, 2, black)
  const globe = ball(13, 219, 0, 13, 13, 13, blue)
  globe.material.transparent = true
  globe.material.opacity = 0.24
  ball(13, 217, 0, 4, 9, 4, 0x90639c)
  ball(44, 145, 2, 6, 6, 6, red)
  const hinges = []
  for (let s of [-1, 1]) {
    const hinge = new T.Group()
    cabinet.add(hinge)
    hinge.position.set(39 * s, 0, 19)
    hinges.push([hinge, s])
    group = hinge
    const x = -19.4 * s
    panel(x, 30, 0, 38.5, 53)
    for (let i of [-1, 0, 1]) box(x + i * 17, 147, 0, 3.5, 110, 3, white)
    for (let y of [94, 147, 200]) box(x, y, 0, 38, 4, 3, white)
    for (let i of [-1, 1])
      for (let y of [121, 173]) {
        const glass = box(x + 8.5 * i, y, 0, 14, 50, 1, 0x90b3b3)
        glass.material.transparent = true
        glass.material.opacity = 0.42
      }
    for (let y of [43, 147]) disc(-35 * s, y, 3, 1.5, 4, cream).rotation.x = Math.PI / 2
  }
  section('右侧边桌与打印机')
  box(618, 73, 131, 43, 4, 78, walnut, 1)
  for (let z of [98, 163]) {
    box(620, 36, z, 5, 72, 5, ink)
    box(618, 2, z, 42, 4, 5, ink)
  }
  box(625, 95, 105, 24, 40, 22, white, 2)
  box(618, 81, 150, 27, 12, 29, white, 2)
  box(604, 81, 150, 2, 4, 24, ink)
  box(595, 78, 150, 20, 2, 23, cream)
  section('净化器')
  disc(576, 33, 143, 16, 66, white)
  for (let i = 0; i < 48; i++) box(576 + 16 * Math.sin(i * 0.131), 27, 143 + 16 * Math.cos(i * 0.131), 1, 24, 1, chrome)
  section('笔记本推车', 526, 0, 125, -0.27)
  for (let y of [9, 37, 64]) box(0, y, 0, 50, 4, 37, y === 64 ? oak : ink, 2)
  for (let x of [-22, 22])
    for (let z of [-15, 15]) {
      box(x, 34, z, 2, 60, 2, ink)
      ball(x, 4, z, 3, 4, 3, black)
    }
  box(0, 67, 0, 34, 2, 24, chrome, 1)
  box(0, 68, 0, 30, 1, 13, ink)
  box(0, 78, -13, 34, 22, 1, ink).rotation.x = -0.18
  box(0, 78, -12.3, 32, 20, 0.4, 0x92bfd6).rotation.x = -0.18
  section('卫生间门套')
  group.userData.roomId = 'home-bathroom'
  group.userData.wallKey = view.nearestPlanWall(-3.68, -0.915)
  view.furnitureObjects.set('photo-bath-trim', group)
  for (let z of [234, 306]) box(162, 105, z, 15, 210, 3, ink)
  box(162, 211, 270, 15, 4, 75, ink)
  box(162, 236, 270, 12, 46, 70, white)
  section('镜柜背板')
  box(50, 96, 318, 89, 192, 2, white)
  section('悬空洗手台与镜柜')
  box(50, 54, 294, 84, 51, 46, 0xd5cfc5, 1)
  box(50, 81, 294, 86, 5, 48, white, 2)
  ball(50, 83, 292, 29, 1, 16, 0xced7d8)
  disc(50, 84, 292, 2, 0.8, chrome)
  line(
    [
      [50, 83, 312],
      [50, 98, 312],
      [50, 98, 299],
    ],
    1.8,
    chrome,
  )
  box(51, 153, 312, 86, 79, 13, white, 1)
  box(61, 153, 305, 62, 75, 2, 0x9caeb4, 1)
  for (let y of [120, 145, 170]) {
    box(19, y, 304, 20, 2, 13, white)
    for (let i = 0; i < 2; i++) bottle(14 + 9 * i, y + 1, 302, 15 + i * 4, i ? sage : ink)
  }
  for (let x of [16, 24, 79, 86]) bottle(x, 84, 301, (x % 5) + 13, x < 28 ? 0xdca1ab : blue)
  section('毛巾排钩与换气扇')
  box(8, 165, 225, 3, 4, 90, chrome)
  for (let i = 0; i < 5; i++) {
    const z = 193 + i * 16
    ball(12, 165, z, 3, 3, 3, chrome)
    box(13, 136 - (i % 2) * 6, z, 6, 55 + (i % 2) * 12, 14, [cream, ink, 0xb9dcde, red, 0xe0a7ae][i], 3).rotation.x = 0.05 * i
  }
  box(7, 231, 271, 3, 40, 67, chrome)
  disc(10, 231, 271, 17, 4, ink).rotation.z = 1.571
  for (let i = 0; i < 5; i++)
    ball(13, 231 + 8 * Math.cos(i * 1.257), 271 + 8 * Math.sin(i * 1.257), 1, 8, 4, chrome).rotation.x = i * 1.257
  section('坐便器与跨厕黑架')
  box(41, 42, 159, 40, 79, 19, white, 4)
  ball(41, 22, 187, 19, 22, 26, white)
  ball(41, 40, 189, 20, 4, 25, white)
  ball(41, 43, 189, 14, 2, 18, 0xb4bfc1)
  ball(41, 62, 172, 19, 24, 3, white)
  for (let x of [15, 67]) for (let z of [151, 174]) box(x, 81, z, 2, 162, 2, black)
  for (let y of [89, 122, 155]) {
    box(41, y, 163, 54, 3, 25, ink, 1)
    for (let i = 0; i < 3; i++) bottle(24 + i * 12, y + 2, 163, 14 + i * 3, [sage, cream, ink][i], 4)
  }
  box(31, 160, 163, 25, 6, 21, 0x9bb558, 2)
  section('淋浴与转角架')
  disc(145, 145, 192, 1.2, 107, chrome)
  line(
    [
      [155, 196, 192],
      [143, 196, 192],
      [132, 199, 192],
    ],
    2,
    chrome,
  )
  disc(132, 197, 192, 9, 3, chrome).rotation.z = -0.5
  line(
    [
      [146, 190, 192],
      [136, 150, 192],
      [134, 59, 192],
      [146, 70, 192],
    ],
    1.05,
    chrome,
  )
  box(150, 72, 192, 11, 6, 26, chrome, 2)
  box(141, 98, 162, 28, 3, 26, ink, 2)
  bottle(145, 100, 161, 19, black, 4)
  ball(134, 106, 161, 6, 6, 6, sage)
  disc(136, 1, 168, 5, 1, brass)

  view.setOfficeDoors = (fraction) => {
    for (const [leaf, side] of hinges) leaf.rotation.y = ((side * Math.PI) / 2) * fraction
  }
  view.setOfficeDoors(view.officeDoorsOpen ? 1 : 0)
}
