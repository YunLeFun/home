import { readFileSync } from 'node:fs'
import { computed, createSSRApp, ref } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { afterEach, assert, describe, expect, it, vi } from 'vitest'
import { useHomeEditor } from '~/composables/home-editor'
import { FURNITURE_KINDS, FURNITURE_VARIANTS } from '~/constants/furniture'
import { clearCustomFloorplans, createHomeStateForTemplate, exportCustomFloorplans, getHomeTemplate, getScene3DTemplate, MAX_CUSTOM_FLOORPLANS, registerCustomFloorplan, removeCustomFloorplan, replaceCustomFloorplans } from '~/utils/floorplan-registry'
import { compileCustomFloorplan, exportHomeToFloorplanJson, SAMPLE_CUSTOM_FLOORPLANS } from '~/utils/floorplan'
import { createPlacementAtPoint, createPlacementInRoom, hasPlacementCollision, normalizeHomeState, normalizeSavedLayouts, placementToWorld } from '~/utils/home'
import { resolveHomeLayout } from '~/utils/scene3d/layout'
import { projectPlacement } from '~/utils/scene3d/projection'

describe('custom floorplan v1 spec', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    clearCustomFloorplans(false)
  })

  it('compiles a minimal AI-generated floorplan with auto walls, surfaces, tabletops and robot routes', () => {
    const result = compileCustomFloorplan({
      schemaVersion: 1,
      id: 'ai-minimal-flat',
      name: 'AI 极简小窝',
      width: 800,
      height: 500,
      rooms: [
        { id: 'living', name: '客厅', x: 0, y: 0, width: 460, height: 500 },
        { id: 'bedroom', name: '卧室', x: 460, y: 0, width: 340, height: 500 },
      ],
      furniture: [
        { id: 'f-table', kind: 'coffee-table', roomId: 'living', planX: 220, planY: 240 },
        { id: 'f-stand', kind: 'nightstand', roomId: 'bedroom', planX: 680, planY: 160 },
      ],
    })

    expect(result.ok).toBe(true)
    if (!result.ok)
      return

    expect(result.template.layout).toBe('plan')
    expect(result.template.rooms).toHaveLength(2)
    expect(result.scene3d.plan?.walls.length).toBeGreaterThanOrEqual(5)
    expect(Object.keys(result.scene3d.tabletops)).toEqual(['f-table-top', 'f-stand-top'])
    expect(result.template.robotRoutes).toHaveLength(2)
    expect(result.defaultPlacements).toHaveLength(7)
    for (const placement of result.defaultPlacements) {
      expect(placement.surfaceId, placement.deviceId).not.toBeNull()
      expect(projectPlacement(result.template, placement, result.scene3d.tabletops)).not.toBeNull()
    }
  })

  it('registers custom floorplans into runtime resolution and sample presets', () => {
    for (const sample of SAMPLE_CUSTOM_FLOORPLANS) {
      const reg = registerCustomFloorplan(sample, false)
      expect(reg.ok, sample.id).toBe(true)
      const state = createHomeStateForTemplate(sample.id)
      expect(state.templateId).toBe(sample.id)
      const resolved = resolveHomeLayout(sample.id)
      expect(resolved.template.name).toBe(sample.name)
      const warmer = resolved.template.surfaces.find(s => s.kind === 'tabletop')
      expect(warmer).toBeDefined()
      const hit = createPlacementAtPoint(resolved.template, 'hand-warmer', { x: (warmer!.polygon[0].x + warmer!.polygon[1].x) / 2, y: (warmer!.polygon[0].y + warmer!.polygon[3].y) / 2 }, [], 0, warmer!.id)
      expect(hit?.surfaceId).toBe(warmer!.id)
    }

    expect(removeCustomFloorplan(SAMPLE_CUSTOM_FLOORPLANS[0]!.id, false)).toBe(true)
    expect(getHomeTemplate(SAMPLE_CUSTOM_FLOORPLANS[0]!.id).id).toBe('cloud-apartment')
  })

  it.each(['my-home', 'cloud-apartment', 'studio'] as const)('round-trips built-in %s via exportHomeToFloorplanJson and re-compiles cleanly', (templateId) => {
    const template = getHomeTemplate(templateId)
    const exported = exportHomeToFloorplanJson(template, getScene3DTemplate(templateId))
    expect(exported.schemaVersion).toBe(1)
    expect(exported.rooms).toHaveLength(template.rooms.length)
    const recompiled = compileCustomFloorplan(exported)
    expect(recompiled.ok, recompiled.ok ? '' : recompiled.errors.join('; ')).toBe(true)
    if (!recompiled.ok)
      return
    expect(recompiled.template.layout).toBe('plan')
    expect(recompiled.scene3d.plan?.walls.length).toBeGreaterThan(0)
    for (const placement of recompiled.defaultPlacements) {
      if (placement.surfaceId)
        expect(projectPlacement(recompiled.template, placement, recompiled.scene3d.tabletops)).not.toBeNull()
    }
  })

  it('preserves the apartment hall, bathroom fittings and media wall through export', () => {
    const base = getHomeTemplate('cloud-apartment')
    const plan = exportHomeToFloorplanJson(base, getScene3DTemplate(base.id))
    const result = compileCustomFloorplan(plan)
    assert(result.ok)
    const bathroom = result.plan.rooms.find(room => room.id === 'bathroom')!
    expect(bathroom.tiled).toBe(true)
    expect(plan.height - bathroom.height).toBeGreaterThan(100)
    const wall = result.plan.walls!.find(item => item.points[0]?.x === bathroom.x && item.points[0]?.y === bathroom.height)
    expect(wall?.openings?.[0]?.width).toBeGreaterThanOrEqual(80)
    const fixtures = result.scene3d.furniture.filter(item => item.roomId === bathroom.id)
    expect(fixtures.map(item => item.kind)).toEqual(expect.arrayContaining(['shower', 'toilet', 'vanity']))
    const tv = result.defaultPlacements.find(item => item.deviceId === 'television')!
    const cabinet = result.scene3d.furniture.find(item => item.id === 'living-media-console')!
    expect(projectPlacement(result.template, tv)?.position.x).toBeCloseTo(cabinet.x)
  })

  it('reactively updates template and scene3d references when overwriting the same custom id', () => {
    const base = {
      schemaVersion: 1,
      id: 'editable-flat',
      name: '初始户型',
      width: 600,
      height: 400,
      rooms: [{ id: 'r1', name: '客厅', x: 0, y: 0, width: 600, height: 400 }],
    }
    expect(registerCustomFloorplan(base, false).ok).toBe(true)
    const liveTemplate = computed(() => getHomeTemplate('editable-flat'))
    const liveScene = computed(() => getScene3DTemplate('editable-flat'))
    const firstScene = liveScene.value
    expect(liveTemplate.value.name).toBe('初始户型')

    expect(registerCustomFloorplan({
      ...base,
      name: '改造户型',
      rooms: [
        { id: 'r1', name: '客厅', x: 0, y: 0, width: 340, height: 400 },
        { id: 'r2', name: '卧室', x: 340, y: 0, width: 260, height: 400 },
      ],
    }, false).ok).toBe(true)

    expect(liveTemplate.value.name).toBe('改造户型')
    expect(liveTemplate.value.rooms).toHaveLength(2)
    expect(liveScene.value).not.toBe(firstScene)
  })

  it('ships a JSON Schema kept in sync with all FurnitureKind definitions', () => {
    const schema = JSON.parse(readFileSync(new URL('../public/schemas/floorplan.v1.schema.json', import.meta.url), 'utf8'))
    expect(schema.properties.schemaVersion.const).toBe(1)
    expect([...schema.$defs.furnitureKind.enum].sort()).toEqual(Object.keys(FURNITURE_KINDS).sort())
    expect([...schema.$defs.furniture.properties.variant.enum].sort()).toEqual([...FURNITURE_VARIANTS].sort())
  })

  it('saves and reopens layouts after a plan has entered reactive Nuxt state', async () => {
    vi.stubGlobal('useRuntimeConfig', () => ({ public: {} }))
    vi.stubGlobal('useCloudSync', () => ({}))
    vi.stubGlobal('useState', (_key: string, init: () => unknown) => ref(init()))
    const sample = SAMPLE_CUSTOM_FLOORPLANS[0]!
    assert(registerCustomFloorplan(sample, false).ok)
    const app = createSSRApp({
      setup() {
        const editor = useHomeEditor()
        editor.changeTemplate(sample.id)
        const id = editor.saveLayout('样板间')
        assert(id)
        editor.changeTemplate('studio')
        expect(editor.applyLayout(id)).toBe(true)
        expect(editor.state.value.templateId).toBe(sample.id)
        expect(editor.layouts.value[0]?.name).toBe('样板间')
        return () => null
      },
    })
    await renderToString(app)
  })

  it('accepts a single AI JSON block without guessing between multiple plans', () => {
    const json = JSON.stringify(SAMPLE_CUSTOM_FLOORPLANS[0])
    const block = `\`\`\`json\n${json}\n\`\`\``
    expect(compileCustomFloorplan(`示例\n${block}\n`).ok).toBe(true)
    expect(compileCustomFloorplan(block.replace('json', '')).ok).toBe(true)
    expect(compileCustomFloorplan(`${block}\n${block}`).ok).toBe(false)
    expect(compileCustomFloorplan(block.replace(json, '{}')).ok).toBe(false)
  })

  it('keeps the seaview TV clear of the window on new and previously saved samples', () => {
    const sample = SAMPLE_CUSTOM_FLOORPLANS.find(item => item.id === 'seaview-loft')!
    const saved = structuredClone(sample)
    const window = saved.furniture!.find(item => item.kind === 'window')!
    Object.assign(window, { roomId: 'loft-living', x: -3.4, z: -3.4, y: undefined, w: 2.2, h: 1.5 })
    for (const input of [sample, saved]) {
      const result = compileCustomFloorplan(input)
      assert(result.ok)
      const tv = result.defaultPlacements.find(item => item.deviceId === 'television')
      const frame = result.scene3d.furniture.find(item => item.kind === 'window')
      expect(tv?.roomId).toBe('loft-living')
      expect(frame).toMatchObject({ roomId: 'loft-study', x: 1, y: 0.88 })
    }
    window.x = -4.1
    const custom = compileCustomFloorplan(saved)
    assert(custom.ok)
    expect(custom.scene3d.furniture.find(item => item.kind === 'window')?.x).toBe(-4.1)
  })

  it('rejects reserved ids and invalid JSON cleanly', () => {
    expect(compileCustomFloorplan('{bad json').ok).toBe(false)
    const reserved = compileCustomFloorplan({
      schemaVersion: 1,
      id: 'cloud-apartment',
      name: '冲突',
      width: 400,
      height: 400,
      rooms: [{ id: 'r1', name: '房间', x: 0, y: 0, width: 400, height: 400 }],
    })
    expect(reserved.ok).toBe(false)
  })

  it('falls back legacy comfort-suite storage cleanly to cloud-apartment', () => {
    const state = normalizeHomeState({
      version: 2,
      templateId: 'comfort-suite',
      placements: [],
      furniture: [],
      layouts: [
        {
          id: 'legacy-1',
          name: '旧套房',
          templateId: 'comfort-suite',
          placements: [],
          furniture: [],
          savedAt: '2026-06-01T00:00:00.000Z',
        },
      ],
      revision: 4,
      changedAt: '2026-06-01T00:00:00.000Z',
    })
    expect(state.templateId).toBe('cloud-apartment')
    expect(state.layouts[0]?.templateId).toBe('cloud-apartment')
    expect(normalizeSavedLayouts([{ id: 'x', name: '套房', templateId: 'comfort-suite', placements: [], furniture: [] }])[0]?.templateId).toBe('cloud-apartment')
  })

  it('restores custom floorplans embedded in a cloud home snapshot on a fresh device', () => {
    const sample = SAMPLE_CUSTOM_FLOORPLANS[0]!
    const state = normalizeHomeState({
      version: 2,
      templateId: sample.id,
      customPlans: [sample],
      placements: [],
      furniture: [],
      layouts: [
        {
          id: 'saved-custom-1',
          name: '海景配置',
          templateId: sample.id,
          placements: [],
          furniture: [],
          savedAt: '2026-12-01T00:00:00.000Z',
        },
      ],
      revision: 2,
      changedAt: '2026-12-01T00:00:00.000Z',
    })

    expect(state.templateId).toBe(sample.id)
    expect(state.customPlans).toHaveLength(1)
    expect(state.customPlans?.[0]?.id).toBe(sample.id)
    expect(state.layouts[0]?.templateId).toBe(sample.id)
    expect(getHomeTemplate(sample.id).name).toBe(sample.name)
  })

  it('replaces custom floorplans on cloud pull and enforces the max plan limit', () => {
    const sample = SAMPLE_CUSTOM_FLOORPLANS[0]!
    expect(registerCustomFloorplan(sample, false).ok).toBe(true)
    expect(exportCustomFloorplans()).toHaveLength(1)

    // Remote deletion empties the local registry cleanly.
    expect(replaceCustomFloorplans([], false)).toEqual([])
    expect(exportCustomFloorplans()).toHaveLength(0)

    for (let index = 0; index < MAX_CUSTOM_FLOORPLANS; index += 1) {
      const reg = registerCustomFloorplan({
        schemaVersion: 1,
        id: `custom-home-${index}`,
        name: `户型 ${index}`,
        width: 400,
        height: 400,
        rooms: [{ id: 'room-1', name: '房间', x: 0, y: 0, width: 400, height: 400 }],
      }, false)
      expect(reg.ok).toBe(true)
    }

    const overflow = registerCustomFloorplan({
      schemaVersion: 1,
      id: 'custom-home-overflow',
      name: '超限户型',
      width: 400,
      height: 400,
      rooms: [{ id: 'room-1', name: '房间', x: 0, y: 0, width: 400, height: 400 }],
    }, false)
    expect(overflow.ok).toBe(false)
  })

  it('places christmas-tree clear of furniture and other devices on sample and single-room floorplans', () => {
    for (const sample of SAMPLE_CUSTOM_FLOORPLANS) {
      const reg = registerCustomFloorplan(sample, false)
      assert(reg.ok)
      const resolved = resolveHomeLayout(sample.id)
      const placements = createHomeStateForTemplate(sample.id).placements
      const tree = placements.find(item => item.deviceId === 'christmas-tree')!
      if (tree.surfaceId) {
        const point = placementToWorld(resolved.template, tree)
        assert(point)
        expect(hasPlacementCollision(resolved.template, tree, placements), sample.id).toBe(false)
        expect(createPlacementAtPoint(resolved.template, 'christmas-tree', point, placements.filter(p => p.deviceId !== 'christmas-tree'), 0, tree.surfaceId), sample.id).not.toBeNull()
      }
    }

    const singleRoom = compileCustomFloorplan({
      schemaVersion: 1,
      id: 'single-room-tree',
      name: '单间测试',
      width: 500,
      height: 400,
      rooms: [{ id: 'main', name: '主室', x: 0, y: 0, width: 500, height: 400 }],
    })
    assert(singleRoom.ok)
    assert(registerCustomFloorplan(singleRoom.plan, false).ok)
    const resolved = resolveHomeLayout(singleRoom.plan.id)
    const tree = singleRoom.defaultPlacements.find(item => item.deviceId === 'christmas-tree')!
    assert(tree.surfaceId)
    expect(hasPlacementCollision(resolved.template, tree, singleRoom.defaultPlacements)).toBe(false)
  })

  it('migrates legacy generated floor surfaces without widening custom polygons', () => {
    const legacySketch = compileCustomFloorplan({
      schemaVersion: 1,
      sketch: true,
      id: 'legacy-sketch-floor',
      name: '旧手绘户型',
      width: 500,
      height: 400,
      rooms: [{ id: 'r1', name: '客厅', x: 0, y: 0, width: 500, height: 400 }],
      surfaces: [
        {
          id: 'r1-floor',
          roomId: 'r1',
          name: '客厅地面',
          kind: 'floor',
          polygon: [{ x: 18, y: 18 }, { x: 482, y: 18 }, { x: 482, y: 382 }, { x: 18, y: 382 }],
          accepts: ['fan', 'robot-vacuum'],
        },
        {
          id: 'custom-floor',
          roomId: 'r1',
          name: '仅风扇区',
          kind: 'floor',
          polygon: [{ x: 40, y: 40 }, { x: 140, y: 40 }, { x: 140, y: 140 }, { x: 40, y: 140 }],
          accepts: ['fan', 'robot-vacuum'],
        },
      ],
    })
    assert(legacySketch.ok)
    const migrated = legacySketch.template.surfaces.find(s => s.id === 'r1-floor')!
    const custom = legacySketch.template.surfaces.find(s => s.id === 'custom-floor')!
    expect(migrated.accepts).toContain('christmas-tree')
    expect(custom.accepts).not.toContain('christmas-tree')
    expect(createPlacementInRoom(legacySketch.template, 'christmas-tree', 'r1', [])).not.toBeNull()

    // Non-sketch persisted generated plan migrates too.
    const legacyPlan = compileCustomFloorplan({
      schemaVersion: 1,
      id: 'legacy-plan-floor',
      name: '旧 AI 户型',
      width: 500,
      height: 400,
      rooms: [{ id: 'r1', name: '客厅', x: 0, y: 0, width: 500, height: 400 }],
      surfaces: [
        {
          id: 'r1-floor',
          roomId: 'r1',
          name: '客厅地面',
          kind: 'floor',
          polygon: [{ x: 18, y: 18 }, { x: 482, y: 18 }, { x: 482, y: 382 }, { x: 18, y: 382 }],
          accepts: ['fan', 'robot-vacuum'],
        },
      ],
    })
    assert(legacyPlan.ok)
    expect(legacyPlan.template.surfaces[0]!.accepts).toContain('christmas-tree')

    // Restricted custom polygon sharing the generated id and name is preserved.
    const restricted = compileCustomFloorplan({
      schemaVersion: 1,
      sketch: true,
      id: 'restricted-floor-poly',
      name: '限制地面',
      width: 500,
      height: 400,
      rooms: [{ id: 'r1', name: '客厅', x: 0, y: 0, width: 500, height: 400 }],
      surfaces: [
        {
          id: 'r1-floor',
          roomId: 'r1',
          name: '客厅地面',
          kind: 'floor',
          polygon: [{ x: 40, y: 40 }, { x: 140, y: 40 }, { x: 140, y: 140 }, { x: 40, y: 140 }],
          accepts: ['fan', 'robot-vacuum'],
        },
      ],
    })
    assert(restricted.ok)
    expect(restricted.template.surfaces[0]!.accepts).not.toContain('christmas-tree')
  })

  it('keeps automatic tree placement inside room outlines and clear of furniture footprints', () => {
    const lShaped = compileCustomFloorplan({
      schemaVersion: 1,
      id: 'l-shaped-tree-plan',
      name: 'L 型客厅',
      width: 800,
      height: 400,
      rooms: [
        {
          id: 'living',
          name: '客厅',
          x: 0,
          y: 0,
          width: 500,
          height: 400,
          outline: [
            { x: 0, y: 0 },
            { x: 500, y: 0 },
            { x: 500, y: 400 },
            { x: 250, y: 400 },
            { x: 250, y: 200 },
            { x: 0, y: 200 },
          ],
        },
        { id: 'bedroom', name: '卧室', x: 500, y: 0, width: 300, height: 400 },
      ],
    })
    assert(lShaped.ok)
    const tree = lShaped.defaultPlacements.find(item => item.deviceId === 'christmas-tree')!
    assert(tree.surfaceId)
    const point = placementToWorld(lShaped.template, tree)
    assert(point)
    if (tree.roomId === 'living')
      expect(point.x > 250 || point.y < 200).toBe(true)

    const reimportedMyHome = compileCustomFloorplan(exportHomeToFloorplanJson(getHomeTemplate('my-home'), getScene3DTemplate('my-home')))
    assert(reimportedMyHome.ok)
    const myTree = reimportedMyHome.defaultPlacements.find(item => item.deviceId === 'christmas-tree')!
    assert(myTree.surfaceId)
    const myPoint = placementToWorld(reimportedMyHome.template, myTree)
    assert(myPoint)
    const sofa = reimportedMyHome.scene3d.furniture.find(item => item.id === 'home-living-sofa')!
    const sofaX = reimportedMyHome.template.width / 2 + sofa.x * 100
    const sofaY = reimportedMyHome.template.height / 2 + (sofa.z ?? 0) * 100
    const sofaHalfX = ((sofa.d ?? 0.89) / 2) * 100
    const sofaHalfY = ((sofa.w ?? 2.22) / 2) * 100
    const dx = Math.max(0, Math.abs(myPoint.x - sofaX) - sofaHalfX)
    const dy = Math.max(0, Math.abs(myPoint.y - sofaY) - sofaHalfY)
    expect(Math.hypot(dx, dy)).toBeGreaterThanOrEqual(20)
  })
})
