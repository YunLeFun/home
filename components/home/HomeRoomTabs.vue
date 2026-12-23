<script setup lang="ts">
import type { DevicePlacement, HomeRoom } from '~/types'
import { computed, onMounted, shallowRef, watch } from 'vue'

const props = defineProps<{
  rooms: HomeRoom[]
  placements: DevicePlacement[]
  activeRoomId: string | null
  overview: boolean
  handDrawn?: boolean
  navigationOnly?: boolean
}>()

const emit = defineEmits<{
  selectOverview: []
  selectRoom: [roomId: string]
}>()

const deviceCountByRoom = computed(() => props.placements.reduce<Record<string, number>>((counts, placement) => {
  if (placement.roomId)
    counts[placement.roomId] = (counts[placement.roomId] ?? 0) + 1
  return counts
}, {}))
const placedCount = computed(() => props.placements.filter(placement => placement.roomId).length)
const activeKey = computed(() => props.overview ? 'overview' : props.activeRoomId)

const navRef = shallowRef<HTMLElement | null>(null)
const indicator = shallowRef<{ left: number, width: number } | null>(null)

// Measure the pressed tab so the pill can spring to it.
function measure() {
  const nav = navRef.value
  const target = nav?.querySelector<HTMLElement>('button[aria-pressed="true"]')
  if (!nav || !target || target.offsetWidth === 0) {
    indicator.value = null
    return
  }
  indicator.value = { left: target.offsetLeft, width: target.offsetWidth }
  // Reveal a room selected in the scene or restored from storage without scrolling the page.
  if (target.offsetLeft < nav.scrollLeft)
    nav.scrollLeft = target.offsetLeft
  else if (target.offsetLeft + target.offsetWidth > nav.scrollLeft + nav.clientWidth)
    nav.scrollLeft = target.offsetLeft + target.offsetWidth - nav.clientWidth
}

watch([activeKey, () => props.rooms, deviceCountByRoom], measure, { flush: 'post' })
onMounted(measure)
useResizeObserver(navRef, measure)
</script>

<template>
  <nav ref="navRef" class="room-tabs" aria-label="选择房间">
    <span
      v-if="indicator"
      class="room-tabs__indicator"
      :style="{ transform: `translateX(${indicator.left}px)`, width: `${indicator.width}px` }"
      aria-hidden="true"
    />
    <button class="room-tabs__overview" :class="{ compact: !handDrawn && !navigationOnly && !overview }" type="button" :aria-pressed="overview" @click="emit('selectOverview')">
      <span class="i-carbon-grid" /><span>全屋</span><small v-if="placedCount && !navigationOnly" class="numeric">{{ placedCount }}</small>
    </button>
    <button
      v-for="room in rooms"
      :key="room.id"
      :aria-pressed="!overview && activeRoomId === room.id"
       :aria-label="navigationOnly ? room.name : `${room.name}，${deviceCountByRoom[room.id] ?? 0} 台设备`"
      :class="{ 'is-empty': !deviceCountByRoom[room.id] }"
      type="button"
      @click="emit('selectRoom', room.id)"
    >
      <span>{{ room.shortName }}</span><small v-if="placedCount && !navigationOnly" class="numeric">{{ deviceCountByRoom[room.id] ?? 0 }}</small>
    </button>
  </nav>
</template>

<style scoped>
.room-tabs {
  position: absolute;
  z-index: 9;
  top: 12px;
  width: max-content;
  max-width: calc(100% - 580px);
  overflow-x: auto;
  scrollbar-width: none;
  left: 50%;
  display: flex;
  gap: 4px;
  padding: 4px;
  border: 1px solid var(--brand-line);
  border-radius: 16px;
  background: var(--brand-glass);
  box-shadow: var(--shadow-md), inset 0 1px 0 var(--brand-highlight);
  transform: translateX(-50%);
  backdrop-filter: blur(16px) saturate(1.2);
  isolation: isolate;
}

.room-tabs__indicator {
  position: absolute;
  z-index: -1;
  top: 4px;
  bottom: 4px;
  left: 0;
  border-radius: 12px;
  background: var(--brand-primary);
  box-shadow: 0 6px 16px rgba(var(--brand-focus-rgb), 0.25);
  transition: transform var(--dur-3) var(--ease-spring), width var(--dur-3) var(--ease-spring);
}

.room-tabs button {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-width: 60px;
  min-height: 34px;
  padding: 0 11px;
  border: 0;
  border-radius: 12px;
  background: transparent;
  color: var(--brand-muted);
  font-size: 12px;
  font-weight: 650;
  cursor: pointer;
  white-space: nowrap;
  transition: color var(--dur-2) ease;
}

.room-tabs button:hover { color: var(--brand-ink); }
.room-tabs button[aria-pressed="true"] { color: var(--ylf-c-text-on-accent); }

.room-tabs small {
  display: grid;
  place-items: center;
  min-width: 17px;
  height: 17px;
  padding: 0 4px;
  border-radius: 999px;
  background: var(--brand-glass-sunken);
  color: var(--brand-muted);
  font-size: 10px;
  transition: background var(--dur-2) ease, color var(--dur-2) ease;
}

.room-tabs button[aria-pressed="true"] small {
  background: color-mix(in oklab, var(--ylf-c-text-on-accent) 18%, transparent);
  color: var(--ylf-c-text-on-accent);
}

@media (max-width: 960px) {
  .room-tabs {
    position: relative;
    top: auto;
    left: auto;
    z-index: 3;
    width: fit-content;
    max-width: 100%;
    overscroll-behavior-x: contain;
    margin: 4px auto 10px;
    transform: none;
  }
}

@media (max-width: 720px) {
  .room-tabs {
    width: 100%;
    max-width: 100%;
    margin: 0;
    padding: 4px;
    gap: 4px;
    scroll-snap-type: x proximity;
    -webkit-overflow-scrolling: touch;
  }
  .room-tabs__overview.compact { display: none !important; }
  .room-tabs button {
    min-width: auto;
    min-height: 36px;
    gap: 5px;
    padding: 0 12px;
    font-size: 13px;
    scroll-snap-align: center;
  }
  .room-tabs button.is-empty { min-width: auto; }
  .room-tabs button.is-empty small { display: none; }
}
/* The fifth home has separate time, lights and curtain controls. */
@media(min-width:961px) and (max-width:1399px) {
  .room-tabs.has-light-controls { left: calc(50% - 96px); }
}
@media(min-width:961px) and (max-width:1160px) {
  .room-tabs.has-light-controls { gap: 2px; }
  .room-tabs.has-light-controls button { min-width: 44px; gap: 4px; padding: 0 6px; }
  .room-tabs.has-light-controls button.is-empty small { display: none; }
}
@media(max-width:390px) {
  .room-tabs.has-light-controls { gap: 3px; }
  .room-tabs.has-light-controls button { min-width: auto; padding: 0 11px; gap: 4px; }
}
</style>
