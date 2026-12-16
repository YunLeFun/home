import { receiveWebsiteLogin } from '~/utils/ylf-host-pkce.generated'

// Prerendered routes may replace the query and fragment during hydration.
// Capture them before the router starts and keep the one-use result out of Nuxt state.
export default defineNuxtPlugin({
  name: 'home-oidc-callback',
  order: -100,
  setup() {
    if (window.location.pathname !== '/auth/callback')
      return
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
