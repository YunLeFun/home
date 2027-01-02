import type { HassEntities } from 'home-assistant-js-websocket'
import { isUnknownRecord } from './cloud-sync'
import { normalizeHaBaseUrl } from './home-assistant'

export type HaHubSlotKey
  = | 'washer'
    | 'air-conditioner'
    | 'main'
    | 'second'
    | 'night-light'
    | 'curtain'
    | 'robot-vacuum'
    | 'television'
    | 'fan'

export type HaHubAuxKey
  = | 'remaining'
    | 'remote'
    | 'startWash'
    | 'pauseWash'
    | 'stopWash'
    | 'washerPower'
    | 'washerMode'
    | 'washerSoak'
    | 'washerDryLevel'
    | 'washerDryDegree'
    | 'washerDoor'
    | 'left'
    | 'right'

export type HaHubEntityMap = Partial<Record<HaHubSlotKey, string>>
export type HaHubResolvedIds = Partial<Record<HaHubSlotKey | HaHubAuxKey, string>>

export interface HaHubStoredConfig {
  baseUrl: string
  entities: HaHubEntityMap
  enabled: boolean
}

export interface HaHubStep {
  domain: string
  service: string
  data: Record<string, unknown>
  delayMs?: number
}

export interface HaHubOp {
  label: string
  domain?: string
  service?: string
  data?: Record<string, unknown>
  steps?: HaHubStep[]
}

export interface HaHubReading {
  state: string
  ts: number | null
  pos?: number
  temp?: number
  target?: number
  brightness?: number
  kelvin?: number
  volume?: number | null
  muted?: boolean
  oscillating?: boolean
  speed?: number | null
  min?: number
  max?: number
  unit?: string
}

export interface HaHubSnapshot {
  at: number
  items: Partial<Record<HaHubSlotKey | HaHubAuxKey, HaHubReading>>
  actions: Partial<Record<HaHubSlotKey, string[]>>
}

export interface HaHubCandidate {
  entityId: string
  name: string
  state: string
  area?: string
  score: number
}

export interface HaHubRegistryArea {
  area_id: string
  name: string
}

export interface HaHubRegistryDevice {
  id: string
  area_id?: string | null
  model?: string | null
  name?: string | null
  name_by_user?: string | null
}

export interface HaHubRegistryEntity {
  entity_id: string
  device_id?: string | null
  area_id?: string | null
  original_name?: string | null
  name?: string | null
  disabled_by?: string | null
}

export interface HaHubRegistryContext {
  areas?: HaHubRegistryArea[]
  devices?: HaHubRegistryDevice[]
  entities?: HaHubRegistryEntity[]
}

export interface HaHubSlotMeta {
  key: HaHubSlotKey
  label: string
  group: string
  domain: string
  hint: string
}

export const WASHER_SOAK_DRY_LABEL = '浸泡 + 烘干'
export const WASHER_SOAK_DRY_PRESET = {
  mode: '智能洗',
  soakTime: 20,
  dryingLevel: '智能烘干',
  dryingDegree: 'Store',
  powerOnDelayMs: 1500,
  stepDelayMs: 400,
} as const

export const HA_HUB_SLOTS: readonly HaHubSlotMeta[] = [
  { key: 'washer', label: '阳台洗烘机', group: '阳台', domain: 'sensor', hint: '工作状态实体（自动关联启停、浸泡与烘干）' },
  { key: 'air-conditioner', label: '客厅空调', group: '客厅', domain: 'climate', hint: '客厅 climate.* 实体' },
  { key: 'main', label: '主卧空调', group: '主卧', domain: 'climate', hint: '主卧 climate.* 实体' },
  { key: 'second', label: '次卧空调', group: '次卧', domain: 'climate', hint: '次卧 climate.* 实体' },
  { key: 'night-light', label: '主卧米家台灯', group: '主卧', domain: 'light', hint: '台灯 light.* 实体' },
  { key: 'curtain', label: '电动窗帘', group: '客厅', domain: 'cover', hint: '整组窗帘 cover.* 实体（自动关联左右）' },
  { key: 'robot-vacuum', label: '扫地机器人', group: '客厅', domain: 'vacuum', hint: '扫拖机器人 vacuum.* 实体' },
  { key: 'television', label: '主卧电视', group: '主卧', domain: 'media_player', hint: '电视 media_player.* 实体' },
  { key: 'fan', label: '两季扇', group: '主卧', domain: 'fan', hint: '风扇 fan.* 实体' },
]

