<script setup lang="ts">
import { computed, onMounted, ref, shallowRef, useId, watch } from 'vue'
import type { AcDeviceSnapshot, HomeAssistantBinding } from '~/types'
import { acModeLabel, normalizeHaBaseUrl } from '~/utils/home-assistant'

const props = defineProps<{ deviceId: string }>()
const urlInputId = `ha-url-${useId()}`
const tokenInputId = `ha-token-${useId()}`

const runtime = import.meta.client ? useNuxtApp().$deviceBindings : undefined
const link = computed(() => runtime?.get(props.deviceId))
const { session, login, refresh: refreshSession } = useYunleSession()
const loggedIn = computed(() => session.value?.authenticated === true)
const securePage = computed(() => import.meta.client && window.location.protocol === 'https:')

const expanded = shallowRef(false)
const baseUrl = shallowRef('')
const token = shallowRef('')
const entityId = shallowRef('')
const entities = ref<{ entityId: string, snapshot: AcDeviceSnapshot }[]>([])
const busy = shallowRef(false)
const error = shallowRef<string | null>(null)
const success = shallowRef<string | null>(null)
const tokenRevision = shallowRef(0)

const hasSavedToken = computed(() => {
  void tokenRevision.value
  return Boolean(runtime && baseUrl.value.trim() && runtime.hasSavedToken(baseUrl.value))
})

