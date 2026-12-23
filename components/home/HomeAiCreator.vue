<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, shallowRef, useTemplateRef, watch } from 'vue'
import { useNotice } from '~/composables/notice'
import type { AiProviderSettings, HomeTemplateId } from '~/types'
import { getHomeTemplate, getScene3DTemplate, listCustomFloorplans, registerCustomFloorplan } from '~/utils/floorplan-registry'
import {
  buildFloorplanAiPrompt,
  compileCustomFloorplan,
  exportHomeToFloorplanJson,
  SAMPLE_CUSTOM_FLOORPLANS,
} from '~/utils/floorplan'
import {
  AI_PROVIDER_PRESETS,
  clearAiSettings,
  compressImageToDataUrl,
  DEFAULT_AI_SETTINGS,
  generateFloorplanWithAi,
  loadAiSettings,
  saveAiSettings,
} from '~/utils/floorplan-ai'
import { canEditPlanInSketch } from '~/utils/sketch'
import FloorplanPreviewSvg from './FloorplanPreviewSvg.vue'

const props = defineProps<{
  activeTemplateId: HomeTemplateId
  initialDraft?: string
}>()

const emit = defineEmits<{
  applied: [templateId: HomeTemplateId, name: string]
  openInSketch: [templateId: HomeTemplateId]
}>()

const editor = useTemplateRef<HTMLTextAreaElement>('editor')
const promptBox = useTemplateRef<HTMLTextAreaElement>('promptBox')
const imageInput = useTemplateRef<HTMLInputElement>('imageInput')

const samples = SAMPLE_CUSTOM_FLOORPLANS.map(plan => ({ name: plan.name, json: JSON.stringify(plan, null, 2) }))
const draftJson = shallowRef(samples[0]!.json)
const description = shallowRef('')
const useBaseDraft = shallowRef(false)
const referenceImageDataUrl = shallowRef<string | null>(null)
const referenceImageName = shallowRef('')
const showPrompt = shallowRef(false)
const manualPromptText = shallowRef('')
const aiSettings = shallowRef<AiProviderSettings>({ ...DEFAULT_AI_SETTINGS })
const generating = shallowRef(false)
const aiError = shallowRef('')
const lastAiRaw = shallowRef('')
let abortController: AbortController | null = null
let fileRequest = 0

const { notice, showNotice, clearNotice } = useNotice()
const customPlans = computed(() => listCustomFloorplans())
const compiled = computed(() => compileCustomFloorplan(draftJson.value))
const existingName = computed(() => {
  const result = compiled.value
  return result.ok ? customPlans.value.find(entry => entry.plan.id === result.plan.id)?.plan.name : undefined
})
const canSketchEdit = computed(() => compiled.value.ok && canEditPlanInSketch(compiled.value.plan))
const canRepairWithAi = computed(() => Boolean(lastAiRaw.value) && !compiled.value.ok)

watch(() => props.initialDraft, (val) => {
  if (val && val.trim()) {
    replaceDraft(val)
    useBaseDraft.value = true
  }
}, { immediate: true })

onMounted(() => {
  aiSettings.value = loadAiSettings()
})

onUnmounted(() => {
  abortController?.abort()
})

function updateAiField<K extends keyof AiProviderSettings>(field: K, value: AiProviderSettings[K]) {
  aiSettings.value = { ...aiSettings.value, [field]: value }
  saveAiSettings(aiSettings.value)
}

function applyPreset(presetId: string) {
  const preset = AI_PROVIDER_PRESETS.find(item => item.id === presetId)
  if (!preset)
    return
  aiSettings.value = {
    ...aiSettings.value,
    baseUrl: preset.baseUrl,
    model: preset.model,
  }
  saveAiSettings(aiSettings.value)
  aiError.value = ''
}

function resetAiConfig() {
  clearAiSettings()
  aiSettings.value = { ...DEFAULT_AI_SETTINGS }
  aiError.value = ''
  showNotice('已清除本机保存的 AI 配置与 Key')
}

function cancelFileRead() {
  fileRequest++
}

function replaceDraft(text: string) {
  cancelFileRead()
  draftJson.value = text
  showPrompt.value = false
  aiError.value = ''
  clearNotice()
  if (editor.value)
    editor.value.scrollTop = 0
}