const ENTITY_ID_RE = /^[a-z0-9_]+\.[a-z0-9_]+$/
const ALL_SLOT_KEYS = new Set<string>(HA_HUB_SLOTS.map(s => s.key))
const AUX_KEYS: readonly HaHubAuxKey[] = [
  'remaining',
  'remote',
  'startWash',
  'pauseWash',
  'stopWash',
  'washerPower',
  'washerMode',
  'washerSoak',
  'washerDryLevel',
  'washerDryDegree',
  'washerDoor',
  'left',
  'right',
]

export function haHubConfigStorageKey(userId: string) {
  return `yun-home:ha-hub:v1:${encodeURIComponent(userId)}`
}

export function sanitizeHaHubEntities(value: unknown): HaHubEntityMap {
  if (!isUnknownRecord(value))
    return {}
  const out: HaHubEntityMap = {}
  for (const [key, entityId] of Object.entries(value)) {
    if (ALL_SLOT_KEYS.has(key) && typeof entityId === 'string') {
      const trimmed = entityId.trim()
      if (ENTITY_ID_RE.test(trimmed))
        out[key as HaHubSlotKey] = trimmed
    }
  }
  return out
}

export function loadHaHubConfig(storage: Storage, userId: string): HaHubStoredConfig | null {
  try {
    const raw = storage.getItem(haHubConfigStorageKey(userId))
    if (!raw)
      return null
    const parsed: unknown = JSON.parse(raw)
    if (!isUnknownRecord(parsed) || typeof parsed.baseUrl !== 'string')
      return null
    const baseUrl = normalizeHaBaseUrl(parsed.baseUrl, false)
    return {
      baseUrl,
      entities: sanitizeHaHubEntities(parsed.entities),
      enabled: parsed.enabled !== false,
    }
  }
  catch {
    return null
  }
}

export function saveHaHubConfig(storage: Storage, userId: string, config: HaHubStoredConfig): HaHubStoredConfig {
  const normalized: HaHubStoredConfig = {
    baseUrl: normalizeHaBaseUrl(config.baseUrl, false),
    entities: sanitizeHaHubEntities(config.entities),
    enabled: Boolean(config.enabled),
  }
  // Tokens are never persisted inside the hub config record.
  storage.setItem(haHubConfigStorageKey(userId), JSON.stringify(normalized))
  return normalized
}

export function clearHaHubConfig(storage: Storage, userId: string) {
  storage.removeItem(haHubConfigStorageKey(userId))
}

function attrOf(entity: HassEntities[string] | undefined): Record<string, unknown> {
  return entity && isUnknownRecord(entity.attributes) ? entity.attributes : {}
}

function friendlyName(entityId: string, entities: HassEntities): string {
  const attrs = attrOf(entities[entityId])
  return typeof attrs.friendly_name === 'string' && attrs.friendly_name.trim()
    ? attrs.friendly_name.trim()
    : entityId
}

function entityDomain(entityId: string) {
  return entityId.split('.')[0] ?? ''
}

function entityPrefixFromStatus(entityId: string): string | null {
  const match = /^sensor\.([a-z0-9_]+)_status_p_2_2$/.exec(entityId)
  return match?.[1] ?? null
}

function createRegistryLookup(registry?: HaHubRegistryContext) {
  const areaById = new Map<string, string>()
  const deviceById = new Map<string, HaHubRegistryDevice>()
  const entryById = new Map<string, HaHubRegistryEntity>()
  const entriesByDevice = new Map<string, HaHubRegistryEntity[]>()

  for (const area of registry?.areas ?? [])
    areaById.set(area.area_id, area.name)
  for (const device of registry?.devices ?? [])
    deviceById.set(device.id, device)
  for (const entry of registry?.entities ?? []) {
    if (entry.disabled_by)
      continue
    entryById.set(entry.entity_id, entry)
    if (entry.device_id) {
      const list = entriesByDevice.get(entry.device_id) ?? []
      list.push(entry)
      entriesByDevice.set(entry.device_id, list)
    }
  }

  return {
    entry(entityId: string) {
      return entryById.get(entityId)
    },
    device(entityId: string) {
      const devId = entryById.get(entityId)?.device_id
      return devId ? deviceById.get(devId) : undefined
    },
    areaName(entityId: string) {
      const e = entryById.get(entityId)
      const areaId = e?.area_id || (e?.device_id ? deviceById.get(e.device_id)?.area_id : undefined)
      return areaId ? areaById.get(areaId) : undefined
    },
    siblings(entityId: string) {
      const devId = entryById.get(entityId)?.device_id
      return devId ? (entriesByDevice.get(devId) ?? []) : []
    },
  }
}

