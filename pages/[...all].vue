<script setup lang="ts">
definePageMeta({ layout: 'home' })

const router = useRouter()

useShareMeta(() => ({
  title: '页面未找到',
  description: '这个房间暂时不在云之彼端，回到家园首页继续浏览。',
}))
</script>

<template>
  <div class="not-found">
    <section class="ui-card not-found__card" aria-labelledby="not-found-title">
      <span class="not-found__badge">404</span>
      <div class="not-found__icon" aria-hidden="true">
        <span class="i-carbon-home" />
      </div>
      <h1 id="not-found-title" class="not-found__title">
        未找到这个页面
      </h1>
      <p class="not-found__copy">
        这个房间或设备地址可能已移动、卸载，或链接有误。
      </p>
      <div class="not-found__actions">
        <NuxtLink to="/" class="ui-btn ui-btn--primary">
          <span class="i-carbon-arrow-left" />
          回到家园
        </NuxtLink>
        <button type="button" class="ui-btn" @click="router.back()">
          返回上一页
        </button>
      </div>
    </section>
  </div>
</template>

<style scoped>
.not-found {
  display: grid;
  place-items: center;
  min-height: 100dvh;
  padding: 24px;
}

.not-found__card {
  display: grid;
  justify-items: center;
  gap: 12px;
  width: min(420px, 100%);
  padding: 36px 28px;
  text-align: center;
}

.not-found__badge {
  padding: 3px 10px;
  border: 1px solid var(--brand-line);
  border-radius: 999px;
  background: var(--brand-glass-sunken);
  color: var(--brand-muted);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.08em;
}

.not-found__icon {
  display: grid;
  place-items: center;
  width: 56px;
  height: 56px;
  border: 1px solid var(--brand-line-strong);
  border-radius: 18px;
  background: var(--brand-glass-sunken);
  color: var(--brand-primary);
  font-size: 26px;
}

.not-found__title {
  margin: 4px 0 0;
  color: var(--brand-ink);
  font-size: 22px;
  font-weight: 800;
  letter-spacing: -0.02em;
}

.not-found__copy {
  margin: 0;
  color: var(--brand-muted);
  font-size: 13px;
  line-height: 1.6;
}

.not-found__actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 10px;
  margin-top: 8px;
}
</style>
