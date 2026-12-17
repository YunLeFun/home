import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

type Point = [number, number, number]
type Finish = number | T.MeshStandardMaterial
export type VehicleOptions = {
  variant: 'base' | 'custom'
  detail?: 'standard' | 'mobile'
  accessories?: Partial<Record<'passengerSeat' | 'windscreen' | 'phoneMount', boolean>>
}

// Stylised Home scale. +Z forward, +X rider's left. The axle centres remain
// fixed in the film rig so both versions share the same seat and grip targets.
export function createFz3(options: VehicleOptions) {
  const lite = options.detail === 'mobile'
  const custom = options.variant === 'custom'
  const { passengerSeat = custom, windscreen = custom, phoneMount = custom } = options.accessories ?? {}
  const sides = [-1, 1]
  const bike = new T.Group()
  bike.name = 'yunbot_01'
  bike.userData = {
    variant: options.variant,
    detail: options.detail ?? 'standard',
    passengerSeat,
    windscreen,
    phoneMount,
  }
  function group(parent: T.Group, name: string, x = 0, y = 0, z = 0) {
    const g = new T.Group()
    g.name = name
    g.position.set(x, y, z)
    parent.add(g)
    return g
  }
  const body = group(bike, 'Chassis')
  const steering = group(bike, 'Steering', 0, 0, 0.246)
  const fork = group(steering, 'Fork', 0, 0, -0.246)
  const mats = new Map<number, T.MeshStandardMaterial>()
  function paint(color: number, roughness = 0.58, metalness = 0.05, emissive = 0) {
    return new T.MeshStandardMaterial({ color, roughness, metalness, emissive })
  }
  function mesh(o: T.Group, shape: T.BufferGeometry, c: Finish, x = 0, y = 0, z = 0) {
    if (typeof c === 'number' && !mats.has(c)) mats.set(c, paint(c))
    const b = new T.Mesh(shape, typeof c === 'number' ? mats.get(c)! : c)
    b.position.set(x, y, z)
    o.add(b)
    b.receiveShadow = b.castShadow = true
    return b
  }
  function box(
    o: T.Group,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    c: Finish,
    r = 0,
  ) {
    return mesh(
      o,
      r ? new RoundedBoxGeometry(w, h, d, lite ? 1 : 2, r) : new T.BoxGeometry(w, h, d),
      c,
      x,
      y,
      z,
    )
  }
  function oval(o: T.Group, x: number, y: number, z: number, w: number, h: number, d: number, c: Finish) {
    return mesh(o, new T.SphereGeometry(1, lite ? 10 : 20, lite ? 7 : 12).scale(w, h, d), c, x, y, z)
  }
  function pole(o: T.Group, a: Point, b: Point, r: number, c: Finish) {
    const start = new T.Vector3(...a),
      delta = new T.Vector3(...b).sub(start)
    const mid = start.addScaledVector(delta, 0.5)
    const rod = mesh(o, new T.CylinderGeometry(r, r, delta.length(), lite ? 10 : 20), c, mid.x, mid.y, mid.z)
    rod.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), delta.normalize())
    return rod
  }
  function line(o: T.Group, pts: Point[], r: number, c: Finish, closed = false) {
    const path = new T.CatmullRomCurve3(
      pts.map((p) => new T.Vector3(...p)),
      closed,
    )
    return mesh(
      o,
      new T.TubeGeometry(path, Math.max(8, pts.length * (lite ? 2 : 4)), r, lite ? 5 : 8, closed),
      c,
    )
  }
  function panel(o: T.Group, points: [number, number][], w: number, c: Finish, r = 0.012) {
    const shape = new T.Shape(points.map(([z, y]) => new T.Vector2(-z, y)))
    shape.closePath()
    const geo = new T.ExtrudeGeometry(shape, {
      depth: w,
      bevelThickness: r,
      bevelSize: r,
      bevelSegments: lite ? 2 : 4,
    })
    geo.translate(0, 0, -w / 2)
    geo.rotateY(Math.PI / 2)
    return mesh(o, geo, c)
  }
  const black = 0x1a2029,
    rubber = 0x252933
  const silver = paint(0xc0c6cb, 0.34, 0.36),
    metal = paint(0x89939f, 0.35, 0.4)
  const orange = paint(0xff802e, 0.32, 0.19),
    graphite = paint(0x414955, 0.38, 0.18)
  const glass = paint(0x101829, 0.18, 0.27)
  const leather = paint(0x39343a, 0.82)
  const red = paint(0xff4434, 0.25, 0.1, 0xee1911)
  const blue = paint(0x43afff, 0.22, 0.05, 0x167bff)
  const white = paint(0xfffbeb, 0.24, 0.04, 0xe0faff)
  const wheels: T.Group[] = []
  for (const s of sides) {
    const z = 0.397 * s,
      front = s > 0,
      radius = front ? 0.176 : 0.164,
      section = front ? 0.035 : 0.047
    const parent = front ? fork : body
    const wheel = group(parent, front ? 'FrontWheel' : 'RearWheel', 0, radius, z)
    wheel.userData.radius = radius
    wheels.push(wheel)
    function ring(r: number, width: number, c: Finish) {
      mesh(wheel, new T.TorusGeometry(r, width, lite ? 8 : 16, lite ? 32 : 64), c).rotation.y = Math.PI / 2
    }
    ring(radius - section, section, 0x20252c)
    ring(radius - section * 1.7, 0.009, metal)
    pole(wheel, [-0.048, 0, 0], [0.048, 0, 0], front ? 0.034 : 0.092, graphite)
    for (const side of sides) {
      pole(wheel, [0.048 * side, 0, 0], [0.078 * side, 0, 0], 0.019, metal)
      if (front) {
        for (let n = 0; n < 5; n++) {
          const a = (n * Math.PI * 2) / 5
          pole(
            wheel,
            [side * 0.025, 0.02 * Math.sin(a), 0.02 * Math.cos(a)],
            [side * 0.021, 0.12 * Math.sin(a + 0.22), 0.12 * Math.cos(a + 0.22)],
            0.011,
            graphite,
          )
        }
      }
      if (!lite) {
        for (let n = 0; n < 24; n++) {
          const a = (n * Math.PI) / 12
          const tread: Point[] = [0.08, 0.4, 0.75, 1.07].map((t) => {
            const r = radius - section + section * Math.cos(t)
            return [side * section * Math.sin(t), r * Math.sin(a + t * 0.16), r * Math.cos(a + t * 0.16)]
          })
          line(wheel, tread, 0.00115, black)
        }
      }
    }
    if (front) {
      pole(wheel, [0.041, 0, 0], [0.045, 0, 0], 0.067, silver)
      if (!lite)
        for (let j = 0; j < 14; j++)
          oval(
            wheel,
            0.045,
            0.054 * Math.cos(j * 0.449),
            0.054 * Math.sin(j * 0.449),
            0.001,
            0.004,
            0.004,
            black,
          )
    }
    // A thin curved fender follows the tyre, leaving clearance at full roll.
    const arch = new T.CylinderGeometry(
      radius + 0.023,
      radius + 0.023,
      front ? 0.091 : 0.108,
      lite ? 20 : 42,
      1,
      true,
      -1.29,
      2.52,
    )
    arch.rotateZ(Math.PI / 2)
    arch.rotateX(-Math.PI / 2)
    const cover = paint(0x303944, 0.5)
    cover.side = T.DoubleSide
    mesh(parent, arch, cover, 0, radius, z)
    for (const side of sides) {
      const pts: Point[] = Array.from({ length: 18 }, (_, i) => {
        const a = -1.29 + (2.52 * i) / 17
        return [
          side * (front ? 0.0455 : 0.054),
          radius + (radius + 0.023) * Math.cos(a),
          z - (radius + 0.023) * Math.sin(a),
        ]
      })
      line(parent, pts, 0.004, graphite)
      if (front) {
        line(
          parent,
          [
            [side * 0.065, 0.278, 0.355],
            [side * 0.066, 0.324, 0.34],
            [side * 0.046, 0.361, 0.324],
          ],
          0.009,
          graphite,
        )
        pole(parent, [side * 0.066, 0.307, 0.344], [side * 0.077, 0.307, 0.344], 0.008, metal)
      } else {
        pole(parent, [side * 0.057, 0.31, -0.28], [side * 0.079, 0.338, -0.293], 0.009, black)
      }
    }
  }
  panel(
    body,
    [
      [-0.26, 0.351],
      [-0.105, 0.346],
      [-0.077, 0.309],
      [-0.116, 0.205],
      [-0.25, 0.218],
    ],
    0.171,
    black,
  )
  panel(
    body,
    [
      [-0.235, 0.34],
      [-0.115, 0.336],
      [-0.101, 0.313],
      [-0.132, 0.226],
      [-0.235, 0.296],
    ],
    0.186,
    silver,
    0.006,
  )
  box(body, 0, 0.211, 0.045, 0.237, 0.081, 0.298, rubber, 0.018)
  box(body, 0, 0.253, 0.045, 0.236, 0.018, 0.29, black, 0.008)
  for (let j = 0; j < 12; j++) box(body, 0, 0.263, -0.075 + j * 0.022, 0.204, 0.004, 0.009, 0x444b54)
  for (const s of sides) {
    const x = s * 0.105
    line(
      body,
      [
        [x, 0.386, 0.265],
        [x, 0.28, 0.235],
        [x, 0.188, 0.201],
        [x, 0.17, 0.169],
        [x, 0.17, -0.07],
        [x, 0.189, -0.111],
        [x, 0.277, -0.231],
        [x, 0.312, -0.265],
        [x, 0.372, -0.258],
        [x, 0.376, -0.17],
        [x, 0.367, -0.087],
        [x, 0.327, -0.073],
        [x, 0.191, -0.111],
      ],
      0.015,
      orange,
    )
    pole(body, [x, 0.375, -0.258], [x, 0.34, -0.295], 0.019, black)
    pole(body, [s * 0.081, 0.164, -0.397], [s * 0.084, 0.18, -0.103], 0.019, black)
    pole(fork, [s * 0.066, 0.176, 0.397], [s * 0.066, 0.3, 0.344], 0.019, rubber)
    pole(fork, [s * 0.066, 0.261, 0.36], [s * 0.066, 0.407, 0.299], 0.013, silver)
    pole(fork, [s * 0.086, 0.248, 0.366], [s * 0.086, 0.287, 0.348], 0.009, 0xffae27)
    const damper = group(body, s > 0 ? 'SpringL' : 'SpringR', s * 0.089, 0.164, -0.397)
    damper.rotation.x = 0.51
    pole(damper, [0, 0, 0], [0, 0.207, 0], 0.011, metal)
    pole(damper, [0, 0.042, 0], [0, 0.178, 0], 0.015, black)
    for (const y of [0.032, 0.184]) pole(damper, [0, y - 0.007, 0], [0, y + 0.007, 0], 0.032, metal)
    for (const y of [0, 0.204]) {
      pole(damper, [-0.027 * s, y, 0], [0.021 * s, y, 0], 0.019, black)
      pole(damper, [0.021 * s, y, 0], [0.026 * s, y, 0], 0.011, metal)
    }
    const count = lite ? 36 : 76
    line(
      damper,
      Array.from({ length: count + 1 }, (_, i) => [
        0.024 * Math.cos((i * 13 * Math.PI) / count),
        0.04 + (i * 0.136) / count,
        0.024 * Math.sin((i * 13 * Math.PI) / count),
      ]),
      0.0055,
      graphite,
    )
  }

  function saddle(parent: T.Group, z: number, w: number, d: number, y: number) {
    box(parent, 0, y - 0.032, z, w - 0.008, 0.045, d - 0.006, black, 0.018)
    box(parent, 0, y, z, w, 0.068, d, leather, 0.028)
    const a = w / 2 - 0.007,
      b = d / 2 - 0.007,
      h = y + 0.023
    const seam: Point[] = []
    for (let j = 0; j < 4; j++) {
      for (let i = 0; i <= 4; i++) {
        const t = (Math.PI / 2) * (j + i / 4)
        seam.push([
          (j === 0 || j === 3 ? 1 : -1) * (a - 0.023) + 0.023 * Math.cos(t),
          h,
          z + (j < 2 ? 1 : -1) * (b - 0.023) + 0.023 * Math.sin(t),
        ])
      }
    }
    line(parent, seam, 0.0018, 0xd68a56, true)
    if (!lite)
      for (const s of sides)
        for (let n = 0; n < 4; n++)
          box(parent, (s * w) / 2, y - 0.009 + n * 0.004, z, 0.001, 0.0015, d - 0.056, 0x534950)
  }
  const seat = group(body, 'Saddle')
  saddle(seat, -0.18, 0.232, 0.234, 0.425)
  // Taper the front edge and its piping together, leaving room for the rider.
  for (const part of seat.children) {
    if (!(part instanceof T.Mesh)) continue
    const positions = part.geometry.getAttribute('position')
    for (let i = 0; i < positions.count; i++) {
      const z = positions.getZ(i) + part.position.z
      const taper = 1 - 0.16 * T.MathUtils.smoothstep(z, -0.225, -0.063)
      positions.setX(i, (positions.getX(i) + part.position.x) * taper - part.position.x)
    }
    part.geometry.computeVertexNormals()
  }
  const stand = group(body, 'Kickstand', 0.111, 0.16, -0.126)
  pole(stand, [0, 0, 0], [0.065, -0.153, -0.06], 0.007, graphite)
  box(stand, 0.066, -0.154, -0.06, 0.032, 0.012, 0.048, black, 0.005)
  stand.rotation.x = 1.06
  pole(body, [0.08, 0.164, -0.126], [0.119, 0.164, -0.126], 0.014, metal)
  const tail = group(body, 'TailLamp')
  const end = passengerSeat ? -0.527 : -0.3
  if (passengerSeat) {
    const rear = group(body, 'PassengerSeat')
    box(rear, 0, 0.386, -0.402, 0.19, 0.054, 0.231, black, 0.018)
    saddle(rear, -0.415, 0.2, 0.214, 0.443)
    for (const s of sides) {
      line(
        rear,
        [
          [s * 0.085, 0.351, -0.246],
          [s * 0.089, 0.372, -0.388],
          [s * 0.094, 0.383, -0.496],
          [s * 0.092, 0.399, -0.537],
          [s * 0.062, 0.408, -0.554],
          [0, 0.408, -0.554],
        ],
        0.011,
        graphite,
      )
      pole(rear, [s * 0.058, 0.403, -0.536], [s * 0.058, 0.568, -0.575], 0.012, black)
      pole(rear, [s * 0.085, 0.173, -0.229], [s * 0.147, 0.152, -0.229], 0.011, metal)
      box(rear, s * 0.154, 0.157, -0.229, 0.066, 0.019, 0.09, rubber, 0.008)
      if (!lite)
        for (let j = -3; j <= 3; j++)
          box(rear, s * 0.154, 0.167, -0.229 + j * 0.011, 0.052, 0.003, 0.005, graphite)
    }
    const back = group(rear, 'Backrest', 0, 0.562, -0.572)
    back.rotation.x = -0.19
    box(back, 0, 0, 0, 0.177, 0.092, 0.044, black, 0.02)
    box(back, 0, 0.002, 0.018, 0.173, 0.084, 0.037, leather, 0.017)
    box(back, 0, -0.038, -0.016, 0.14, 0.008, 0.009, red, 0.004)
  } else {
    line(
      body,
      [
        [0.086, 0.369, -0.24],
        [0.094, 0.383, -0.3],
        [0.072, 0.388, -0.321],
        [-0.072, 0.388, -0.321],
        [-0.094, 0.383, -0.3],
        [-0.086, 0.369, -0.24],
      ],
      0.009,
      graphite,
    )
  }
  box(tail, 0, 0.352, end + 0.012, 0.177, 0.052, 0.056, black, 0.015)
  line(
    tail,
    [
      [-0.085, 0.357, end + 0.002],
      [-0.069, 0.349, end - 0.016],
      [0, 0.346, end - 0.024],
      [0.069, 0.349, end - 0.016],
      [0.085, 0.357, end + 0.002],
    ],
    0.01,
    red,
  )
  // A stylised blank plate intentionally carries no identifying text.
  const bracket = group(body, 'RearGuard', 0, 0.243, -0.579)
  bracket.rotation.x = 0.39
  box(bracket, 0, 0, 0, 0.09, 0.114, 0.015, graphite, 0.007)
  box(bracket, 0, -0.034, -0.011, 0.129, 0.057, 0.008, 0xe4e8ef, 0.004)
  box(bracket, 0, 0.006, -0.012, 0.061, 0.009, 0.006, red)
  for (const s of sides) pole(body, [s * 0.046, 0.164, -0.397], [s * 0.039, 0.255, -0.574], 0.007, black)

  // The lower shell and lamp stay on the bike with or without the smoked screen.
  panel(
    fork,
    [
      [0.235, 0.341],
      [0.199, 0.534],
      [0.17, 0.605],
      [0.206, 0.599],
      [0.335, 0.391],
      [0.327, 0.361],
    ],
    0.173,
    black,
    0.01,
  )
  const nose = group(fork, 'Nose', 0, 0.485, 0.298)
  nose.rotation.x = -0.57
  const outline = new T.Shape()
  outline.moveTo(-0.057, -0.065)
  outline.quadraticCurveTo(-0.084, -0.063, -0.09, -0.017)
  outline.lineTo(-0.094, 0.039)
  outline.quadraticCurveTo(-0.093, 0.079, -0.058, 0.098)
  outline.lineTo(0.058, 0.098)
  outline.quadraticCurveTo(0.093, 0.079, 0.094, 0.039)
  outline.lineTo(0.09, -0.017)
  outline.quadraticCurveTo(0.084, -0.063, 0.057, -0.065)
  outline.closePath()
  const shell = new T.ExtrudeGeometry(outline, {
    depth: 0.033,
    bevelSize: 0.013,
    bevelThickness: 0.015,
    bevelSegments: lite ? 2 : 5,
    curveSegments: lite ? 4 : 9,
  })
  const surface = shell.getAttribute('position')
  for (let i = 0; i < surface.count; i++) {
    const x = surface.getX(i)
    surface.setZ(i, surface.getZ(i) - 0.028 - 1.65 * x * x)
  }
  shell.computeVertexNormals()
  mesh(nose, shell, silver)
  box(nose, 0, -0.084, -0.013, 0.173, 0.028, 0.052, graphite, 0.012)
  line(
    nose,
    [
      [-0.085, -0.079, -0.002],
      [-0.081, -0.079, 0.014],
      [0, -0.079, 0.021],
      [0.081, -0.079, 0.014],
      [0.085, -0.079, -0.002],
    ],
    0.006,
    white,
  )
  pole(nose, [0, -0.027, 0.02], [0, -0.027, 0.024], 0.023, metal)
  pole(nose, [0, -0.027, 0.024], [0, -0.027, 0.026], 0.019, black)
  // A rounded Y monogram, legible on the small circular badge.
  const emblem = group(nose, 'YunbotEmblem', 0, -0.027, 0.027)
  const enamel = paint(0xf4fbff, 0.3, 0.1, 0x283340)
  for (const s of sides) {
    pole(emblem, [s * 0.009, 0.009, 0], [0, -0.001, 0], 0.0026, enamel)
    oval(emblem, s * 0.009, 0.009, 0, 0.0026, 0.0026, 0.0026, enamel)
  }
  pole(emblem, [0, -0.001, 0], [0, -0.011, 0], 0.0026, enamel)
  for (const y of [-0.001, -0.011]) oval(emblem, 0, y, 0, 0.0026, 0.0026, 0.0026, enamel)
  if (windscreen) {
    const screen = group(nose, 'Windscreen')
    // Rounded, slightly convex shield, flared at the upper corners.
    const contour: [number, number][] = [
      [-0.052, 0.014],
      [-0.065, 0.029],
      [-0.094, 0.167],
      [-0.089, 0.186],
      [-0.068, 0.196],
      [0.068, 0.196],
      [0.089, 0.186],
      [0.094, 0.167],
      [0.065, 0.029],
      [0.052, 0.014],
    ]
    const shape = new T.Shape(contour.map(([x, y]) => new T.Vector2(x, y)))
    shape.closePath()
    const geo = new T.ExtrudeGeometry(shape, {
      depth: 0.009,
      bevelSegments: 3,
      bevelThickness: 0.004,
      bevelSize: 0.005,
    })
    const pos = geo.getAttribute('position')
    for (let i = 0; i < pos.count; i++) pos.setZ(i, 0.043 + pos.getZ(i) - 2 * pos.getX(i) ** 2)
    geo.computeVertexNormals()
    mesh(screen, geo, glass)
    box(screen, 0, 0.036, 0.055, 0.068, 0.044, 0.009, black, 0.004)
    for (const s of sides)
      for (const y of [0.022, 0.05]) oval(screen, s * 0.026, y, 0.06, 0.0026, 0.0026, 0.0015, metal)
    for (const s of sides) pole(screen, [s * 0.045, 0.038, 0.035], [s * 0.068, 0.129, -0.046], 0.006, black)
    line(
      screen,
      [
        [-0.088, 0.185, 0.035],
        [-0.065, 0.196, 0.045],
        [0, 0.197, 0.054],
        [0.065, 0.196, 0.045],
        [0.088, 0.185, 0.035],
      ],
      0.002,
      graphite,
    )
  }
  line(
    fork,
    [
      [0.051, 0.38, 0.316],
      [0.047, 0.303, 0.298],
      [0.06, 0.21, 0.334],
      [0.069, 0.174, 0.359],
    ],
    0.003,
    black,
  )
  box(fork, 0, 0.607, 0.19, 0.151, 0.045, 0.078, graphite, 0.014).rotation.x = -0.38
  pole(fork, [0, 0.54, 0.208], [0, 0.657, 0.166], 0.029, black)
  const meter = group(fork, 'Dashboard', 0, 0.675, 0.165)
  meter.rotation.x = -0.62
  box(meter, 0, 0, 0, 0.181, 0.032, 0.111, black, 0.015)
  box(meter, 0, 0.014, 0, 0.167, 0.009, 0.097, glass, 0.004)
  for (const s of sides) box(meter, s * 0.074, 0.019, 0, 0.005, 0.003, 0.074, blue)
  for (let i = 0; i < 5; i++) box(meter, -0.02 + 0.01 * i, 0.019, -0.026, 0.007, 0.002, 0.007, blue)
  for (const s of sides) {
    const controls = group(fork, s > 0 ? 'GripL' : 'GripR', s * 0.13, 0.648, 0.077)
    pole(controls, [-0.05, 0, 0], [0.05, 0, 0], 0.012, rubber)
    pole(controls, [s * 0.048, 0, 0], [s * 0.056, 0, 0], 0.013, metal)
    box(controls, -s * 0.039, 0.001, 0.008, 0.033, 0.037, 0.042, black, 0.006)
    box(controls, -s * 0.038, 0.012, -0.013, 0.011, 0.008, 0.008, s > 0 ? 0xe74035 : 0x98ca72)
    pole(fork, [s * 0.09, 0.648, 0.079], [s * 0.162, 0.654, 0.163], 0.013, black)
    pole(fork, [s * 0.162, 0.654, 0.163], [0, 0.657, 0.166], 0.013, black)
    line(
      controls,
      [
        [-s * 0.046, 0, 0.023],
        [-s * 0.032, 0.002, 0.049],
        [s * 0.035, -0.008, 0.04],
        [s * 0.071, -0.013, 0.033],
      ],
      0.0045,
      graphite,
    )
    oval(controls, s * 0.071, -0.013, 0.033, 0.007, 0.007, 0.007, black)
    line(
      fork,
      [
        [s * 0.141, 0.646, 0.139],
        [s * 0.251, 0.655, 0.163],
        [s * 0.29, 0.698, 0.21],
        [s * 0.331, 0.815, 0.266],
      ],
      0.006,
      black,
    )
    const mirror = group(fork, s > 0 ? 'MirrorL' : 'MirrorR', s * 0.331, 0.815, 0.266)
    mirror.rotation.y = s * 0.32
    oval(mirror, 0, 0, 0, 0.049, 0.046, 0.014, black)
    oval(mirror, 0, 0, -0.007, 0.043, 0.04, 0.01, paint(0xa8c8dc, 0.24, 0.22))
  }
  if (phoneMount) {
    const mount = group(fork, 'PhoneMount')

    const cocoa = 0x8e5346,
      clay = 0xbc7964,
      cream = 0xffebc7,
      blush = 0xffae9b
    const rack = group(mount, 'Cradle', 0.189, 0.706, 0.253)
    rack.scale.setScalar(0.81)
    rack.rotation.set(0.22, 0.22, 0, 'YXZ')
    line(
      mount,
      [
        [0.141, 0.65, 0.137],
        [0.157, 0.608, 0.205],
        [0.186, 0.615, 0.29],
        [0.189, 0.705, 0.274],
      ],
      0.007,
      black,
    )
    box(rack, 0, 0, 0, 0.095, 0.141, 0.021, cocoa, 0.009)
    for (const y of [-0.059, 0.059]) oval(rack, 0, y, 0, 0.047, 0.026, 0.011, cocoa)
    oval(rack, 0, 0, -0.01, 0.047, 0.074, 0.009, clay)
    function bear(o: T.Group, k: number) {
      const b = group(o, k > 0.5 ? 'Bear' : 'Cub')
      b.scale.setScalar(k)
      oval(b, 0, 0, 0, 0.052, 0.046, 0.024, clay)
      for (const i of [-1, 1]) {
        oval(b, i * 0.035, 0.034, 0.001, 0.017, 0.017, 0.014, clay)
        oval(b, i * 0.017, 0.005, -0.023, 0.004, 0.005, 0.003, 0x302525)
        oval(b, i * 0.032, -0.009, -0.019, 0.011, 0.008, 0.003, blush)
      }
      oval(b, 0, 0, -0.025, 0.005, 0.004, 0.003, 0x372523)
      return b
    }
    const cub = bear(rack, 0.78)
    cub.position.set(0, 0.011, -0.017)
    const mini = bear(rack, 0.43)
    mini.position.set(0.065, 0.046, -0.01)
    oval(rack, 0.063, 0.022, -0.006, 0.016, 0.016, 0.015, clay)
    for (const i of [-1, 1]) {
      box(rack, i * 0.047, 0, -0.009, 0.016, 0.037, 0.035, cream, 0.004)
      box(rack, i * 0.021, -0.063, -0.019, 0.021, 0.013, 0.033, cream, 0.003)
      oval(rack, i * 0.019, -0.026, -0.028, 0.011, 0.013, 0.007, cocoa)
    }
    pole(rack, [0, 0.055, 0.01], [0, 0.104, 0.01], 0.009, cocoa)
    const hood = group(rack, 'Shade', 0, 0.099, -0.019)
    mesh(
      hood,
      new T.SphereGeometry(1, lite ? 14 : 36, lite ? 8 : 18, 0, Math.PI * 2, 0, Math.PI / 2),
      clay,
      0,
      0,
      0,
    ).scale.set(0.087, 0.078, 0.081)
    oval(hood, 0, 0, 0, 0.089, 0.005, 0.082, cream)
    for (const s of [-1, 1]) {
      oval(hood, s * 0.046, 0.065, 0, 0.019, 0.019, 0.018, clay)
      oval(hood, s * 0.021, 0.027, -0.076, 0.005, 0.005, 0.004, 0x362725)
      oval(hood, s * 0.046, 0.014, -0.067, 0.015, 0.011, 0.005, blush)
    }
    oval(hood, 0, 0.021, -0.079, 0.006, 0.004, 0.004, 0x392421)
  }
  // Batch only static surfaces within each rig node, retaining local pivots.
  const groups: T.Group[] = []
  bike.traverse((obj) => {
    if (obj instanceof T.Group) groups.push(obj)
  })
  for (const parent of groups) {
    const batches = new Map<T.Material, T.BufferGeometry[]>()
    for (const part of [...parent.children]) {
      if (!(part instanceof T.Mesh)) continue
      part.updateMatrix()
      const geo: T.BufferGeometry = part.geometry
      geo.applyMatrix4(part.matrix)
      geo.deleteAttribute('uv')
      if (!geo.index) geo.setIndex(Array.from({ length: geo.getAttribute('position').count }, (_, i) => i))
      const list = batches.get(part.material) ?? []
      list.push(geo)
      batches.set(part.material, list)
      parent.remove(part)
    }
    for (const [mat, geos] of batches) {
      const joined = new T.Mesh(geos.length === 1 ? geos[0] : mergeGeometries(geos), mat)
      joined.castShadow = joined.receiveShadow = true
      parent.add(joined)
    }
  }
  return { root: bike, steering, wheels }
}
