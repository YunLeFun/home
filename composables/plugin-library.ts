import type { DeviceKind, HomeSyncStatus } from '~/types'
import { computed, onMounted, onUnmounted } from 'vue'
import { HOME_DEVICE_ORDER } from '~/constants/home'
import { CLOUD_SYNC_EPOCH, selectCloudSyncDirection } from '~/utils/cloud-sync'
import {
  createPluginLibrarySnapshot,
  normalizeRemovedPlugins,
  parsePluginLibrarySnapshot,
  type PluginLibraryState,
} from '~/utils/plugin-library'

const STORAGE_KEY = 'yun-home:plugins:removed'

/**
 * Which device plugins are installed. The 云家电 bundle ships preinstalled;
 * uninstalling hides a device everywhere but keeps its state and placement,
 * so reinstalling puts it back where it was. Persists locally and syncs with
 * CloudBase using LWW semantics when signed in.
 */
export function usePluginLibrary() {
  const config = useRuntimeConfig()
  const cloudSync = useCloudSync()

  const removed = useState<DeviceKind[]>('plugin-library-removed', () => [])
  const changedAt = useState('plugin-library-changed-at', () => CLOUD_SYNC_EPOCH)
  const loaded = useState('plugin-library-loaded', () => false)
  const syncStatus = useState<HomeSyncStatus>('plugin-library-sync-status', () => 'local')
  const syncError = useState<string | null>('plugin-library-sync-error', () => null)

  let syncTimer: ReturnType<typeof setTimeout> | undefined

  // Reuse the home_layouts slot convention under the dedicated "plugins" slot.
  const syncEnabled = computed(() => config.public.homeSyncEnabled === true && cloudSync.isConfigured.value)

  function getRecordOptions() {
    return {
      collection: 'home_layouts',
      keyField: 'slot' as const,
      keyValue: 'plugins',
    }
  }

  function persistLocal(nextRemoved: DeviceKind[], nextChangedAt: string) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(createPluginLibrarySnapshot(nextRemoved, nextChangedAt)))
    }
    catch {
      // Storage can be unavailable in private windows; the change still applies to this visit.
    }
  }

  async function reconcileCloudState() {
    if (!syncEnabled.value || !loaded.value)
      return

    syncStatus.value = 'syncing'
    syncError.value = null
    try {
      const remote = await cloudSync.readRecord<PluginLibraryState>(getRecordOptions())
      const direction = selectCloudSyncDirection(changedAt.value, remote?.changedAt ?? null)

      if (direction === 'pull' && remote) {
        removed.value = normalizeRemovedPlugins(remote.state?.removed)
        changedAt.value = remote.changedAt
        persistLocal(removed.value, changedAt.value)
      }
      else if (direction === 'push') {
        const winningRemote = await cloudSync.writeRecord(
          getRecordOptions(),
          { removed: removed.value },
          changedAt.value,
          remote,
        )
        if (winningRemote && selectCloudSyncDirection(changedAt.value, winningRemote.changedAt) === 'pull') {
          removed.value = normalizeRemovedPlugins(winningRemote.state?.removed)
          changedAt.value = winningRemote.changedAt
          persistLocal(removed.value, changedAt.value)
        }
      }
      syncStatus.value = 'synced'
    }
    catch (error) {
      syncStatus.value = isCloudSyncUnauthorizedError(error) ? 'unauthorized' : 'error'
      syncError.value = isCloudSyncUnauthorizedError(error)
        ? '登录 YunLe 后即可同步已装插件'
        : error instanceof Error ? error.message : '插件状态同步失败'
    }
  }

  function scheduleSync() {
    if (!syncEnabled.value)
      return
    if (syncTimer)
      clearTimeout(syncTimer)
    syncTimer = setTimeout(reconcileCloudState, 400)
  }

  function save(next: DeviceKind[]) {
    const normalized = normalizeRemovedPlugins(next)
    const now = new Date().toISOString()
    removed.value = normalized
    changedAt.value = now
    persistLocal(normalized, now)
    scheduleSync()
  }

  function refreshFromCloud() {
    void reconcileCloudState()
  }

  onMounted(() => {
    if (!loaded.value) {
      try {
        const raw = localStorage.getItem(STORAGE_KEY)
        if (raw) {
          const snapshot = parsePluginLibrarySnapshot(JSON.parse(raw))
          removed.value = snapshot.state.removed
          changedAt.value = snapshot.changedAt
        }
      }
      catch {
        // Ignore malformed local state and keep defaults.
      }
      loaded.value = true
    }
    window.addEventListener('focus', refreshFromCloud)
    window.addEventListener('online', refreshFromCloud)
    void reconcileCloudState()
  })

  onUnmounted(() => {
    if (syncTimer)
      clearTimeout(syncTimer)
    window.removeEventListener('focus', refreshFromCloud)
    window.removeEventListener('online', refreshFromCloud)
  })

  const installed = computed(() => HOME_DEVICE_ORDER.filter(kind => !removed.value.includes(kind)))

  return {
    installed,
    syncStatus,
    syncError,
    syncEnabled,
    isInstalled: (kind: DeviceKind) => !removed.value.includes(kind),
    install: (kind: DeviceKind) => save(removed.value.filter(item => item !== kind)),
    uninstall: (kind: DeviceKind) => save([...new Set([...removed.value, kind])]),
    installAll: () => save([]),
    refreshFromCloud,
  }
}
