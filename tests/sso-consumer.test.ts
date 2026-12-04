import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { createGuestYunleSession } from '../utils/yunle-oidc'

const auth = readFileSync(new URL('../composables/auth.ts', import.meta.url), 'utf8')
const callback = readFileSync(new URL('../pages/auth/callback.vue', import.meta.url), 'utf8')
const oidc = readFileSync(new URL('../utils/yunle-oidc.ts', import.meta.url), 'utf8')

describe('home oidc consumer', () => {
  it('uses only the explicit OIDC redirect + PKCE consumer', () => {
    expect(auth).toContain('startHomeOidcLogin')
    expect(auth).toContain('authClientId')
    expect(auth).toContain('authRedirectUri')
    expect(auth).toContain('authOrigin')
    expect(auth).toContain('authResource')
    expect(callback).toContain('completeHomeOidcCallback')
    expect(oidc).toContain('/api/auth/oauth2/authorize')
    expect(oidc).toContain('/api/auth/oauth2/token')
    expect(oidc).toContain('/api/auth/oauth2/userinfo')
  })

  it('removes legacy CloudBase and SSO bridge files', () => {
    expect(auth).not.toContain('@yunlefun/sso')
    expect(auth).not.toContain('@cloudbase/js-sdk')
    expect(auth).not.toContain('/api/auth/session')
    expect(existsSync(new URL('../composables/cloudbase-bridge.ts', import.meta.url))).toBe(false)
    expect(existsSync(new URL('../composables/cloudbase.ts', import.meta.url))).toBe(false)
    expect(existsSync(new URL('../plugins/sso.client.ts', import.meta.url))).toBe(false)
    expect(existsSync(new URL('../plugins/cloudbase.client.ts', import.meta.url))).toBe(false)
    expect(existsSync(new URL('../utils/cloudbase-session.ts', import.meta.url))).toBe(false)
    expect(existsSync(new URL('../server/api/auth/session.get.ts', import.meta.url))).toBe(false)
  })

  it('builds initial guest session and logout URL client-side for OIDC', () => {
    const guest = createGuestYunleSession({
      authOrigin: 'https://auth.yunle.fun/',
      clientId: 'home-web',
      siteOrigin: 'https://home.yunle.fun/',
    })

    expect(guest).toEqual({
      authenticated: false,
      provider: 'oidc',
      user: null,
      reason: 'missing_session',
      logoutUrl: 'https://auth.yunle.fun/logout?client_id=home-web&post_logout_redirect_uri=https%3A%2F%2Fhome.yunle.fun',
      authOrigin: 'https://auth.yunle.fun',
    })
  })
})
