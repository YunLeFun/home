import type { Scene3DTemplate } from '~/constants/scene3d'
import type {
  BuiltInHomeTemplateId,
  CompiledCustomFloorplan,
  DevicePlacement,
  FloorplanCompileResult,
  HomeTemplate,
  HomeTemplateId,
  VirtualHomeState,
} from '~/types'
import { shallowRef } from 'vue'
import { createDefaultHomeState, defaultPlacements, HOME_TEMPLATES } from '~/constants/home'
import { SCENE3D_TEMPLATES } from '~/constants/scene3d'
import { compileCustomFloorplan } from './floorplan'

export const CUSTOM_FLOORPLANS_STORAGE_KEY = 'yun-home:custom-plans:v1'

const customPlans = new Map<string, CompiledCustomFloorplan>()
const registryVersion = shallowRef(0)
let storageHydrated = false

export function isBuiltInHomeTemplateId(value: unknown): value is BuiltInHomeTemplateId {
  return value === 'cloud-apartment' || value === 'studio' || value === 'my-home'
}

export function hasHomeTemplate(id: unknown): id is HomeTemplateId {
  void registryVersion.value
  if (typeof id !== 'string')
    return false
  return isBuiltInHomeTemplateId(id) || customPlans.has(id)
}

export function getHomeTemplate(id: HomeTemplateId): HomeTemplate {
  void registryVersion.value
  if (isBuiltInHomeTemplateId(id))
    return HOME_TEMPLATES[id]
  return customPlans.get(id)?.template ?? HOME_TEMPLATES['cloud-apartment']
}

export function getScene3DTemplate(id: HomeTemplateId): Scene3DTemplate {
  void registryVersion.value
  if (isBuiltInHomeTemplateId(id))
    return SCENE3D_TEMPLATES[id]
  return customPlans.get(id)?.scene3d ?? SCENE3D_TEMPLATES['cloud-apartment']
}

export function getDefaultPlacementsForTemplate(id: HomeTemplateId): DevicePlacement[] {
  void registryVersion.value
  const source = isBuiltInHomeTemplateId(id)
    ? defaultPlacements[id]
    : (customPlans.get(id)?.defaultPlacements ?? defaultPlacements['cloud-apartment'])
  return source.map(item => ({ ...item }))
}

export function createHomeStateForTemplate(templateId: HomeTemplateId = 'cloud-apartment', changedAt = '1970-01-01T00:00:00.000Z'): VirtualHomeState {
  if (isBuiltInHomeTemplateId(templateId))
    return createDefaultHomeState(templateId, changedAt)
  const resolvedId = customPlans.has(templateId) ? templateId : 'cloud-apartment'
  return {
    version: 2,
    templateId: resolvedId,
    placements: getDefaultPlacementsForTemplate(resolvedId),
    furniture: [],
    layouts: [],
    revision: 0,
    changedAt,
  }
}

export function listHomeTemplates(): HomeTemplate[] {
  void registryVersion.value
  return [
    ...Object.values(HOME_TEMPLATES),
    ...[...customPlans.values()].map(entry => entry.template),
  ]
}

export function listCustomFloorplans(): CompiledCustomFloorplan[] {
  void registryVersion.value
  return [...customPlans.values()]
}

function persistCustomPlans() {
  if (typeof window === 'undefined')
    return
  try {
    const docs = [...customPlans.values()].map(entry => entry.plan)
    localStorage.setItem(CUSTOM_FLOORPLANS_STORAGE_KEY, JSON.stringify(docs))
  }
  catch {
    // Ignore storage quota errors in restricted browsing contexts.
  }
}

export function registerCustomFloorplan(input: unknown, persist = true): FloorplanCompileResult {
  const result = compileCustomFloorplan(input)
  if (!result.ok)
    return result
  customPlans.set(result.plan.id, {
    plan: result.plan,
    template: result.template,
    scene3d: result.scene3d,
    defaultPlacements: result.defaultPlacements,
  })
  registryVersion.value += 1
  if (persist)
    persistCustomPlans()
  return result
}

export function removeCustomFloorplan(id: string, persist = true) {
  if (!customPlans.delete(id))
    return false
  registryVersion.value += 1
  if (persist)
    persistCustomPlans()
  return true
}

export function clearCustomFloorplans(persist = false) {
  customPlans.clear()
  registryVersion.value += 1
  if (persist && typeof window !== 'undefined')
    localStorage.removeItem(CUSTOM_FLOORPLANS_STORAGE_KEY)
}

export function hydrateCustomFloorplans() {
  if (storageHydrated || typeof window === 'undefined')
    return
  storageHydrated = true
  try {
    const raw = localStorage.getItem(CUSTOM_FLOORPLANS_STORAGE_KEY)
    if (!raw)
      return
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed))
      return
    for (const item of parsed)
      registerCustomFloorplan(item, false)
  }
  catch {
    localStorage.removeItem(CUSTOM_FLOORPLANS_STORAGE_KEY)
  }
}
