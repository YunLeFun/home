import { computed, shallowRef } from 'vue'
import type { YunleSession } from '~/types'
import {
  buildHomeLogoutUrl,
  clearStoredHomeOidcSession,
  createGuestYunleSession,
  createYunleSessionFromOidc,
  refreshHomeOidcSession,
  startHomeOidcLogin,
} from '~/utils/yunle-oidc'

export function useYunleSession() {
  const config = useRuntimeConfig()
  const session = useState<YunleSession | null>('yunle-session', () => null)
  const pending = shallowRef(false)
  const error = shallowRef<string | null>(null)
  const isAuthenticated = computed(() => session.value?.authenticated === true)

  function getOidcSettings() {
    return {
      authOrigin: String(config.public.authOrigin),
      clientId: String(config.public.authClientId),
      redirectUri: String(config.public.authRedirectUri),
      resource: String(config.public.authResource),
      siteOrigin: String(config.public.siteOrigin),
    }
  }

  async function refresh() {
    pending.value = true
    error.value = null

    try {
      const settings = getOidcSettings()
      const guestSession = createGuestYunleSession(settings)
      const oidcSession = await refreshHomeOidcSession(settings)
      if (oidcSession) {
        session.value = createYunleSessionFromOidc({
          session: oidcSession,
          ...settings,
        })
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
    if (pending.value)
      return
    pending.value = true
    error.value = null
    try {
      const settings = getOidcSettings()
      const returnTo = typeof window !== 'undefined'
        ? `${window.location.pathname}${window.location.search}`
        : '/'
      await startHomeOidcLogin({
        ...settings,
        returnTo,
      })
    }
    catch (cause) {
      pending.value = false
      if (cause instanceof Error && cause.message === 'authorization_cancelled')
        return
      error.value = '暂时无法登录，请重试。'
      throw cause
    }
  }

  function logout() {
    const settings = getOidcSettings()
    clearStoredHomeOidcSession()
    session.value = createGuestYunleSession(settings)
    if (typeof window !== 'undefined') {
      window.location.assign(buildHomeLogoutUrl({
        authOrigin: settings.authOrigin,
        clientId: settings.clientId,
        postLogoutRedirectUri: settings.siteOrigin,
      }))
    }
  }

  return {
    session,
    pending,
    error,
    isAuthenticated,
    login,
    logout,
    refresh,
  }
}