function isWasherStatusEntity(
  entityId: string,
  entities: HassEntities,
  lookup: ReturnType<typeof createRegistryLookup>,
): boolean {
  if (!entityId.startsWith('sensor.'))
    return false
  const name = friendlyName(entityId, entities)
  const devName = lookup.device(entityId)?.name ?? ''
  const model = lookup.device(entityId)?.model ?? ''
  const combined = `${entityId} ${name} ${devName} ${model}`
  if (/洗碗机|dishwasher/i.test(combined))
    return false
  const prefix = entityPrefixFromStatus(entityId)
  if (prefix) {
    const startButton = `button.${prefix}_start_wash_a_2_2`
    if (entities[startButton])
      return true
    const siblings = lookup.siblings(entityId)
    if (siblings.some(s => s.entity_id.startsWith('button.') && /开始洗涤/.test(`${s.original_name ?? ''} ${s.name ?? ''}`)))
      return true
  }
  return /洗衣机/.test(combined) && /工作状态/.test(name)
}

function scoreCandidate(
  slot: HaHubSlotKey,
  entityId: string,
  entities: HassEntities,
  lookup: ReturnType<typeof createRegistryLookup>,
): number | null {
  const meta = HA_HUB_SLOTS.find(s => s.key === slot)
  if (!meta || entityDomain(entityId) !== meta.domain)
    return null
  const entity = entities[entityId]
  if (!entity)
    return null
  const attrs = attrOf(entity)
  const name = friendlyName(entityId, entities)
  const area = lookup.areaName(entityId) ?? ''
  const model = lookup.device(entityId)?.model ?? ''
  const devName = lookup.device(entityId)?.name ?? ''
  const text = `${entityId} ${name} ${devName} ${model}`.toLowerCase()
  const deviceClass = typeof attrs.device_class === 'string' ? attrs.device_class.toLowerCase() : ''

  let score = 0
  if (entity.state !== 'unavailable' && entity.state !== 'unknown')
    score += 5

  switch (slot) {
    case 'washer': {
      if (!isWasherStatusEntity(entityId, entities, lookup))
        return null
      score += 50
      if (/mibx5|洗衣机/.test(text))
        score += 30
      if (/阳台/.test(area))
        score += 15
      if (entityPrefixFromStatus(entityId))
        score += 20
      return score
    }
    case 'curtain': {
      if (/left_curtain|right_curtain|左窗帘|右窗帘/.test(text))
        score -= 40
      else
        score += 25
      if (deviceClass === 'curtain' || /窗帘|curtain/.test(text))
        score += 30
      if (/s_9_curtain/.test(entityId))
        score += 10
      if (/客厅/.test(area))
        score += 10
      return score
    }
    case 'robot-vacuum': {
      score += 40
      if (/扫地|扫拖|vacuum/.test(text))
        score += 20
      return score
    }
    case 'television': {
      if (/音箱|speaker|wifispeaker|lx04|x10a/.test(text))
        score -= 50
      if (deviceClass === 'tv' || /电视|\btv\b|mih1/.test(text))
        score += 50
      if (/主卧/.test(area))
        score += 10
      return score
    }
    case 'fan': {
      if (/空气净化器|air_purifier|airp|purifier/.test(text))
        score -= 50
      else
        score += 20
      if (/两季扇|p23/.test(text))
        score += 35
      else if (/风扇|fan/.test(text))
        score += 20
      return score
    }
    case 'night-light': {
      if (/indicator_light|指示灯|屏幕亮度|筒灯|白光灯/.test(text))
        score -= 60
      if (/台灯|lamp1|lamp/.test(text))
        score += 45
      if (/主卧/.test(area))
        score += 15
      if (/吸顶灯|ceil|床头柜|挂灯/.test(text))
        score -= 10
      return score
    }
    case 'air-conditioner':
    case 'main':
    case 'second': {
      if (/电热毯|水暖垫|blanket/.test(text))
        return null
      if (/插座|acpartner|mcn02/.test(text))
        score -= 45
      else
        score += 30
      if (/空调|airc/.test(text))
        score += 20
      if (slot === 'air-conditioner') {
        if (/客厅/.test(area) || /客厅/.test(name))
          score += 50
        if (/f53h00|2匹/.test(text))
          score += 30
      }
      else if (slot === 'main') {
        if (/主卧/.test(area) || /主卧/.test(name))
          score += 50
        if (/h40h00/.test(text))
          score += 30
      }
      else {
        if (/次卧/.test(area) || /次卧/.test(name))
          score += 50
        if (/h50h00/.test(text))
          score += 30
      }
      return score
    }
  }
}

