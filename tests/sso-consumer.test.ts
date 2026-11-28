import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { createGuestYunleSession } from '../utils/cloudbase-session'

const auth = readFileSync(new URL('../composables/auth.ts', import.meta.url), 'utf8')
const callback = readFileSync(new URL('../plugins/sso.client.ts', import.meta.url), 'utf8')

describe('Home SSO v3 consumer', () => {
  it('uses only the explicit redirect + PKCE consumer', () => {
    expect(auth).toContain('clientId: String(config.public.ssoClientId)')
    expect(auth).toContain('scope: [\'identity:bootstrap\']')
    expect(auth).toContain('redirectUri: String(config.public.ssoRedirectUri)')
    expect(callback).toContain('adoptSsoCode(auth, authorization, {')
  })

  it('deletes the hidden iframe and shared-session adoption path', () => {
    expect(existsSync(new URL('../composables/cloudbase-bridge.ts', import.meta.url))).toBe(false)
    expect(auth).not.toContain('useCloudBaseSessionBridge')
    expect(callback).not.toContain('setSession')
    expect(callback).not.toContain('refresh_token')
  })

  it('builds initial guest session client-side without calling /api/auth/session', () => {
    expect(auth).not.toContain('/api/auth/session')
    expect(existsSync(new URL('../server/api/auth/session.get.ts', import.meta.url))).toBe(false)

    const configured = createGuestYunleSession({
      authOrigin: 'https://www.yunle.fun/',
      cloudbase: {
        configured: true,
        siteOrigin: 'https://home.yunle.fun/',
        envId: 'env-123',
        region: 'ap-shanghai',
        accessKey: 'key-123',
      },
    })

    expect(configured).toEqual({
      authenticated: false,
      provider: 'cloudbase',
      user: null,
      reason: 'missing_cloudbase_session',
      logoutUrl: 'https://www.yunle.fun/logout?redirect=https%3A%2F%2Fhome.yunle.fun',
      authOrigin: 'https://www.yunle.fun',
      cloudbase: {
        configured: true,
        siteOrigin: 'https://home.yunle.fun',
        envId: 'env-123',
        region: 'ap-shanghai',
        accessKey: 'key-123',
      },
    })

    const unconfigured = createGuestYunleSession({
      authOrigin: 'https://www.yunle.fun',
      cloudbase: {
        configured: false,
        siteOrigin: 'https://home.yunle.fun',
        envId: '',
        region: 'ap-shanghai',
        accessKey: '',
      },
    })

    expect(unconfigured.reason).toBe('cloudbase_not_configured')
    expect(unconfigured.logoutUrl).toBe('https://www.yunle.fun/logout?redirect=https%3A%2F%2Fhome.yunle.fun')
  })
})
