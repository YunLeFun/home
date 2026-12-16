<script setup lang="ts">
import { onMounted, shallowRef } from 'vue'
import { receiveWebsiteLogin } from '~/utils/ylf-host-pkce.generated'
import { completeHomeOidcCallback } from '~/utils/yunle-oidc'

const config = useRuntimeConfig()
const app = useNuxtApp()
const { refresh } = useYunleSession()
const notice = useState<string | null>('sso-notice', () => null)
const statusText = shallowRef('正在完成 YunLe 登录…')

useHead({ title: 'YunLe 登录确认' })

onMounted(async () => {
  try {
    const callback = app.$takeHomeCallback ? app.$takeHomeCallback() : receiveWebsiteLogin()
    if (!callback)
      return
    const result = await completeHomeOidcCallback({
      ...callback,
      authOrigin: String(config.public.authOrigin),
      clientId: String(config.public.authClientId),
      redirectUri: String(config.public.authRedirectUri),
      resource: String(config.public.authResource),
    })
    await refresh()
    await navigateTo(result.returnTo || '/', { replace: true })
  }
  catch (error) {
    notice.value = error instanceof Error && error.message === 'account_mismatch'
      ? '浏览器和 App 账号不同，请切换为同一账号后重试。'
      : '登录未完成，可重新登录。本地家电仍可使用。'
    statusText.value = '正在返回家园…'
    await navigateTo('/', { replace: true })
  }
})
</script>

<template>
  <main class="auth-callback">
    <div class="auth-callback__card" role="status" aria-live="polite">
      <span class="auth-callback__spinner i-carbon-circle-dash" aria-hidden="true" />
      <p>{{ statusText }}</p>
    </div>
  </main>
</template>

<style scoped>
.auth-callback {
  display: grid;
  place-items: center;
  min-height: 100dvh;
  padding: 24px;
  background: var(--brand-page-background);
  color: var(--brand-ink);
}

.auth-callback__card {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  padding: 14px 20px;
  border: 1px solid var(--brand-outline);
  border-radius: 16px;
  background: var(--brand-glass);
  box-shadow: var(--shadow-md);
  font-size: 14px;
  font-weight: 600;
}

.auth-callback__card p {
  margin: 0;
}

.auth-callback__spinner {
  font-size: 18px;
  animation: auth-spin 1s linear infinite;
}

@keyframes auth-spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
