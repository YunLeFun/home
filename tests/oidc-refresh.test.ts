import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  clearStoredHomeOidcSession,
  completeHomeOidcCallback,
  loadStoredHomeOidcSession,
  refreshHomeOidcSession,
  saveStoredHomeOidcSession,
  startHomeOidcLogin,
} from '../utils/yunle-oidc'

const config = {
  authOrigin: 'https://auth.yunle.fun',
  clientId: 'home-web',
  redirectUri: 'https://home.yunle.fun/auth/callback',
  resource: 'https://home.yunle.fun',
}
let destination = ''
beforeEach(() => {
  const values = new Map<string, string>()
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  }
  vi.stubGlobal('window', {
    localStorage: storage,
    sessionStorage: storage,
    location: { hostname: new URL(config.resource).hostname, origin: config.resource, assign: (url: string) => { destination = url } },
  })
})
afterEach(() => vi.unstubAllGlobals())

const rotated = { access_token: 'new-access-token-for-home', refresh_token: 'rotated', expires_in: 300, token_type: 'Bearer' }

function expire() {
  saveStoredHomeOidcSession({
    accessToken: 'old',
    refreshToken: 'old-refresh',
    expiresAt: Date.now() - 1,
    user: { id: 'u1' },
  })
}

it('uses the Home audience and sanitizes the return path before storing the profile', async () => {
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json(rotated)).mockResolvedValueOnce(Response.json({ sub: 'u1' }))
  vi.stubGlobal('fetch', fetcher)
  await startHomeOidcLogin({ ...config, returnTo: '/a/..//other.example' })
  const params = new URL(destination).searchParams
  expect(params.get('scope')).toBe('openid profile offline_access')
  const search = `?iss=https://auth.yunle.fun/api/auth&code=c&state=${params.get('state')}`
  const result = await completeHomeOidcCallback({ ...config, search })
  expect(result.returnTo).toBe('/')
  expect(result.session.user.id).toBe('u1')
  expect(new URLSearchParams(fetcher.mock.calls[0]![1].body).get('resource')).toBe(config.resource)
  await refreshHomeOidcSession(config)
  expect(fetcher).toHaveBeenCalledTimes(2)
})

it('coalesces rotations and never restores an explicitly logged out session', async () => {
  expire()
  const fetcher = vi.fn(async () => Response.json(rotated))
  vi.stubGlobal('fetch', fetcher)
  const pending = [refreshHomeOidcSession(config), refreshHomeOidcSession(config)]
  clearStoredHomeOidcSession()
  expect(await Promise.all(pending)).toEqual([null, null])
  expect(fetcher).toHaveBeenCalledOnce()
  expect(loadStoredHomeOidcSession()).toBeNull()
})

it('keeps a retryable refresh token on outages but clears a revoked grant', async () => {
  expire()
  vi.stubGlobal('fetch', vi.fn()
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(Response.json({ error: 'invalid_grant' }, { status: 400 })))
  expect(await refreshHomeOidcSession(config)).toBeNull()
  expect(loadStoredHomeOidcSession()?.refreshToken).toBe('old-refresh')
  expect(await refreshHomeOidcSession(config)).toBeNull()
  expect(loadStoredHomeOidcSession()).toBeNull()
})
