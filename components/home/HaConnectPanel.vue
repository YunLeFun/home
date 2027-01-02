<script setup lang="ts">
import { encode as encodeQr } from 'uqr'
import { computed, reactive, shallowRef, useId, watch } from 'vue'
import type { HaHubDiscovery } from '~/composables/ha-remote-hub'
import {
  buildHaConnectPairingUrl,
  buildYunleAppPairingUrl,
  formatHaConnectJson,
  formatHaConnectLines,
  parseHaConnectText,
  resolvePairingSiteOrigin,
} from '~/utils/ha-connect-payload'
import { HA_HUB_SLOTS, summarizeWasherSupport } from '~/utils/ha-hub'
import type { HaHubEntityMap, HaHubSlotKey, HaHubStoredConfig } from '~/utils/ha-hub'
import { normalizeHaBaseUrl } from '~/utils/home-assistant'

interface HaConnectDraft {
  baseUrl?: string
  token?: string
  autoScan?: boolean
  autoBind?: boolean
}

const props = withDefaults(defineProps<{
  loggedIn: boolean
  securePage: boolean
  config: HaHubStoredConfig | null
  hasSavedToken: (baseUrl: string) => boolean
  readSavedToken?: (baseUrl: string) => string | null
  initialDraft?: HaConnectDraft | null
  showClose?: boolean
  onTest: (baseUrl: string, token: string) => Promise<HaHubDiscovery>
  onSave: (payload: { baseUrl: string, token: string, entities: HaHubEntityMap }) => Promise<void>
  onForget: () => void
}>(), {
  readSavedToken: undefined,
  initialDraft: null,
  showClose: true,
})

const emit = defineEmits<{
  close: []
  login: []
}>()

const runtimeConfig = useRuntimeConfig()
const { copyText, haptic } = useYunleHost()

const urlId = `ha-hub-url-${useId()}`
const tokenId = `ha-hub-token-${useId()}`

const baseUrl = shallowRef('')
const token = shallowRef('')
const discovery = shallowRef<HaHubDiscovery | null>(null)
const selected = reactive<Partial<Record<HaHubSlotKey, string>>>({})
const busy = shallowRef(false)
const message = shallowRef('')
const error = shallowRef('')
const confirmForget = shallowRef(false)
const showQr = shallowRef(false)
const qrMode = shallowRef<'yunle' | 'app-copy' | 'browser'>('yunle')
const shareNotice = shallowRef('')
let appliedDraft: HaConnectDraft | null = null
let autoScannedDraft: HaConnectDraft | null = null

watch(() => props.config, (cfg) => {
  if (!cfg)
    return
  if (!baseUrl.value)
    baseUrl.value = cfg.baseUrl
  for (const slot of HA_HUB_SLOTS) {
    if (!selected[slot.key] && cfg.entities[slot.key])
      selected[slot.key] = cfg.entities[slot.key]
  }
}, { immediate: true })

const savedTokenExists = computed(() => {
  if (!baseUrl.value.trim())
    return false
  return props.hasSavedToken(baseUrl.value)
})

