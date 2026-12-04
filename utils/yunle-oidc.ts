import type { YunleSession, YunleSessionUser } from '~/types'

export const HOME_OIDC_STORAGE_KEY = 'ylf_home_oidc_session_v1'
export const HOME_OIDC_TX_STORAGE_KEY = 'ylf_home_oidc_tx_v1'

const OIDC_TX_TTL_MS = 10 * 60 * 1000
const REFRESH_SKEW_MS = 60 * 1000
const FETCH_TIMEOUT_MS = 10 * 1000
const OIDC_SCOPES = 'openid profile email offline_access'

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

interface OidcTransaction {
  state: string
  codeVerifier: string
  returnTo: string
  createdAt: number
}

let inFlightRefresh: Promise<StoredHomeOidcSession | null> | null = null

function trimTrailingSlash(value: string) {
  return value.replace(/\/+$/, '')
}

function toBase64Url(bytes: Uint8Array) {
  let binary = ''
  for (const byte of bytes)
    binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

function randomBase64Url(byteLength: number) {
  const bytes = new Uint8Array(byteLength)
  crypto.getRandomValues(bytes)
  return toBase64Url(bytes)
}

async function createCodeChallenge(codeVerifier: string) {
  const encoded = new TextEncoder().encode(codeVerifier)
  const digest = await crypto.subtle.digest('SHA-256', encoded)
  return toBase64Url(new Uint8Array(digest))
}

function sanitizeReturnTo(value: string | undefined) {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.length > 4096)
    return '/'
  return value
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function getString(value: unknown) {
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

function parseUserinfo(payload: unknown): YunleSessionUser {
  if (!isRecord(payload))
    throw new Error('用户信息响应无效')
  if (payload.is_anonymous === true)
    throw new Error('不支持匿名账号登录')

  const sub = getString(payload.sub)
  if (!sub)
    throw new Error('用户信息缺少用户标识')

  return {
    id: sub,
    name: getString(payload.name) ?? getString(payload.preferred_username),
    avatarUrl: getString(payload.picture),
  }
}

async function fetchUserinfo(authOrigin: string, accessToken: string): Promise<YunleSessionUser> {
  const response = await fetch(`${trimTrailingSlash(authOrigin)}/api/auth/oauth2/userinfo`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  })
  if (!response.ok)
    throw new Error(`获取用户信息失败 (${response.status})`)

  return parseUserinfo(await response.json())
}

function parseExpiresAt(expiresIn: unknown) {
  const seconds = typeof expiresIn === 'number' && Number.isFinite(expiresIn) && expiresIn > 0
    ? expiresIn
    : 3600
  return Date.now() + seconds * 1000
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
    window.localStorage.removeItem(HOME_OIDC_STORAGE_KEY)
  }
  catch {
    // Ignore storage cleanup errors.
  }
}

export async function startHomeOidcLogin(config: HomeOidcConfig & { returnTo?: string }) {
  if (typeof window === 'undefined')
    return

  const authOrigin = trimTrailingSlash(config.authOrigin)
  const state = randomBase64Url(24)
  const codeVerifier = randomBase64Url(32)
  const codeChallenge = await createCodeChallenge(codeVerifier)

  const tx: OidcTransaction = {
    state,
    codeVerifier,
    returnTo: sanitizeReturnTo(config.returnTo),
    createdAt: Date.now(),
  }
  window.sessionStorage.setItem(HOME_OIDC_TX_STORAGE_KEY, JSON.stringify(tx))

  const authorizeUrl = new URL('/api/auth/oauth2/authorize', authOrigin)
  authorizeUrl.searchParams.set('response_type', 'code')
  authorizeUrl.searchParams.set('client_id', config.clientId)
  authorizeUrl.searchParams.set('redirect_uri', config.redirectUri)
  authorizeUrl.searchParams.set('scope', OIDC_SCOPES)
  authorizeUrl.searchParams.set('resource', config.resource)
  authorizeUrl.searchParams.set('code_challenge', codeChallenge)
  authorizeUrl.searchParams.set('code_challenge_method', 'S256')
  authorizeUrl.searchParams.set('state', state)

  window.location.assign(authorizeUrl.toString())
}

