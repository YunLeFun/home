<script setup lang="ts">
import { computed, shallowRef } from 'vue'
import { useLocalModels } from '~/composables/local-models'
import type { CustomFloorplanDocument, FloorplanModalTab, HomeTemplateId } from '~/types'
import { listCustomFloorplans, removeCustomFloorplan } from '~/utils/floorplan-registry'
import { formatFileSize } from '~/utils/local-models'
import { canEditPlanInSketch } from '~/utils/sketch'
import FloorplanPreviewSvg from './FloorplanPreviewSvg.vue'

defineProps<{
  activeTemplateId: HomeTemplateId
  activeModelId: string | null
}>()

const emit = defineEmits<{
  selectPlan: [id: string, name: string]
  editPlanInAi: [id: string]
  editPlanInSketch: [id: string]
  removePlan: [id: string]
  selectModel: [id: string]
  removeModel: [id: string]
  switchTab: [tab: FloorplanModalTab]
}>()

const localModels = useLocalModels()
const customPlans = computed(() => listCustomFloorplans())
const totalCount = computed(() => customPlans.value.length + localModels.models.value.length)
const pendingDelete = shallowRef<string | null>(null)

function downloadPlan(plan: CustomFloorplanDocument) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(plan, null, 2)], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `${plan.name}.json`
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function handleRemovePlan(id: string) {
  if (pendingDelete.value !== id) {
    pendingDelete.value = id
    return
  }
  pendingDelete.value = null
  removeCustomFloorplan(id)
  emit('removePlan', id)
}

async function handleRemoveModel(id: string) {
  if (pendingDelete.value !== id) {
    pendingDelete.value = id
    return
  }
  pendingDelete.value = null
  await localModels.removeModel(id)
  emit('removeModel', id)
}
</script>

<template>
  <div class="local-library">
    <div class="local-library__banner">
      <span class="i-carbon-laptop" />
      <span>所有自建与上传的小家仅保存在当前浏览器（暂不同步云端），建议定期下载备份。</span>
    </div>

    <div v-if="!totalCount" class="local-library__empty">
      <span class="i-carbon-home" />
      <strong>还没有自己的本机小家</strong>
      <p>可以用 AI 结合描述/户型图生成、手绘临摹平面图，或直接上传一个 `.glb` 3D 模型。</p>
      <div class="local-library__empty-actions">
        <button type="button" class="ui-btn ui-btn--primary" @click="emit('switchTab', 'ai')">AI 制作户型</button>
        <button type="button" class="ui-btn" @click="emit('switchTab', 'sketch')">2D 手绘 / 临摹</button>
        <button type="button" class="ui-btn" @click="emit('switchTab', 'model')">上传 3D 模型</button>
      </div>
    </div>

    <div v-else class="local-library__grid">
      <article
        v-for="entry in customPlans"
        :key="entry.plan.id"
        class="local-library__card"
        :data-active="!activeModelId && entry.plan.id === activeTemplateId"
      >
        <div class="local-library__thumb">
          <FloorplanPreviewSvg :plan="entry.plan" compact />
          <span class="local-library__kind">户型 JSON</span>
        </div>
        <div class="local-library__body">
          <strong>{{ entry.plan.name }}</strong>
          <small>{{ entry.plan.rooms.length }} 室 · {{ entry.plan.width / 100 }} × {{ entry.plan.height / 100 }} m</small>
        </div>
        <footer class="local-library__actions">
          <button type="button" class="ui-btn ui-btn--sm ui-btn--primary" @click="emit('selectPlan', entry.plan.id, entry.plan.name)">
            查看 3D
          </button>
          <button v-if="canEditPlanInSketch(entry.plan)" type="button" class="ui-btn ui-btn--sm" @click="emit('editPlanInSketch', entry.plan.id)">
            2D 微调
          </button>
          <button type="button" class="ui-btn ui-btn--sm" @click="emit('editPlanInAi', entry.plan.id)">
            AI / JSON
          </button>
          <button type="button" class="ui-btn ui-btn--sm" title="下载 JSON" aria-label="下载 JSON" @click="downloadPlan(entry.plan)">
            <span class="i-carbon-download" />
          </button>
          <button
            type="button"
            class="ui-btn ui-btn--sm"
            :class="{ 'is-danger': pendingDelete === entry.plan.id }"
            :title="pendingDelete === entry.plan.id ? '再点一次删除' : '删除户型'"
            @click="handleRemovePlan(entry.plan.id)"
          >
            <span class="i-carbon-trash-can" />{{ pendingDelete === entry.plan.id ? '确认' : '' }}
          </button>
        </footer>
      </article>

      <article
        v-for="model in localModels.models.value"
        :key="model.id"
        class="local-library__card"
        :data-active="model.id === activeModelId"
      >
        <div class="local-library__thumb local-library__thumb--model">
          <span class="i-carbon-cube" />
          <span class="local-library__kind">3D 模型 · {{ model.format.toUpperCase() }}</span>
        </div>
        <div class="local-library__body">
          <strong>{{ model.name }}</strong>
          <small>{{ model.fileName }} · {{ formatFileSize(model.sizeBytes) }}</small>
        </div>
        <footer class="local-library__actions">
          <button type="button" class="ui-btn ui-btn--sm ui-btn--primary" @click="emit('selectModel', model.id)">
            查看 3D
          </button>
          <button type="button" class="ui-btn ui-btn--sm" title="下载模型" aria-label="下载模型" @click="localModels.downloadModel(model.id)">
            <span class="i-carbon-download" />
          </button>
          <button
            type="button"
            class="ui-btn ui-btn--sm"
            :class="{ 'is-danger': pendingDelete === model.id }"
            :title="pendingDelete === model.id ? '再点一次删除' : '删除模型'"
            @click="handleRemoveModel(model.id)"
          >
            <span class="i-carbon-trash-can" />{{ pendingDelete === model.id ? '确认' : '' }}
          </button>
        </footer>
      </article>
    </div>
  </div>