const urlDiagnostic = computed(() => {
  const value = baseUrl.value.trim()
  if (!value)
    return null
  try {
    normalizeHaBaseUrl(value, securePage.value)
    return null
  }
  catch (cause) {
    if (securePage.value && /^http:\/\//i.test(value))
      return '当前为 HTTPS 页面，浏览器安全策略要求使用 HTTPS / WSS 的 HA 地址（可用反代、Cloudflare Tunnel 或 Tailscale Funnel；本机 127.0.0.1 可直接使用 macOS 版 Yun Home）。'
    return cause instanceof Error ? cause.message : '请输入有效的 HTTP(S) HA 地址'
  }
})

const canTest = computed(() => {
  if (busy.value || !baseUrl.value.trim() || Boolean(urlDiagnostic.value))
    return false
  return Boolean(token.value.trim() || hasSavedToken.value)
})

const testHint = computed(() => {
  if (busy.value)
    return '正在与 Home Assistant 建立 WebSocket 连接…'
  if (!baseUrl.value.trim())
    return '填写 HA 地址与长期访问令牌后即可探测在线的 climate.* 实体'
  if (urlDiagnostic.value)
    return ''
  if (!token.value.trim() && !hasSavedToken.value)
    return '请填写 HA 长期访问令牌，令牌仅保存在当前浏览器本地'
  if (hasSavedToken.value && !token.value.trim())
    return '已检测到本机保存的令牌，可直接点击「测试连接」扫描实体'
  return ''
})

const bridgeStatus = computed(() => {
  if (!link.value?.binding)
    return 'local'
  return link.value.status
})

const bridgeStatusLabel = computed(() => {
  if (!link.value?.binding)
    return '未绑定 · 云端虚拟模式'
  if (link.value.status === 'online')
    return `已连接 · ${link.value.snapshot?.name ?? link.value.binding.entityId}`
  if (link.value.status === 'needs-token')
    return '需要输入本机令牌'
  if (link.value.status === 'connecting')
    return '正在连接真实设备'
  if (link.value.status === 'offline')
    return '真实设备离线'
  return '连接异常'
})

watch(() => link.value?.binding, (binding) => {
  baseUrl.value = binding?.baseUrl ?? ''
  entityId.value = binding?.entityId ?? ''
  entities.value = []
  token.value = ''
  if (link.value?.status === 'needs-token')
    expanded.value = true
}, { immediate: true })

watch(() => link.value?.status, (status) => {
  if (status === 'needs-token')
    expanded.value = true
})

watch([baseUrl, token], () => {
  entities.value = []
  success.value = null
})

watch(() => session.value?.user?.id, () => {
  token.value = ''
  entities.value = []
  success.value = null
  tokenRevision.value += 1
})

onMounted(() => {
  void refreshSession()
})

async function run(action: () => Promise<void>) {
  busy.value = true
  error.value = null
  success.value = null
  try {
    await action()
  }
  catch (cause) {
    error.value = cause instanceof Error ? cause.message : '操作失败，请重试'
  }
  finally {
    busy.value = false
  }
}

function fillLocalHa() {
  baseUrl.value = 'http://127.0.0.1:8123'
}

function test() {
  void run(async () => {
    if (!runtime)
      return
    entities.value = await runtime.testConnection(baseUrl.value, token.value)
    if (!entities.value.some(entity => entity.entityId === entityId.value))
      entityId.value = entities.value.find(entity => !entity.snapshot.capabilities.unsupportedReason)?.entityId ?? ''
    success.value = entities.value.length
      ? `探测到 ${entities.value.length} 个 climate 实体，选择后点击保存绑定`
      : '连接成功，但当前 Home Assistant 中未找到 climate.* 空调实体'
  })
}

function bind() {
  void run(async () => {
    const binding: HomeAssistantBinding = {
      provider: 'home-assistant',
      baseUrl: normalizeHaBaseUrl(baseUrl.value, securePage.value),
      entityId: entityId.value,
    }
    await runtime?.bind(props.deviceId, binding, token.value)
    token.value = ''
    tokenRevision.value += 1
    success.value = '绑定已保存到云端，长期令牌仅保存在当前浏览器'
  })
}

function unbind() {
  void run(async () => {
    await runtime?.unbind(props.deviceId)
    success.value = '已解除云端绑定，已切换回云端虚拟空调'
  })
}

function forgetLocalToken() {
  const targetUrl = link.value?.binding?.baseUrl || baseUrl.value.trim()
  if (!targetUrl)
    return
  runtime?.forgetToken(targetUrl)
  token.value = ''
  tokenRevision.value += 1
  success.value = '已清除此 HA 地址的本机令牌'
}

function handleLogin() {
  void login().catch((cause) => {
    error.value = cause instanceof Error ? cause.message : '无法启动 YunLe 登录'
  })
}

function formatEntityMeta(snapshot: AcDeviceSnapshot) {
  const parts = [acModeLabel(snapshot.rawMode)]
  if (snapshot.currentTemperature !== null && snapshot.currentTemperature !== undefined)
    parts.push(`室温 ${snapshot.currentTemperature}°C`)
  if (snapshot.targetTemperature !== null)
    parts.push(`目标 ${snapshot.targetTemperature}°C`)
  return parts.join(' · ')
}
</script>

<template>
  <section class="ac-bridge" :class="{ 'is-open': expanded }" aria-label="Home Assistant 真实设备联动">
    <header class="ac-bridge__header">
      <div class="ac-bridge__title">
        <span class="ac-bridge__icon" aria-hidden="true">
          <span class="i-carbon-home" />
        </span>
        <div>
          <h3>Home Assistant 真实空调联动</h3>
          <p>绑定家里的 <code>climate.*</code> 实体，同步真实空调开关、冷暖模式与温度范围；长期访问令牌仅存本机浏览器。</p>
        </div>
      </div>

      <div class="ac-bridge__header-actions">
        <span class="ui-chip" :data-status="bridgeStatus" aria-live="polite">
          <i />{{ bridgeStatusLabel }}
        </span>
        <button
          class="ac-bridge__toggle"
          type="button"
          :aria-expanded="expanded"
          @click="expanded = !expanded"
        >
          <span>{{ expanded ? '收起设置' : (link?.binding ? '管理绑定' : '配置连接') }}</span>
          <span class="i-carbon-chevron-down" :class="{ 'is-rotated': expanded }" />
        </button>
      </div>
    </header>

    <div v-if="expanded" class="ac-bridge__body">
      <div v-if="!loggedIn" class="ac-bridge__auth" role="status">
        <span><span class="i-carbon-user-avatar" />登录后即可将设备绑定关系同步至 YunLe 云端（令牌仍只保存在本地浏览器）。</span>
        <button class="ac-bridge__auth-btn" type="button" @click="handleLogin">
          登录 YunLe
        </button>
      </div>

      <div v-if="link?.binding" class="ac-bridge__bound-card">
        <div>
          <small>当前云端绑定</small>
          <strong>{{ link.snapshot?.name ?? link.binding.entityId }}</strong>
          <span>{{ link.binding.entityId }} · {{ link.binding.baseUrl }}</span>
        </div>
        <div class="ac-bridge__bound-actions">
          <button type="button" :disabled="busy" @click="unbind">
            解除绑定
          </button>
          <button v-if="hasSavedToken" type="button" :disabled="busy" @click="forgetLocalToken">
            清除本机令牌
          </button>
        </div>
      </div>

      <form class="ac-bridge__form" @submit.prevent="test">
        <div class="ac-bridge__fields">
          <div class="ac-bridge__field">
            <span class="ac-bridge__label-row">
              <label :for="urlInputId">HA 地址</label>
              <button
                v-if="!securePage"
                class="ac-bridge__quick-fill"
                type="button"
                @click="fillLocalHa"
              >
                填入本机 127.0.0.1:8123
              </button>
            </span>
            <input
              :id="urlInputId"
              v-model="baseUrl"
              type="url"
              placeholder="https://ha.example.com"
              required
              :disabled="busy"
              autocomplete="url"
            >
            <small v-if="urlDiagnostic" class="ac-bridge__diag">{{ urlDiagnostic }}</small>
          </div>

          <div class="ac-bridge__field">
            <span class="ac-bridge__label-row">
              <label :for="tokenInputId">HA 长期访问令牌</label>
              <span v-if="hasSavedToken" class="ac-bridge__saved-tag">本机已保存</span>
            </span>
            <input
              :id="tokenInputId"
              v-model="token"
              type="password"
              :placeholder="hasSavedToken ? '留空将直接复用本机已保存的令牌' : '粘贴 Home Assistant 长期访问令牌'"
              :required="!hasSavedToken"
              :disabled="busy"
              autocomplete="off"
              :spellcheck="false"
            >
          </div>
        </div>

        <details class="ac-bridge__guide">
          <summary>如何获取 Home Assistant 长期访问令牌？</summary>
          <ol>
            <li>打开 Home Assistant 左下角个人头像进入「安全」标签页，在底部创建「长期访问令牌」。</li>
            <li>建议在 HA 中单独创建非管理员账号签发令牌；线上 HTTPS 页面需搭配有效的 HTTPS / WSS 地址。</li>
          </ol>
        </details>

        <div class="ac-bridge__submit-row">
          <button class="ac-bridge__primary" type="submit" :disabled="!canTest">
            {{ busy ? '正在探测实体…' : '测试连接并发现空调' }}
          </button>
          <span v-if="testHint" class="ac-bridge__hint">{{ testHint }}</span>
        </div>

        <div v-if="entities.length" class="ac-bridge__entities" role="radiogroup" aria-label="选择要绑定的空调实体">
          <p class="ac-bridge__entities-title">
            发现 {{ entities.length }} 个空调实体
          </p>
          <div class="ac-bridge__entity-grid">
            <label
              v-for="entity in entities"
              :key="entity.entityId"
              class="ac-entity-card"
              :class="{
                'is-selected': entityId === entity.entityId,
                'is-disabled': Boolean(entity.snapshot.capabilities.unsupportedReason),
              }"
            >
              <input
                v-model="entityId"
                type="radio"
                name="ha-climate-entity"
                :value="entity.entityId"
                :disabled="busy || Boolean(entity.snapshot.capabilities.unsupportedReason)"
              >
              <span class="ac-entity-card__body">
                <strong>{{ entity.snapshot.name }}</strong>
                <small>{{ entity.entityId }}</small>
                <em>{{ entity.snapshot.capabilities.unsupportedReason || formatEntityMeta(entity.snapshot) }}</em>
              </span>
            </label>
          </div>

          <button
            class="ac-bridge__primary"
            type="button"
            :disabled="busy || !loggedIn || !entityId"
            @click="bind"
          >
            {{ loggedIn ? '保存绑定到云端' : '请先登录 YunLe 后保存' }}
          </button>
        </div>

        <p v-if="error || link?.bindingError" class="ac-bridge__error" role="alert">
          <span class="i-carbon-warning-alt" />{{ error || link?.bindingError }}
        </p>
        <p v-if="success" class="ac-bridge__success" role="status">
          <span class="i-carbon-checkmark-filled" />{{ success }}
        </p>
      </form>
    </div>
  </section>
