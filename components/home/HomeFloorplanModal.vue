<script setup lang="ts">
import { computed, onUnmounted, shallowRef, watch } from 'vue'
import type { HomeTemplateId } from '~/types'
import { compileCustomFloorplan, exportHomeToFloorplanJson, FLOORPLAN_AI_PROMPT, SAMPLE_CUSTOM_FLOORPLANS } from '~/utils/floorplan'
import { getHomeTemplate, getScene3DTemplate, listCustomFloorplans, registerCustomFloorplan, removeCustomFloorplan } from '~/utils/floorplan-registry'

const props = defineProps<{
  open: boolean
  activeTemplateId: HomeTemplateId
}>()

const emit = defineEmits<{
  close: []
  applied: [templateId: HomeTemplateId, name: string]
  removed: [templateId: string]
  notice: [message: string]
}>()

const draftJson = shallowRef('')
const sampleIndex = shallowRef(0)
const customPlans = computed(() => listCustomFloorplans())
const compiled = computed(() => compileCustomFloorplan(draftJson.value))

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
  if (isOpen && !draftJson.value.trim())
    draftJson.value = JSON.stringify(SAMPLE_CUSTOM_FLOORPLANS[0], null, 2)
})

onUnmounted(() => {
  if (typeof window !== 'undefined')
    window.removeEventListener('keydown', onKeydown)
})

function fillSample() {
  const sample = SAMPLE_CUSTOM_FLOORPLANS[sampleIndex.value % SAMPLE_CUSTOM_FLOORPLANS.length]!
  sampleIndex.value += 1
  draftJson.value = JSON.stringify(sample, null, 2)
  emit('notice', `已填入示例户型「${sample.name}」`)
}

function exportCurrent() {
  const template = getHomeTemplate(props.activeTemplateId)
  const scene3d = getScene3DTemplate(props.activeTemplateId)
  const doc = exportHomeToFloorplanJson(template, scene3d)
  draftJson.value = JSON.stringify(doc, null, 2)
  emit('notice', `已导出「${template.name}」的户型 JSON`)
}

async function copyPrompt() {
  try {
    await navigator.clipboard.writeText(FLOORPLAN_AI_PROMPT)
    emit('notice', '已复制 AI 户型提示词，发给任意 AI 即可生成 JSON')
  }
  catch {
    emit('notice', '请手动全选复制提示词，或先填入示例户型体验')
  }
}

function onFileChange(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file)
    return
  file.text().then((text) => {
    draftJson.value = text
  }).catch(() => {
    emit('notice', '读取 JSON 文件失败')
  }).finally(() => {
    input.value = ''
  })
}

function applyJson() {
  const result = registerCustomFloorplan(draftJson.value)
  if (!result.ok) {
    emit('notice', result.errors[0] ?? '户型 JSON 校验未通过')
    return
  }
  emit('applied', result.plan.id, result.plan.name)
  emit('close')
}

