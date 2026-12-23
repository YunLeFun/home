<script setup lang="ts">
import { computed, nextTick, onUnmounted, shallowRef, useTemplateRef, watch } from 'vue'
import { useLocalModels } from '~/composables/local-models'
import type { FloorplanModalTab, HomeTemplateId } from '~/types'
import { listCustomFloorplans } from '~/utils/floorplan-registry'
import HomeAiCreator from './HomeAiCreator.vue'
import HomeLocalLibrary from './HomeLocalLibrary.vue'
import HomeModelUploader from './HomeModelUploader.vue'
import HomeSketch from './HomeSketch.vue'

const props = defineProps<{
  open: boolean
  activeTemplateId: HomeTemplateId
  activeModelId?: string | null
  initialTab?: FloorplanModalTab
  initialDraftJson?: string
}>()

const emit = defineEmits<{
  close: []
  applied: [templateId: HomeTemplateId, name: string, receipt?: string]
  removed: [templateId: string]
  selectModel: [modelId: string]
  removedModel: [modelId: string]
}>()

const localModels = useLocalModels()
const tab = shallowRef<FloorplanModalTab>('ai')
const draftSeed = shallowRef('')
const sketchTargetId = shallowRef('')
const pendingModelFile = shallowRef<File | null>(null)
const aiCreator = useTemplateRef<InstanceType<typeof HomeAiCreator>>('aiCreator')

const customPlans = computed(() => listCustomFloorplans())
const savedCount = computed(() => customPlans.value.length + localModels.models.value.length)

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
  if (isOpen) {
    tab.value = props.initialTab ?? 'ai'
    draftSeed.value = props.initialDraftJson ?? ''
    sketchTargetId.value = props.activeTemplateId
    pendingModelFile.value = null
  }
}, { immediate: true })

onUnmounted(() => {
  if (typeof window !== 'undefined')
    window.removeEventListener('keydown', onKeydown)
})

function selectCustom(id: string, name: string, receipt?: string) {
  emit('applied', id, name, receipt)
  emit('close')
}

function handleModelSelected(modelId: string) {
  emit('selectModel', modelId)
  emit('close')
}

function openSketchForPlan(id: string) {
  try {
    localStorage.removeItem(`yun-home:drawing:v1:${id}`)
  }
  catch {
    // Ignore storage access restrictions in private windows.
  }
  sketchTargetId.value = id
  tab.value = 'sketch'
}

function openAiForPlan(id: string) {
  const entry = customPlans.value.find(item => item.plan.id === id)
  if (!entry)
    return
  draftSeed.value = JSON.stringify(entry.plan, null, 2)
  tab.value = 'ai'
}

async function onModalDrop(event: DragEvent) {
  const file = event.dataTransfer?.files?.[0]
  if (!file)
    return
  const lower = file.name.toLowerCase()
  if (lower.endsWith('.glb') || lower.endsWith('.gltf')) {
    tab.value = 'model'
    pendingModelFile.value = file
    return
  }
  if (lower.endsWith('.json') || file.type === 'application/json') {
    try {
      const text = await file.text()
      tab.value = 'ai'
      draftSeed.value = text
      await nextTick()
      aiCreator.value?.loadDraftText(text)
    }
    catch {
      // Ignore unreadable drops.
    }
  }
}
</script>