export function listHaHubCandidates(
  slot: HaHubSlotKey,
  entities: HassEntities,
  registry?: HaHubRegistryContext,
): HaHubCandidate[] {
  const lookup = createRegistryLookup(registry)
  const list: HaHubCandidate[] = []
  for (const entityId of Object.keys(entities)) {
    const score = scoreCandidate(slot, entityId, entities, lookup)
    if (score === null)
      continue
    const entity = entities[entityId]
    list.push({
      entityId,
      name: friendlyName(entityId, entities),
      state: entity?.state ?? 'unknown',
      area: lookup.areaName(entityId),
      score,
    })
  }
  return list.sort((a, b) => b.score - a.score || a.entityId.localeCompare(b.entityId))
}

export function discoverHaHubEntities(
  entities: HassEntities,
  registry?: HaHubRegistryContext,
): HaHubEntityMap {
  const result: HaHubEntityMap = {}
  const usedClimates = new Set<string>()

  for (const slot of ['washer', 'night-light', 'curtain', 'robot-vacuum', 'television', 'fan'] as const) {
    const candidates = listHaHubCandidates(slot, entities, registry)
    const best = candidates[0]
    if (best && best.score > 0)
      result[slot] = best.entityId
  }

  // Assign climate slots distinctly so two rooms never accidentally share the same AC.
  const climateSlots: readonly HaHubSlotKey[] = ['air-conditioner', 'main', 'second']
  const poolBySlot = new Map<HaHubSlotKey, HaHubCandidate[]>()
  for (const slot of climateSlots)
    poolBySlot.set(slot, listHaHubCandidates(slot, entities, registry).filter(c => c.score > 0))

  // First pass: strong room/model matches (>= 80).
  for (const slot of climateSlots) {
    const strong = (poolBySlot.get(slot) ?? []).find(c => c.score >= 80 && !usedClimates.has(c.entityId))
    if (strong) {
      result[slot] = strong.entityId
      usedClimates.add(strong.entityId)
    }
  }
  // Second pass: fill remaining climate slots with unmatched ACs.
  for (const slot of climateSlots) {
    if (result[slot])
      continue
    const fallback = (poolBySlot.get(slot) ?? []).find(c => !usedClimates.has(c.entityId))
    if (fallback) {
      result[slot] = fallback.entityId
      usedClimates.add(fallback.entityId)
    }
  }

  return result
}

function findWasherSibling(
  washerEntityId: string,
  domain: string,
  suffixes: readonly string[],
  labelRegex: RegExp,
  entities: HassEntities,
  lookup: ReturnType<typeof createRegistryLookup>,
): string | undefined {
  const prefix = entityPrefixFromStatus(washerEntityId)
  if (prefix) {
    for (const suffix of suffixes) {
      const id = `${domain}.${prefix}_${suffix}`
      if (entities[id])
        return id
    }
  }
  const siblings = lookup.siblings(washerEntityId)
  const regMatch = siblings.find(s =>
    s.entity_id.startsWith(`${domain}.`)
    && entities[s.entity_id]
    && labelRegex.test(`${s.original_name ?? ''} ${s.name ?? ''}`),
  )
  if (regMatch)
    return regMatch.entity_id

  // Fallback for non-admin tokens without registry access: match shared device friendly_name prefix.
  const baseName = friendlyName(washerEntityId, entities)
  const devicePrefix = baseName.replace(/\s*洗衣机上桶\s*工作状态.*$/, '').trim()
  if (devicePrefix && devicePrefix !== baseName) {
    const matches = Object.keys(entities).filter((id) => {
      if (!id.startsWith(`${domain}.`))
        return false
      const name = friendlyName(id, entities)
      return name.startsWith(devicePrefix) && labelRegex.test(name.slice(devicePrefix.length))
    })
    if (matches.length === 1)
      return matches[0]
  }
  return undefined
}

