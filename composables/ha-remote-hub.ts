import type { HassEntities } from 'home-assistant-js-websocket'
import { computed, onUnmounted, shallowRef, watch } from 'vue'
import {
  buildHaHubSnapshot,
  clearHaHubConfig,
  discoverHaHubEntities,
  executeHaHubOp,
  HA_HUB_SLOTS,
  HaHubStepError,
  listHaHubCandidates,
  loadHaHubConfig,
  planHaHubCommands,
  resolveHaHubIds,
  saveHaHubConfig,
  summarizeWasherSupport,
} from '~/utils/ha-hub'
import type {
  HaHubCandidate,
  HaHubEntityMap,
  HaHubRegistryArea,
  HaHubRegistryContext,
  HaHubRegistryDevice,
  HaHubRegistryEntity,
  HaHubSlotKey,
  HaHubSnapshot,
  HaHubStoredConfig,
} from '~/utils/ha-hub'
import { haTokenStorageKey, normalizeHaBaseUrl } from '~/utils/home-assistant'
import { createHaConnectionPool, haErrorMessage } from '~/utils/home-assistant-client'
import type { HaLease } from '~/utils/home-assistant-client'
import { isLocalPanel } from '~/utils/local-account'

export type HaRemoteStatus = 'idle' | 'connecting' | 'connected' | 'needs-token' | 'error'

export interface HaHubDiscovery {
  baseUrl: string
  entities: HassEntities
  registry?: HaHubRegistryContext
  discovered: HaHubEntityMap
  candidates: Record<HaHubSlotKey, HaHubCandidate[]>
  washerSupport: ReturnType<typeof summarizeWasherSupport>
}

