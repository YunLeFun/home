import { expect, it } from 'vitest'
import { createHomeStateForTemplate, exportCustomFloorplans, getScene3DTemplate, listHomeTemplates, replaceCustomFloorplans } from '~/utils/floorplan-registry'
import { normalizeHomeState } from '~/utils/home'

it('presents the five film homes in order without seeding cloud drawings', () => {
  const homes = listHomeTemplates()
  expect(homes.map(home => home.id)).toEqual(['video-home-01', 'video-home-02', 'video-home-03', 'video-home-04', 'my-home'])
  const history = homes.slice(0, 4)
  expect(history.map(home => home.rooms.length)).toEqual([1, 3, 4, 6])
  expect(history.map(home => getScene3DTemplate(home.id).furniture.length)).toEqual([5, 14, 15, 20])
  expect(exportCustomFloorplans()).toEqual([])
  replaceCustomFloorplans([], false)
  for (const { id } of history) {
    const restored = normalizeHomeState(createHomeStateForTemplate(id))
    expect(restored.templateId).toBe(id)
    expect(restored.placements.every(item => !item.roomId)).toBe(true)
  }
})
