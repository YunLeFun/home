import { computed, shallowRef } from 'vue'
import { isLocalPanel, loginLocalOwner, restoreLocalOwner, logoutLocalOwner } from '~/utils/local-account'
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
  const notice = useState<string | null>('sso-notice', () => null)
  const session = useState<YunleSession | null>('yunle-session', () => null)
  const pending = useState('yunle-session-pending', () => false)
  const ownerAccess = computed(() => isLocalPanel() && session.value?.authenticated === true)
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
      if (isLocalPanel()) {
        const user = await restoreLocalOwner()
        session.value = user ? { ...guestSession, reason: undefined, authenticated: true, user } : guestSession
        return
      }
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
      session.value = createGuestYunleSession(getOidcSettings())
      if (isLocalPanel()) {
        notice.value = '屋主验证未通过，请使用屋主账号重新登录。'
        return
      }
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
      if (isLocalPanel()) {
        await loginLocalOwner()
        return
      }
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

  async function logout() {
    const settings = getOidcSettings()
    if (isLocalPanel()) {
      session.value = createGuestYunleSession(settings)
      await logoutLocalOwner()
      return
    }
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
    ownerAccess,
    login,
    logout,
    refresh,
  }
}
