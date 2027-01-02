<script setup lang="ts">
import { computed } from 'vue'
import type { ScenePhase } from '~/composables/scene-time'
import type { HomeTemplate } from '~/types'
import { isBuiltInHomeTemplateId } from '~/utils/floorplan-registry'

const props = defineProps<{
  template: HomeTemplate
  phase: ScenePhase
  /** Room to centre on where the frame is narrower than the poster. */
  activeRoomId: string | null
  /** Shown because 3D cannot run here, not just while it starts. */
  fallback?: boolean
  canRetry?: boolean
}>()
const emit = defineEmits<{ retry: [] }>()

// Posters are exported from the 3D diorama by `pnpm scene:posters`.
const variant = computed(() => props.phase === 'night' ? 'night' : 'day')
const isBuiltIn = computed(() => isBuiltInHomeTemplateId(props.template.id))
const source = (width: number) => `/scene/${props.template.id}-${variant.value}-${width}.webp`
const focus = computed(() => {
  const room = props.template.rooms.find(item => item.id === props.activeRoomId)
  return room ? (room.x + room.width / 2) / props.template.width : 0.5
})

const planViewBox = computed(() => {
  const pad = Math.max(48, Math.round(Math.max(props.template.width, props.template.height) * 0.1))
  return `${-pad} ${-pad} ${props.template.width + pad * 2} ${props.template.height + pad * 2}`
})

const planRooms = computed(() => props.template.rooms.map((room, index) => ({
  ...room,
  active: room.id === props.activeRoomId,
  cx: room.x + room.width / 2,
  cy: room.y + room.height / 2,
  tone: index % 3,
  fontSize: Math.max(22, Math.min(44, Math.min(room.width, room.height) * 0.16)),
})))
</script>

<template>
  <figure class="home-poster home-sky" :data-phase="phase" :data-fallback="fallback" :data-custom="!isBuiltIn">
    <img
      v-if="isBuiltIn"
      class="home-poster__image"
      :class="{ 'is-overview': template.id === 'my-home' && !activeRoomId }"
      :src="source(1600)"
      :srcset="`${source(800)} 800w, ${source(1600)} 1600w`"
      sizes="(max-width: 720px) 200vw, min(100vw, 1600px)"
      :style="{ objectPosition: `${(focus * 100).toFixed(1)}% 50%` }"
      :alt="`${template.name}立体家园预览`"
      fetchpriority="high"
      decoding="async"
    >
    <div v-else class="home-poster__blueprint" role="img" :aria-label="`${template.name}自定义户型平面预览`">
      <svg class="home-poster__plan" :viewBox="planViewBox" preserveAspectRatio="xMidYMid meet">
        <g v-for="room in planRooms" :key="room.id">
          <rect
            class="home-poster__room"
            :data-tone="room.tone"
            :data-active="room.active"
            :x="room.x"
            :y="room.y"
            :width="room.width"
            :height="room.height"
            rx="10"
          />
          <text
            class="home-poster__label"
            :data-active="room.active"
            :x="room.cx"
            :y="room.cy"
            :font-size="room.fontSize"
            text-anchor="middle"
            dominant-baseline="central"
          >
            {{ room.shortName || room.name }}
          </text>
        </g>
      </svg>
      <span class="home-poster__badge">{{ template.name }} · {{ template.rooms.length }} 室</span>
    </div>
    <figcaption v-if="fallback" class="home-poster__caption">
      <span class="i-carbon-image" />
      <span>{{ canRetry ? '3D 场景暂不可用' : '当前显示家园预览，可切换户型' }}</span>
      <button v-if="canRetry" type="button" @click="emit('retry')">重试 3D</button>
    </figcaption>
  </figure>
</template>

<style scoped>
.home-poster {
  position: relative;
  overflow: hidden;
  width: 100%;
  margin: 0 auto;
  aspect-ratio: 2 / 1;
  border: 1px solid var(--brand-line);
  border-radius: var(--ylf-radius-xl);
  box-shadow: var(--shadow-lg), inset 0 1px var(--brand-highlight);
}

.home-poster__image {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  user-select: none;
}

.home-poster__blueprint {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  padding: 24px 36px 42px;
  background-image:
    radial-gradient(circle at 20% 18%, rgba(59, 130, 246, 0.14), transparent 52%),
    linear-gradient(to right, rgba(148, 163, 184, 0.14) 1px, transparent 1px),
    linear-gradient(to bottom, rgba(148, 163, 184, 0.14) 1px, transparent 1px);
  background-size: 100% 100%, 28px 28px, 28px 28px;
}

.home-poster__plan {
  width: 100%;
  height: 100%;
  max-width: 820px;
  filter: drop-shadow(0 12px 26px rgba(15, 23, 42, 0.12));
}

.home-poster__room {
  fill: rgba(255, 255, 255, 0.78);
  stroke: rgba(37, 99, 235, 0.45);
  stroke-width: 10;
  transition: fill var(--dur-2) ease, stroke var(--dur-2) ease;
}

.home-poster__room[data-tone="1"] { fill: rgba(236, 246, 255, 0.84); }
.home-poster__room[data-tone="2"] { fill: rgba(254, 244, 232, 0.84); }
.home-poster__room[data-active="true"] {
  fill: rgba(219, 234, 254, 0.94);
  stroke: var(--brand-primary);
  stroke-width: 14;
}

.home-poster[data-phase="night"] .home-poster__room {
  fill: rgba(30, 41, 59, 0.78);
  stroke: rgba(96, 165, 250, 0.48);
}

.home-poster[data-phase="night"] .home-poster__room[data-active="true"] {
  fill: rgba(37, 99, 235, 0.34);
  stroke: #93c5fd;
}

.home-poster__label {
  fill: var(--brand-ink);
  font-weight: 700;
  user-select: none;
}

.home-poster__label[data-active="true"] {
  fill: var(--brand-primary);
}

.home-poster[data-phase="night"] .home-poster__label {
  fill: #e2e8f0;
}

.home-poster__badge {
  position: absolute;
  top: 14px;
  left: 16px;
  padding: 5px 11px;
  border: 1px solid var(--brand-line);
  border-radius: 999px;
  background: var(--brand-glass-strong);
  color: var(--brand-muted);
  font-size: 11px;
  font-weight: 700;
  backdrop-filter: blur(10px);
}

.home-poster__caption {
  position: absolute;
  bottom: 12px;
  left: 50%;
  display: flex;
  align-items: center;
  gap: 7px;
  width: max-content;
  max-width: calc(100% - 24px);
  padding: 7px 12px;
  border: 1px solid var(--brand-line);
  border-radius: 999px;
  background: var(--brand-glass-strong);
  box-shadow: var(--shadow-sm);
  color: var(--brand-ink);
  font-size: 11px;
  font-weight: 650;
  translate: -50% 0;
  backdrop-filter: blur(12px);
}

.home-poster__caption > span:first-child { flex: none; font-size: 14px; }
.home-poster__caption button {
  flex: none;
  padding: 8px 12px;
  border-radius: 999px;
  background: var(--brand-primary);
  color: var(--ylf-c-text-on-accent);
  cursor: pointer;
}

@media (max-width: 720px) {
  .home-poster { max-height: max(340px, 100dvh - 300px); aspect-ratio: 1 / 1; border-radius: 24px; }
  .home-poster__caption { border-radius: 14px; }
}

</style>
