<script setup lang="ts">
import { nextTick, shallowRef, useTemplateRef, watch } from 'vue'
import { useLocalModels } from '~/composables/local-models'
import { useNotice } from '~/composables/notice'
import type { LocalModelMeta } from '~/types'
import { formatFileSize, MAX_LOCAL_MODEL_BYTES, MAX_LOCAL_MODELS } from '~/utils/local-models'

const props = defineProps<{
  activeModelId: string | null
  pendingFile?: File | null
}>()

const emit = defineEmits<{
  selected: [modelId: string]
  removed: [modelId: string]
  consumedPendingFile: []
}>()

const localModels = useLocalModels()
const { notice, showNotice, clearNotice } = useNotice()
const customName = shallowRef('')
const uploading = shallowRef(false)
const dragging = shallowRef(false)
const error = shallowRef('')
const renamingId = shallowRef<string | null>(null)
const renameDraft = shallowRef('')
const pendingDeleteId = shallowRef<string | null>(null)
const renameInput = useTemplateRef<HTMLInputElement>('renameInput')
const fileInput = useTemplateRef<HTMLInputElement>('fileInput')

watch(() => props.pendingFile, async (file) => {
  if (!file)
    return
  await handleFile(file)
  emit('consumedPendingFile')
}, { immediate: true })

async function handleFile(file: File) {
  if (uploading.value)
    return
  error.value = ''
  clearNotice()
  uploading.value = true
  try {
    const result = await localModels.uploadModelFile(file, customName.value.trim() || undefined)
    if (!result.ok) {
      error.value = result.error
      return
    }
    customName.value = ''
    showNotice(`已保存「${result.meta.name}」到本机`)
    emit('selected', result.meta.id)
  }
  finally {
    uploading.value = false
  }
}

async function onFileChange(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (file)
    await handleFile(file)
}

async function onDrop(event: DragEvent) {
  dragging.value = false
  const file = event.dataTransfer?.files?.[0]
  if (file)
    await handleFile(file)
}

async function startRename(item: LocalModelMeta) {
  renamingId.value = item.id
  renameDraft.value = item.name
  pendingDeleteId.value = null
  await nextTick()
  const el = Array.isArray(renameInput.value) ? renameInput.value[0] : renameInput.value
  el?.select()
}

async function finishRename(id: string) {
  if (renamingId.value !== id)
    return
  renamingId.value = null
  const updated = await localModels.renameModel(id, renameDraft.value)
  if (updated)
    showNotice(`已重命名为「${updated.name}」`)
}

async function confirmDelete(id: string) {
  if (pendingDeleteId.value !== id) {
    pendingDeleteId.value = id
    return
  }
  pendingDeleteId.value = null
  await localModels.removeModel(id)
  emit('removed', id)
  showNotice('已从本机存储移除该 3D 模型')
}
</script>

<template>
  <div class="model-uploader">
    <div
      class="model-uploader__dropzone"
      :class="{ 'is-dragging': dragging, 'is-busy': uploading }"
      @dragover.prevent="dragging = true"
      @dragleave.prevent="dragging = false"
      @drop.prevent.stop="onDrop"
    >
      <span class="i-carbon-cube model-uploader__icon" />
      <div class="model-uploader__copy">
        <strong>上传或拖入你的 3D 小家模型（.glb / .gltf）</strong>
        <p>支持 Blender、Tripo3D、Meshy、混元 3D 等工具导出的单文件模型；仅保存在当前浏览器 IndexedDB，不做云同步。</p>
        <small>单文件上限 {{ Math.round(MAX_LOCAL_MODEL_BYTES / (1024 * 1024)) }} MB · 最多保存 {{ MAX_LOCAL_MODELS }} 套 · 若为 .gltf 请内嵌贴图或导出为 .glb</small>
      </div>
      <div class="model-uploader__upload-row">
        <input
          v-model="customName"
          type="text"
          maxlength="30"
          placeholder="可选：为这间小家取个名字"
          aria-label="模型显示名称"
        >
        <button type="button" class="ui-btn ui-btn--primary" :disabled="uploading || !localModels.supported.value" @click="fileInput?.click()">
          <span class="i-carbon-upload" />{{ uploading ? '正在导入…' : '选择模型文件' }}
        </button>
        <input
          ref="fileInput"
          type="file"
          class="sr-only"
          accept=".glb,.gltf,model/gltf-binary,model/gltf+json"
          aria-label="选择 GLB 或 GLTF 模型文件"
          @change="onFileChange"
        >
      </div>
    </div>

    <p v-if="!localModels.supported.value" class="model-uploader__error" role="alert">
      当前浏览器禁用了 IndexedDB 存储，无法保存 3D 模型文件。
    </p>
    <p v-else-if="error" class="model-uploader__error" role="alert">
      {{ error }}
    </p>
    <p v-else-if="notice" class="model-uploader__notice" role="status">
      {{ notice }}
    </p>

    <section class="model-uploader__list-wrap">
      <header>
        <strong>本机已保存的 3D 模型（{{ localModels.models.value.length }}/{{ MAX_LOCAL_MODELS }}）</strong>
        <small>点击「查看 3D」可旋转、缩放与切换昼夜光照</small>
      </header>
      <div v-if="!localModels.models.value.length" class="model-uploader__empty">
        还没有上传过 3D 模型。拖入一个 `.glb` 文件即可在页面里立即浏览。
      </div>
      <ul v-else class="model-uploader__list">
        <li
          v-for="item in localModels.models.value"
          :key="item.id"
          class="model-uploader__item"
          :data-active="item.id === activeModelId"
        >
          <div class="model-uploader__badge">
            {{ item.format.toUpperCase() }}
          </div>
          <div class="model-uploader__meta">
            <input
              v-if="renamingId === item.id"
              ref="renameInput"
              v-model="renameDraft"
              type="text"
              maxlength="30"
              aria-label="修改模型名称"
              @keydown.enter.prevent="finishRename(item.id)"
              @keydown.esc.stop="renamingId = null"
              @blur="finishRename(item.id)"
            >
            <strong v-else>{{ item.name }}</strong>
            <small>{{ item.fileName }} · {{ formatFileSize(item.sizeBytes) }}</small>
          </div>
          <div class="model-uploader__actions">
            <button type="button" class="ui-btn ui-btn--sm ui-btn--primary" @click="emit('selected', item.id)">
              查看 3D
            </button>
            <button type="button" class="ui-btn ui-btn--sm" title="重命名" aria-label="重命名" @click="startRename(item)">
              <span class="i-carbon-edit" />
            </button>
            <button type="button" class="ui-btn ui-btn--sm" title="下载备份" aria-label="下载备份" @click="localModels.downloadModel(item.id)">
              <span class="i-carbon-download" />
            </button>
            <button
              type="button"
              class="ui-btn ui-btn--sm"
              :class="{ 'is-danger': pendingDeleteId === item.id }"
              :title="pendingDeleteId === item.id ? '再点一次确认删除' : '删除模型'"
              @click="confirmDelete(item.id)"
            >
              <span class="i-carbon-trash-can" />{{ pendingDeleteId === item.id ? '确认' : '' }}
            </button>
          </div>
        </li>
      </ul>
    </section>
  </div>
