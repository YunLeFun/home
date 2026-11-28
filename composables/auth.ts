import { computed, shallowRef } from 'vue'
import { startSsoRedirect } from '@yunlefun/sso'
import { useCloudBaseClient } from './cloudbase'
import type { CloudBaseSharedSession, YunleSession } from '~/types'
import { createGuestYunleSession, createYunleSessionFromCloudBase } from '~/utils/cloudbase-session'

export function useYunleSession() {
  const config = useRuntimeConfig()
  const session = useState<YunleSession | null>('yunle-session', () => null)
  const pending = shallowRef(false)
  const error = shallowRef<string | null>(null)
  const isAuthenticated = computed(() => session.value?.authenticated === true)
  const cloudbase = useCloudBaseClient()

  function createSession(guestSession: YunleSession, cloudbaseSession: CloudBaseSharedSession) {
    return createYunleSessionFromCloudBase({
      session: cloudbaseSession,
      cloudbase: guestSession.cloudbase,
      logoutUrl: guestSession.logoutUrl,
      authOrigin: guestSession.authOrigin,
    })
  }

  async function refresh() {
    pending.value = true
    error.value = null

    try {
      const guestSession = createGuestYunleSession({
        authOrigin: String(config.public.ssoOrigin),
        cloudbase: cloudbase.config.value,
      })
      const localSession = await cloudbase.getSharedSession()
      if (localSession.session) {
        session.value = createSession(guestSession, localSession.session)
        return
      }

      session.value = guestSession
    }
    catch (err) {
      const hasMessage = err && typeof err === 'object' && 'message' in err
      error.value = hasMessage ? String((err as { message?: unknown }).message) : 'Unable to load YunLe session'
    }
    finally {
      pending.value = false
    }
  }

  async function login() {
    const config = useRuntimeConfig()
    pending.value = true
    error.value = null
    try {
      await startSsoRedirect({
        clientId: String(config.public.ssoClientId),
        scope: ['identity:bootstrap'],
        redirectUri: String(config.public.ssoRedirectUri),
        ssoOrigin: String(config.public.ssoOrigin),
      })
    }
    catch (cause) {
      pending.value = false
      error.value = cause instanceof Error ? cause.message : 'Unable to start YunLe SSO'
      throw cause
    }
  }

  return {
    session,
    pending,
    error,
    isAuthenticated,
    login,
    refresh,
  }
}