function clearDraft() {
  lastAiRaw.value = ''
  useBaseDraft.value = false
  replaceDraft('')
  editor.value?.focus()
}

function pastePlan(event: ClipboardEvent) {
  const text = event.clipboardData?.getData('text/plain')
  if (text && samples.some(sample => sample.json === draftJson.value) && compileCustomFloorplan(text).ok) {
    event.preventDefault()
    replaceDraft(text)
  }
}

function exportCurrent() {
  const template = getHomeTemplate(props.activeTemplateId)
  const scene3d = getScene3DTemplate(props.activeTemplateId)
  const doc = exportHomeToFloorplanJson(template, scene3d)
  replaceDraft(JSON.stringify(doc, null, 2))
  useBaseDraft.value = true
  showNotice(`已载入「${template.name}」的户型 JSON，可在此修改或交给 AI 调整`)
}

async function onJsonFileChange(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file)
    return
  input.value = ''
  const request = ++fileRequest
  try {
    const text = await file.text()
    if (request === fileRequest)
      replaceDraft(text)
  }
  catch {
    if (request === fileRequest)
      showNotice('读取 JSON 文件失败，请重新选择或直接粘贴')
  }
}

async function onImageSelected(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file)
    return
  input.value = ''
  try {
    const dataUrl = await compressImageToDataUrl(file)
    referenceImageDataUrl.value = dataUrl
    referenceImageName.value = file.name
    aiError.value = ''
  }
  catch (error) {
    showNotice(error instanceof Error ? error.message : '读取图片失败')
  }
}

function clearReferenceImage() {
  referenceImageDataUrl.value = null
  referenceImageName.value = ''
  if (imageInput.value)
    imageInput.value.value = ''
}

function buildPromptText(repair = false): string {
  const basePlan = !repair && useBaseDraft.value && compiled.value.ok ? compiled.value.plan : null
  return buildFloorplanAiPrompt({
    description: description.value,
    hasReferenceImage: Boolean(referenceImageDataUrl.value),
    basePlan,
    previousErrors: repair && !compiled.value.ok ? compiled.value.errors : undefined,
    previousDraft: repair ? draftJson.value : undefined,
  })
}

async function copyPrompt() {
  const text = buildPromptText(false)
  manualPromptText.value = text
  try {
    await navigator.clipboard.writeText(text)
    showPrompt.value = false
    showNotice(referenceImageDataUrl.value ? '专属提示词已复制，请连同户型图一起发给 AI' : '专属提示词已复制，可直接发给任意 AI 生成 JSON')
  }
  catch {
    showPrompt.value = true
    await nextTick()
    promptBox.value?.select()
  }
}

async function runAiGenerate(repair = false) {
  if (generating.value)
    return
  if (!repair && !description.value.trim() && !referenceImageDataUrl.value && !(useBaseDraft.value && compiled.value.ok)) {
    aiError.value = '请先输入户型需求描述、上传参考户型图，或勾选基于当前草稿修改'
    return
  }

  aiError.value = ''
  clearNotice()
  abortController?.abort()
  abortController = new AbortController()
  generating.value = true

  try {
    const prompt = buildPromptText(repair)
    const { rawText, compiled: result } = await generateFloorplanWithAi({
      settings: aiSettings.value,
      prompt,
      imageDataUrl: referenceImageDataUrl.value,
      signal: abortController.signal,
    })
    lastAiRaw.value = rawText
    draftJson.value = result.ok ? JSON.stringify(result.plan, null, 2) : rawText
    if (result.ok) {
      showNotice(`AI 已生成「${result.plan.name}」，右侧可预览并保存查看 3D`)
    }
    else {
      aiError.value = result.errors[0] ?? 'AI 输出未通过格式校验，可点「按报错自动修复」或手动调整'
    }
  }
  catch (error) {
    aiError.value = error instanceof Error ? error.message : 'AI 生成失败'
  }
  finally {
    generating.value = false
    abortController = null
  }
}

function cancelAiGenerate() {
  abortController?.abort()
}

