<script setup lang="ts">
import { computed, nextTick, onUnmounted, shallowRef, useTemplateRef, watch } from 'vue'
import { useNotice } from '~/composables/notice'
import type { HomeTemplateId } from '~/types'
import { compileCustomFloorplan, exportHomeToFloorplanJson, FLOORPLAN_AI_PROMPT, SAMPLE_CUSTOM_FLOORPLANS } from '~/utils/floorplan'
import { getHomeTemplate, getScene3DTemplate, listCustomFloorplans, registerCustomFloorplan, removeCustomFloorplan } from '~/utils/floorplan-registry'

const props = defineProps<{
  open: boolean
  activeTemplateId: HomeTemplateId
}>()

const emit = defineEmits<{
  close: []
  applied: [templateId: HomeTemplateId, name: string, receipt?: string]
  removed: [templateId: string]
}>()

const drawing = shallowRef(true)
const draftJson = shallowRef('')
const editor = useTemplateRef<HTMLTextAreaElement>('editor')
const promptBox = useTemplateRef<HTMLTextAreaElement>('promptBox')
const showPrompt = shallowRef(false)
const { notice, showNotice, clearNotice } = useNotice()
const samples = SAMPLE_CUSTOM_FLOORPLANS.map(plan => ({ name: plan.name, json: JSON.stringify(plan, null, 2) }))
const customPlans = computed(() => listCustomFloorplans())
const compiled = computed(() => compileCustomFloorplan(draftJson.value))
const existingName = computed(() => {
  const result = compiled.value
  return result.ok ? customPlans.value.find(entry => entry.plan.id === result.plan.id)?.plan.name : undefined
})
let fileRequest = 0

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape')
    emit('close')
}

watch(() => props.open, (isOpen) => {
  if (typeof window !== 'undefined') {
    if (isOpen)
      window.addEventListener('keydown', onKeydown)
    else
      window.removeEventListener('keydown', onKeydown)
  }
  fileRequest++
  clearNotice()
  showPrompt.value = false
  if (isOpen)
    drawing.value = true
  if (isOpen && !draftJson.value.trim())
    draftJson.value = samples[0]!.json
})

onUnmounted(() => {
  if (typeof window !== 'undefined')
    window.removeEventListener('keydown', onKeydown)
})

function cancelFileRead() {
  fileRequest++
}

function replaceDraft(text: string) {
  cancelFileRead()
  draftJson.value = text
  showPrompt.value = false
  clearNotice()
  if (editor.value)
    editor.value.scrollTop = 0
}

function clearDraft() {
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
  showNotice(`已导出「${template.name}」的户型 JSON`)
}

async function copyPrompt() {
  try {
    await navigator.clipboard.writeText(FLOORPLAN_AI_PROMPT)
    showPrompt.value = false
    showNotice('提示词已复制，请和户型图一起发给 AI')
  }
  catch {
    showPrompt.value = true
    await nextTick()
    promptBox.value?.select()
  }
}

async function onFileChange(event: Event) {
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
      showNotice('读取失败，请重新选择文件或粘贴 JSON')
  }
}

function applyJson() {
  const result = registerCustomFloorplan(draftJson.value)
  if (!result.ok) {
    showNotice(result.errors[0] ?? '户型 JSON 校验未通过')
    return
  }
  emit('applied', result.plan.id, result.plan.name)
  emit('close')
}

function selectCustom(id: string, name: string, receipt?: string) {
  emit('applied', id, name, receipt)
  emit('close')
}

function deleteCustom(id: string) {
  removeCustomFloorplan(id)
  emit('removed', id)
}
</script>