export function useHaRemoteHub() {
  const { session, isAuthenticated } = useYunleSession()
  const securePage = computed(() => import.meta.client && window.location.protocol === 'https:')
  const localMode = computed(() => isLocalPanel())
  const userId = computed(() => (!localMode.value && isAuthenticated.value ? session.value?.user?.id ?? null : null))

  const pool = createHaConnectionPool()
  let lease: HaLease | undefined
  let unsubscribe: (() => void) | undefined
  let latestEntities: HassEntities | null = null
  let latestRegistry: HaHubRegistryContext | undefined
  let generation = 0
  let lastSendAt = 0

  const config = shallowRef<HaHubStoredConfig | null>(null)
  const status = shallowRef<HaRemoteStatus>('idle')
  const report = shallowRef<HaHubSnapshot | null>(null)
  const error = shallowRef('')
  const notice = shallowRef('')
  const sending = shallowRef(false)

  const configured = computed(() => Boolean(config.value && Object.keys(config.value.entities).length > 0))
  const enabled = computed(() => Boolean(config.value?.enabled))
  const failed = computed(() => status.value === 'error' || status.value === 'needs-token')

  function disconnect() {
    generation += 1
    unsubscribe?.()
    unsubscribe = undefined
    lease?.release()
    lease = undefined
    latestEntities = null
    latestRegistry = undefined
  }

  function readSavedToken(baseUrl: string): string | null {
    if (!import.meta.client || !userId.value)
      return null
    try {
      const normalized = normalizeHaBaseUrl(baseUrl, false)
      return localStorage.getItem(haTokenStorageKey(userId.value, normalized))?.trim() || null
    }
    catch {
      return null
    }
  }

  function hasSavedToken(baseUrl: string): boolean {
    return Boolean(readSavedToken(baseUrl))
  }

  function resolveToken(baseUrl: string, provided?: string): string {
    const trimmed = provided?.trim()
    if (trimmed)
      return trimmed
    const uid = userId.value
    if (uid && import.meta.client) {
      const saved = localStorage.getItem(haTokenStorageKey(uid, baseUrl))?.trim()
      if (saved)
        return saved
    }
    throw new Error('请输入 Home Assistant 长期访问令牌')
  }

  async function readOptionalRegistry(conn: HaLease): Promise<HaHubRegistryContext | undefined> {
    try {
      const [areas, devices, entities] = await Promise.all([
        conn.query<HaHubRegistryArea[]>({ type: 'config/area_registry/list' }).catch(() => undefined),
        conn.query<HaHubRegistryDevice[]>({ type: 'config/device_registry/list' }).catch(() => undefined),
        conn.query<HaHubRegistryEntity[]>({ type: 'config/entity_registry/list' }).catch(() => undefined),
      ])
      if (!areas && !devices && !entities)
        return undefined
      return { areas, devices, entities }
    }
    catch {
      // Non-admin HA tokens are not allowed to query registry metadata; state-only discovery still works.
      return undefined
    }
  }

  function refreshSnapshot(registry?: HaHubRegistryContext) {
    if (!latestEntities || !config.value)
      return
    const ids = resolveHaHubIds(config.value.entities, latestEntities, registry)
    report.value = buildHaHubSnapshot(latestEntities, ids).snapshot
  }

  async function connectLive() {
    disconnect()
    report.value = null
    error.value = ''
    const uid = userId.value
    const currentConfig = config.value
    if (!uid || !currentConfig || !currentConfig.enabled || !Object.keys(currentConfig.entities).length) {
      status.value = 'idle'
      return
    }
    let normalizedUrl: string
    try {
      normalizedUrl = normalizeHaBaseUrl(currentConfig.baseUrl, securePage.value)
    }
    catch (cause) {
      status.value = 'error'
      error.value = cause instanceof Error ? cause.message : 'HA 地址无效'
      return
    }
    const token = localStorage.getItem(haTokenStorageKey(uid, normalizedUrl))?.trim()
    if (!token) {
      status.value = 'needs-token'
      notice.value = '请在连接设置中输入本机 HA 长期访问令牌'
      return
    }
    const myGen = generation
    status.value = 'connecting'
    try {
      const acquired = await pool.acquire(normalizedUrl, token)
      if (myGen !== generation) {
        acquired.release()
        return
      }
      lease = acquired
      void readOptionalRegistry(acquired).then((ctx) => {
        if (myGen !== generation || !ctx)
          return
        latestRegistry = ctx
        refreshSnapshot(latestRegistry)
      })
      unsubscribe = acquired.subscribe((entities, invalidAuth) => {
        if (myGen !== generation)
          return
        if (!entities) {
          latestEntities = null
          report.value = null
          status.value = invalidAuth ? 'needs-token' : 'connecting'
          if (invalidAuth) {
            error.value = 'HA 令牌无效或已撤销，请重新输入'
            notice.value = error.value
          }
          return
        }
        latestEntities = entities
        status.value = 'connected'
        error.value = ''
        refreshSnapshot(latestRegistry)
      })
    }
    catch (cause) {
      if (myGen !== generation)
        return
      status.value = 'error'
      error.value = haErrorMessage(cause)
      notice.value = error.value
    }
  }

  async function testAndDiscover(rawBaseUrl: string, rawToken = ''): Promise<HaHubDiscovery> {
    if (!userId.value)
      throw new Error('请先登录云乐账号')
    const baseUrl = normalizeHaBaseUrl(rawBaseUrl, securePage.value)
    const token = resolveToken(baseUrl, rawToken)
    const temp = await pool.acquire(baseUrl, token).catch((cause: unknown) => {
      throw new Error(haErrorMessage(cause))
    })
    try {
      const list = await temp.list()
      const entities: HassEntities = {}
      for (const item of list)
        entities[item.entity_id] = item as HassEntities[string]
      const registry = await readOptionalRegistry(temp)
      const discovered = discoverHaHubEntities(entities, registry)
      const candidates = Object.fromEntries(
        HA_HUB_SLOTS.map(slot => [slot.key, listHaHubCandidates(slot.key, entities, registry)]),
      ) as Record<HaHubSlotKey, HaHubCandidate[]>
      const washerSupport = summarizeWasherSupport(discovered.washer, entities, registry)
      return { baseUrl, entities, registry, discovered, candidates, washerSupport }
    }
    finally {
      temp.release()
    }
  }

  async function saveAndConnect(options: {
    baseUrl: string
    token?: string
    entities: HaHubEntityMap
  }) {
    const uid = userId.value
    if (!uid)
      throw new Error('请先登录云乐账号')
    const normalizedUrl = normalizeHaBaseUrl(options.baseUrl, securePage.value)
    const effectiveToken = resolveToken(normalizedUrl, options.token)
    localStorage.setItem(haTokenStorageKey(uid, normalizedUrl), effectiveToken)
    const saved = saveHaHubConfig(localStorage, uid, {
      baseUrl: normalizedUrl,
      entities: options.entities,
      enabled: true,
    })
    config.value = saved
    notice.value = '正在连接 Home Assistant…'
    await connectLive()
    if (status.value === 'connected')
      notice.value = '已直连 Home Assistant · 操作前会再次确认'
  }

  function toggleEnabled() {
    const uid = userId.value
    if (!uid || !config.value)
      return
    const next = saveHaHubConfig(localStorage, uid, {
      ...config.value,
      enabled: !config.value.enabled,
    })
    config.value = next
    if (next.enabled)
      void connectLive()
    else {
      disconnect()
      report.value = null
      status.value = 'idle'
      notice.value = ''
    }
  }

  function forgetCredentials() {
    const uid = userId.value
    const baseUrl = config.value?.baseUrl
    disconnect()
    report.value = null
    error.value = ''
    notice.value = '已清除本机 HA 连接与令牌'
    status.value = 'idle'
    if (uid && import.meta.client) {
      if (baseUrl)
        localStorage.removeItem(haTokenStorageKey(uid, baseUrl))
      clearHaHubConfig(localStorage, uid)
    }
    config.value = null
  }

  async function sendCommand(key: HaHubSlotKey, label: string) {
    if (!lease || !latestEntities || !config.value || status.value !== 'connected')
      throw new Error('设备连接尚未就绪')
    if (sending.value || Date.now() - lastSendAt < 1200)
      throw new Error('429')
    const myGen = generation
    const ids = resolveHaHubIds(config.value.entities, latestEntities, latestRegistry)
    const ops = planHaHubCommands(key, latestEntities, ids)
    const op = ops.find(o => o.label === label)
    if (!op)
      throw new Error('409')

    sending.value = true
    lastSendAt = Date.now()
    try {
      await executeHaHubOp(
        op,
        (step) => {
          if (!lease || myGen !== generation)
            throw new Error('expired')
          const { entity_id: entityId, ...rest } = step.data
          const target = typeof entityId === 'string' ? { entity_id: entityId } : undefined
          return lease.callService(step.domain, step.service, rest, target)
        },
        { isAlive: () => myGen === generation && status.value === 'connected' },
      )
    }
    catch (cause) {
      if (cause instanceof HaHubStepError) {
        throw Object.assign(new Error(cause.message), {
          payload: {
            completedSteps: cause.completedSteps,
            totalSteps: cause.totalSteps,
          },
        })
      }
      throw cause
    }
    finally {
      lastSendAt = Date.now()
      sending.value = false
    }
  }

  watch(userId, (uid) => {
    disconnect()
    report.value = null
    error.value = ''
    notice.value = ''
    if (!uid || !import.meta.client) {
      config.value = null
      status.value = 'idle'
      return
    }
    config.value = loadHaHubConfig(localStorage, uid)
    if (config.value?.enabled)
      void connectLive()
    else
      status.value = 'idle'
  }, { immediate: true })

  onUnmounted(() => {
    disconnect()
    pool.close()
  })

  return {
    loggedIn: isAuthenticated,
    securePage,
    localMode,
    config,
    configured,
    enabled,
    status,
    failed,
    report,
    error,
    notice,
    sending,
    hasSavedToken,
    readSavedToken,
    testAndDiscover,
    saveAndConnect,
    toggleEnabled,
    forgetCredentials,
    sendCommand,
  }
}