const urlDiagnostic = computed(() => {
  const value = baseUrl.value.trim()
  if (!value)
    return ''
  try {
    normalizeHaBaseUrl(value, props.securePage)
    return ''
  }
  catch (cause) {
    if (props.securePage && /^http:\/\//i.test(value))
      return '线上 HTTPS 页面需使用 HTTPS / WSS 地址（例如 Cloudflare Tunnel、反向代理或 Tailscale Funnel）。'
    return cause instanceof Error ? cause.message : '请输入有效的 HA 地址'
  }
})

const canScan = computed(() => {
  if (busy.value || !props.loggedIn || !baseUrl.value.trim() || Boolean(urlDiagnostic.value))
    return false
  return Boolean(token.value.trim() || savedTokenExists.value)
})

const selectedMap = computed<HaHubEntityMap>(() => {
  const map: HaHubEntityMap = {}
  for (const slot of HA_HUB_SLOTS) {
    const val = selected[slot.key]?.trim()
    if (val)
      map[slot.key] = val
  }
  return map
})

const hasAnySelected = computed(() => Object.keys(selectedMap.value).length > 0)

const washerSlot = computed(() => HA_HUB_SLOTS[0]!)
const otherSlots = computed(() => HA_HUB_SLOTS.slice(1))

const washerSupport = computed(() => {
  const id = selected.washer
  if (!id || !discovery.value)
    return null
  return summarizeWasherSupport(id, discovery.value.entities, discovery.value.registry)
})

const washerBadge = computed(() => {
  if (!selected.washer)
    return { text: '未绑定', tone: 'muted' }
  if (!washerSupport.value)
    return { text: '已选实体', tone: 'info' }
  if (washerSupport.value.hasSoakDryPreset) {
    return washerSupport.value.remoteState === 'on'
      ? { text: '一键浸泡 + 烘干可用', tone: 'ok' }
      : { text: '支持浸泡 + 烘干（待机身允许远程）', tone: 'warn' }
  }
  if (washerSupport.value.hasStartStop)
    return { text: '支持基础启停', tone: 'info' }
  return { text: '缺少控制按钮', tone: 'warn' }
})

const canSave = computed(() => (
  !busy.value
  && props.loggedIn
  && !urlDiagnostic.value
  && Boolean(baseUrl.value.trim())
  && (Boolean(token.value.trim()) || savedTokenExists.value)
  && hasAnySelected.value
))

const effectiveToken = computed(() => {
  const direct = token.value.trim()
  if (direct)
    return direct
  if (!baseUrl.value.trim() || !props.readSavedToken)
    return ''
  return props.readSavedToken(baseUrl.value)?.trim() ?? ''
})

const pairingUrl = computed(() => {
  if (!baseUrl.value.trim() || urlDiagnostic.value || !effectiveToken.value)
    return ''
  try {
    const origin = resolvePairingSiteOrigin(
      String(runtimeConfig.public.siteOrigin || 'https://home.yunle.fun'),
      import.meta.client ? window.location.origin : undefined,
    )
    return buildHaConnectPairingUrl(origin, baseUrl.value, effectiveToken.value)
  }
  catch {
    return ''
  }
})

const yunleAppPairingUrl = computed(() => {
  if (!baseUrl.value.trim() || urlDiagnostic.value || !effectiveToken.value)
    return ''
  try {
    return buildYunleAppPairingUrl(baseUrl.value, effectiveToken.value)
  }
  catch {
    return ''
  }
})

const pairingJson = computed(() => {
  if (!baseUrl.value.trim() || urlDiagnostic.value || !effectiveToken.value)
    return ''
  try {
    return formatHaConnectJson(baseUrl.value, effectiveToken.value)
  }
  catch {
    return ''
  }
})

const pairingLines = computed(() => {
  if (!baseUrl.value.trim() || urlDiagnostic.value || !effectiveToken.value)
    return ''
  try {
    return formatHaConnectLines(baseUrl.value, effectiveToken.value)
  }
  catch {
    return ''
  }
})

const qrPayload = computed(() => {
  if (qrMode.value === 'yunle')
    return yunleAppPairingUrl.value
  if (qrMode.value === 'app-copy')
    return pairingJson.value
  return pairingUrl.value
})

const qrSvg = computed(() => {
  if (!showQr.value || !qrPayload.value)
    return null
  const { data, size } = encodeQr(qrPayload.value, { ecc: 'L', border: 2 })
  let path = ''
  for (let y = 0; y < data.length; y += 1) {
    const row = data[y]
    if (!row)
      continue
    for (let x = 0; x < row.length; x += 1) {
      if (row[x])
        path += `M${x},${y}h1v1h-1z`
    }
  }
  return { size, path }
})

watch(() => [props.initialDraft, props.loggedIn] as const, ([draft, loggedIn]) => {
  if (!draft)
    return
  if (appliedDraft !== draft) {
    appliedDraft = draft
    if (draft.baseUrl)
      baseUrl.value = draft.baseUrl
    if (draft.token)
      token.value = draft.token
  }
  if (draft.autoScan && loggedIn && autoScannedDraft !== draft && canScan.value) {
    autoScannedDraft = draft
    message.value = draft.autoBind
      ? '已自动填入配对信息，正在扫描设备并自动绑定…'
      : '已自动填入配对信息，正在扫描设备…'
    void scan({ autoBind: Boolean(draft.autoBind) })
  }
}, { immediate: true })

async function applyParsedText(raw: string, source: 'clipboard' | 'paste'): Promise<boolean> {
  const parsed = parseHaConnectText(raw)
  if (!parsed) {
    if (source === 'clipboard')
      error.value = '剪贴板中未识别到 HA 地址或令牌，请先复制两行配置或配对链接'
    return false
  }
  if (parsed.baseUrl)
    baseUrl.value = parsed.baseUrl
  if (parsed.token)
    token.value = parsed.token
  error.value = ''
  shareNotice.value = ''

  if (parsed.baseUrl && parsed.token) {
    if (canScan.value) {
      message.value = '已自动拆分 HA 地址与令牌，正在扫描设备…'
      await scan()
    }
    else {
      message.value = '已自动填入 HA 地址与令牌'
    }
    return true
  }

  message.value = parsed.baseUrl
    ? '已识别 HA 地址，请继续粘贴长期访问令牌'
    : '已识别长期访问令牌，请补全 HA 地址'
  return false
}

async function pasteFromClipboard() {
  if (busy.value)
    return
  error.value = ''
  message.value = ''
  if (!import.meta.client || !navigator.clipboard?.readText) {
    error.value = '无法直接读取剪贴板，请直接长按下方任意输入框粘贴，会自动拆分识别'
    return
  }
  try {
    const text = await navigator.clipboard.readText()
    await applyParsedText(text, 'clipboard')
  }
  catch {
    error.value = '无法直接读取剪贴板，请直接长按下方任意输入框粘贴，会自动拆分识别'
  }
}

function onSmartPaste(event: ClipboardEvent) {
  const text = event.clipboardData?.getData('text')
  if (!text)
    return
  const parsed = parseHaConnectText(text)
  if (parsed?.baseUrl && parsed.token) {
    event.preventDefault()
    void applyParsedText(text, 'paste')
  }
}

async function copyPairingText(text: string, okText: string) {
  if (!text)
    return
  const ok = await copyText(text)
  shareNotice.value = ok ? okText : '复制失败，请手动长按复制'
}

function toggleQr() {
  showQr.value = !showQr.value
  shareNotice.value = ''
  if (showQr.value)
    haptic('light')
}

function optionsFor(slotKey: HaHubSlotKey) {
  const list = discovery.value?.candidates[slotKey] ?? []
  const current = selected[slotKey]
  if (current && !list.some(item => item.entityId === current))
    return [{ entityId: current, name: current, state: '', area: undefined, score: 0 }, ...list]
  return list
}

function formatOptionLabel(item: { entityId: string, name: string, area?: string }) {
  const prefix = item.area ? `[${item.area}] ` : ''
  return `${prefix}${item.name}`
}

async function scan(options?: { autoBind?: boolean }) {
  if (!canScan.value)
    return
  busy.value = true
  error.value = ''
  message.value = ''
  confirmForget.value = false
  let shouldAutoSave = false
  let matchedCount = 0
  try {
    const result = await props.onTest(baseUrl.value, token.value)
    discovery.value = result
    baseUrl.value = result.baseUrl
    for (const slot of HA_HUB_SLOTS) {
      const next = result.discovered[slot.key] ?? ''
      selected[slot.key] = next
      if (next)
        matchedCount += 1
    }
    shouldAutoSave = Boolean(options?.autoBind && matchedCount > 0)
    message.value = matchedCount
      ? `已自动匹配 ${matchedCount} 台设备，核对后点击下方保存即可启用`
      : '连接成功，未自动匹配到设备，请手动下拉选择实体'
  }
  catch (cause) {
    error.value = cause instanceof Error ? cause.message : '连接 Home Assistant 失败'
  }
  finally {
    busy.value = false
  }
  if (shouldAutoSave && canSave.value) {
    message.value = `已自动匹配 ${matchedCount} 台设备，正在自动保存并启用真机控制…`
    await save()
  }
}

async function save() {
  if (!canSave.value)
    return
  busy.value = true
  error.value = ''
  message.value = ''
  try {
    await props.onSave({
      baseUrl: baseUrl.value,
      token: token.value,
      entities: selectedMap.value,
    })
    token.value = ''
    emit('close')
  }
  catch (cause) {
    error.value = cause instanceof Error ? cause.message : '保存连接配置失败'
  }
  finally {
    busy.value = false
  }
}

function requestForget() {
  confirmForget.value = true
}

function cancelForget() {
  confirmForget.value = false
}

function doForget() {
  confirmForget.value = false
  props.onForget()
  discovery.value = null
  token.value = ''
  for (const slot of HA_HUB_SLOTS)
    selected[slot.key] = ''
  message.value = '已清除本机连接与令牌'
}
</script>

<template>
  <section class="ha-connect" aria-label="连接 Home Assistant">
    <header class="ha-connect__header">
      <div>
        <small class="ha-connect__eyebrow">HOME ASSISTANT 直连</small>
        <h3 class="ha-connect__title">
          连接我的 HA
        </h3>
      </div>
      <button v-if="props.showClose" type="button" class="ha-connect__close" aria-label="关闭连接设置" @click="emit('close')">
        <span class="i-carbon-close" aria-hidden="true" />
      </button>
    </header>

    <div v-if="!loggedIn" class="ha-connect__auth">
      <p class="ha-connect__text">
        登录云乐账号后，可将 HA 连接与令牌按账号仅保存在当前设备本地（不上传云端）。
      </p>
      <p v-if="baseUrl && token" class="ha-connect__ok-text" role="status">
        已暂存配对配置，登录后将自动填入并完成绑定。
      </p>
      <button type="button" class="ha-connect__btn ha-connect__btn--primary" @click="emit('login')">
        登录云乐账号
      </button>
    </div>

    <form v-else class="ha-connect__form" @submit.prevent="scan()">
      <button
        type="button"
        class="ha-connect__btn ha-connect__btn--paste"
        :disabled="busy"
        @click="pasteFromClipboard"
      >
        <span class="i-carbon-paste" aria-hidden="true" />
        <span>从剪贴板一键粘贴</span>
      </button>

      <label class="ha-connect__field" :for="urlId">
        <span class="ha-connect__label-row">
          <span>HA 地址</span>
        </span>
        <input
          :id="urlId"
          v-model="baseUrl"
          class="ha-connect__input"
          type="url"
          placeholder="https://ha.example.com"
          autocomplete="url"
          required
          :disabled="busy"
          @paste="onSmartPaste"
        >
        <small v-if="urlDiagnostic" class="ha-connect__error-text">{{ urlDiagnostic }}</small>
      </label>

      <label class="ha-connect__field" :for="tokenId">
        <span class="ha-connect__label-row">
          <span>长期访问令牌</span>
          <span v-if="savedTokenExists" class="ha-connect__saved">本机已保存</span>
        </span>
        <input
          :id="tokenId"
          v-model="token"
          class="ha-connect__input"
          type="password"
          :placeholder="savedTokenExists ? '留空复用本机已保存令牌' : '粘贴 HA 长期访问令牌'"
          autocomplete="off"
          :required="!savedTokenExists"
          :disabled="busy"
          @paste="onSmartPaste"
        >
      </label>

      <details class="ha-connect__guide">
        <summary>手机直连说明</summary>
        <ul>
          <li>支持直接粘贴两行配置（地址 + 令牌）、JSON 或 <code>#ha-connect=</code> 配对链接，会自动拆分并扫描设备。</li>
          <li>在 HA 左下角头像 → 安全 → 底部创建「长期访问令牌」。</li>
          <li>建议在 HA 使用 Cloudflare Tunnel、反向代理或 Tailscale Funnel 提供 HTTPS / WSS 地址（反代需在 HA 配置 <code>trusted_proxies</code>）。</li>
          <li>令牌只保存在当前设备浏览器 / 云乐坊 App 本地，按账号隔离，绝不上传云端。</li>
        </ul>
      </details>

      <details v-if="pairingUrl" class="ha-connect__share">
        <summary>跨设备快捷配对（手机扫码 / 复制配置）</summary>
        <div class="ha-connect__share-body">
          <div class="ha-connect__share-actions">
            <button
              type="button"
              class="ha-connect__btn-mini"
              @click="copyPairingText(pairingLines, '已复制两行配置，可在另一台设备一键粘贴')"
            >
              复制两行配置
            </button>
            <button
              type="button"
              class="ha-connect__btn-mini"
              @click="copyPairingText(yunleAppPairingUrl, '已复制云乐坊直达链接（含 #hash，不经过服务器）')"
            >
              复制云乐坊直达链接
            </button>
            <button
              type="button"
              class="ha-connect__btn-mini"
              @click="copyPairingText(pairingUrl, '已复制浏览器配对链接（含 #hash，不经过服务器）')"
            >
              复制浏览器链接
            </button>
            <button
              type="button"
              class="ha-connect__btn-mini"
              @click="toggleQr"
            >
              {{ showQr ? '隐藏二维码' : '显示配对二维码' }}
            </button>
          </div>
          <p v-if="shareNotice" class="ha-connect__ok-text" role="status">
            {{ shareNotice }}
          </p>
          <div v-if="qrSvg" class="ha-connect__qr-wrap">
            <div class="ha-connect__qr-tabs" role="tablist" aria-label="二维码类型">
              <button
                type="button"
                role="tab"
                class="ha-connect__qr-tab"
                :class="{ 'is-active': qrMode === 'yunle' }"
                :aria-selected="qrMode === 'yunle'"
                @click="qrMode = 'yunle'"
              >
                云乐坊直达
              </button>
              <button
                type="button"
                role="tab"
                class="ha-connect__qr-tab"
                :class="{ 'is-active': qrMode === 'app-copy' }"
                :aria-selected="qrMode === 'app-copy'"
                @click="qrMode = 'app-copy'"
              >
                旧版扫码复制
              </button>
              <button
                type="button"
                role="tab"
                class="ha-connect__qr-tab"
                :class="{ 'is-active': qrMode === 'browser' }"
                :aria-selected="qrMode === 'browser'"
                @click="qrMode = 'browser'"
              >
                浏览器直达
              </button>
            </div>
            <svg
              class="ha-connect__qr"
              :viewBox="`0 0 ${qrSvg.size} ${qrSvg.size}`"
              role="img"
              :aria-label="qrMode === 'yunle' ? '云乐坊直达配对二维码' : (qrMode === 'app-copy' ? '旧版云乐坊 App 扫码复制二维码' : 'Home Assistant 浏览器直达配对二维码')"
              shape-rendering="crispEdges"
            >
              <rect width="100%" height="100%" fill="#ffffff" />
              <path :d="qrSvg.path" fill="#111827" />
            </svg>
            <small class="ha-connect__hint">
              {{ qrMode === 'yunle'
                ? '新版云乐坊 App「扫一扫」或 iPhone 系统相机扫码，均可直达 App 内「云居」并自动完成绑定。'
                : (qrMode === 'app-copy'
                  ? '兼容当前已装旧版云乐坊 App：扫一扫后点「复制文本」，回云居一键粘贴。'
                  : '适合 Safari / 电脑浏览器扫码直达，也支持新版云乐坊 App「扫一扫」自动识别。') }}
            </small>
            <small class="ha-connect__hint">二维码含令牌，请仅在本人设备上扫码并在完成后收起。</small>
          </div>
        </div>
      </details>

      <button type="submit" class="ha-connect__btn" :disabled="!canScan">
        {{ busy ? '正在扫描设备…' : '扫描并匹配全屋设备' }}
      </button>

      <p v-if="error" class="ha-connect__error-text" role="alert">
        {{ error }}
      </p>
      <p v-if="message" class="ha-connect__ok-text" role="status">
        {{ message }}
      </p>

      <div v-if="discovery || config" class="ha-connect__mapping">
        <div class="ha-connect__washer-card">
          <div class="ha-connect__label-row">
            <strong>{{ washerSlot.label }}</strong>
            <span class="ha-connect__badge" :data-tone="washerBadge.tone">{{ washerBadge.text }}</span>
          </div>
          <small class="ha-connect__hint">{{ washerSlot.hint }}</small>
          <select
            v-model="selected[washerSlot.key]"
            class="ha-connect__select"
            :disabled="busy"
          >
            <option value="">
              不绑定
            </option>
            <option
              v-for="item in optionsFor(washerSlot.key)"
              :key="item.entityId"
              :value="item.entityId"
            >
              {{ formatOptionLabel(item) }}
            </option>
          </select>
        </div>

        <div class="ha-connect__others">
          <label
            v-for="slot in otherSlots"
            :key="slot.key"
            class="ha-connect__slot"
          >
            <span class="ha-connect__slot-head">
              <strong>{{ slot.label }}</strong>
              <small>{{ slot.group }}</small>
            </span>
            <select
              v-model="selected[slot.key]"
              class="ha-connect__select"
              :disabled="busy"
            >
              <option value="">
                不绑定
              </option>
              <option
                v-for="item in optionsFor(slot.key)"
                :key="item.entityId"
                :value="item.entityId"
              >
                {{ formatOptionLabel(item) }}
              </option>
            </select>
          </label>
        </div>

        <button
          type="button"
          class="ha-connect__btn ha-connect__btn--primary"
          :disabled="!canSave"
          @click="save"
        >
          {{ busy ? '正在连接…' : '保存并启用真机控制' }}
        </button>
      </div>

      <div v-if="config" class="ha-connect__forget">
        <button
          v-if="!confirmForget"
          type="button"
          class="ha-connect__forget-trigger"
          :disabled="busy"
          @click="requestForget"
        >
          清除本机连接与令牌
        </button>
        <div v-else class="ha-connect__confirm-row">
          <small>确定清除本机 HA 地址与令牌？</small>
          <div>
            <button type="button" class="ha-connect__btn-mini" @click="cancelForget">
              取消
            </button>
            <button type="button" class="ha-connect__btn-mini is-danger" @click="doForget">
              确认清除
            </button>
          </div>
        </div>
      </div>
    </form>
  </section>
</template>

<style scoped>
.ha-connect {
  display: grid;
  gap: 14px;
  padding: 14px 16px 18px;
  color: var(--brand-ink);
}

.ha-connect__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.ha-connect__eyebrow {
  display: block;
  color: var(--brand-faint);
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.1em;
}

.ha-connect__title {
  margin: 2px 0 0;
  font-size: 16px;
  font-weight: 700;
}

.ha-connect__close {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  border: 0;
  border-radius: 10px;
  background: var(--brand-glass-sunken);
  color: var(--brand-muted);
  cursor: pointer;
  touch-action: manipulation;
}

.ha-connect__auth,
.ha-connect__form {
  display: grid;
  gap: 12px;
}

.ha-connect__text {
  margin: 0;
  color: var(--brand-muted);
  font-size: 12px;
  line-height: 1.55;
}

.ha-connect__field {
  display: grid;
  gap: 5px;
  font-size: 12px;
  font-weight: 600;
}

.ha-connect__label-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.ha-connect__saved {
  padding: 1px 7px;
  border-radius: 999px;
  background: var(--tone-active-soft);
  color: var(--tone-active);
  font-size: 10px;
  font-weight: 700;
}

.ha-connect__input,
.ha-connect__select {
  width: 100%;
  min-width: 0;
  min-height: 40px;
  padding: 8px 10px;
  border: 1px solid var(--brand-line-strong);
  border-radius: 10px;
  background: var(--brand-surface-raised);
  color: var(--brand-ink);
  font: inherit;
  font-size: 13px;
}

.ha-connect__input:focus,
.ha-connect__select:focus {
  border-color: var(--brand-primary);
  outline: none;
  box-shadow: 0 0 0 3px rgba(var(--brand-focus-rgb), 0.2);
}

.ha-connect__guide {
  color: var(--brand-muted);
  font-size: 11px;
  line-height: 1.55;
}

.ha-connect__guide summary {
  cursor: pointer;
  font-weight: 600;
}

.ha-connect__guide ul {
  margin: 6px 0 0;
  padding-left: 16px;
}

.ha-connect__guide code {
  padding: 1px 4px;
  border-radius: 4px;
  background: var(--brand-glass-sunken);
  font-size: 10px;
}

.ha-connect__btn {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  width: 100%;
  min-height: 44px;
  padding: 0 14px;
  border: 1px solid var(--brand-line-strong);
  border-radius: 12px;
  background: var(--brand-glass-strong);
  color: var(--brand-ink);
  font: inherit;
  font-size: 13px;
  font-weight: 650;
  cursor: pointer;
  touch-action: manipulation;
}

.ha-connect__btn--paste {
  border-style: dashed;
  border-color: color-mix(in oklab, var(--brand-primary) 45%, var(--brand-line-strong));
  background: var(--brand-primary-soft);
  color: var(--brand-primary);
}

.ha-connect__share {
  color: var(--brand-muted);
  font-size: 12px;
}

.ha-connect__share summary {
  cursor: pointer;
  font-weight: 600;
}

.ha-connect__share-body {
  display: grid;
  gap: 10px;
  margin-top: 8px;
}

.ha-connect__share-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.ha-connect__qr-wrap {
  display: grid;
  gap: 8px;
  justify-items: center;
  padding: 12px;
  border: 1px solid var(--brand-line);
  border-radius: 12px;
  background: #fff;
  color: #475569;
  text-align: center;
}

.ha-connect__qr {
  display: block;
  width: 210px;
  height: 210px;
  max-width: 100%;
}

.ha-connect__qr-tabs {
  display: inline-grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 4px;
  width: 100%;
  padding: 3px;
  border-radius: 10px;
  background: #f1f5f9;
}

.ha-connect__qr-tab {
  min-height: 34px;
  padding: 0 8px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: #475569;
  font: inherit;
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
}

.ha-connect__qr-tab.is-active {
  background: #fff;
  color: #0f172a;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.08);
}

.ha-connect__btn--primary {
  border-color: var(--brand-primary);
  background: var(--brand-primary);
  color: var(--ylf-c-text-on-accent);
}

.ha-connect__btn:disabled {
  opacity: 0.48;
  cursor: not-allowed;
}

.ha-connect__error-text {
  margin: 0;
  color: var(--tone-danger);
  font-size: 11px;
  line-height: 1.45;
}

.ha-connect__ok-text {
  margin: 0;
  color: var(--tone-active);
  font-size: 11px;
  line-height: 1.45;
}

.ha-connect__mapping {
  display: grid;
  gap: 10px;
  padding-top: 10px;
  border-top: 1px dashed var(--brand-line);
}

.ha-connect__washer-card {
  display: grid;
  gap: 6px;
  padding: 10px 11px;
  border: 1px solid color-mix(in oklab, var(--brand-primary) 38%, var(--brand-line));
  border-radius: 12px;
  background: var(--brand-primary-soft);
}

.ha-connect__hint {
  color: var(--brand-muted);
  font-size: 11px;
}

.ha-connect__badge {
  padding: 1px 7px;
  border-radius: 999px;
  font-size: 10px;
  font-weight: 700;
}

.ha-connect__badge[data-tone='ok'] {
  background: var(--tone-active-soft);
  color: var(--tone-active);
}

.ha-connect__badge[data-tone='warn'] {
  background: rgba(245, 158, 11, 0.16);
  color: #b45309;
}

.ha-connect__badge[data-tone='info'] {
  background: var(--brand-glass-strong);
  color: var(--brand-primary);
}

.ha-connect__badge[data-tone='muted'] {
  background: var(--brand-glass-sunken);
  color: var(--brand-muted);
}

.ha-connect__others {
  display: grid;
  gap: 8px;
}

.ha-connect__slot {
  display: grid;
  gap: 4px;
}

.ha-connect__slot-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 12px;
}

.ha-connect__slot-head small {
  color: var(--brand-muted);
  font-size: 10px;
}

.ha-connect__forget {
  padding-top: 4px;
  border-top: 1px solid var(--brand-line);
}

.ha-connect__forget-trigger {
  width: 100%;
  min-height: 36px;
  border: 0;
  border-radius: 9px;
  background: transparent;
  color: var(--tone-danger);
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}

.ha-connect__confirm-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.ha-connect__confirm-row > div {
  display: flex;
  gap: 6px;
}

.ha-connect__confirm-row small {
  color: var(--tone-danger);
  font-size: 11px;
}

.ha-connect__btn-mini {
  min-height: 34px;
  padding: 0 10px;
  border: 1px solid var(--brand-line-strong);
  border-radius: 8px;
  background: var(--brand-glass);
  color: var(--brand-ink);
  font: inherit;
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
}

.ha-connect__btn-mini.is-danger {
  border-color: var(--tone-danger);
  background: var(--tone-danger);
  color: #fff;
}

@media (max-width: 720px) {
  .ha-connect__input,
  .ha-connect__select {
    font-size: 16px;
  }
}
</style>
