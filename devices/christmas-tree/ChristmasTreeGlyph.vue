<script setup lang="ts">
import type { ChristmasTreeState } from '~/types'
import type { DeviceGlyphProps } from '../types'
import { computed } from 'vue'
import { CHRISTMAS_TREE_PALETTES } from './manifest'

const props = defineProps<DeviceGlyphProps>()

const treeState = computed<Partial<ChristmasTreeState>>(() => (
  props.state && typeof props.state === 'object' ? props.state as Partial<ChristmasTreeState> : {}
))

const palette = computed(() => {
  const id = treeState.value.palette ?? 'classic'
  return CHRISTMAS_TREE_PALETTES.find(item => item.id === id) ?? CHRISTMAS_TREE_PALETTES[0]!
})

const showTopper = computed(() => treeState.value.topper !== false)
const showSnow = computed(() => treeState.value.snowDust !== false)
const isLit = computed(() => Boolean(props.active))
const isAnimated = computed(() => isLit.value && treeState.value.lightMode !== 'warm')
const ornamentColors = computed(() => palette.value.swatches)
</script>

<template>
  <svg
    class="device-glyph christmas-tree-glyph"
    :class="{ 'is-lit': isLit, 'is-animated': isAnimated }"
    viewBox="0 0 64 64"
    role="img"
    focusable="false"
    :aria-hidden="title ? undefined : 'true'"
    data-vector-device="christmas-tree"
  >
    <title v-if="title">{{ title }}</title>
    <ellipse cx="32" cy="56" rx="18" ry="3" fill="#1d3528" opacity="0.16" />
    <rect x="28.2" y="45" width="7.6" height="6" rx="1.5" fill="#7c5234" />
    <path d="M22.5 48h19l-2.4 7a2.2 2.2 0 0 1-2.1 1.5H27a2.2 2.2 0 0 1-2.1-1.5Z" :fill="palette.id === 'frost' ? '#4d6f96' : '#b84339'" />
    <rect x="21.5" y="47" width="21" height="3.2" rx="1.6" :fill="palette.id === 'frost' ? '#7094bc' : '#d2584c'" />

    <polygon points="32,27 12.5,47.5 51.5,47.5" fill="#256644" />
    <polygon points="32,19 16.5,37.5 47.5,37.5" fill="#2f7e53" />
    <polygon points="32,11.5 21,27.5 43,27.5" fill="#3f9664" />

    <g v-if="showSnow" fill="#f7fbff" opacity="0.9">
      <path d="M24 22.8c2.6 1.5 5 1 8 0s5.4 1.5 8 0L32 11.5Z" opacity="0.45" />
      <path d="M18.6 35.1c3.2 1.8 6.4-.8 9.2.6s5.6-.8 8.4.4 5.5-.3 8.8-1L47.5 37.5 16.5 37.5Z" opacity="0.32" />
      <path d="M14.8 45.2c4 1.8 8-.8 12 .7s7.2-1 10.6.4 6.6-.4 11.4-1.2L51.5 47.5 12.5 47.5Z" opacity="0.28" />
    </g>

    <g v-if="showTopper" class="tree-star">
      <circle v-if="isLit" cx="32" cy="10.5" r="6.2" fill="#ffe184" opacity="0.38" />
      <polygon
        points="32,4.2 33.9,8.7 38.8,9.1 35.1,12.2 36.2,17 32,14.5 27.8,17 28.9,12.2 25.2,9.1 30.1,8.7"
        :fill="isLit ? '#ffd159' : '#c7bead'"
      />
    </g>

    <path
      d="M24 24.5c4.5 2.5 10.5 2.5 15-0.2M19.5 34.8c7 3.6 17 3.5 24.5-.8M16 44.5c9.2 4 21.8 3.8 31-.8"
      fill="none"
      :stroke="isLit ? '#ffe6a3' : '#96aa9d'"
      stroke-width="1.3"
      stroke-linecap="round"
      opacity="0.85"
    />

    <g class="tree-ornaments">
      <circle cx="27" cy="23.5" r="2.2" :fill="ornamentColors[0]" />
      <circle cx="36.5" cy="23" r="2" :fill="ornamentColors[1]" />
      <circle cx="23.5" cy="33.5" r="2.5" :fill="ornamentColors[1]" />
      <circle cx="32.5" cy="32.2" r="2.3" :fill="ornamentColors[2]" />
      <circle cx="40.2" cy="34" r="2.2" :fill="ornamentColors[0]" />
      <circle cx="20.5" cy="43" r="2.5" :fill="ornamentColors[2]" />
      <circle cx="30" cy="42.4" r="2.6" :fill="ornamentColors[0]" />
      <circle cx="40" cy="43.2" r="2.4" :fill="ornamentColors[1]" />
    </g>
  </svg>
</template>

<style scoped>
.christmas-tree-glyph { width: 100%; height: 100%; overflow: visible; }
.christmas-tree-glyph.is-lit .tree-star { filter: drop-shadow(0 0 3px rgba(255, 209, 89, 0.9)); }
.christmas-tree-glyph.is-lit .tree-ornaments circle { filter: drop-shadow(0 0 1.8px rgba(255, 232, 173, 0.72)); }
.christmas-tree-glyph.is-animated .tree-ornaments circle:nth-child(odd) { animation: twinkle-bulb 1.9s ease-in-out infinite; }
.christmas-tree-glyph.is-animated .tree-ornaments circle:nth-child(even) { animation: twinkle-bulb 1.9s ease-in-out 0.9s infinite; }
@keyframes twinkle-bulb {
  50% { opacity: 0.55; }
}
@media (prefers-reduced-motion: reduce) {
  .christmas-tree-glyph.is-animated .tree-ornaments circle { animation: none; }
}
</style>