function selectCustom(id: string, name: string) {
  emit('applied', id, name)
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
      <div v-if="open" class="floorplan-backdrop" role="dialog" aria-modal="true" aria-label="AI 定制 3D 户型" @click.self="emit('close')">
        <section class="floorplan-dialog">
          <header class="floorplan-dialog__head">
            <div>
              <h2>AI 定制 3D 户型</h2>
              <p>
                支持
                <a class="floorplan-schema-link" href="/schemas/floorplan.v1.schema.json" target="_blank" rel="noopener noreferrer">YunHome Floorplan JSON v1</a>
                规范：将户型图丢给 AI 生成 JSON，粘贴即可在浏览器里搭出 3D 新家。
              </p>
            </div>
            <button type="button" class="ui-btn ui-btn--sm floorplan-close" aria-label="关闭" @click="emit('close')">
              <span class="i-carbon-close" />
            </button>
          </header>

          <div class="floorplan-toolbar">
            <button type="button" class="ui-btn ui-btn--sm" @click="copyPrompt">
              <span class="i-carbon-copy" />复制 AI 提示词
            </button>
            <button type="button" class="ui-btn ui-btn--sm" @click="fillSample">
              <span class="i-carbon-magic-wand" />填入示例户型
            </button>
            <button type="button" class="ui-btn ui-btn--sm" @click="exportCurrent">
              <span class="i-carbon-export" />导出当前户型
            </button>
            <label class="ui-btn ui-btn--sm floorplan-upload">
              <span class="i-carbon-document-import" />导入文件
              <input type="file" accept=".json,application/json" @change="onFileChange">
            </label>
          </div>

          <label class="floorplan-editor">
            <div class="floorplan-editor__status" :data-valid="compiled.ok">
              <span v-if="compiled.ok">
                <i class="i-carbon-checkmark-filled" />
                校验通过：{{ compiled.plan.name }} · {{ compiled.plan.rooms.length }} 个房间 · {{ compiled.plan.width }}×{{ compiled.plan.height }} cm
              </span>
              <span v-else>
                <i class="i-carbon-warning-filled" />
                {{ compiled.errors[0] }}
              </span>
            </div>
            <textarea
              v-model="draftJson"
              spellcheck="false"
              placeholder="在此粘贴 YunHome Floorplan JSON v1..."
              aria-label="户型 JSON 编辑器"
            />
          </label>

          <div v-if="customPlans.length" class="floorplan-saved">
            <span>已导入的自定义户型</span>
            <div class="floorplan-saved__chips">
              <div v-for="entry in customPlans" :key="entry.plan.id" class="floorplan-chip" :data-active="entry.plan.id === activeTemplateId">
                <button type="button" class="floorplan-chip__pick" @click="selectCustom(entry.plan.id, entry.plan.name)">
                  {{ entry.plan.name }} ({{ entry.plan.rooms.length }}室)
                </button>
                <button type="button" class="floorplan-chip__remove" aria-label="删除户型" @click="deleteCustom(entry.plan.id)">
                  <span class="i-carbon-close" />
                </button>
              </div>
            </div>
          </div>

          <footer class="floorplan-dialog__foot">
            <span class="floorplan-tip">省略 walls / surfaces 时会自动生成门洞、墙面与扫地机路线</span>
            <div class="floorplan-dialog__actions">
              <button type="button" class="ui-btn ui-btn--sm ui-btn--ghost" @click="emit('close')">
                取消
              </button>
              <button type="button" class="ui-btn ui-btn--sm ui-btn--primary" :disabled="!compiled.ok" @click="applyJson">
                <span class="i-carbon-cube" />生成 3D 新家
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
  place-items: center;
  padding: 20px;
  background: rgba(15, 23, 42, 0.38);
  backdrop-filter: blur(8px);
}

.floorplan-dialog {
  display: grid;
  gap: 14px;
  width: min(760px, 100%);
  max-height: min(88dvh, 760px);
  padding: 20px 22px;
  border: 1px solid var(--brand-line);
  border-radius: 22px;
  background: var(--brand-glass-strong);
  box-shadow: var(--shadow-lg);
  color: var(--brand-ink);
  backdrop-filter: blur(20px);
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
  width: 34px;
  padding: 0;
}

.floorplan-toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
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
  gap: 6px;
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
}

.floorplan-editor textarea {
  width: 100%;
  min-height: 240px;
  max-height: 38dvh;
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
  justify-content: space-between;
  gap: 12px;
}

.floorplan-tip {
  color: var(--brand-muted);
  font-size: 11px;
}

.floorplan-dialog__actions {
  display: flex;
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
  .floorplan-dialog {
    padding: 16px;
  }

  .floorplan-dialog__foot {
    flex-direction: column;
    align-items: stretch;
  }

  .floorplan-dialog__actions {
    justify-content: flex-end;
  }
}
</style>
