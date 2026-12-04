import { readFileSync } from 'node:fs'
import { computed } from 'vue'
import { afterEach, describe, expect, it } from 'vitest'
import { FURNITURE_KINDS } from '~/constants/furniture'
import { clearCustomFloorplans, createHomeStateForTemplate, exportCustomFloorplans, getHomeTemplate, getScene3DTemplate, MAX_CUSTOM_FLOORPLANS, registerCustomFloorplan, removeCustomFloorplan, replaceCustomFloorplans } from '~/utils/floorplan-registry'
import { compileCustomFloorplan, exportHomeToFloorplanJson, SAMPLE_CUSTOM_FLOORPLANS } from '~/utils/floorplan'
import { createPlacementAtPoint, normalizeHomeState, normalizeSavedLayouts } from '~/utils/home'
import { resolveHomeLayout } from '~/utils/scene3d/layout'
import { projectPlacement } from '~/utils/scene3d/projection'

describe('custom floorplan v1 spec', () => {
  afterEach(() => {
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
    expect(result.defaultPlacements).toHaveLength(6)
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
})