function downloadJson() {
  if (!draftJson.value.trim())
    return
  const fileName = compiled.value.ok ? compiled.value.plan.name : 'custom-floorplan'
  const content = compiled.value.ok ? JSON.stringify(compiled.value.plan, null, 2) : draftJson.value
  const url = URL.createObjectURL(new Blob([content], { type: 'application/json' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `${fileName}.json`
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function saveAndOpenSketch() {
  const result = registerCustomFloorplan(draftJson.value)
  if (!result.ok) {
    showNotice(result.errors[0] ?? '户型 JSON 校验未通过')
    return
  }
  try {
    localStorage.removeItem(`yun-home:drawing:v1:${result.plan.id}`)
  }
  catch {
    // Ignore storage access errors in private browsing.
  }
  emit('openInSketch', result.plan.id)
}

function applyJson() {
  const result = registerCustomFloorplan(draftJson.value)
  if (!result.ok) {
    showNotice(result.errors[0] ?? '户型 JSON 校验未通过')
    return
  }
  emit('applied', result.plan.id, result.plan.name)
}

defineExpose({
  loadDraftText: replaceDraft,
})
</script>

<template>
  <div class="ai-creator">
    <div class="ai-creator__grid">
      <section class="ai-creator__left" aria-label="AI 制作与输入">
        <div class="ai-creator__toolbar">
          <button type="button" class="ui-btn ui-btn--sm" @click="exportCurrent">
            <span class="i-carbon-export" />基于当前小家
          </button>
          <label class="ui-btn ui-btn--sm ai-creator__upload">
            <span class="i-carbon-document-import" />导入 JSON
            <input type="file" aria-label="导入 JSON 文件" accept=".json,application/json" @change="onJsonFileChange">
          </label>
          <div class="ai-creator__samples">
            <button
              v-for="sample in samples"
              :key="sample.name"
              type="button"
              :aria-pressed="sample.json === draftJson"
              @click="replaceDraft(sample.json)"
            >
              {{ sample.name }}
            </button>
          </div>
        </div>

        <label class="ai-creator__field">
          <span>户型需求 / 修改指令</span>
          <textarea
            v-model="description"
            rows="3"
            placeholder="例如：一套 9×7 米两室一厅，南边带观景阳台，客厅放L型沙发和电视柜，次卧改成带书桌的书房…"
          />
        </label>

        <div class="ai-creator__ref-row">
          <label class="ui-btn ui-btn--sm ai-creator__upload">
            <span class="i-carbon-image" />{{ referenceImageDataUrl ? '更换参考户型图' : '上传参考户型图（可选）' }}
            <input ref="imageInput" type="file" aria-label="上传参考户型图" accept="image/*" @change="onImageSelected">
          </label>
          <label v-if="compiled.ok" class="ai-creator__toggle">
            <input v-model="useBaseDraft" type="checkbox">
            <span>基于右侧当前户型修改</span>
          </label>
        </div>

        <div v-if="referenceImageDataUrl" class="ai-creator__ref-preview">
          <img :src="referenceImageDataUrl" :alt="referenceImageName || '参考户型图'">
          <div>
            <strong>{{ referenceImageName || '已附带参考户型图' }}</strong>
            <small>复制提示词给外部分析，或直连支持识图的模型时会自动附带</small>
          </div>
          <button type="button" class="ui-btn ui-btn--sm ui-btn--ghost" @click="clearReferenceImage">移除</button>
        </div>

        <div class="ai-creator__card">
          <div class="ai-creator__card-head">
            <strong>方式一 · 外部 AI 零配置协作（推荐）</strong>
            <a href="/schemas/floorplan.v1.schema.json" target="_blank" rel="noopener noreferrer">JSON 规范</a>
          </div>
          <p>复制已按你的描述与规范拼好的提示词，发给豆包、DeepSeek、ChatGPT、Claude 或 Gemini，再把返回的 JSON 贴到右侧即可。</p>
          <div class="ai-creator__card-actions">
            <button type="button" class="ui-btn ui-btn--sm ui-btn--primary" @click="copyPrompt">
              <span class="i-carbon-copy" />复制专属 AI 提示词
            </button>
          </div>
          <label v-if="showPrompt" class="ai-creator__manual-prompt">
            请手动全选复制提示词
            <textarea ref="promptBox" :value="manualPromptText" readonly rows="4" @focus="promptBox?.select()" />
          </label>
        </div>

        <details class="ai-creator__card ai-creator__byok">
          <summary>
            <strong>方式二 · 页内直连 AI（可选 · 自备 Key / 本机 Ollama）</strong>
            <span class="i-carbon-chevron-down" />
          </summary>
          <div class="ai-creator__byok-body">
            <div class="ai-creator__presets">
              <button
                v-for="preset in AI_PROVIDER_PRESETS"
                :key="preset.id"
                type="button"
                :aria-pressed="aiSettings.baseUrl === preset.baseUrl"
                @click="applyPreset(preset.id)"
              >
                {{ preset.label }}
              </button>
              <button type="button" class="ai-creator__clear-key" @click="resetAiConfig">清除配置</button>
            </div>
            <div class="ai-creator__inputs">
              <label>
                Base URL
                <input
                  :value="aiSettings.baseUrl"
                  type="url"
                  placeholder="https://api.openai.com/v1"
                  @input="updateAiField('baseUrl', ($event.target as HTMLInputElement).value)"
                >
              </label>
              <label>
                Model
                <input
                  :value="aiSettings.model"
                  type="text"
                  placeholder="gpt-4o-mini"
                  @input="updateAiField('model', ($event.target as HTMLInputElement).value)"
                >
              </label>
              <label class="ai-creator__input-full">
                API Key（Ollama 本机可留空）
                <input
                  :value="aiSettings.apiKey"
                  type="password"
                  autocomplete="off"
                  placeholder="sk-..."
                  @input="updateAiField('apiKey', ($event.target as HTMLInputElement).value)"
                >
              </label>
            </div>
            <small class="ai-creator__privacy">API Key 仅保存在当前浏览器，请求直连你填写的接口，不经云端。</small>
            <p v-if="aiError" class="ai-creator__error" role="alert">{{ aiError }}</p>
            <div class="ai-creator__card-actions">
              <button
                type="button"
                class="ui-btn ui-btn--sm ui-btn--primary"
                :disabled="generating"
                @click="runAiGenerate(false)"
              >
                <span class="i-carbon-magic-wand" />{{ generating ? 'AI 正在构建…' : useBaseDraft && compiled.ok ? 'AI 按指令修改' : 'AI 直接生成' }}
              </button>
              <button v-if="generating" type="button" class="ui-btn ui-btn--sm" @click="cancelAiGenerate">
                取消
              </button>
              <button
                v-if="canRepairWithAi && !generating"
                type="button"
                class="ui-btn ui-btn--sm"
                @click="runAiGenerate(true)"
              >
                <span class="i-carbon-renew" />按报错自动修复
              </button>
            </div>
          </div>
        </details>
      </section>

      <section class="ai-creator__right" aria-label="实时预览与 JSON">
        <div v-if="draftJson.trim()" class="ai-creator__status" :data-valid="compiled.ok" role="status">
          <span v-if="compiled.ok">
            <i class="i-carbon-checkmark-filled" />
            {{ compiled.plan.name }} · {{ compiled.plan.rooms.length }} 室 · {{ compiled.plan.width / 100 }} × {{ compiled.plan.height / 100 }} m
          </span>
          <span v-else>
            <i class="i-carbon-warning-filled" />
            {{ compiled.errors[0] }}
          </span>
        </div>

        <div class="ai-creator__preview">
          <FloorplanPreviewSvg v-if="compiled.ok" :plan="compiled.plan" />
          <div v-else class="ai-creator__preview-empty">
            <span class="i-carbon-floorplan" />
            <p>粘贴、导入或由 AI 生成合法的户型 JSON 后，这里会实时展示平面布局</p>
          </div>
        </div>

        <div class="ai-creator__json-head">
          <span>Floorplan JSON</span>
          <div>
            <button type="button" :disabled="!draftJson.trim()" @click="downloadJson">下载 JSON</button>
            <button type="button" :disabled="!draftJson" @click="clearDraft">清空</button>
          </div>
        </div>
        <textarea
          ref="editor"
          v-model="draftJson"
          class="ai-creator__textarea"
          spellcheck="false"
          :aria-invalid="!!draftJson.trim() && !compiled.ok"
          placeholder="在此粘贴 YunHome Floorplan JSON v1..."
          aria-label="户型 JSON 编辑器"
          @input="cancelFileRead"
          @paste="pastePlan"
        />
      </section>
    </div>

    <footer class="ai-creator__foot">
      <span v-if="notice" class="ai-creator__tip" role="status">{{ notice }}</span>
      <span v-else-if="existingName" class="ai-creator__tip">将更新本机「{{ existingName }}」，另存请修改 id</span>
      <span v-else class="ai-creator__tip">所有数据仅保存在当前浏览器，暂不同步云端</span>
      <div class="ai-creator__actions">
        <button v-if="canSketchEdit" type="button" class="ui-btn ui-btn--sm" @click="saveAndOpenSketch">
          <span class="i-carbon-edit" />去 2D 画布微调
        </button>
        <button type="button" class="ui-btn ui-btn--sm ui-btn--primary" :disabled="!compiled.ok" @click="applyJson">
          <span class="i-carbon-cube" />{{ existingName ? '更新并查看 3D' : '保存并查看 3D' }}
        </button>
      </div>
    </footer>
  </div>
</template>

<style scoped>
.ai-creator {
  display: grid;
  grid-template-rows: minmax(0, 1fr) auto;
  gap: 12px;
  min-height: 0;
  font-size: 13px;
}

.ai-creator__grid {
  display: grid;
  grid-template-columns: minmax(0, 1.05fr) minmax(0, 0.95fr);
  gap: 16px;
  min-height: 0;
  overflow: auto;
  padding: 2px;
}

.ai-creator__left,
.ai-creator__right {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
}

.ai-creator__toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.ai-creator__samples {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  margin-left: auto;
}

.ai-creator__samples button,
.ai-creator__presets button {
  padding: 5px 9px;
  border: 1px solid var(--brand-line);
  border-radius: 8px;
  background: var(--brand-glass-sunken);
  color: var(--brand-ink);
  font: inherit;
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
}

.ai-creator__samples button[aria-pressed="true"],
.ai-creator__presets button[aria-pressed="true"],
.ai-creator__samples button:hover,
.ai-creator__presets button:hover {
  border-color: var(--brand-primary);
  color: var(--brand-primary);
  background: color-mix(in srgb, var(--brand-primary) 10%, var(--brand-glass));
}

.ai-creator__upload {
  position: relative;
  overflow: hidden;
  cursor: pointer;
}

.ai-creator__upload input {
  position: absolute;
  inset: 0;
  opacity: 0;
  cursor: pointer;
}

.ai-creator__field {
  display: grid;
  gap: 5px;
}

.ai-creator__field > span {
  color: var(--brand-muted);
  font-size: 12px;
  font-weight: 650;
}

.ai-creator__field textarea,
.ai-creator__manual-prompt textarea,
.ai-creator__inputs input,
.ai-creator__textarea {
  width: 100%;
  min-width: 0;
  padding: 9px 11px;
  border: 1px solid var(--brand-outline);
  border-radius: 12px;
  background: var(--brand-glass-sunken);
  color: var(--brand-ink);
  font: inherit;
  font-size: 12px;
  line-height: 1.5;
}

.ai-creator__field textarea:focus,
.ai-creator__inputs input:focus,
.ai-creator__textarea:focus {
  border-color: var(--brand-primary);
  outline: none;
}

.ai-creator__ref-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}

.ai-creator__toggle {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--brand-muted);
  font-size: 12px;
  cursor: pointer;
}

.ai-creator__ref-preview {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 10px;
  border: 1px solid var(--brand-line);
  border-radius: 12px;
  background: var(--brand-glass-sunken);
}

.ai-creator__ref-preview img {
  width: 48px;
  height: 48px;
  border-radius: 8px;
  object-fit: cover;
  flex: none;
}

.ai-creator__ref-preview > div {
  display: grid;
  gap: 2px;
  min-width: 0;
  flex: 1;
}

.ai-creator__ref-preview strong {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
}

.ai-creator__ref-preview small {
  color: var(--brand-muted);
  font-size: 11px;
}

.ai-creator__card {
  display: grid;
  gap: 8px;
  padding: 12px;
  border: 1px solid var(--brand-line);
  border-radius: 14px;
  background: var(--brand-glass);
}

.ai-creator__card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.ai-creator__card-head a {
  color: var(--brand-primary);
  font-size: 11px;
  font-weight: 650;
  text-decoration: underline;
}

.ai-creator__card p {
  margin: 0;
  color: var(--brand-muted);
  font-size: 12px;
  line-height: 1.5;
}

.ai-creator__card-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.ai-creator__manual-prompt {
  display: grid;
  gap: 4px;
  color: var(--brand-muted);
  font-size: 11px;
}

.ai-creator__byok summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  cursor: pointer;
  list-style: none;
}

.ai-creator__byok summary::-webkit-details-marker {
  display: none;
}

.ai-creator__byok[open] summary span {
  transform: rotate(180deg);
}

.ai-creator__byok-body {
  display: grid;
  gap: 8px;
  padding-top: 6px;
}

.ai-creator__presets {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.ai-creator__clear-key {
  margin-left: auto;
  color: var(--brand-muted) !important;
  background: transparent !important;
}

.ai-creator__inputs {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}

.ai-creator__inputs label {
  display: grid;
  gap: 4px;
  color: var(--brand-muted);
  font-size: 11px;
}

.ai-creator__input-full {
  grid-column: 1 / -1;
}

.ai-creator__privacy {
  color: var(--brand-muted);
  font-size: 11px;
}

.ai-creator__error {
  margin: 0;
  padding: 7px 10px;
  border-radius: 10px;
  background: color-mix(in oklab, var(--tone-danger) 12%, transparent);
  color: var(--tone-danger);
  font-size: 12px;
  font-weight: 600;
}

.ai-creator__status {
  display: flex;
  align-items: center;
  padding: 7px 10px;
  border-radius: 10px;
  background: color-mix(in oklab, var(--tone-danger) 12%, transparent);
  color: var(--tone-danger);
  font-size: 12px;
  font-weight: 650;
}

.ai-creator__status[data-valid="true"] {
  background: var(--tone-active-soft);
  color: var(--tone-active-text);
}

.ai-creator__status span {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  overflow-wrap: anywhere;
}

.ai-creator__preview {
  height: 210px;
  padding: 10px;
  border: 1px solid var(--brand-line);
  border-radius: 14px;
  background:
    radial-gradient(circle at 20% 20%, rgba(59, 130, 246, 0.08), transparent 60%),
    linear-gradient(to right, rgba(148, 163, 184, 0.12) 1px, transparent 1px),
    linear-gradient(to bottom, rgba(148, 163, 184, 0.12) 1px, transparent 1px),
    var(--brand-glass-sunken);
  background-size: 100% 100%, 24px 24px, 24px 24px, 100% 100%;
}

.ai-creator__preview-empty {
  display: grid;
  place-content: center;
  justify-items: center;
  height: 100%;
  gap: 6px;
  color: var(--brand-muted);
  text-align: center;
}

.ai-creator__preview-empty span {
  font-size: 28px;
}

.ai-creator__preview-empty p {
  margin: 0;
  max-width: 240px;
  font-size: 12px;
}

.ai-creator__json-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  color: var(--brand-muted);
  font-size: 11px;
  font-weight: 650;
}

.ai-creator__json-head > div {
  display: flex;
  gap: 8px;
}

.ai-creator__json-head button {
  border: 0;
  background: transparent;
  color: var(--brand-primary);
  font: inherit;
  cursor: pointer;
}

.ai-creator__json-head button:disabled {
  opacity: 0.4;
  cursor: default;
}

.ai-creator__textarea {
  flex: 1;
  min-height: 160px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  resize: vertical;
}

.ai-creator__foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding-top: 8px;
  border-top: 1px solid var(--brand-line);
}

.ai-creator__tip {
  color: var(--brand-muted);
  font-size: 12px;
  overflow-wrap: anywhere;
}

.ai-creator__actions {
  display: flex;
  flex: none;
  gap: 8px;
}

@media (max-width: 820px) {
  .ai-creator__grid {
    grid-template-columns: minmax(0, 1fr);
  }

  .ai-creator__inputs {
    grid-template-columns: minmax(0, 1fr);
  }

  .ai-creator__foot {
    flex-direction: column;
    align-items: stretch;
  }

  .ai-creator__actions {
    justify-content: flex-end;
  }
}
</style>