</template>

<style scoped>
.model-uploader {
  display: grid;
  grid-template-rows: auto auto minmax(0, 1fr);
  gap: 12px;
  min-height: 0;
  overflow: auto;
  padding: 2px;
}

.model-uploader__dropzone {
  display: grid;
  justify-items: center;
  gap: 10px;
  padding: 22px 18px;
  border: 1.5px dashed var(--brand-outline);
  border-radius: 18px;
  background: var(--brand-glass-sunken);
  text-align: center;
  transition: border-color var(--dur-2) ease, background var(--dur-2) ease;
}

.model-uploader__dropzone.is-dragging {
  border-color: var(--brand-primary);
  background: color-mix(in srgb, var(--brand-primary) 9%, var(--brand-glass-sunken));
}

.model-uploader__icon {
  font-size: 34px;
  color: var(--brand-primary);
}

.model-uploader__copy {
  display: grid;
  gap: 4px;
  max-width: 540px;
}

.model-uploader__copy strong {
  font-size: 15px;
}

.model-uploader__copy p,
.model-uploader__copy small {
  margin: 0;
  color: var(--brand-muted);
  font-size: 12px;
  line-height: 1.5;
}

.model-uploader__upload-row {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px;
  width: min(480px, 100%);
  margin-top: 4px;
}

.model-uploader__upload-row input[type="text"],
.model-uploader__meta input {
  flex: 1;
  min-width: 180px;
  padding: 8px 11px;
  border: 1px solid var(--brand-outline);
  border-radius: 11px;
  background: var(--brand-glass);
  color: var(--brand-ink);
  font: inherit;
  font-size: 13px;
}

.model-uploader__error,
.model-uploader__notice {
  margin: 0;
  padding: 9px 12px;
  border-radius: 11px;
  font-size: 12px;
  font-weight: 650;
}

.model-uploader__error {
  background: color-mix(in oklab, var(--tone-danger) 12%, transparent);
  color: var(--tone-danger);
}

.model-uploader__notice {
  background: var(--tone-active-soft);
  color: var(--tone-active-text);
}

.model-uploader__list-wrap {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
  gap: 8px;
  min-height: 0;
}

.model-uploader__list-wrap header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 12px;
}

.model-uploader__list-wrap header small {
  color: var(--brand-muted);
}

.model-uploader__empty {
  padding: 20px;
  border: 1px solid var(--brand-line);
  border-radius: 14px;
  color: var(--brand-muted);
  font-size: 12px;
  text-align: center;
}

.model-uploader__list {
  display: grid;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
  align-content: start;
}

.model-uploader__item {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 12px;
  padding: 10px 12px;
  border: 1px solid var(--brand-line);
  border-radius: 14px;
  background: var(--brand-glass);
}

.model-uploader__item[data-active="true"] {
  border-color: var(--brand-primary);
  background: color-mix(in srgb, var(--brand-primary) 8%, var(--brand-glass));
}

.model-uploader__badge {
  padding: 5px 8px;
  border-radius: 8px;
  background: var(--brand-glass-sunken);
  color: var(--brand-primary);
  font-size: 11px;
  font-weight: 700;
}

.model-uploader__meta {
  display: grid;
  gap: 2px;
  min-width: 0;
}

.model-uploader__meta strong,
.model-uploader__meta small {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.model-uploader__meta small {
  color: var(--brand-muted);
  font-size: 11px;
}

.model-uploader__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.ui-btn.is-danger {
  border-color: var(--tone-danger);
  color: var(--tone-danger);
}

@media (max-width: 680px) {
  .model-uploader__item {
    grid-template-columns: auto minmax(0, 1fr);
  }

  .model-uploader__actions {
    grid-column: 1 / -1;
    justify-content: flex-end;
  }
}
</style>