function findCurtainSibling(
  curtainEntityId: string,
  side: 'left' | 'right',
  entities: HassEntities,
  lookup: ReturnType<typeof createRegistryLookup>,
): string | undefined {
  const match = /^cover\.([a-z0-9_]+)_s_\d+_curtain$/.exec(curtainEntityId)
  const token = side === 'left' ? 'left_curtain' : 'right_curtain'
  const labelRe = side === 'left' ? /左窗帘/ : /右窗帘/
  if (match?.[1]) {
    const prefix = match[1]
    const found = Object.keys(entities).find(id =>
      id.startsWith(`cover.${prefix}_`) && id.endsWith(`_${token}`),
    )
    if (found)
      return found
  }
  const siblings = lookup.siblings(curtainEntityId)
  const regMatch = siblings.find(s =>
    s.entity_id.startsWith('cover.')
    && s.entity_id !== curtainEntityId
    && entities[s.entity_id]
    && (s.entity_id.endsWith(`_${token}`) || labelRe.test(`${s.original_name ?? ''} ${s.name ?? ''}`)),
  )
  if (regMatch)
    return regMatch.entity_id

  const baseName = friendlyName(curtainEntityId, entities)
  const devicePrefix = baseName.replace(/\s*窗帘.*$/, '').trim()
  if (devicePrefix && devicePrefix !== baseName) {
    const matches = Object.keys(entities).filter((id) => {
      if (!id.startsWith('cover.') || id === curtainEntityId)
        return false
      const name = friendlyName(id, entities)
      return name.startsWith(devicePrefix) && labelRe.test(name.slice(devicePrefix.length))
    })
    if (matches.length === 1)
      return matches[0]
  }
  return undefined
}

export function resolveHaHubIds(
  selected: HaHubEntityMap,
  entities: HassEntities,
  registry?: HaHubRegistryContext,
): HaHubResolvedIds {
  const ids: HaHubResolvedIds = { ...selected }
  const lookup = createRegistryLookup(registry)

  if (selected.washer && entities[selected.washer]) {
    const w = selected.washer
    ids.remaining = findWasherSibling(w, 'sensor', ['left_time_p_2_10'], /洗衣机上桶\s*剩余时间|剩余时间/, entities, lookup)
    ids.remote = findWasherSibling(w, 'binary_sensor', ['child_protected_status_p_2_29'], /安全远程控制状态/, entities, lookup)
    ids.startWash = findWasherSibling(w, 'button', ['start_wash_a_2_2'], /开始洗涤/, entities, lookup)
    ids.pauseWash = findWasherSibling(w, 'button', ['pause_a_2_3'], /暂停/, entities, lookup)
    ids.stopWash = findWasherSibling(w, 'button', ['stop_washing_a_2_1'], /停止洗涤/, entities, lookup)
    ids.washerPower = findWasherSibling(w, 'switch', ['on_p_2_1'], /洗衣机上桶\s*开关$/, entities, lookup)
    ids.washerMode = findWasherSibling(w, 'select', ['mode_p_2_3'], /洗衣机上桶\s*模式$/, entities, lookup)
    ids.washerSoak = findWasherSibling(w, 'number', ['soak_time_p_2_36'], /浸泡时长/, entities, lookup)
    ids.washerDryLevel = findWasherSibling(w, 'select', ['drying_level_p_2_26'], /烘干级别/, entities, lookup)
    ids.washerDryDegree = findWasherSibling(w, 'select', ['drying_degree_p_2_31'], /烘干程度/, entities, lookup)
    ids.washerDoor = findWasherSibling(w, 'sensor', ['door_state_p_2_9'], /门状态/, entities, lookup)
  }

  if (selected.curtain && entities[selected.curtain]) {
    ids.left = findCurtainSibling(selected.curtain, 'left', entities, lookup)
    ids.right = findCurtainSibling(selected.curtain, 'right', entities, lookup)
  }

  return ids
}

export function summarizeWasherSupport(
  washerEntityId: string | undefined,
  entities: HassEntities,
  registry?: HaHubRegistryContext,
) {
  if (!washerEntityId || !entities[washerEntityId])
    return { hasStartStop: false, hasSoakDryPreset: false, remoteState: null as string | null }
  const ids = resolveHaHubIds({ washer: washerEntityId }, entities, registry)
  const hasStartStop = Boolean(ids.startWash && ids.pauseWash && ids.stopWash)
  const hasSoakDryPreset = Boolean(
    ids.startWash && ids.washerMode && ids.washerSoak && ids.washerDryLevel && ids.washerDryDegree,
  )
  const remoteState = ids.remote ? (entities[ids.remote]?.state ?? null) : null
  return { hasStartStop, hasSoakDryPreset, remoteState }
}

function isAvailableState(entity: HassEntities[string] | undefined) {
  return Boolean(entity && !['unavailable', 'unknown', 'unbound'].includes(entity.state))
}

