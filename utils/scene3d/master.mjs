import { Reflector } from 'three/addons/objects/Reflector.js'
import { createBeddingMaterial } from './bedding'
import { createMasterDuvetSim } from './duvet-sim'
import { clampSmartBedFraction, SMART_BED_SPEC } from './smart-bed'

// Master bedroom, set 05. Dimensions in metres relative to each editable item.
// The upholstered side faces the window; bed local +Z runs toward the TV.
export function furnishMaster(T, view, kit, root) {
  const ivory = '#faf7ef',
    porcelain = '#fffdfa',
    ash = '#e3dfd3'
  const charcoal = '#252933',
    black = '#191d26',
    metal = '#737d85'
  const mint = '#d1e3d9',
    timber = '#815636',
    navy = '#354960'
  const mat = (value) => (value?.isMaterial ? value : kit.material(value))
  function item(key, name) {
    const group = view.furnitureObjects.get('home-' + key)
    if (!group) return
    group.name = name
    // Keep Home's contact shadows, picking identifiers and pose.
    for (const child of [...group.children])
      if (child.name !== 'ground-shadow' && !child.morphTargetInfluences) group.remove(child)
    return group
  }
  function mesh(group, geometry, color, x, y, z, shadow = true) {
    const part = kit.mesh(geometry, mat(color), x, y, z, shadow)
    group.add(part)
    return part
  }
  function box(group, x, y, z, w, h, d, color, radius = 0.006) {
    return mesh(group, kit.roundedBox(w, h, d, radius), color, x, y, z)
  }
  function ball(group, x, y, z, rx, ry, rz, color) {
    const part = mesh(group, kit.sphere(1, 20, 14), color, x, y, z)
    part.scale.set(rx, ry, rz)
    return part
  }
  function cylinder(group, x, y, z, r, h, color, r2 = r) {
    return mesh(group, kit.cylinder(r, r2, h, 32), color, x, y, z)
  }
  function bar(group, from, to, r, color) {
    const a = new T.Vector3(...from),
      b = new T.Vector3(...to)
    const dir = b.clone().sub(a),
      mid = a.clone().lerp(b, 0.5)
    const part = cylinder(group, mid.x, mid.y, mid.z, r, dir.length(), color)
    part.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), dir.normalize())
    return part
  }
  function cord(group, points, radius, color) {
    const path = new T.CatmullRomCurve3(points.map((p) => new T.Vector3(...p)))
    return mesh(group, kit.track(new T.TubeGeometry(path, 44, radius, 7, false)), color, 0, 0, 0, false)
  }
  function frame(group, name, x, y, z, yaw = 0) {
    const child = new T.Group()
    child.name = name
    child.position.set(x, y, z)
    child.rotation.y = yaw
    group.add(child)
    return child
  }
  // The ceiling is one-sided so the usual cutaway stays open. Skirting and
  // crown moulding follow each actual wall, including when it is cut away.
  const ceiling = mesh(root, kit.plane(3.29, 2.97), kit.material('#fffefb'), 2.835, 2.591, 0.525, false)
  ceiling.rotation.x = Math.PI / 2
  ceiling.raycast = () => {}
  function trim(name, x, z, length, yaw, start = 0) {
    const group = frame(root, name, x, 0, z, yaw)
    group.userData.roomId = 'home-bedroom-a'
    group.userData.wallKey = view.nearestPlanWall(x, z)
    view.furnitureObjects.set('photo-trim-' + name, group)
    const strip = (h, w, d, color, y) => {
      const part = box(group, 0, y, d / 2, w, h, d, color, 0.003)
      part.raycast = () => {}
      part.castShadow = false
    }
    strip(0.072, length, 0.016, '#a37954', 0.036)
    for (let i = 0; i < 3; i++) strip(0.022, length + start, 0.018 + i * 0.014, porcelain, 2.531 + 0.022 * i)
    return group
  }
  trim('床头墙', 4.435, 0.525, 2.903, -Math.PI / 2)
  trim('衣柜墙', 2.835, -0.919, 3.201, 0)
  const south = trim('空调墙', 1.918, 1.968, 1.393, Math.PI)
  trim('床头柜墙', 4.242, 1.968, 0.401, Math.PI)
  trim('电视墙', 1.237, 0.989, 1.958, Math.PI / 2)
  for (let i = 0; i < 3; i++)
    box(south, -1.592, 2.531 + 0.022 * i, 0.01 + 0.007 * i, 1.79, 0.022, 0.018 + i * 0.014, porcelain, 0.002)
  // Recessed lintel at the head of the bay, and the white return over the curtains.
  box(south, -1.362, 2.334, -0.224, 1.433, 0.334, 0.456, '#faf7ef')
  // Dark jamb and door return at the camera's shoulder. In the cutaway
  // leave the doorway open, as with the other rooms.
  const jamb = frame(root, '主卧 · 深色门套', 1.172, 0, -0.425, Math.PI / 2)
  jamb.userData.roomId = 'home-bedroom-a'
  jamb.userData.eyeOnly = true
  view.furnitureObjects.set('photo-bedroom-jamb', jamb)
  for (const s of [-1, 1]) box(jamb, s * 0.375, 1.046, 0.005, 0.049, 2.092, 0.156, '#272a32')
  box(jamb, 0, 2.095, 0.005, 0.8, 0.052, 0.156, '#272a32')
  box(jamb, 0, 1.044, -0.046, 0.723, 2.076, 0.035, '#373942', 0.008)
  box(jamb, -0.296, 0.98, -0.008, 0.066, 0.192, 0.039, '#2a2e36')
  box(jamb, -0.24, 1.01, 0.026, 0.145, 0.026, 0.035, metal)
  const bed = item('bedroom-a-bed', '主卧 · 奶油智能软包床')
  if (bed) {
    box(bed, 0, 0.045, 0, 1.42, 0.09, 1.96, '#c5bcae', 0.018)
    box(bed, 0, 0.205, 0, 1.5, 0.3, 2.05, ivory, 0.025)
    // Recessed dark steel subframe for the motorized smart bed base.
    const subframe = box(bed, 0, 0.31, 0, 1.34, 0.04, 1.82, charcoal, 0.008)
    subframe.name = 'SmartBedSubframe'
    // Stationary lower mattress (foot section facing the TV cart along +Z).
    const { lowerMattress, backrestDeck, mintPillow } = SMART_BED_SPEC
    box(bed, 0, lowerMattress.cy, lowerMattress.cz, lowerMattress.w, lowerMattress.h, lowerMattress.d, '#f8f8f3', lowerMattress.radius)
    // Rounded hinge seam bolster hiding the flex joint across tilt angles.
    box(bed, 0, 0.41, -0.28, 1.49, 0.21, 0.14, '#f8f8f3', 0.06)
    box(bed, 0, 0.64, -0.964, 1.52, 1.28, 0.115, '#e1d4bf', 0.047)
    const cloth = kit.canvasTexture(1024, 512, (ctx) => {
      ctx.fillStyle = '#ede1ca'
      ctx.fillRect(0, 0, 1024, 512)
      for (let y = 0; y < 512; y += 40)
        for (let x = 0; x < 1024; x += 40) {
          ctx.beginPath()
          ctx.roundRect(x + 0.5, y + 0.5, 39, 39, 8)
          const thread = ctx.createLinearGradient(x, y, x + 8, y + 36)
          thread.addColorStop(0, '#f8eedb')
          thread.addColorStop(0.52, '#f4ead5')
          thread.addColorStop(1, '#ebddc5')
          ctx.fillStyle = thread
          ctx.fill()
          ctx.strokeStyle = '#d4c5ad'
          ctx.lineWidth = 1.5
          ctx.stroke()
        }
      for (const [x, y, r] of [
        [832, 330, 16],
        [865, 294, 24],
        [900, 328, 12],
      ]) {
        ctx.beginPath()
        ctx.moveTo(x, y)
        ctx.lineTo(x + 3, 374)
        ctx.strokeStyle = '#66794f'
        ctx.lineWidth = 4
        ctx.stroke()
        for (let j = 0; j < 10; j++) {
          const a = (j * Math.PI) / 5
          ctx.beginPath()
          ctx.ellipse(x + Math.cos(a) * r * 0.74, y + Math.sin(a) * r * 0.74, r * 0.52, r * 0.25, a, 0, Math.PI * 2)
          ctx.fillStyle = '#edaf35'
          ctx.fill()
        }
        ctx.beginPath()
        ctx.arc(x, y, r * 0.55, 0, Math.PI * 2)
        ctx.fillStyle = '#4f3f2c'
        ctx.fill()
      }
      ctx.fillStyle = '#bcac8f'
      ctx.fillRect(75, 364, 80, 4)
      ctx.fillStyle = '#867866'
      ctx.fillRect(103, 354, 23, 8)
    })
    const tufted = kit.ownMaterial('#ffffff', { map: cloth, roughness: 1 })
    tufted.bumpMap = cloth
    tufted.bumpScale = 0.002
    box(bed, 0, 0.894, -0.896, 1.498, 0.79, 0.08, '#ebdec6', 0.038)
    const pad = mesh(bed, kit.plane(1.447, 0.73), tufted, 0, 0.895, -0.855, false)
    pad.name = '米色绗缝与向日葵刺绣'
    // Motorized hinged backrest pivoting upward (+rotation.x lifts -Z head end).
    // Hinge sits at z = -0.28 so the backrest rises cleanly behind the folded duvet cuff.
    const { pivotY, pivotZ, maxAngle } = SMART_BED_SPEC
    const backrest = frame(bed, 'SmartBedBackrest', 0, pivotY, pivotZ)
    box(backrest, 0, -0.005, -0.32, 1.38, 0.035, 0.62, charcoal, 0.006)
    box(backrest, 0, backrestDeck.cy, backrestDeck.cz, backrestDeck.w, backrestDeck.h, backrestDeck.d, '#f8f8f3', backrestDeck.radius)
    box(backrest, mintPillow.x, mintPillow.cy, mintPillow.cz, mintPillow.w, mintPillow.h, mintPillow.d, mint, mintPillow.radius).rotation.y = mintPillow.rotY
    box(backrest, 0.34, 0.58 - pivotY, -0.65 - pivotZ, 0.578, 0.1, 0.367, '#fbfaf5', 0.049).rotation.y = 0.085
    // Twin linear actuators beneath the rising backrest deck.
    const pistonMat = kit.material('#cfd6dc', { metalness: 0.72, roughness: 0.26 })
    const actuators = [
      { key: 'L', x: -0.56 },
      { key: 'R', x: 0.56 },
    ].map(({ key, x }) => {
      const basePos = new T.Vector3(x, 0.315, -0.34)
      const group = frame(bed, `SmartBedActuator${key}`, basePos.x, basePos.y, basePos.z)
      const housing = cylinder(group, 0, 0.11, 0, 0.022, 0.22, charcoal)
      housing.name = `SmartBedHousing${key}`
      const piston = mesh(group, kit.cylinder(0.012, 0.012, 1, 20), pistonMat, 0, 0.2, 0)
      piston.name = `SmartBedPiston${key}`
      return { basePos, group, piston, x }
    })
    // Side-rail control strip + status LED facing the room/camera (+X local -> +Z world).
    box(bed, 0.756, 0.265, -0.42, 0.016, 0.065, 0.22, charcoal, 0.008)
    for (const dz of [-0.05, 0.01]) box(bed, 0.766, 0.265, -0.42 + dz, 0.008, 0.024, 0.04, '#b8c4cf', 0.003)
    const ledMat = kit.ownMaterial('#334155', { emissive: '#38bdf8', emissiveIntensity: 0, roughness: 0.25 })
    const led = mesh(bed, kit.sphere(0.01, 14, 10), ledMat, 0.766, 0.265, -0.35, false)
    led.name = 'SmartBedControlLed'
    const upAxis = new T.Vector3(0, 1, 0)
    const targetPt = new T.Vector3()
    const dirVec = new T.Vector3()
    let duvetSim = null
    const applySmartBed = (fraction) => {
      const clamped = clampSmartBedFraction(fraction)
      const angle = clamped * maxAngle
      backrest.rotation.x = angle
      if (!duvetSim?.ownsMesh) {
        for (const part of textiles)
          part.morphTargetInfluences[1] = clamped
      }
      const sinA = Math.sin(angle)
      const cosA = Math.cos(angle)
      const attachLocalY = -0.015
      const attachLocalZ = -0.46
      const ay = pivotY + (attachLocalY * cosA - attachLocalZ * sinA)
      const az = pivotZ + (attachLocalY * sinA + attachLocalZ * cosA)
      for (const { basePos, group, piston, x } of actuators) {
        targetPt.set(x, ay, az)
        dirVec.copy(targetPt).sub(basePos)
        const dist = Math.max(0.05, dirVec.length())
        group.quaternion.setFromUnitVectors(upAxis, dirVec.normalize())
        piston.scale.set(1, dist, 1)
        piston.position.set(0, dist * 0.5, 0)
      }
      if (clamped > 0.02) {
        ledMat.color.set('#38bdf8')
        ledMat.emissiveIntensity = 0.5 + clamped * 1.1
      }
      else {
        ledMat.color.set('#334155')
        ledMat.emissiveIntensity = 0
      }
    }
    view.setSmartBedFraction = applySmartBed
    bed.userData.setSmartBedFraction = applySmartBed
    box(bed, -0.585, 1.304, -0.95, 0.143, 0.049, 0.078, '#79b7bf', 0.012)
    box(bed, -0.454, 1.29, -0.931, 0.099, 0.023, 0.045, charcoal)
    const beddingSkinCache = new Map()
    const getBeddingMat = (skin, isFold, doubleSided = false) => {
      const key = `${skin}:${isFold}:${doubleSided}`
      if (!beddingSkinCache.has(key))
        beddingSkinCache.set(key, createBeddingMaterial(kit, skin, isFold, doubleSided))
      return beddingSkinCache.get(key)
    }
    const beddingForm = bed.userData.beddingForm || 'draped'
    const bespokeDrape = beddingForm === 'draped'
    // Deform both the resting and tucked-in meshes identically, preserving
    // the native breathing morph targets when Xiaoyun gets under the quilt.
    const textiles = bed.children.filter((part) => part.morphTargetInfluences)
    const neatSnapshots = textiles.map(part => new Float32Array(part.geometry.attributes.position.array))
    for (const [i, part] of textiles.entries()) {
      const fold = i === 1
      const g = part.geometry,
        p = g.attributes.position,
        raised = g.morphAttributes.position[0],
        seated = p.clone()
      const offsetZ = part.position?.z ?? 0
      part.name = fold ? '藏蓝小格翻边' : '橄榄蓝格棉被'
      part.material = getBeddingMat('olive-tartan', fold, false)
      for (let k = 0; k < p.count; k++) {
        const x = p.getX(k),
          z = p.getZ(k) + offsetZ
        let tx = x
        let tz = z
        if (bespokeDrape) {
          const u = (x + 0.75) / 1.5
          const seam = 0.067 * Math.sin(x * 9 + 0.6) + 0.032 * Math.sin(17 * x + z)
          const slip = 0.148 + 0.092 * Math.sin(z * 4.2 - 0.6)
          const xx = x * 0.996 + slip
          const zz = z + 0.081 + seam + 0.026 * Math.cos(14 * z + 4 * x)
          const bunch = Math.exp(-Math.pow((z - 0.08 - 0.4 * x) * 3.4, 2))
          const ridges = 0.5 + 0.22 * Math.sin(24 * x + 5 * z) + 0.13 * Math.sin(16 * z - 14 * x) + 0.15 * Math.sin(17 * x + 19 * z)
          const lift = (0.021 + 0.12 * bunch) * ridges + 0.013 * Math.sin(20 * x - 13 * z) + 0.009 * Math.sin(39 * x + 25 * z)
          const dx = Math.max(0, xx - 0.724),
            dz = Math.max(0, zz - 0.995)
          const drape = (dx * dx + dz * dz) ** 0.5
          const y = lift + 0.016 + Number(fold) * 0.033 - 1.24 * drape
          tx = xx - dx + 0.082 * Math.tanh(dx / 0.082)
          tz = zz - dz + 0.084 * Math.tanh(dz / 0.084)
          for (const pos of [p, raised]) {
            const pull = pos.getZ(k) + offsetZ - z
            const tucked = pos === raised ? Math.exp(-(((x + 0.318) / 0.265) ** 2 + ((z + 0.35) / 0.46) ** 2)) : 0
            pos.setXYZ(
              k,
              tx - 0.047 * tucked,
              pos.getY(k) + y - 0.107 * tucked,
              tz - offsetZ + pull * (1 - u * 0.12) + 0.083 * tucked,
            )
          }
        }
        // Sample both layers in bed space. Absolute targets each add their
        // own displacement to the resting fabric, even at full tuck.
        const anchor = (1 - T.MathUtils.smoothstep(tx, 0.42, 0.72)) * (1 - T.MathUtils.smoothstep(tz, 0.48, 0.72))
        const across = 1 - 0.65 * T.MathUtils.smoothstep(Math.abs(tx + 0.25), 0.32, 0.86)
        const torso = across * T.MathUtils.smoothstep(tz, -0.62, -0.36) * (1 - T.MathUtils.smoothstep(tz, -0.13, 0.16))
        const knees = Math.exp(-(((tx + 0.3) / 0.32) ** 2 + ((tz - 0.29) / 0.21) ** 2))
        const crease = Math.sin(23 * tx + 8 * tz) * Math.cos(14 * tz - 5 * tx)
        const rise = anchor * (0.115 * torso + knees * (0.105 + 0.011 * crease))
        const slide = anchor * (0.032 * torso + 0.014 * knees)
        seated.setXYZ(k, tx, p.getY(k) + rise, tz - offsetZ + slide)
        g.attributes.uv.setXY(k, x / (fold ? 0.315 : 0.455), z / (fold ? 0.315 : 0.455))
      }
      g.setAttribute('position', raised)
      g.computeVertexNormals()
      const raisedNormals = g.attributes.normal.clone()
      g.setAttribute('position', seated)
      g.computeVertexNormals()
      const seatedNormals = g.attributes.normal.clone()
      g.setAttribute('position', p)
      g.computeVertexNormals()
      g.morphAttributes.position = [raised, seated]
      g.morphAttributes.normal = [raisedNormals, seatedNormals]
      g.computeBoundingSphere()
      part.updateMorphTargets?.()
      part.morphTargetDictionary = { tucked: 0, seatedRise: 1 }
      part.morphTargetInfluences = [0, 0]
    }
    applySmartBed(view.smartBedFraction || 0)
    // A corner of the blue gingham lining spills out below the covers.
    const lining = kit.track(new T.PlaneGeometry(0.69, 0.71, 42, 40))
    const attributes = lining.attributes
    for (let i = 0; i < attributes.position.count; i++) {
      const u = attributes.uv.getX(i),
        v = attributes.uv.getY(i)
      const x = -0.626 + 0.695 * u + 0.093 * Math.sin(3.8 * v + 0.1) + 0.021 * Math.sin(15 * v + 5 * u)
      const z = 0.459 + 0.697 * v + 0.088 * Math.cos(4 * u + 0.8) + 0.033 * Math.sin(13 * u + 3 * v)
      const drop = Math.max(0, z - 0.988)
      const ruffle = Math.sin(25 * u + 6 * v) + 0.58 * Math.sin(39 * u - 9 * v) + 0.37 * Math.cos(29 * v)
      const y = 0.552 + 0.009 * ruffle + 0.017 * (1 - u) - drop * 0.87
      attributes.position.setXYZ(i, x, y, z - drop + 0.057 * Math.tanh(drop / 0.057))
      attributes.uv.setXY(i, u * 2.5, v * 2.5)
    }
    lining.computeVertexNormals()
    const liningMesh = mesh(bed, lining, getBeddingMat('olive-tartan', true, true), 0, 0, 0)
    liningMesh.name = '垂下的格纹被里'
    liningMesh.visible = bespokeDrape
    bed.userData.bedding = {
      defaultSkin: 'olive-tartan',
      explicitSkin: bed.userData.bedding?.explicitSkin ?? null,
      applySkin(skin) {
        if (textiles[0])
          textiles[0].material = getBeddingMat(skin, false, false)
        if (textiles[1])
          textiles[1].material = getBeddingMat(skin, true, false)
        liningMesh.material = getBeddingMat(skin, true, true)
      },
    }
    if (textiles[0] && textiles[1]) {
      duvetSim = createMasterDuvetSim({
        quilt: textiles[0],
        fold: textiles[1],
        lining: liningMesh,
        quiltNeat: neatSnapshots[0],
        foldNeat: neatSnapshots[1],
        bespokeDrape,
        initiallyFolded: beddingForm === 'folded',
      })
      bed.userData.duvetSim = duvetSim
      view.masterDuvetSim = duvetSim
    }
    const boom = frame(bed, '床头双臂支架', 0.385, 1.32, -0.933)
    const nodes = [
      [0, 0, 0],
      [0.295, 0.195, 0.006],
      [0.557, -0.045, 0.06],
      [0.548, -0.152, 0.113],
    ]
    for (let i = 1; i < nodes.length; i++)
      for (const offset of [-0.009, 0.009]) {
        const move = ([x, y, z]) => [x, y + offset, z]
        bar(boom, move(nodes[i - 1]), move(nodes[i]), 0.005, charcoal)
      }
    for (const [x, y, z] of nodes) ball(boom, x, y, z, 0.018, 0.018, 0.019, black)
    box(boom, 0.536, -0.177, 0.123, 0.104, 0.023, 0.051, black).rotation.z = -0.54
    box(boom, 0, -0.052, 0, 0.047, 0.105, 0.05, charcoal)
  }
  const table = item('bedroom-a-side-table', '窗边开放床头柜')
  if (table) {
    for (const x of [-0.198, 0.198]) box(table, x, 0.277, 0, 0.022, 0.536, 0.398, ivory)
    for (const h of [0.029, 0.359, 0.544]) box(table, 0, h, 0, 0.42, 0.032, 0.4, porcelain, 0.013)
    box(table, 0, 0.2, 0, 0.366, 0.286, 0.376, ivory)
    box(table, 0, 0.198, 0.195, 0.36, 0.255, 0.025, porcelain)
    box(table, 0, 0.394, 0.037, 0.27, 0.043, 0.252, navy)
    box(table, 0.015, 0.429, 0.043, 0.289, 0.028, 0.246, ash)
    box(table, -0.14, 0.594, -0.125, 0.099, 0.067, 0.063, '#88b1b3', 0.012)
  }
  // home-bedroom-a-wardrobe (variant: 'fitted') is built directly by buildMasterWardrobe
  // via buildFurniture so geometry, doors, exports, and posters share one source of truth.

  const bay = item('bedroom-a-bay', '主卧 · 石台飘窗')
  if (bay) {
    // Bay seat faces north (-Z). The mirror leans into the blue-green drapes.
    box(bay, 0, 0.292, 0, 1.297, 0.584, 0.644, ivory)
    box(bay, 0, 0.603, 0.01, 1.308, 0.038, 0.679, '#b8aea1', 0.008)
    box(bay, 0, 1.415, -0.301, 1.295, 1.57, 0.02, '#bed1d7')
    const curtainCloth = kit.canvasTexture(256, 256, (c) => {
      const grad = c.createLinearGradient(0, 0, 256, 0)
      for (const [x, color] of [
        [0, '#86a7a4'],
        [0.22, '#a2bbb9'],
        [0.42, '#8faeab'],
        [0.72, '#759693'],
        [1, '#86a7a4'],
      ])
        grad.addColorStop(x, color)
      c.fillStyle = grad
      c.fillRect(0, 0, 256, 256)
    })
    curtainCloth.wrapS = T.RepeatWrapping
    const fabric = kit.material('#ffffff', { map: curtainCloth, side: T.DoubleSide, roughness: 1 })
    function drape(parent, width, pleats) {
      const geo = kit.track(new T.PlaneGeometry(width, 1.51, pleats * 12, 18))
      const a = geo.attributes.position
      for (let i = 0; i < a.count; i++) {
        const x = a.getX(i),
          y = a.getY(i),
          t = 0.5 - y / 1.51
        const angle = 2 * Math.PI * pleats * (x / width + 0.5) + 0.31 * Math.sin(10 * x + 1.5 * t)
        a.setXYZ(
          i,
          x * (0.987 + 0.013 * t),
          y - 0.011 * Math.sin(9 * x) * t,
          (0.023 + 0.011 * t) * Math.sin(angle) + 0.005 * Math.cos(2 * angle) + 0.015 * t * t,
        )
        geo.attributes.uv.setX(i, angle / (2 * Math.PI))
      }
      geo.computeVertexNormals()
      const part = mesh(parent, geo, fabric, 0, 1.401, 0)
      part.castShadow = false
    }
    drape(frame(bay, '灰绿褶帘', 0, 0, -0.236), 1.27, 12)
    for (const s of [-1, 1]) drape(frame(bay, '侧帘', 0.593 * s, 0, 0.002, (-s * Math.PI) / 2), 0.49, 5)
    bar(bay, [-0.603, 2.172, -0.213], [0.603, 2.172, -0.213], 0.009, metal)
    const mirror = frame(bay, '黑框穿衣镜', -0.225, 1.34, 0.065, 0.15)
    mirror.rotation.x = -0.126
    box(mirror, 0, 0, 0, 0.377, 1.443, 0.029, black, 0.014)
    const reflection = kit.canvasTexture(256, 1024, (c) => {
      const grad = c.createLinearGradient(0, 0, 256, 1024)
      grad.addColorStop(0, '#9ca7a4')
      grad.addColorStop(0.24, '#e4edeb')
      grad.addColorStop(0.78, '#eae9de')
      grad.addColorStop(1, '#b4b3a5')
      c.fillStyle = grad
      c.fillRect(0, 0, 256, 1024)
      c.fillStyle = '#fff7'
      c.beginPath()
      c.moveTo(0, 100)
      c.lineTo(256, 245)
      c.lineTo(256, 403)
      c.lineTo(0, 258)
      c.fill()
      c.fillStyle = '#d0c4ad'
      c.fillRect(0, 827, 256, 210)
      c.fillStyle = '#fff5'
      c.fillRect(0, 827, 256, 5)
      c.strokeStyle = '#8b8f8b'
      c.lineWidth = 7
      c.beginPath()
      c.moveTo(0, 675)
      c.lineTo(87, 743)
      c.lineTo(86, 796)
      c.stroke()
    })
    const silver = box(
      mirror,
      0,
      0,
      0.015,
      0.35,
      1.412,
      0.007,
      kit.material('#fff', { map: reflection, roughness: 0.24, metalness: 0.07 }),
    )
    // Render the actual room in the mirror only for close views. Avoid
    // another scene pass in the full-house preview and on unsupported GPUs.
    if (view.renderer.extensions.has('EXT_color_buffer_float')) {
      const glass = kit.track(
        new Reflector(kit.plane(0.35, 1.412), {
          textureWidth: 512,
          textureHeight: 512,
          multisample: 0,
          clipBias: 0.002,
          color: 0x858885,
        }),
      )
      glass.name = '主卧 · 镜面'
      glass.position.z = 0.019
      glass.visible = false
      glass.raycast = () => {}
      mirror.add(glass)
      bay.userData.setEyeView = (inside) => {
        glass.visible = inside
        silver.visible = !inside
      }
    }
    box(bay, 0.268, 0.72, 0.005, 0.49, 0.19, 0.447, '#afa99f', 0.048)
    box(bay, 0.285, 0.868, 0.005, 0.48, 0.089, 0.46, mint, 0.042).rotation.z = 0.31
    box(bay, 0.495, 0.868, 0.149, 0.14, 0.34, 0.29, '#ede5d9', 0.069).rotation.x = -0.15
  }

  // Fixed air conditioner is above the TV end, just to the right of the bay.
  const ac = frame(root, '主卧 · 窗边空调', 2.005, 2.304, 1.842, Math.PI)
  ac.userData.roomId = 'home-bedroom-a'
  ac.userData.wallKey = view.nearestPlanWall(2.005, 2.035)
  view.furnitureObjects.set('photo-master-ac', ac)
  box(ac, 0, 0, 0, 0.912, 0.307, 0.21, '#f8f7f3', 0.041)
  box(ac, 0, -0.094, 0.086, 0.875, 0.098, 0.06, '#a5a7a4', 0.029)
  for (let i = 0; i < 6; i++) box(ac, 0, -0.126 + i * 0.012, 0.117, 0.824, 0.004, 0.003, '#777e80', 0.001)
  cylinder(ac, 0.35, 0.045, 0.107, 0.039, 0.005, '#9ba3a4').rotation.x = Math.PI / 2
  cord(
    ac,
    [
      [0.427, -0.063, 0.025],
      [0.484, -0.098, 0.021],
      [0.502, -0.202, 0.008],
      [0.52, -0.252, -0.102],
    ],
    0.021,
    '#cbcac5',
  )
  cord(
    ac,
    [
      [0.433, -0.083, 0.004],
      [0.477, -0.24, 0.021],
      [0.335, -0.488, 0.02],
      [0.059, -0.562, -0.104],
    ],
    0.006,
    '#898c8a',
  )
  box(ac, 0.061, -0.561, -0.09, 0.081, 0.085, 0.021, porcelain)
  const tree = item('bedroom-a-coat', '主卧 · 木质衣帽架')
  if (tree) {
    cylinder(tree, 0, 0.024, 0, 0.168, 0.048, '#674732')
    cylinder(tree, 0, 0.904, 0, 0.023, 1.773, timber, 0.032)
    for (let i = 0; i < 7; i++) {
      const a = i * 2.31,
        y = 0.75 + 0.138 * i
      bar(tree, [0, y, 0], [0.129 * Math.cos(a), y + 0.103, 0.129 * Math.sin(a)], 0.014, timber)
    }
    const bag = frame(tree, '肩包', 0.082, 0.68, 0.07, 0.69)
    cord(
      bag,
      [
        [-0.087, 0.084, 0],
        [-0.05, 0.487, 0],
        [0.02, 0.591, 0.015],
        [0.099, 0.108, 0],
      ],
      0.015,
      black,
    )
    box(bag, 0, 0, 0, 0.234, 0.209, 0.089, '#274747', 0.039)
    box(bag, 0, 0.005, 0.047, 0.195, 0.132, 0.021, charcoal, 0.01)
    ball(tree, -0.069, 1.408, -0.079, 0.105, 0.08, 0.095, metal)
    box(tree, -0.085, 1.382, -0.152, 0.176, 0.01, 0.099, metal).rotation.x = -0.21
    box(tree, 0.095, 0.404, -0.055, 0.074, 0.323, 0.221, '#e4d5b9').rotation.z = 0.12
  }

  const cart = item('tv-cart', '主卧 · 移动电视架')
  if (cart) {
    // These rails meet the live television device. No second screen mesh.
    const shell = kit.ownMaterial('#444b54', { emissive: '#111722', emissiveIntensity: 0.48, roughness: 0.54 })
    const satin = kit.ownMaterial('#686d74', { emissive: '#222935', emissiveIntensity: 0.66, metalness: 0.15, roughness: 0.38 })
    const brackets = kit.ownMaterial('#393f48', { emissive: '#171c24', emissiveIntensity: 0.67, roughness: 0.49 })
    box(cart, 0, 1.169, 0.013, 1.398, 0.803, 0.031, shell, 0.014)
    box(cart, 0, 1.093, -0.009, 1.09, 0.466, 0.063, brackets, 0.021)
    for (let i = 0; i < 7; i++) box(cart, 0, 1.255 + 0.011 * i, -0.042, 0.91, 0.005, 0.006, black, 0.002)
    for (const side of [-1, 1]) {
      const x = side * 0.457
      for (const z of [-0.2, 0.2]) {
        bar(cart, [side * 0.22, 0.528, -0.058], [x, 0.104, z], 0.027, '#525962')
        bar(cart, [x, 0.104, z], [x, 0.055, z], 0.018, metal)
        cylinder(cart, x, 0.046, z, 0.046, 0.033, black).rotation.z = Math.PI / 2
        cylinder(cart, x + 0.018, 0.046, z, 0.017, 0.036, metal).rotation.z = Math.PI / 2
      }
      cylinder(cart, side * 0.31, 0.932, -0.097, 0.036, 1.041, satin)
      cylinder(cart, side * 0.31, 1.454, -0.097, 0.036, 0.01, brackets)
      box(cart, side * 0.267, 1.189, -0.032, 0.052, 0.759, 0.059, brackets)
      bar(cart, [side * 0.267, 1.531, -0.018], [side * 0.267, 1.335, -0.102], 0.018, brackets)
      for (let i = 0; i < 5; i++)
        cylinder(cart, side * 0.309, 0.71 + 0.126 * i, -0.133, 0.007, 0.008, black).rotation.x = Math.PI / 2
    }
    for (const h of [0.618, 0.977, 1.352]) box(cart, 0, h, -0.075, 0.671, 0.064, 0.065, satin, 0.012)
    cord(
      cart,
      [
        [0.48, 1.012, 0.014],
        [0.49, 0.84, -0.097],
        [0.449, 0.365, -0.179],
        [0.422, 0.061, -0.176],
        [0.385, 0.023, -0.243],
        [0.153, 0.025, -0.259],
      ],
      0.006,
      black,
    )
    box(cart, 0.124, 0.033, -0.258, 0.252, 0.056, 0.054, porcelain)
    for (let i = 0; i < 4; i++) box(cart, 0.036 + i * 0.056, 0.061, -0.258, 0.028, 0.003, 0.019, '#a49b90')
  }
}
