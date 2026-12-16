import type { AuthTokenResponse } from '@yunlefun/auth/client'
import { AuthTokenError, consumeAuthCallback, exchangeAuthCode, fetchUserInfo, refreshAuthToken } from '@yunlefun/auth/client'
import { sanitizeReturnPath } from '@yunlefun/auth/protocol'
import type { YunleSession, YunleSessionUser } from '~/types'
import { matchesWebsiteAccount, startWebsiteLogin } from './ylf-host-pkce.generated'

export const HOME_OIDC_STORAGE_KEY = 'ylf_home_oidc_session_v2'
export const HOME_OIDC_TX_STORAGE_KEY = 'ylf_home_oidc_tx_v2'

const REFRESH_SKEW_MS = 60 * 1000
const FETCH_TIMEOUT_MS = 10 * 1000
const OIDC_SCOPES = 'openid profile offline_access'

export interface HomeOidcConfig {
  authOrigin: string
  clientId: string
  redirectUri: string
  resource: string
}

export interface StoredHomeOidcSession {
  accessToken: string
  refreshToken?: string
  expiresAt: number
  user: YunleSessionUser
}

let inFlightRefresh: { token: string, task: Promise<StoredHomeOidcSession | null> } | undefined
let generation = 0

function trimTrailingSlash(value: string) {
  return value.replace(/\/+$/, '')
}

function sanitizeReturnTo(value?: string) {
  const path = sanitizeReturnPath(value, { blockedPaths: ['/auth/callback'] })
  return path.startsWith('//') ? '/' : path
}

function issuer(config: HomeOidcConfig) {
  return new URL('/api/auth', config.authOrigin).href
}

