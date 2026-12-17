import type { Scene3DTemplate } from '~/constants/scene3d'
import type {
  BuiltInHomeTemplateId,
  CompiledCustomFloorplan,
  CustomFloorplanDocument,
  DevicePlacement,
  FloorplanCompileResult,
  HomeTemplate,
  HomeTemplateId,
  VirtualHomeState,
} from '~/types'
import { shallowRef } from 'vue'
import { createDefaultHomeState, defaultPlacements, HOME_TEMPLATES } from '~/constants/home'
import { SCENE3D_TEMPLATES } from '~/constants/scene3d'
import beijing from '~/constants/memories/01.json'
import tongzhou from '~/constants/memories/02.json'
import hangzhou from '~/constants/memories/03.json'
import guangzhou from '~/constants/memories/04.json'
import { compileCustomFloorplan } from './floorplan'

export const CUSTOM_FLOORPLANS_STORAGE_KEY = 'yun-home:custom-plans:v1'
/** Maximum number of custom floorplans stored locally and synced to CloudBase. */
export const MAX_CUSTOM_FLOORPLANS = 12

// The film's plans are bundled references, independent of editable cloud documents.
const memories = [beijing, tongzhou, hangzhou, guangzhou]
const compiledMemories = new Map<string, CompiledCustomFloorplan>()

export function isMemoryHome(id: string) {
  return memories.some(plan => plan.id === id)
}

function resolvePlan(id: string) {
  const source = memories.find(plan => plan.id === id)
  if (!source)
    return customPlans.get(id)
  const cached = compiledMemories.get(id)
  if (cached)
    return cached
  const result = compileCustomFloorplan(source)
  if (!result.ok)
    throw new Error(result.errors.join(', '))
  compiledMemories.set(id, result)
  return result
}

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
  return isBuiltInHomeTemplateId(id) || isMemoryHome(id) || customPlans.has(id)
}

export function getHomeTemplate(id: HomeTemplateId): HomeTemplate {
  void registryVersion.value
  if (isBuiltInHomeTemplateId(id))
    return HOME_TEMPLATES[id]
  return resolvePlan(id)?.template ?? HOME_TEMPLATES['cloud-apartment']
}

export function getScene3DTemplate(id: HomeTemplateId): Scene3DTemplate {
  void registryVersion.value
  if (isBuiltInHomeTemplateId(id))
    return SCENE3D_TEMPLATES[id]
  return resolvePlan(id)?.scene3d ?? SCENE3D_TEMPLATES['cloud-apartment']
}

export function getDefaultPlacementsForTemplate(id: HomeTemplateId): DevicePlacement[] {
  void registryVersion.value
  const source = isBuiltInHomeTemplateId(id)
    ? defaultPlacements[id]
    : (resolvePlan(id)?.defaultPlacements ?? defaultPlacements['cloud-apartment'])
  return source.map(item => ({ ...item }))
}

export function createHomeStateForTemplate(templateId: HomeTemplateId = 'cloud-apartment', changedAt = '1970-01-01T00:00:00.000Z'): VirtualHomeState {
  if (isBuiltInHomeTemplateId(templateId))
    return createDefaultHomeState(templateId, changedAt)
  const resolvedId = hasHomeTemplate(templateId) ? templateId : 'my-home'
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
    ...memories.map(source => getHomeTemplate(source.id)),
    HOME_TEMPLATES['my-home'],
  ]
}

export function listCustomFloorplans(): CompiledCustomFloorplan[] {
  void registryVersion.value
  return [...customPlans.values()]
}

/**
 * Snapshot all registered custom floorplan documents for persistence or cloud sync.
 *
 * @returns Cloned Floorplan JSON v1 documents
 */
export function exportCustomFloorplans(): CustomFloorplanDocument[] {
  void registryVersion.value
  return [...customPlans.values()].map(entry => structuredClone(entry.plan))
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
  if (isMemoryHome(result.plan.id))
    return { ok: false, errors: ['该户型编号已用于内置房间，请更换编号'] }
  if (!customPlans.has(result.plan.id) && customPlans.size >= MAX_CUSTOM_FLOORPLANS)
    return { ok: false, errors: [`最多保存 ${MAX_CUSTOM_FLOORPLANS} 套自定义户型，请先删除不常用的户型`] }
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

/**
 * Replace the active custom floorplan registry with a validated list (e.g. from cloud sync).
 *
 * @param input - Candidate array of Floorplan JSON v1 documents
 * @param persist - Whether to persist the replaced set to localStorage
 * @returns Normalized custom floorplan documents that passed compilation
 */
export function replaceCustomFloorplans(input: unknown, persist = true): CustomFloorplanDocument[] {
  if (!Array.isArray(input))
    return []
  customPlans.clear()
  const accepted: CustomFloorplanDocument[] = []
  for (const item of input) {
    if (accepted.length >= MAX_CUSTOM_FLOORPLANS)
      break
    const compiled = compileCustomFloorplan(item)
    if (!compiled.ok || isMemoryHome(compiled.plan.id))
      continue
    customPlans.set(compiled.plan.id, {
      plan: compiled.plan,
      template: compiled.template,
      scene3d: compiled.scene3d,
      defaultPlacements: compiled.defaultPlacements,
    })
    accepted.push(compiled.plan)
  }
  registryVersion.value += 1
  if (persist)
    persistCustomPlans()
  return accepted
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