export function planHaHubCommands(
  key: HaHubSlotKey,
  entities: HassEntities,
  ids: HaHubResolvedIds,
): HaHubOp[] {
  const entityId = ids[key]
  if (!entityId)
    return []
  const row = entities[entityId]
  if (!row || !isAvailableState(row))
    return []
  const attrs = attrOf(row)
  const domain = entityDomain(entityId)
  const supportedFeatures = typeof attrs.supported_features === 'number' ? attrs.supported_features : 0
  const ops: HaHubOp[] = []

  const add = (label: string, service: string, extra: Record<string, unknown> = {}, target: HaHubSlotKey | HaHubAuxKey = key) => {
    const targetId = ids[target]
    if (!targetId)
      return
    ops.push({
      label,
      domain: entityDomain(targetId),
      service,
      data: { entity_id: targetId, ...extra },
    })
  }
  const feature = (bit: number, label: string, service: string) => {
    if (supportedFeatures & bit)
      add(label, service)
  }

  if (key === 'washer') {
    if (ids.remote && entities[ids.remote]?.state !== 'on')
      return ops
    const busy = /工作中|洗涤中|运行中|暂停中|预约中/.test(row.state)
    const doorOpen = ids.washerDoor ? entities[ids.washerDoor]?.state === '舱门已开' : false
    const requiredKeys: HaHubAuxKey[] = ['washerMode', 'washerSoak', 'washerDryLevel', 'washerDryDegree', 'startWash']
    const powerState = ids.washerPower ? entities[ids.washerPower] : undefined
    const needsPowerOn = row.state === '已关机' || powerState?.state === 'off'
    const presetEntitiesReady
      = requiredKeys.every((k) => {
        const id = ids[k]
        return Boolean(id && entities[id] && entities[id].state !== 'unavailable')
      })
      && (!needsPowerOn || Boolean(ids.washerPower && powerState && powerState.state !== 'unavailable'))
    const modeOptions = ids.washerMode ? attrOf(entities[ids.washerMode]).options : undefined
    const soakAttrs = ids.washerSoak ? attrOf(entities[ids.washerSoak]) : {}
    const soakMin = soakAttrs.min
    const soakMax = soakAttrs.max
    const dryLevelOptions = ids.washerDryLevel ? attrOf(entities[ids.washerDryLevel]).options : undefined
    const dryDegreeOptions = ids.washerDryDegree ? attrOf(entities[ids.washerDryDegree]).options : undefined
    const presetSupported
      = (!Array.isArray(modeOptions) || modeOptions.includes(WASHER_SOAK_DRY_PRESET.mode))
        && (typeof soakMin !== 'number' || !Number.isFinite(soakMin) || WASHER_SOAK_DRY_PRESET.soakTime >= soakMin)
        && (typeof soakMax !== 'number' || !Number.isFinite(soakMax) || WASHER_SOAK_DRY_PRESET.soakTime <= soakMax)
        && (!Array.isArray(dryLevelOptions) || dryLevelOptions.includes(WASHER_SOAK_DRY_PRESET.dryingLevel))
        && (!Array.isArray(dryDegreeOptions) || dryDegreeOptions.includes(WASHER_SOAK_DRY_PRESET.dryingDegree))

    if (!busy && !doorOpen && presetEntitiesReady && presetSupported) {
      const steps: HaHubStep[] = []
      if (needsPowerOn && ids.washerPower) {
        steps.push({
          domain: entityDomain(ids.washerPower),
          service: 'turn_on',
          data: { entity_id: ids.washerPower },
          delayMs: WASHER_SOAK_DRY_PRESET.powerOnDelayMs,
        })
      }
      steps.push(
        {
          domain: entityDomain(ids.washerMode!),
          service: 'select_option',
          data: { entity_id: ids.washerMode!, option: WASHER_SOAK_DRY_PRESET.mode },
          delayMs: WASHER_SOAK_DRY_PRESET.stepDelayMs,
        },
        {
          domain: entityDomain(ids.washerSoak!),
          service: 'set_value',
          data: { entity_id: ids.washerSoak!, value: WASHER_SOAK_DRY_PRESET.soakTime },
          delayMs: WASHER_SOAK_DRY_PRESET.stepDelayMs,
        },
        {
          domain: entityDomain(ids.washerDryLevel!),
          service: 'select_option',
          data: { entity_id: ids.washerDryLevel!, option: WASHER_SOAK_DRY_PRESET.dryingLevel },
          delayMs: WASHER_SOAK_DRY_PRESET.stepDelayMs,
        },
        {
          domain: entityDomain(ids.washerDryDegree!),
          service: 'select_option',
          data: { entity_id: ids.washerDryDegree!, option: WASHER_SOAK_DRY_PRESET.dryingDegree },
          delayMs: WASHER_SOAK_DRY_PRESET.stepDelayMs,
        },
        {
          domain: entityDomain(ids.startWash!),
          service: 'press',
          data: { entity_id: ids.startWash! },
        },
      )
      ops.push({ label: WASHER_SOAK_DRY_LABEL, steps })
    }

    for (const [label, target] of [
      ['开始洗涤', 'startWash'],
      ['暂停洗涤', 'pauseWash'],
      ['停止洗涤', 'stopWash'],
    ] as const) {
      const targetId = ids[target]
      if (!targetId || !entities[targetId] || entities[targetId].state === 'unavailable')
        continue
      if (target === 'startWash' && /工作中|洗涤中|运行中/.test(row.state))
        continue
      add(label, 'press', {}, target)
    }
  }
  else if (key === 'night-light' && domain === 'light') {
    if (row.state === 'off')
      add('开灯', 'turn_on')
    if (row.state === 'on') {
      add('关灯', 'turn_off')
      const modes = Array.isArray(attrs.supported_color_modes) ? attrs.supported_color_modes : []
      if (modes.includes('brightness') || modes.includes('color_temp')) {
        for (const pct of [10, 30, 60, 100])
          add(`亮度 ${pct}%`, 'turn_on', { brightness_pct: pct })
      }
      if (modes.includes('color_temp')) {
        const minK = typeof attrs.min_color_temp_kelvin === 'number' ? attrs.min_color_temp_kelvin : 0
        const maxK = typeof attrs.max_color_temp_kelvin === 'number' ? attrs.max_color_temp_kelvin : 0
        for (const kelvin of [2700, 4000, 5000, 6500]) {
          if (kelvin >= minK && kelvin <= maxK)
            add(`色温 ${kelvin} K`, 'turn_on', { color_temp_kelvin: kelvin })
        }
      }
    }
  }
  else if (domain === 'climate') {
    const hvacModes = Array.isArray(attrs.hvac_modes) ? attrs.hvac_modes : []
    for (const [mode, label] of [['cool', '制冷'], ['heat', '制热'], ['off', '关机']] as const) {
      if (hvacModes.includes(mode) && row.state !== mode)
        add(label, 'set_hvac_mode', { hvac_mode: mode })
    }
    const targetTemp = attrs.temperature
    if (row.state !== 'off' && (supportedFeatures & 1) && typeof targetTemp === 'number' && Number.isFinite(targetTemp)) {
      const min = Math.max(typeof attrs.min_temp === 'number' ? attrs.min_temp : 16, 16)
      const max = Math.min(typeof attrs.max_temp === 'number' ? attrs.max_temp : 30, 30)
      for (const step of [-1, 1]) {
        const temperature = targetTemp + step
        if (temperature >= min && temperature <= max)
          add(`设为 ${temperature}°C`, 'set_temperature', { temperature })
      }
    }
  }
  else if (domain === 'cover') {
    feature(1, '打开', 'open_cover')
    feature(8, '停止', 'stop_cover')
    feature(2, '合上', 'close_cover')
  }
  else if (domain === 'vacuum') {
    if (row.state !== 'cleaning')
      feature(8192, '开始清扫', 'start')
    if (row.state === 'cleaning')
      feature(4, '暂停', 'pause')
    if (row.state !== 'docked')
      feature(16, '回充', 'return_to_base')
  }
  else if (domain === 'media_player') {
    if (row.state === 'off') {
      feature(128, '开机', 'turn_on')
    }
    else {
      if (row.state === 'playing')
        feature(1, '暂停', 'media_pause')
      else
        feature(16384, '播放', 'media_play')
      feature(256, '关机', 'turn_off')
      if ((supportedFeatures & 4) && typeof attrs.volume_level === 'number' && Number.isFinite(attrs.volume_level)) {
        for (let i = 0; i <= 100; i++)
          add(`音量 ${i}%`, 'volume_set', { volume_level: i / 100 })
      }
      if ((supportedFeatures & 8) && typeof attrs.is_volume_muted === 'boolean')
        add(attrs.is_volume_muted ? '取消静音' : '静音', 'volume_mute', { is_volume_muted: !attrs.is_volume_muted })
    }
  }
  else if (domain === 'fan') {
    if (row.state === 'on') {
      if (supportedFeatures & 1) {
        for (let i = 1; i <= 3; i++)
          add(`风速 ${i} 档`, 'set_percentage', { percentage: Math.round((i * 100) / 3) })
      }
      if ((supportedFeatures & 2) && typeof attrs.oscillating === 'boolean')
        add(attrs.oscillating ? '关闭摇头' : '开启摇头', 'oscillate', { oscillating: !attrs.oscillating })
    }
    if (row.state === 'off')
      feature(32, '打开', 'turn_on')
    else
      feature(16, '关闭', 'turn_off')
  }
  return ops
}