function consumeTransaction(): OidcTransaction {
  const raw = window.sessionStorage.getItem(HOME_OIDC_TX_STORAGE_KEY)
  window.sessionStorage.removeItem(HOME_OIDC_TX_STORAGE_KEY)
  if (!raw)
    throw new Error('登录状态已过期，请重新登录')

  const parsed = JSON.parse(raw) as unknown
  if (!isRecord(parsed))
    throw new Error('登录校验信息无效')

  const state = getString(parsed.state)
  const codeVerifier = getString(parsed.codeVerifier)
  const createdAt = typeof parsed.createdAt === 'number' ? parsed.createdAt : 0
  if (!state || !codeVerifier || Date.now() - createdAt > OIDC_TX_TTL_MS)
    throw new Error('登录已超时，请重新登录')

  return {
    state,
    codeVerifier,
    returnTo: sanitizeReturnTo(getString(parsed.returnTo)),
    createdAt,
  }
}

export async function completeHomeOidcCallback(
  config: HomeOidcConfig & { search?: string },
): Promise<{ session: StoredHomeOidcSession, returnTo: string }> {
  const params = new URLSearchParams(config.search ?? (typeof window !== 'undefined' ? window.location.search : ''))
  const error = getString(params.get('error'))
  if (error) {
    window.sessionStorage.removeItem(HOME_OIDC_TX_STORAGE_KEY)
    const description = getString(params.get('error_description'))
    throw new Error(description || error)
  }

  const code = getString(params.get('code'))
  const state = getString(params.get('state'))
  if (!code || !state)
    throw new Error('缺少登录回调参数')

  const tx = consumeTransaction()
  if (tx.state !== state)
    throw new Error('登录状态校验失败，请重试')

  const authOrigin = trimTrailingSlash(config.authOrigin)
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: config.clientId,
    code,
    code_verifier: tx.codeVerifier,
    redirect_uri: config.redirectUri,
    resource: config.resource,
  })

  const tokenResponse = await fetch(`${authOrigin}/api/auth/oauth2/token`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Accept': 'application/json',
    },
    body: body.toString(),
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  })

  if (!tokenResponse.ok)
    throw new Error(`换取登录令牌失败 (${tokenResponse.status})`)

  const tokenPayload = await tokenResponse.json() as unknown
  if (!isRecord(tokenPayload))
    throw new Error('令牌响应格式无效')

  const accessToken = getString(tokenPayload.access_token)
  if (!accessToken)
    throw new Error('未返回访问令牌')

  const user = await fetchUserinfo(authOrigin, accessToken)
  const session: StoredHomeOidcSession = {
    accessToken,
    refreshToken: getString(tokenPayload.refresh_token),
    expiresAt: parseExpiresAt(tokenPayload.expires_in),
    user,
  }
  saveStoredHomeOidcSession(session)

  return {
    session,
    returnTo: tx.returnTo,
  }
}

async function performRefresh(config: HomeOidcConfig, stored: StoredHomeOidcSession): Promise<StoredHomeOidcSession | null> {
  if (!stored.refreshToken) {
    clearStoredHomeOidcSession()
    return null
  }

  const authOrigin = trimTrailingSlash(config.authOrigin)
  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    client_id: config.clientId,
    refresh_token: stored.refreshToken,
    resource: config.resource,
  })

  try {
    const response = await fetch(`${authOrigin}/api/auth/oauth2/token`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Accept': 'application/json',
      },
      body: body.toString(),
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    })

    if (response.status === 400 || response.status === 401) {
      clearStoredHomeOidcSession()
      return null
    }
    if (!response.ok)
      return stored

    const payload = await response.json() as unknown
    if (!isRecord(payload))
      return stored

    const accessToken = getString(payload.access_token)
    if (!accessToken)
      return stored

    let user = stored.user
    try {
      user = await fetchUserinfo(authOrigin, accessToken)
    }
    catch {
      // Keep cached user profile on transient userinfo failure.
    }

    const updated: StoredHomeOidcSession = {
      accessToken,
      refreshToken: getString(payload.refresh_token) ?? stored.refreshToken,
      expiresAt: parseExpiresAt(payload.expires_in),
      user,
    }
    saveStoredHomeOidcSession(updated)
    return updated
  }
  catch {
    return stored
  }
}

export async function refreshHomeOidcSession(config: HomeOidcConfig): Promise<StoredHomeOidcSession | null> {
  const stored = loadStoredHomeOidcSession()
  if (!stored)
    return null

  if (stored.expiresAt > Date.now() + REFRESH_SKEW_MS)
    return stored

  if (!inFlightRefresh) {
    inFlightRefresh = performRefresh(config, stored).finally(() => {
      inFlightRefresh = null
    })
  }
  return await inFlightRefresh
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
