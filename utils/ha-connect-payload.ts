import { isUnknownRecord } from './cloud-sync'
import { normalizeHaBaseUrl } from './home-assistant'

export const HA_CONNECT_HASH_PREFIX = '#ha-connect='
export const HA_CONNECT_SESSION_KEY = 'yun-home:ha-connect-pending:v1'

export interface HaConnectPayload {
  baseUrl?: string
  token?: string
}

const URL_RE = /https?:\/\/[^\s"'<>\u3000-\u303F\uFF00-\uFFEF\u4E00-\u9FFF]+/i
const JWT_RE = /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/
const GENERIC_TOKEN_RE = /(?:^|[\s:='"\uFF1A\uFF0C\uFF1B])([A-Za-z0-9._-]{24,})(?:$|[\s,'"\uFF0C\uFF1B\u3002])/

function toBase64Url(input: string): string {
  const bytes = new TextEncoder().encode(input)
  let binary = ''
  for (const byte of bytes)
    binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64Url(input: string): string | null {
  try {
    const normalized = input.replace(/-/g, '+').replace(/_/g, '/')
    const pad = normalized.length % 4
    const padded = pad ? normalized + '='.repeat(4 - pad) : normalized
    const binary = atob(padded)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i += 1)
      bytes[i] = binary.charCodeAt(i)
    return new TextDecoder().decode(bytes)
  }
  catch {
    return null
  }
}

function cleanUrlCandidate(value: string): string | undefined {
  const stripped = value.trim().replace(/[,;.)\]}]+$/, '')
  if (!stripped)
    return undefined
  try {
    return normalizeHaBaseUrl(stripped, false)
  }
  catch {
    return undefined
  }
}

function cleanTokenCandidate(value: unknown): string | undefined {
  if (typeof value !== 'string')
    return undefined
  const trimmed = value.trim()
  return trimmed ? trimmed : undefined
}

export function encodeHaConnectHash(baseUrl: string, token: string): string {
  const url = normalizeHaBaseUrl(baseUrl, false)
  const cleanToken = token.trim()
  if (!cleanToken)
    throw new Error('请输入 Home Assistant 长期访问令牌')
  const payload = JSON.stringify({ v: 1, url, token: cleanToken })
  return `${HA_CONNECT_HASH_PREFIX}${toBase64Url(payload)}`
}

const LOCAL_HOST_RE = /^(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]|::1)$/i

export function resolvePairingSiteOrigin(siteOrigin: string, currentOrigin?: string): string {
  const fallback = siteOrigin.trim().replace(/\/+$/, '') || 'https://home.yunle.fun'
  if (!currentOrigin)
    return fallback
  try {
    const parsed = new URL(currentOrigin)
    if (parsed.protocol !== 'https:')
      return fallback
    const host = parsed.hostname.toLowerCase()
    if (LOCAL_HOST_RE.test(host) || host.endsWith('.local'))
      return fallback
    return parsed.origin
  }
  catch {
    return fallback
  }
}

export function formatHaConnectJson(baseUrl: string, token: string): string {
  const url = normalizeHaBaseUrl(baseUrl, false)
  const cleanToken = token.trim()
  if (!cleanToken)
    throw new Error('请输入 Home Assistant 长期访问令牌')
  return JSON.stringify({ url, token: cleanToken })
}

export function buildHaConnectPairingUrl(siteOrigin: string, baseUrl: string, token: string): string {
  const origin = siteOrigin.trim().replace(/\/+$/, '') || 'https://home.yunle.fun'
  return `${origin}/ha${encodeHaConnectHash(baseUrl, token)}`
}

export function buildYunleAppPairingUrl(
  baseUrl: string,
  token: string,
  appKey = 'yun-home',
  appOrigin = 'https://apps.yunle.fun',
): string {
  const origin = appOrigin.trim().replace(/\/+$/, '') || 'https://apps.yunle.fun'
  return `${origin}/app/${encodeURIComponent(appKey)}?path=%2Fha${encodeHaConnectHash(baseUrl, token)}`
}

export function formatHaConnectLines(baseUrl: string, token: string): string {
  const url = normalizeHaBaseUrl(baseUrl, false)
  const cleanToken = token.trim()
  if (!cleanToken)
    throw new Error('请输入 Home Assistant 长期访问令牌')
  return `${url}\n${cleanToken}`
}