<template>
  <Teleport to="body">
    <Transition name="floorplan-modal">
      <div v-if="open" class="floorplan-backdrop" role="dialog" aria-modal="true" aria-label="制作与管理小家" @click.self="emit('close')">
        <section class="floorplan-dialog workshop" @dragover.prevent @drop.prevent="onModalDrop">
          <header class="floorplan-dialog__head">
            <div class="floorplan-tabs" role="tablist" aria-label="制作小家方式">
              <button type="button" role="tab" :aria-selected="tab === 'ai'" :aria-pressed="tab === 'ai'" @click="tab = 'ai'">
                AI 制作 / JSON
              </button>
              <button type="button" role="tab" :aria-selected="tab === 'sketch'" :aria-pressed="tab === 'sketch'" @click="tab = 'sketch'">
                画户型 / 临摹
              </button>
              <button type="button" role="tab" :aria-selected="tab === 'model'" :aria-pressed="tab === 'model'" @click="tab = 'model'">
                上传 3D 模型
              </button>
              <button type="button" role="tab" :aria-selected="tab === 'library'" :aria-pressed="tab === 'library'" @click="tab = 'library'">
                我的小家<small v-if="savedCount">{{ savedCount }}</small>
              </button>
            </div>
            <div class="floorplan-head-right">
              <span class="floorplan-local-badge" title="所有自定义户型、3D 模型与 AI Key 仅存当前浏览器">仅存本机</span>
              <button type="button" class="ui-btn ui-btn--sm floorplan-close" aria-label="关闭" @click="emit('close')">
                <span class="i-carbon-close" />
              </button>
            </div>
          </header>

          <HomeAiCreator
            v-if="tab === 'ai'"
            ref="aiCreator"
            :active-template-id="activeTemplateId"
            :initial-draft="draftSeed"
            @applied="(id, name) => selectCustom(id, name)"
            @open-in-sketch="openSketchForPlan"
          />
          <HomeSketch
            v-else-if="tab === 'sketch'"
            :plans="customPlans.map(p => p.plan)"
            :active="sketchTargetId || activeTemplateId"
            @apply="selectCustom"
          />
          <HomeModelUploader
            v-else-if="tab === 'model'"
            :active-model-id="activeModelId ?? null"
            :pending-file="pendingModelFile"
            @selected="handleModelSelected"
            @removed="emit('removedModel', $event)"
            @consumed-pending-file="pendingModelFile = null"
          />
          <HomeLocalLibrary
            v-else
            :active-template-id="activeTemplateId"
            :active-model-id="activeModelId ?? null"
            @select-plan="selectCustom"
            @edit-plan-in-ai="openAiForPlan"
            @edit-plan-in-sketch="openSketchForPlan"
            @remove-plan="emit('removed', $event)"
            @select-model="handleModelSelected"
            @remove-model="emit('removedModel', $event)"
            @switch-tab="tab = $event"
          />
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
  padding: 18px;
  background: rgba(15, 23, 42, 0.38);
  backdrop-filter: blur(8px);
}

.floorplan-dialog {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  grid-template-rows: auto minmax(0, 1fr);
  gap: 14px;
  width: min(1100px, 100%);
  height: min(820px, 100dvh - 36px);
  padding: 18px 22px;
  border: 1px solid var(--brand-line);
  border-radius: 22px;
  background: var(--brand-glass-strong);
  box-shadow: var(--shadow-lg);
  color: var(--brand-ink);
  backdrop-filter: blur(20px);
}

.floorplan-dialog__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  padding-bottom: 4px;
  border-bottom: 1px solid var(--brand-line);
}

.floorplan-tabs {
  display: flex;
  align-items: center;
  gap: 18px;
  overflow-x: auto;
  scrollbar-width: none;
}

.floorplan-tabs button {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 0;
  border: 0;
  background: none;
  color: var(--brand-muted);
  font: inherit;
  font-size: 14px;
  font-weight: 650;
  white-space: nowrap;
  cursor: pointer;
}

.floorplan-tabs button[aria-pressed="true"] {
  color: var(--brand-primary);
  box-shadow: 0 2px var(--brand-primary);
}

.floorplan-tabs small {
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--brand-glass-sunken);
  color: var(--brand-muted);
  font-size: 11px;
}

.floorplan-tabs button[aria-pressed="true"] small {
  background: color-mix(in srgb, var(--brand-primary) 14%, transparent);
  color: var(--brand-primary);
}

.floorplan-head-right {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: none;
}

.floorplan-local-badge {
  padding: 4px 10px;
  border: 1px solid var(--brand-line);
  border-radius: 999px;
  background: var(--brand-glass-sunken);
  color: var(--brand-muted);
  font-size: 11px;
  font-weight: 650;
}

.floorplan-close {
  flex: none;
  width: 34px;
  padding: 0;
}

.floorplan-modal-enter-active,
.floorplan-modal-leave-active {
  transition: opacity var(--dur-2) ease;
}

.floorplan-modal-enter-from,
.floorplan-modal-leave-to {
  opacity: 0;
}

@media (max-width: 720px) {
  .floorplan-backdrop {
    padding: 0;
    align-items: end;
  }

  .floorplan-dialog.workshop {
    width: 100%;
    height: calc(100dvh - max(12px, var(--safe-top, 0px)));
    max-height: none;
    border-radius: 22px 22px 0 0;
    padding: 12px 12px calc(12px + var(--safe-bottom, 0px));
    gap: 8px;
  }

  .floorplan-dialog__head {
    gap: 8px;
  }

  .floorplan-tabs {
    gap: 14px;
    padding-right: 16px;
    -webkit-overflow-scrolling: touch;
    mask-image: linear-gradient(90deg, #000 0%, #000 calc(100% - 18px), transparent 100%);
  }

  .floorplan-tabs button {
    min-height: 36px;
    font-size: 13px;
  }

  .floorplan-local-badge {
    display: none;
  }
}
</style>