<template>
  <Teleport to="body">
    <Transition name="floorplan-modal">
      <div v-if="open" class="floorplan-backdrop" role="dialog" aria-modal="true" aria-label="户型编辑器" @click.self="emit('close')">
        <section class="floorplan-dialog" :class="{ workshop: drawing }">
          <header class="floorplan-dialog__head">
            <div>
              <div class="floorplan-tabs">
                <button type="button" :aria-pressed="drawing" @click="drawing = true">画户型</button>
                <button type="button" :aria-pressed="!drawing" @click="drawing = false">导入 / AI 定制</button>
              </div>
              <p v-if="!drawing">
                把提示词和户型图发给 AI，再粘贴它返回的
                <a class="floorplan-schema-link" href="/schemas/floorplan.v1.schema.json" target="_blank" rel="noopener noreferrer">户型 JSON</a>。
              </p>
            </div>
            <button type="button" class="ui-btn ui-btn--sm floorplan-close" aria-label="关闭" @click="emit('close')">
              <span class="i-carbon-close" />
            </button>
          </header>

          <HomeSketch v-if="drawing" :plans="customPlans.map(p => p.plan)" :active="activeTemplateId" @apply="selectCustom" />
          <div v-else class="floorplan-content">
            <div class="floorplan-toolbar">
              <button type="button" class="ui-btn ui-btn--sm" @click="copyPrompt">
                <span class="i-carbon-copy" />复制 AI 提示词
              </button>
              <button type="button" class="ui-btn ui-btn--sm" @click="exportCurrent">
                <span class="i-carbon-export" />导出当前户型
              </button>
              <label class="ui-btn ui-btn--sm floorplan-upload">
                <span class="i-carbon-document-import" />导入文件
                <input type="file" aria-label="导入文件" accept=".json,application/json" @change="onFileChange">
              </label>
            </div>
            <label v-if="showPrompt" class="floorplan-editor">
              请手动复制提示词
              <textarea ref="promptBox" :value="FLOORPLAN_AI_PROMPT" readonly @focus="promptBox?.select()" />
            </label>
            <div class="floorplan-samples">
              <span>示例</span>
              <button
                v-for="sample in samples"
                :key="sample.name"
                type="button"
                :aria-pressed="sample.json === draftJson"
                @click="replaceDraft(sample.json)"
              >
                {{ sample.name }}
              </button>
              <button type="button" :disabled="!draftJson" @click="clearDraft">
                清空
              </button>
            </div>
            <div class="floorplan-editor">
              <div v-if="draftJson.trim()" class="floorplan-editor__status" :data-valid="compiled.ok" role="status">
                <span v-if="compiled.ok">
                  <i class="i-carbon-checkmark-filled" />
                  {{ compiled.plan.name }} · {{ compiled.plan.rooms.length }} 个房间 · {{ compiled.plan.width / 100 }} × {{ compiled.plan.height / 100 }} 米
                </span>
                <span v-else>
                  <i class="i-carbon-warning-filled" />
                  {{ compiled.errors[0] }}
                </span>
              </div>
              <textarea
                ref="editor"
                v-model="draftJson"
                spellcheck="false"
                :aria-invalid="!!draftJson.trim() && !compiled.ok"
                placeholder="在此粘贴 YunHome Floorplan JSON v1..."
                aria-label="户型 JSON 编辑器"
                @input="cancelFileRead"
                @paste="pastePlan"
              />
            </div>

            <div v-if="customPlans.length" class="floorplan-saved">
              <span>已导入的自定义户型</span>
              <div class="floorplan-saved__chips">
                <div v-for="entry in customPlans" :key="entry.plan.id" class="floorplan-chip" :data-active="entry.plan.id === activeTemplateId">
                  <button type="button" class="floorplan-chip__pick" @click="selectCustom(entry.plan.id, entry.plan.name)">
                    {{ entry.plan.name }}
                  </button>
                  <button type="button" class="floorplan-chip__remove" :aria-label="`删除户型「${entry.plan.name}」`" @click="deleteCustom(entry.plan.id)">
                    <span class="i-carbon-close" />
                  </button>
                </div>
              </div>
            </div>
          </div>

          <footer v-if="!drawing" class="floorplan-dialog__foot">
            <span v-if="notice" class="floorplan-tip" role="status">{{ notice }}</span>
            <span v-else-if="existingName" class="floorplan-tip">将更新「{{ existingName }}」，另存请修改 id</span>
            <div class="floorplan-dialog__actions">
              <button type="button" class="ui-btn ui-btn--sm ui-btn--ghost" @click="emit('close')">
                取消
              </button>
              <button type="button" class="ui-btn ui-btn--sm ui-btn--primary" :disabled="!compiled.ok" @click="applyJson">
                <span class="i-carbon-cube" />{{ existingName ? '更新户型' : '生成 3D 新家' }}
              </button>
            </div>
          </footer>
        </section>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.floorplan-backdrop {
  position: fixed;
  z-index: 60;
  inset: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  place-items: center;
  padding: 20px;
  background: rgba(15, 23, 42, 0.38);
  backdrop-filter: blur(8px);
}

.floorplan-dialog {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  grid-template-rows: auto minmax(0, 1fr) auto;
  gap: 14px;
  width: min(760px, 100%);
  max-height: min(100dvh - 40px, 760px);
  padding: 20px 22px;
  border: 1px solid var(--brand-line);
  border-radius: 22px;
  background: var(--brand-glass-strong);
  box-shadow: var(--shadow-lg);
  color: var(--brand-ink);
  backdrop-filter: blur(20px);
}

.floorplan-content {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 12px;
  overflow: auto;
  overscroll-behavior: contain;
  padding: 3px;
  margin: -3px;
}

.floorplan-dialog__head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 14px;
}

.floorplan-dialog__head h2 {
  margin: 0;
  font-size: 18px;
  font-weight: 800;
}

.floorplan-dialog__head p {
  margin: 4px 0 0;
  color: var(--brand-muted);
  font-size: 12px;
  line-height: 1.5;
}

.floorplan-schema-link {
  color: var(--brand-primary);
  font-weight: 650;
  text-decoration: underline;
  text-underline-offset: 2px;
}

.floorplan-close {
  flex: none;
  width: 34px;
  padding: 0;
}

