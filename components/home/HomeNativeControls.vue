<script setup lang="ts">
import type { YlfNativeBarKind, YlfNativeChange } from '@yunlefun/vue'
import YlfNativeBar from '@yunlefun/vue/components/YlfNativeBar.vue'
import YlfNativeNavigation from '@yunlefun/vue/components/YlfNativeNavigation.vue'
import YlfNativePanel from '@yunlefun/vue/components/YlfNativePanel.vue'
import { computed, useTemplateRef } from 'vue'
import { type HomeMenuAction, type HomeNavigation, type HomeTab, type HomeTool, type homeTopControls, menuAction } from '~/utils/home-navigation'
import type { PanelDeclaration } from '~/utils/home-panels'

const props = defineProps<{
  enabled: boolean
  navigation: HomeNavigation
  top: ReturnType<typeof homeTopControls>
  tools: readonly HomeTool[]
  panel: PanelDeclaration | null
}>()
const emit = defineEmits<{
  tab: [id: HomeTab]
  menu: [id: HomeMenuAction]
  bar: [kind: YlfNativeBarKind, id: string]
}>()

function selectMenu(id: string) {
  const action = menuAction(props.navigation, id)
  if (action)
    emit('menu', action)
}

function receive(event: YlfNativeChange | { kind: 'action', id: string } | { kind: 'dismiss' }) {
  const panel = props.panel
  if (panel)
    panel.receive({ ...event, panel: panel.payload.id })
}

interface Control { native: boolean }
const navigationRef = useTemplateRef<Control & { whenIdle: () => Promise<void> }>('navigationRef')
const header = useTemplateRef<Control>('header')
const segments = useTemplateRef<Control>('segments')
const toolbar = useTemplateRef<Control>('toolbar')
const sheet = useTemplateRef<Control>('sheet')

// Only hide a Web control after the host has acknowledged that particular declaration.
defineExpose({
  native: computed(() => navigationRef.value?.native === true),
  header: computed(() => header.value?.native === true),
  segments: computed(() => segments.value?.native === true),
  tools: computed(() => toolbar.value?.native === true),
  panel: computed(() => sheet.value?.native === true),
  whenIdle: () => navigationRef.value?.whenIdle(),
})
</script>

<template>
  <YlfNativeNavigation
    ref="navigationRef"
    headless
    :enabled="enabled"
    :model-value="navigation.selectedTab"
    :title="navigation.title"
    :appearance="navigation.appearance"
    :tabs="navigation.tabs"
    :menu="navigation.menu"
    @tab="emit('tab', $event)"
    @menu="selectMenu"
  >
    <template v-if="top">
      <YlfNativeBar
        ref="header" placement="top" kind="header" label="家园快捷操作"
        :items="top.header" @select="emit('bar', 'header', $event)"
      />
      <YlfNativeBar
        ref="segments" placement="top" kind="segments" label="房间"
        :items="top.segments" @select="emit('bar', 'segments', $event)"
      />
    </template>
    <YlfNativeBar
      v-if="tools.length"
      ref="toolbar" placement="bottom" kind="tools" label="场景操作"
      :items="tools" @select="emit('bar', 'tools', $event)"
    />
    <YlfNativePanel
      v-if="panel"
      ref="sheet"
      open
      :tab="panel.payload.id"
      :title="panel.payload.title"
      :subtitle="panel.payload.subtitle"
      :preferred-height="panel.payload.preferredHeight"
      :sections="panel.payload.sections"
      @action="receive({ kind: 'action', id: $event })"
      @change="receive"
      @dismiss="receive({ kind: 'dismiss' })"
    />
  </YlfNativeNavigation>
</template>
