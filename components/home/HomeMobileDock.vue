<script setup lang="ts">
import { computed, useTemplateRef, watch } from 'vue'
import { useSlidingPill } from '~/composables/sliding-pill'
import type { HomeSheet, MobilePanel } from '~/utils/home-navigation'
import { availablePanels } from '~/utils/home-navigation'

const props = defineProps<{
  active: HomeSheet
  lights: boolean
  footprints: boolean
}>()

const emit = defineEmits<{ toggle: [panel: MobilePanel] }>()
const visible = computed(() => availablePanels(props.lights, props.footprints))
const dock = useTemplateRef('dock')
const { measure, style, dragging } = useSlidingPill(dock)
watch([visible, () => props.active], measure, { flush: 'post' })
</script>

<template>
  <nav ref="dock" class="mobile-dock" :class="{ 'is-sliding': dragging }" aria-label="家园快捷面板">
    <button
      v-for="tab in visible"
      :key="tab.id"
      type="button"
      :aria-pressed="active === tab.id"
      :aria-expanded="active === tab.id"
      :aria-controls="tab.id === 'footprints' ? 'home-footprints' : 'house-hub'"
      @click="emit('toggle', tab.id)"
    >
      <svg viewBox="0 0 24 24" width="25" height="25" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round" stroke-linecap="round" fill="none" aria-hidden="true">
        <g v-if="tab.id === 'devices'">
          <rect x="2" y="9" width="7.5" height="12.5" rx="1.6" />
          <path d="M7.5 6V4.5A1.5 1.5 0 0 1 9 3h11.5A1.5 1.5 0 0 1 22 4.5v9a1.5 1.5 0 0 1-1.5 1.5h-8m3 0v4m-3 0h6" />
        </g>
        <path v-else-if="tab.id === 'lights'" d="M9 16.7c0-2.7-3-3-3-7a6 6 0 0 1 12 0c0 4-3 4.3-3 7zM9.5 19.5h5M11 22h2M12 1V.5M4 3l1 1M2 10h1.4M20 3l-1 1M22 10h-1.4" />
        <g v-else>
          <circle cx="12" cy="12" r="9.5" />
          <path d="M12 6.5V12l3.8 2.5" />
        </g>
      </svg>
      <span>{{ tab.title }}</span>
    </button>
    <Transition name="dock-lens">
      <span v-if="style" class="mobile-dock__indicator" :style="style" aria-hidden="true" />
    </Transition>
  </nav>
</template>