</template>

<style scoped>
.ac-bridge {
  border: 1px solid var(--brand-line);
  border-radius: 26px;
  background: var(--brand-glass-strong);
  box-shadow: var(--shadow-md), inset 0 1px 0 var(--brand-highlight);
  color: var(--brand-ink);
  overflow: hidden;
}

.ac-bridge__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 18px 22px;
}

.ac-bridge__title {
  display: flex;
  align-items: center;
  gap: 14px;
  min-width: 0;
}

.ac-bridge__icon {
  display: grid;
  place-items: center;
  flex: none;
  width: 42px;
  height: 42px;
  border: 1px solid color-mix(in oklab, var(--brand-primary) 28%, var(--brand-line));
  border-radius: 13px;
  background: color-mix(in oklab, var(--brand-primary) 14%, var(--brand-glass));
  color: var(--brand-primary);
}

.ac-bridge__icon > span {
  font-size: 20px;
}

.ac-bridge__title h3 {
  margin: 0;
  font-size: 14px;
  font-weight: 700;
}

.ac-bridge__title p {
  margin: 3px 0 0;
  color: var(--brand-muted);
  font-size: 12px;
  line-height: 1.5;
}

.ac-bridge__title code {
  padding: 2px 6px;
  border: 1px solid var(--brand-line);
  border-radius: 6px;
  background: color-mix(in oklab, var(--brand-primary) 12%, var(--brand-glass-sunken));
  color: var(--brand-ink);
  font-size: 11px;
  font-weight: 600;
}

