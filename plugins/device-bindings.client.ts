import { watch } from 'vue'
import { createDeviceBindingRuntime } from '~/utils/device-bindings'
import { HOME_OIDC_STORAGE_KEY } from '~/utils/yunle-oidc'

export default defineNuxtPlugin<{ deviceBindings: ReturnType<typeof createDeviceBindingRuntime> }>({
  name: 'device-bindings',
  async setup() {
    const config = useRuntimeConfig()
    const cloudSync = useCloudSync()
    const { ownerAccess, session, refresh: refreshSession } = useYunleSession()
    const runtime = createDeviceBindingRuntime({
      storage: localStorage,
      securePage: location.protocol === 'https:',
      bindingsCollection: 'home_device_bindings',
      statesCollection: 'home_device_states',
      syncStates: config.public.deviceSyncEnabled === true && cloudSync.isConfigured.value,
      read: cloudSync.readRecord,
      write: cloudSync.writeRecord,
    })
    const unwatch = watch(() => ownerAccess.value ? session.value?.user?.id ?? null : null, owner => runtime.setOwner(owner), { immediate: true })
    let restoring: Promise<void> | null = null
    async function restoreSession() {
      await refreshSession()
      runtime.setOwner(ownerAccess.value ? session.value?.user?.id ?? null : null)
    }
    function restore() {
      restoring ??= restoreSession().catch(() => {
        // Retry on focus or reconnection. A transient failure must not disable local controls.
      }).finally(() => { restoring = null })
      return restoring
    }
    await restore()
    const refresh = async () => {
      await restore()
      runtime.refreshAll()
    }
    const onStorage = (event: StorageEvent) => {
      if (event.key === HOME_OIDC_STORAGE_KEY || event.key === null)
        void refresh()
    }
    window.addEventListener('storage', onStorage)
    window.addEventListener('focus', refresh)
    window.addEventListener('online', refresh)
    const dispose = () => {
      unwatch()
      window.removeEventListener('storage', onStorage)
      window.removeEventListener('focus', refresh)
      window.removeEventListener('online', refresh)
      runtime.dispose()
    }
    if (import.meta.hot)
      import.meta.hot.dispose(dispose)
    return { provide: { deviceBindings: runtime } }
  },
})