.floorplan-toolbar,
.floorplan-samples {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.floorplan-samples {
  font-size: 12px;
  color: var(--brand-muted);
}

.floorplan-samples button {
  padding: 6px 9px;
  border: 0;
  border-radius: 8px;
  color: var(--brand-ink);
  background: var(--brand-glass-sunken);
  font: inherit;
  cursor: pointer;
}

.floorplan-samples button[aria-pressed="true"],
.floorplan-samples button:hover {
  color: var(--tone-active);
  background: var(--tone-active-soft);
}

.floorplan-samples button:last-child {
  margin-left: auto;
  color: var(--brand-muted);
  background: transparent;
}

.floorplan-upload:focus-within {
  outline: 2px solid var(--brand-primary);
}

.floorplan-upload {
  position: relative;
  overflow: hidden;
}

.floorplan-upload input {
  position: absolute;
  inset: 0;
  opacity: 0;
  cursor: pointer;
}

.floorplan-editor {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 6px;
  font-size: 13px;
}

.floorplan-editor__status {
  display: flex;
  align-items: center;
  padding: 7px 10px;
  border-radius: 10px;
  background: color-mix(in oklab, var(--tone-danger) 12%, transparent);
  color: var(--tone-danger);
  font-size: 12px;
  font-weight: 650;
}

.floorplan-editor__status[data-valid="true"] {
  background: var(--tone-active-soft);
  color: var(--tone-active);
}

.floorplan-editor__status span {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  overflow-wrap: anywhere;
}

.floorplan-editor textarea {
  width: 100%;
  height: clamp(140px, 30dvh, 280px);
  min-height: 120px;
  max-height: 55dvh;
  padding: 12px;
  border: 1px solid var(--brand-outline);
  border-radius: 14px;
  background: var(--brand-glass-sunken);
  color: var(--brand-ink);
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 12px;
  line-height: 1.5;
  resize: vertical;
}

.floorplan-editor textarea:focus {
  border-color: var(--brand-primary);
  outline: none;
}

.floorplan-saved {
  display: grid;
  gap: 6px;
}

.floorplan-saved > span {
  color: var(--brand-muted);
  font-size: 11px;
  font-weight: 700;
}

.floorplan-saved__chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.floorplan-chip {
  display: inline-flex;
  align-items: center;
  border: 1px solid var(--brand-outline);
  border-radius: 999px;
  background: var(--brand-glass);
  font-size: 11px;
  overflow: hidden;
}

.floorplan-chip[data-active="true"] {
  border-color: var(--brand-primary);
  background: rgba(var(--brand-focus-rgb), 0.12);
}

.floorplan-chip__pick,
.floorplan-chip__remove {
  border: 0;
  background: transparent;
  color: var(--brand-ink);
  font: inherit;
  cursor: pointer;
}

.floorplan-chip__pick {
  overflow-wrap: anywhere;
  padding: 5px 10px;
  font-weight: 650;
}

.floorplan-chip__remove {
  display: grid;
  place-items: center;
  padding: 5px 8px 5px 2px;
  color: var(--brand-muted);
}

.floorplan-dialog__foot {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 12px;
}

.floorplan-tip {
  margin-right: auto;
  overflow-wrap: anywhere;
  color: var(--brand-muted);
  font-size: 11px;
}

.floorplan-dialog__actions {
  display: flex;
  flex: none;
  gap: 8px;
}

.floorplan-modal-enter-active,
.floorplan-modal-leave-active {
  transition: opacity var(--dur-2) ease;
}

.floorplan-modal-enter-from,
.floorplan-modal-leave-to {
  opacity: 0;
}

@media (max-width: 640px) {
  .floorplan-backdrop {
    padding: 10px;
  }

  .floorplan-dialog {
    max-height: calc(100dvh - 20px);
    padding: 14px;
  }

  .floorplan-toolbar,
  .floorplan-samples {
    gap: 5px;
  }

  .floorplan-toolbar .ui-btn,
  .floorplan-samples button {
    padding-inline: 6px;
  }

  .floorplan-editor textarea {
    font-size: 16px;
    height: clamp(120px, 26dvh, 240px);
  }

  .floorplan-dialog__foot {
    flex-direction: column;
    align-items: stretch;
  }

  .floorplan-dialog__actions {
    justify-content: flex-end;
  }
}
.floorplan-tabs { display: flex; align-items: center; gap: 18px; }
.floorplan-tabs button { font: inherit; padding: 4px 0; border: 0; background: none; font-size: 15px; font-weight: 650; cursor: pointer; color: var(--brand-muted); }
.floorplan-tabs button[aria-pressed=true] { color: var(--brand-primary); box-shadow: 0 2px var(--brand-primary); }
.floorplan-dialog.workshop { width: min(1100px, 100%); height: min(820px, 100dvh - 36px); grid-template-rows: auto minmax(0, 1fr); }
@media (max-width: 720px) {
  .floorplan-backdrop:has(.workshop) { padding: 4px; }
  .floorplan-dialog.workshop { height: calc(100dvh - 8px); max-height: none; border-radius: 16px; padding: 12px; gap: 8px; }
}
</style>