.ac-bridge__header-actions {
  display: flex;
  align-items: center;
  flex: none;
  gap: 10px;
}

.ac-bridge__toggle {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 34px;
  padding: 0 12px;
  border: 1px solid var(--brand-line-strong);
  border-radius: 11px;
  background: var(--brand-glass);
  color: var(--brand-ink);
  font: inherit;
  font-size: 12px;
  font-weight: 650;
  cursor: pointer;
  transition: transform var(--dur-2) var(--ease-spring), background var(--dur-2) ease;
}

.ac-bridge__toggle:hover {
  background: var(--brand-glass-sunken);
}

.ac-bridge__toggle .is-rotated {
  transform: rotate(180deg);
}

.ac-bridge__body {
  display: grid;
  gap: 16px;
  padding: 0 22px 22px;
  border-top: 1px solid var(--brand-line);
  padding-top: 18px;
  animation: rise-in var(--dur-2) var(--ease-out);
}

.ac-bridge__auth {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 11px 14px;
  border: 1px solid color-mix(in oklab, var(--brand-primary) 34%, var(--brand-line));
  border-radius: 14px;
  background: color-mix(in oklab, var(--brand-primary) 14%, var(--brand-glass));
  color: var(--brand-ink);
  font-size: 12px;
}

.ac-bridge__auth > span {
  display: inline-flex;
  align-items: center;
  gap: 7px;
}

.ac-bridge__auth-btn {
  flex: none;
  min-height: 32px;
  padding: 0 12px;
  border: 0;
  border-radius: 9px;
  background: var(--brand-primary);
  color: var(--ylf-c-text-on-accent);
  font: inherit;
  font-size: 11px;
  font-weight: 700;
  cursor: pointer;
}

.ac-bridge__bound-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  padding: 12px 14px;
  border: 1px solid var(--brand-line);
  border-radius: 14px;
  background: var(--brand-glass-sunken);
}

.ac-bridge__bound-card > div:first-child {
  display: grid;
  gap: 2px;
}

.ac-bridge__bound-card small {
  color: var(--brand-muted);
  font-size: 10px;
}

.ac-bridge__bound-card strong {
  font-size: 13px;
}

.ac-bridge__bound-card span {
  color: var(--brand-muted);
  font-size: 11px;
}

.ac-bridge__bound-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.ac-bridge__bound-actions button {
  min-height: 32px;
  padding: 0 11px;
  border: 1px solid var(--brand-line-strong);
  border-radius: 9px;
  background: var(--brand-glass);
  color: var(--brand-ink);
  font: inherit;
  font-size: 11px;
  font-weight: 650;
  cursor: pointer;
}

.ac-bridge__form {
  display: grid;
  gap: 14px;
}

.ac-bridge__fields {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}

.ac-bridge__field {
  display: grid;
  align-content: start;
  gap: 6px;
  font-size: 12px;
  font-weight: 650;
}

.ac-bridge__label-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.ac-bridge__quick-fill {
  padding: 2px 8px;
  border: 1px solid var(--brand-line);
  border-radius: 999px;
  background: var(--brand-glass-sunken);
  color: var(--brand-primary);
  font: inherit;
  font-size: 10px;
  font-weight: 650;
  cursor: pointer;
}