function expiresAt(tokens: AuthTokenResponse) {
  if (!tokens.expiresIn || !Number.isFinite(tokens.expiresIn) || tokens.expiresIn <= 0)
    throw new Error('令牌有效期无效，请重新登录')
  return Date.now() + tokens.expiresIn * 1000
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function getString(value: unknown) {
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

export function buildHomeLogoutUrl(options: {
  authOrigin: string
  clientId: string
  postLogoutRedirectUri: string
}) {
  const url = new URL('/logout', trimTrailingSlash(options.authOrigin))
  url.searchParams.set('client_id', options.clientId)
  url.searchParams.set('post_logout_redirect_uri', trimTrailingSlash(options.postLogoutRedirectUri))
  return url.toString()
}

export function loadStoredHomeOidcSession(): StoredHomeOidcSession | null {
  if (typeof window === 'undefined')
    return null
  try {
    window.localStorage.removeItem('ylf_home_oidc_session_v1')
    const raw = window.localStorage.getItem(HOME_OIDC_STORAGE_KEY)
    if (!raw)
      return null
    const parsed = JSON.parse(raw) as unknown
    if (!isRecord(parsed))
      return null
    const accessToken = getString(parsed.accessToken)
    const expiresAt = typeof parsed.expiresAt === 'number' && Number.isFinite(parsed.expiresAt) ? parsed.expiresAt : 0
    const user = isRecord(parsed.user) ? parsed.user : null
    const userId = user ? getString(user.id) : undefined
    if (!accessToken || !expiresAt || !userId)
      return null
    return {
      accessToken,
      refreshToken: getString(parsed.refreshToken),
      expiresAt,
      user: {
        id: userId,
        name: getString(user?.name),
        avatarUrl: getString(user?.avatarUrl),
      },
    }
  }
  catch {
    return null
  }
}

export function saveStoredHomeOidcSession(session: StoredHomeOidcSession) {
  if (typeof window === 'undefined')
    return
  try {
    generation++
    window.localStorage.setItem(HOME_OIDC_STORAGE_KEY, JSON.stringify(session))
  }
  catch {
    // Ignore storage quota or private mode failures.
  }
}

export function clearStoredHomeOidcSession() {
  if (typeof window === 'undefined')
    return
  try {
    generation++
    inFlightRefresh = undefined
    window.localStorage.removeItem('ylf_home_oidc_session_v1')
    window.localStorage.removeItem(HOME_OIDC_STORAGE_KEY)
  }
  catch {
    // Ignore storage cleanup errors.
  }
}

export async function startHomeOidcLogin(config: HomeOidcConfig & { returnTo?: string }) {
  await startWebsiteLogin({
    issuer: issuer(config),
    clientId: config.clientId,
    redirectUri: config.redirectUri,
    resource: config.resource,
    returnTo: sanitizeReturnTo(config.returnTo),
    scope: OIDC_SCOPES,
    storageKey: HOME_OIDC_TX_STORAGE_KEY,
  })
}

export async function completeHomeOidcCallback(config: HomeOidcConfig & { search?: string, binding?: string }) {
  const current = generation
  const callback = consumeAuthCallback({
    expectedIssuer: issuer(config),
    search: config.search,
    storageKey: HOME_OIDC_TX_STORAGE_KEY,
  })
  if (!callback?.ok || callback.issuer !== issuer(config) || callback.clientId !== config.clientId
    || callback.resource !== config.resource || callback.redirectUri !== config.redirectUri)
    throw new Error('登录已取消或已过期，请重新登录')

  const tokens = await exchangeAuthCode(callback, { timeoutMs: FETCH_TIMEOUT_MS })
  const expiry = expiresAt(tokens)
  const profile = await fetchUserInfo(tokens.accessToken, { issuer: issuer(config), timeoutMs: FETCH_TIMEOUT_MS })
  if (!await matchesWebsiteAccount(config.binding, callback.code, profile.userId))
    throw new Error('account_mismatch')
  if (current !== generation)
    throw new Error('登录状态已变更，请重试')
  const session = {
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken,
    expiresAt: expiry,
    user: { id: profile.userId, name: profile.name ?? profile.preferredUsername, avatarUrl: profile.picture },
  }
  saveStoredHomeOidcSession(session)
  return { session, returnTo: sanitizeReturnTo(callback.returnTo) }
}

async function performRefresh(config: HomeOidcConfig, stored: StoredHomeOidcSession, refreshToken: string) {
  const current = generation
  const unchanged = () => current === generation && loadStoredHomeOidcSession()?.refreshToken === refreshToken
  try {
    const tokens = await refreshAuthToken({
      issuer: issuer(config),
      clientId: config.clientId,
      resource: config.resource,
      refreshToken,
      timeoutMs: FETCH_TIMEOUT_MS,
    })
    if (!unchanged())
      return null
    // Rotation preserves the subject. Reuse display data until the next interactive login.
    const updated = {
      ...stored,
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken ?? refreshToken,
      expiresAt: expiresAt(tokens),
    }
    saveStoredHomeOidcSession(updated)
    return updated
  }
  catch (error) {
    if (!unchanged())
      return null
    if (error instanceof AuthTokenError && [400, 401, 403].includes(error.statusCode)) {
      clearStoredHomeOidcSession()
      return null
    }
    return stored.expiresAt > Date.now() ? stored : null
  }
}

export async function refreshHomeOidcSession(config: HomeOidcConfig): Promise<StoredHomeOidcSession | null> {
  const stored = loadStoredHomeOidcSession()
  if (!stored)
    return null
  if (stored.expiresAt > Date.now() + REFRESH_SKEW_MS)
    return stored
  const token = stored.refreshToken
  if (!token)
    return stored.expiresAt > Date.now() ? stored : null
  if (inFlightRefresh?.token !== token) {
    const task = performRefresh(config, stored, token).finally(() => {
      if (inFlightRefresh?.task === task)
        inFlightRefresh = undefined
    })
    inFlightRefresh = { token, task }
  }
  return inFlightRefresh.task
}

export function createGuestYunleSession(options: {
  authOrigin: string
  clientId: string
  siteOrigin: string
}): YunleSession {
  const authOrigin = trimTrailingSlash(options.authOrigin)
  return {
    authenticated: false,
    provider: 'oidc',
    user: null,
    reason: 'missing_session',
    logoutUrl: buildHomeLogoutUrl({
      authOrigin,
      clientId: options.clientId,
      postLogoutRedirectUri: options.siteOrigin,
    }),
    authOrigin,
  }
}

export function createYunleSessionFromOidc(options: {
  session: StoredHomeOidcSession
  authOrigin: string
  clientId: string
  siteOrigin: string
}): YunleSession {
  const authOrigin = trimTrailingSlash(options.authOrigin)
  return {
    authenticated: true,
    provider: 'oidc',
    user: options.session.user,
    logoutUrl: buildHomeLogoutUrl({
      authOrigin,
      clientId: options.clientId,
      postLogoutRedirectUri: options.siteOrigin,
    }),
    authOrigin,
  }
}