</template>

<style scoped>
.local-library {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
  gap: 12px;
  min-height: 0;
  overflow: auto;
  padding: 2px;
}

.local-library__banner {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 9px 12px;
  border: 1px solid var(--brand-line);
  border-radius: 12px;
  background: var(--brand-glass-sunken);
  color: var(--brand-muted);
  font-size: 12px;
}

.local-library__empty {
  display: grid;
  place-content: center;
  justify-items: center;
  gap: 8px;
  padding: 32px 16px;
  border: 1px dashed var(--brand-outline);
  border-radius: 16px;
  text-align: center;
}

.local-library__empty > span {
  font-size: 36px;
  color: var(--brand-primary);
}

.local-library__empty p {
  margin: 0;
  max-width: 420px;
  color: var(--brand-muted);
  font-size: 12px;
}

.local-library__empty-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px;
  margin-top: 6px;
}

.local-library__grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
  gap: 12px;
  align-content: start;
}

.local-library__card {
  display: grid;
  gap: 10px;
  padding: 12px;
  border: 1px solid var(--brand-line);
  border-radius: 16px;
  background: var(--brand-glass);
}

.local-library__card[data-active="true"] {
  border-color: var(--brand-primary);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--brand-primary) 16%, transparent);
}

.local-library__thumb {
  position: relative;
  height: 126px;
  padding: 8px;
  border-radius: 11px;
  background: var(--brand-glass-sunken);
}

.local-library__thumb--model {
  display: grid;
  place-items: center;
  color: var(--brand-primary);
}

.local-library__thumb--model > span:first-child {
  font-size: 40px;
}

.local-library__kind {
  position: absolute;
  top: 8px;
  right: 8px;
  padding: 3px 8px;
  border-radius: 999px;
  background: var(--brand-glass-strong);
  color: var(--brand-muted);
  font-size: 10px;
  font-weight: 700;
}

.local-library__body {
  display: grid;
  gap: 2px;
}

.local-library__body strong,
.local-library__body small {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.local-library__body small {
  color: var(--brand-muted);
  font-size: 11px;
}

.local-library__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.ui-btn.is-danger {
  border-color: var(--tone-danger);
  color: var(--tone-danger);
}
</style>