export function buildHaHubSnapshot(
  entities: HassEntities,
  ids: HaHubResolvedIds,
): { snapshot: HaHubSnapshot, commands: Partial<Record<HaHubSlotKey, HaHubOp[]>> } {
  const items: HaHubSnapshot['items'] = {}
  const actions: HaHubSnapshot['actions'] = {}
  const commands: Partial<Record<HaHubSlotKey, HaHubOp[]>> = {}

  const allKeys: (HaHubSlotKey | HaHubAuxKey)[] = [...HA_HUB_SLOTS.map(s => s.key), ...AUX_KEYS]
  for (const key of allKeys) {
    const entityId = ids[key]
    const row = entityId ? entities[entityId] : undefined
    const attrs = attrOf(row)
    items[key] = {
      state: row?.state ?? 'unbound',
      ts: row?.last_updated ? Date.parse(row.last_updated) / 1000 : null,
      pos: typeof attrs.current_position === 'number' ? attrs.current_position : undefined,
      temp: typeof attrs.current_temperature === 'number' ? attrs.current_temperature : undefined,
      target: typeof attrs.temperature === 'number' ? attrs.temperature : undefined,
      brightness: typeof attrs.brightness === 'number' ? attrs.brightness : undefined,
      kelvin: typeof attrs.color_temp_kelvin === 'number' ? attrs.color_temp_kelvin : undefined,
      volume: typeof attrs.volume_level === 'number' && Number.isFinite(attrs.volume_level)
        ? Math.round(attrs.volume_level * 100)
        : null,
      muted: typeof attrs.is_volume_muted === 'boolean' ? attrs.is_volume_muted : undefined,
      oscillating: typeof attrs.oscillating === 'boolean' ? attrs.oscillating : undefined,
      speed: typeof attrs.percentage === 'number' && Number.isFinite(attrs.percentage)
        ? Math.round((attrs.percentage * 3) / 100)
        : null,
      min: Math.max(typeof attrs.min_temp === 'number' ? attrs.min_temp : 16, 16),
      max: Math.min(typeof attrs.max_temp === 'number' ? attrs.max_temp : 30, 30),
      unit: typeof attrs.unit_of_measurement === 'string' ? attrs.unit_of_measurement : undefined,
    }
  }

  for (const slot of HA_HUB_SLOTS) {
    const ops = planHaHubCommands(slot.key, entities, ids)
    commands[slot.key] = ops
    actions[slot.key] = ops.map(o => o.label)
  }

  return {
    snapshot: { at: Date.now(), items, actions },
    commands,
  }
}