.ac-bridge__saved-tag {
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--tone-active-soft);
  color: var(--tone-active);
  font-size: 10px;
  font-weight: 700;
}

.ac-bridge__field input {
  width: 100%;
  min-width: 0;
  min-height: 42px;
  padding: 9px 12px;
  border: 1px solid var(--brand-line-strong);
  border-radius: 12px;
  background: var(--brand-surface-raised);
  color: var(--brand-ink);
  font: inherit;
  font-weight: 500;
  transition: border-color var(--dur-2) ease, box-shadow var(--dur-2) ease;
}

:global(html.dark) .ac-bridge__field input {
  background: rgba(11, 18, 30, 0.85);
}

.ac-bridge__field input:hover:not(:disabled) {
  border-color: color-mix(in oklab, var(--brand-primary) 42%, var(--brand-line-strong));
}

.ac-bridge__field input:focus {
  border-color: var(--brand-primary);
  box-shadow: 0 0 0 3px rgba(var(--brand-focus-rgb), 0.22);
  outline: none;
}

.ac-bridge__field input::placeholder {
  color: var(--brand-faint);
}

.ac-bridge__diag {
  color: var(--tone-danger);
  font-size: 11px;
  font-weight: 500;
  line-height: 1.45;
}

.ac-bridge__guide {
  color: var(--brand-muted);
  font-size: 11px;
  line-height: 1.6;
}

.ac-bridge__guide summary {
  width: fit-content;
  font-weight: 650;
  cursor: pointer;
}

.ac-bridge__guide ol {
  margin: 6px 0 0;
  padding-left: 18px;
}

.ac-bridge__submit-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
}

.ac-bridge__primary {
  justify-self: start;
  min-height: 40px;
  padding: 0 16px;
  border: 0;
  border-radius: 12px;
  background: var(--brand-primary);
  color: var(--ylf-c-text-on-accent);
  font: inherit;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
  transition: transform var(--dur-2) var(--ease-spring), opacity var(--dur-2) ease;
}

.ac-bridge__primary:active:not(:disabled) {
  transform: scale(0.97);
}

.ac-bridge__primary:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.ac-bridge__hint {
  color: var(--brand-muted);
  font-size: 11px;
}

.ac-bridge__entities {
  display: grid;
  gap: 10px;
  padding-top: 8px;
  border-top: 1px dashed var(--brand-line);
}

.ac-bridge__entities-title {
  margin: 0;
  font-size: 12px;
  font-weight: 700;
}

.ac-bridge__entity-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
  gap: 10px;
}

.ac-entity-card {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 11px 12px;
  border: 1px solid var(--brand-line);
  border-radius: 13px;
  background: var(--brand-glass);
  cursor: pointer;
  transition: border-color var(--dur-2) ease, background var(--dur-2) ease;
}

.ac-entity-card.is-selected {
  border-color: var(--brand-primary);
  background: var(--brand-primary-soft);
}

.ac-entity-card.is-disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.ac-entity-card__body {
  display: grid;
  gap: 2px;
  min-width: 0;
}

.ac-entity-card__body strong {
  font-size: 12px;
}

.ac-entity-card__body small {
  color: var(--brand-muted);
  font-size: 10px;
  word-break: break-all;
}

.ac-entity-card__body em {
  color: var(--brand-faint);
  font-size: 10px;
  font-style: normal;
}

.ac-bridge__error,
.ac-bridge__success {
  display: flex;
  align-items: center;
  gap: 7px;
  margin: 0;
  font-size: 12px;
  font-weight: 600;
}

.ac-bridge__error {
  color: var(--tone-danger);
}

.ac-bridge__success {
  color: var(--tone-active);
}

@media (max-width: 780px) {
  .ac-bridge__header {
    flex-direction: column;
    align-items: flex-start;
    padding: 16px;
  }

  .ac-bridge__header-actions {
    width: 100%;
    justify-content: space-between;
  }

  .ac-bridge__body {
    padding: 16px;
  }

  .ac-bridge__fields {
    grid-template-columns: 1fr;
  }

  .ac-bridge__auth,
  .ac-bridge__bound-card {
    flex-direction: column;
    align-items: flex-start;
  }
}
</style>
