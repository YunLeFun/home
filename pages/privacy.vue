<script setup lang="ts">
import { appName } from '~/constants'

definePageMeta({
  layout: 'home',
})

useShareMeta({
  title: `隐私说明 · ${appName}`,
  description: `${appName}的数据存储、账号同步与隐私保护说明。`,
})
</script>

<template>
  <div class="privacy-page">
    <header class="privacy-page__top">
      <NuxtLink class="home-back" to="/">
        <span class="i-carbon-arrow-left" />回到家园
      </NuxtLink>
    </header>

    <main class="privacy-page__card ui-card">
      <header class="privacy-page__head">
        <span class="privacy-page__eyebrow">PRIVACY POLICY</span>
        <h1>{{ appName }} 隐私说明</h1>
        <p>最后更新：2026 年 12 月 23 日</p>
      </header>

      <section>
        <h2>1. 本地优先，无需登录即可使用</h2>
        <p>
          你可以在不登录的情况下体验全部虚拟家园与设备控制功能。你的房间切换、虚拟家电状态、
          自建户型 JSON、2D 手绘图纸以及上传的本机 3D 模型（.glb / .gltf）默认仅保存在当前设备浏览器的
          <code>localStorage</code> 与 <code>IndexedDB</code> 中，不会自动上传至云端。
        </p>
      </section>

      <section>
        <h2>2. 可选的云乐坊账号与跨端同步</h2>
        <p>
          当你主动点击「登录」并通过云乐坊认证中心（<code>auth.yunle.fun</code>）完成授权后，
          {{ appName }} 仅获取最小必要身份信息（账号标识、昵称与头像），并通过 <code>api.yunle.fun</code>
          同步你的家园布局、虚拟设备状态与已安装插件记录，以便在不同设备间保持一致。
        </p>
        <p>你可以随时在右上角账号菜单中退出登录，退出后会立即清理当前设备的本地会话令牌。</p>
      </section>

      <section>
        <h2>3. 可选的真实设备与 AI 辅助功能</h2>
        <ul>
          <li>
            <strong>Home Assistant 绑定：</strong>若你主动配置本机或家庭 Home Assistant 连接，长期访问令牌仅保存在当前设备浏览器本地，绝不会写入云端同步数据或发送到云乐坊服务器。
          </li>
          <li>
            <strong>AI 户型生成（BYOK）：</strong>若你在「制作小家」中填写自己的模型 API Key，该 Key 仅保存在当前浏览器本地，请求直接从浏览器发往你指定的接口地址。
          </li>
        </ul>
      </section>

      <section>
        <h2>4. 不收集无关隐私，无第三方广告追踪</h2>
        <p>
          {{ appName }} 不接入第三方广告 SDK，不采集通讯录、相册、定位或其他与核心功能无关的设备隐私数据。
          在云乐坊 App（iOS / Android）内嵌打开时，仅在用户操作界面时按需调用安全区适配、触感反馈与剪贴板等基础交互接口。
        </p>
      </section>

      <section>
        <h2>5. 支持与反馈</h2>
        <p>
          如需数据清理协助、账号注销或反馈问题，请访问
          <a href="https://support.yunle.fun" target="_blank" rel="noopener noreferrer">云乐坊支持中心</a>
          或在
          <a href="https://github.com/YunLeFun/home/issues" target="_blank" rel="noopener noreferrer">GitHub Issues</a>
          提交反馈。
        </p>
      </section>
    </main>
  </div>
</template>

<style scoped>
.privacy-page {
  min-height: 100dvh;
  padding: calc(16px + var(--safe-top, 0px)) max(16px, var(--safe-right, 0px)) calc(40px + var(--safe-bottom, 0px)) max(16px, var(--safe-left, 0px));
  color: var(--brand-ink);
}

.privacy-page__top {
  display: flex;
  align-items: center;
  max-width: 760px;
  margin: 0 auto 16px;
  padding-right: var(--app-capsule-right, 0px);
}

.privacy-page__card {
  display: grid;
  gap: 20px;
  max-width: 760px;
  margin: 0 auto;
  padding: clamp(20px, 4vw, 34px);
}

.privacy-page__head {
  display: grid;
  gap: 6px;
  padding-bottom: 16px;
  border-bottom: 1px solid var(--brand-line);
}

.privacy-page__eyebrow {
  color: var(--brand-primary);
  font-size: 11px;
  font-weight: 800;
  letter-spacing: 0.14em;
}

.privacy-page__head h1 {
  margin: 0;
  font-size: clamp(24px, 4vw, 32px);
  letter-spacing: -0.02em;
}

.privacy-page__head p {
  margin: 0;
  color: var(--brand-muted);
  font-size: 13px;
}

.privacy-page__card section {
  display: grid;
  gap: 8px;
}

.privacy-page__card h2 {
  margin: 0;
  font-size: 16px;
  font-weight: 700;
}

.privacy-page__card p,
.privacy-page__card li {
  margin: 0;
  color: var(--brand-muted);
  font-size: 14px;
  line-height: 1.75;
}

.privacy-page__card ul {
  display: grid;
  gap: 8px;
  margin: 0;
  padding-left: 18px;
}

.privacy-page__card strong {
  color: var(--brand-ink);
}

.privacy-page__card code {
  padding: 1px 6px;
  border-radius: 6px;
  background: var(--brand-glass-sunken);
  color: var(--brand-ink);
  font-size: 12px;
}

.privacy-page__card a {
  color: var(--brand-primary);
  font-weight: 600;
  text-decoration: underline;
}
</style>
