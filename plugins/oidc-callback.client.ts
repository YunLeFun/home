import { receiveWebsiteLogin } from '@yunlefun/auth/host'

// Prerendered routes may replace the query and fragment during hydration.
// Capture them before the router starts and keep the one-use result out of Nuxt state.
export default defineNuxtPlugin({
  name: 'home-oidc-callback',
  order: -100,
  setup() {
    if (window.location.pathname !== '/auth/callback')
      return
    // Only relay the one-use PKCE code. The local server holds the verifier.
    // Neither the destination nor the returned fields are chosen by the caller.
    const params = new URLSearchParams(location.search)
    const relay = /^home-local\.([A-Za-z0-9_-]{43})$/.exec(params.get('state') ?? '')
    if (location.origin === 'https://home.yunle.fun' && relay && relay[1]) {
      const result = new URLSearchParams({ state: relay[1] })
      for (const key of ['iss', 'code', 'error']) {
        const value = params.get(key)
        if (value) result.set(key, value)
      }
      history.replaceState(null, '', '/auth/callback')
      location.replace('http://127.0.0.1:41977/#home-login=' + encodeURIComponent('?' + result))
      return
    }
    let pending: ReturnType<typeof receiveWebsiteLogin>
    try {
      pending = receiveWebsiteLogin()
    }
    catch {
      pending = { search: '' }
    }
    window.history.replaceState(window.history.state, '', window.location.pathname)
    return {
      provide: {
        takeHomeCallback() {
          const value = pending
          pending = null
          return value
        },
      },
    }
  },
})
