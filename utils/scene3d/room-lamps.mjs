// Keep fixture meshes and their illumination separate. A cut wall or ceiling
// should not leave a dark room, and the fixtures must not catch pointer hits.
export function installLamps(T, view, kit, root, bulbs) {
  const group = new T.Group()
  group.name = '分区灯光'
  root.add(group)
  const material = (color) => kit.ownMaterial('#fff9ec', { emissive: color, emissiveIntensity: 0 })
  const emitter = (parent, shape, mat, x, y, z) => {
    const mesh = kit.mesh(shape, mat, x, y, z, false)
    mesh.raycast = () => {}
    parent.add(mesh)
    return mesh
  }
  // Lamp positions are architectural centres, in plan centimetres.
  function light(zone, x, y, z, color, power, distance, shade = material(color), cone = 0) {
    const source = cone ? new T.SpotLight(color, 0, distance, cone, 0.85, 1.6) : new T.PointLight(color, 0, distance, 1.75)
    source.name = zone
    source.position.set(x / 100 - 5.3, y / 100, z / 100 - 3.615)
    group.add(source)
    if (cone) {
      source.target.position.set(source.position.x, 0, source.position.z)
      group.add(source.target)
    }
    view.lamps.push({ zone, light: source, shade, intensity: power })
    return shade
  }

  // Reattach the original light to the six new glass shades.
  const chandelier = view.furnitureObjects.get('home-dining-pendant')
  const old = view.lamps.find((lamp) => lamp.zone === 'lounge')
  if (old && chandelier) {
    old.intensity = 6.3
    old.light.distance = 3.65
    old.light.decay = 1.65
    old.light.color.set('#ffdfae')
    old.light.position.set(0, -0.08, 0)
    old.shade = material('#ffe3b6')
    for (const bulb of bulbs) {
      bulb.material = old.shade
      bulb.castShadow = false
    }
    chandelier.add(old.light)
  }
  light('entry', 305, 222, 115, '#ffdeb0', 5.9, 3.35, undefined, 1.04)
  const office = view.furnitureObjects.get('home-office')
  if (office) {
    const shade = material('#fff5df')
    emitter(office, kit.roundedBox(0.55, 0.024, 0.054, 0.009), shade, 0.26, 1.295, -0.116)
    // The monitor light stays attached when the desk moves or rotates.
    const source = new T.PointLight('#fff1d6', 0, 1.85, 1.8)
    source.name = 'office'
    source.position.set(0.24, 1.58, 0.23)
    office.add(source)
    view.lamps.push({ zone: 'office', light: source, shade, intensity: 1.05 })
  }
  light('office', 494, 233, 110, '#fff1d8', 4.9, 3.35, undefined, 1.05)
  light('balcony', 411, 210, 635, '#ffe1ae', 4.7, 3.3, undefined, 0.83)
  const bath = light('bath', 77, 199, 243, '#fff2da', 4.3, 3.16, undefined, 1.01)
  emitter(group, kit.roundedBox(0.72, 0.038, 0.061, 0.012), bath, -4.795, 1.96, -0.61)
  for (const [id, x, z, power] of [
    ['main', 819, 423, 6.35],
    ['second', 817, 134, 5.65],
  ]) {
    const shade = light(id, x, 219, z, '#ffe6c2', power, 3.22)
    // In a dollhouse the roof is cut away. Only the underside of a ceiling
    // fixture should be visible, never a disk in front of the bed.
    const disc = emitter(
      group,
      kit.custom('ceiling-diffuser', () => new T.CircleGeometry(0.22, 48)),
      shade,
      x / 100 - 5.3,
      2.52,
      z / 100 - 3.615,
    )
    disc.rotation.x = Math.PI / 2
  }
  partitionLights(T, view.templateRoot)
  partitionLights(T, root)
}

// Use the partition positions of set 05 to occlude local lamps. A separate
// shadow cube per point light would require six additional scene passes per
// light. A fragment test also works for the single long wall shared by the
// kitchen, living area and master bedroom. The balcony stays open to the lounge.
const bounded = new WeakSet()
export function partitionLights(T, root, enable = true) {
  const chunk = T.ShaderChunk.lights_fragment_begin
  if (!chunk.includes('getPointLightInfo(') || !chunk.includes('getSpotLightInfo(')) return
  const room = `
    // Light positions and geometryPosition are in camera space.
    float flatRoom(vec3 p) {
      vec2 coord = cameraPosition.xz + (vec4(p, 0.0) * viewMatrix).xz;
      vec2 plan = coord + vec2(5.30, 3.615);
      if (plan.x >= 6.47) return plan.y < 2.63 ? 1.0 : 2.0;
      if (plan.x <= 1.62 && plan.y <= 3.25) return 3.0;
      if (plan.x <= 2.32 && plan.y > 3.25) return 4.0;
      return 0.0;
    }
  `
  const field = chunk
    .replace('IncidentLight directLight;', 'IncidentLight directLight; float here = flatRoom(geometryPosition);')
    .replace(
      /get(?:Point|Spot)LightInfo\( (\w+), geometryPosition, directLight \);/g,
      (call, source) => `
      ${call}
      directLight.color *= float(here == flatRoom(${source}.position));
      // A little diffuse bounce lights the reverse of the closet and the TV.
      reflectedLight.indirectDiffuse += material.diffuseColor * min(vec3(.16), directLight.color * .034);
    `,
    )
  root.traverse((mesh) => {
    const m = mesh.material
    if (!m?.isMeshStandardMaterial || bounded.has(m) === enable) return
    if (enable) {
      if (m.onBeforeCompile !== T.Material.prototype.onBeforeCompile) return
      m.onBeforeCompile = (shader) => {
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <lights_pars_begin>', '#include <lights_pars_begin>\n' + room)
          .replace('#include <lights_fragment_begin>', field)
      }
      bounded.add(m)
    } else {
      delete m.onBeforeCompile
      bounded.delete(m)
    }
    m.needsUpdate = true
  })
}