export class HaHubStepError extends Error {
  completedSteps: number
  totalSteps: number

  constructor(message: string, completedSteps: number, totalSteps: number) {
    super(message)
    this.name = 'HaHubStepError'
    this.completedSteps = completedSteps
    this.totalSteps = totalSteps
  }
}

export async function executeHaHubOp(
  op: HaHubOp,
  callService: (step: HaHubStep) => Promise<unknown>,
  options: {
    wait?: (ms: number) => Promise<void>
    isAlive?: () => boolean
  } = {},
) {
  const wait = options.wait ?? (ms => new Promise(resolve => setTimeout(resolve, ms)))
  const isAlive = options.isAlive ?? (() => true)
  const steps: HaHubStep[] = Array.isArray(op.steps)
    ? op.steps
    : [{ domain: op.domain ?? '', service: op.service ?? '', data: op.data ?? {} }]

  let completedSteps = 0
  for (let i = 0; i < steps.length; i++) {
    if (!isAlive())
      throw new Error('expired')
    const step = steps[i]!
    try {
      await callService(step)
    }
    catch (cause) {
      if (cause instanceof Error && cause.message === 'expired')
        throw cause
      const msg = cause instanceof Error ? cause.message : String(cause)
      throw new HaHubStepError(msg, completedSteps, steps.length)
    }
    completedSteps += 1
    if (i < steps.length - 1 && step.delayMs && step.delayMs > 0) {
      await wait(step.delayMs)
      if (!isAlive())
        throw new Error('expired')
    }
  }
  return { completedSteps, totalSteps: steps.length }
}