export function decodeHaConnectHash(hashOrUrl: string): HaConnectPayload | null {
  const idx = hashOrUrl.indexOf(HA_CONNECT_HASH_PREFIX)
  if (idx < 0)
    return null
  const encoded = hashOrUrl.slice(idx + HA_CONNECT_HASH_PREFIX.length).trim().split(/[\s#&]/)[0]
  if (!encoded)
    return null
  const decoded = fromBase64Url(encoded)
  if (!decoded)
    return null
  try {
    const parsed: unknown = JSON.parse(decoded)
    if (!isUnknownRecord(parsed))
      return null
    const rawUrl = typeof parsed.url === 'string'
      ? parsed.url
      : (typeof parsed.baseUrl === 'string' ? parsed.baseUrl : undefined)
    const rawToken = typeof parsed.token === 'string'
      ? parsed.token
      : (typeof parsed.accessToken === 'string' ? parsed.accessToken : undefined)
    const baseUrl = rawUrl ? cleanUrlCandidate(rawUrl) : undefined
    const token = cleanTokenCandidate(rawToken)
    if (!baseUrl && !token)
      return null
    return { baseUrl, token }
  }
  catch {
    return null
  }
}

export function parseHaConnectText(raw: string): HaConnectPayload | null {
  const text = raw.trim()
  if (!text)
    return null

  if (text.includes(HA_CONNECT_HASH_PREFIX))
    return decodeHaConnectHash(text)

  if (text.startsWith('{')) {
    try {
      const parsed: unknown = JSON.parse(text)
      if (isUnknownRecord(parsed)) {
        const rawUrl = typeof parsed.url === 'string'
          ? parsed.url
          : (typeof parsed.baseUrl === 'string' ? parsed.baseUrl : undefined)
        const rawToken = typeof parsed.token === 'string'
          ? parsed.token
          : (typeof parsed.accessToken === 'string' ? parsed.accessToken : undefined)
        const baseUrl = rawUrl ? cleanUrlCandidate(rawUrl) : undefined
        const token = cleanTokenCandidate(rawToken)
        if (baseUrl || token)
          return { baseUrl, token }
      }
    }
    catch {
      // Fall through to free-text parsing.
    }
  }

  let baseUrl: string | undefined
  let remainder = text
  const urlMatch = URL_RE.exec(text)
  if (urlMatch) {
    baseUrl = cleanUrlCandidate(urlMatch[0])
    remainder = `${text.slice(0, urlMatch.index)} ${text.slice(urlMatch.index + urlMatch[0].length)}`
  }

  let token: string | undefined
  const jwtMatch = JWT_RE.exec(remainder)
  if (jwtMatch) {
    token = jwtMatch[0]
  }
  else {
    const genericMatch = GENERIC_TOKEN_RE.exec(remainder)
    if (genericMatch?.[1])
      token = genericMatch[1]
  }

  if (!baseUrl && !token)
    return null
  return { baseUrl, token }
}

export function consumeHaConnectHashFromLocation(): HaConnectPayload | null {
  if (typeof window === 'undefined')
    return null
  if (!window.location.hash.startsWith(HA_CONNECT_HASH_PREFIX))
    return null
  const payload = decodeHaConnectHash(window.location.hash)
  window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`)
  return payload
}

export function stashPendingHaConnect(storage: Storage, payload: HaConnectPayload): void {
  if (!payload.baseUrl && !payload.token)
    return
  storage.setItem(HA_CONNECT_SESSION_KEY, JSON.stringify({
    baseUrl: payload.baseUrl,
    token: payload.token,
  }))
}

export function takePendingHaConnect(storage: Storage): HaConnectPayload | null {
  try {
    const raw = storage.getItem(HA_CONNECT_SESSION_KEY)
    storage.removeItem(HA_CONNECT_SESSION_KEY)
    if (!raw)
      return null
    const parsed: unknown = JSON.parse(raw)
    if (!isUnknownRecord(parsed))
      return null
    const baseUrl = typeof parsed.baseUrl === 'string' ? cleanUrlCandidate(parsed.baseUrl) : undefined
    const token = cleanTokenCandidate(parsed.token)
    if (!baseUrl && !token)
      return null
    return { baseUrl, token }
  }
  catch {
    try {
      storage.removeItem(HA_CONNECT_SESSION_KEY)
    }
    catch {
      // Ignore storage cleanup errors.
    }
    return null
  }
}
