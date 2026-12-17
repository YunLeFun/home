<script setup lang="ts">
import { computed } from 'vue'
import type { PlanWall } from '~/constants/scene3d'
import { FURNITURE_KINDS } from '~/constants/furniture'
import type { CustomFloorplanDocument, HomePoint } from '~/types'

const props = defineProps<{
  plan: CustomFloorplanDocument
  compact?: boolean
}>()

const viewBox = computed(() => {
  const pad = props.compact ? 24 : Math.max(44, Math.round(Math.max(props.plan.width, props.plan.height) * 0.06))
  return `${-pad} ${-pad} ${props.plan.width + pad * 2} ${props.plan.height + pad * 2}`
})

function roomPoints(room: CustomFloorplanDocument['rooms'][number]): string {
  if (room.outline && room.outline.length >= 3)
    return room.outline.map(point => `${point.x},${point.y}`).join(' ')
  return `${room.x},${room.y} ${room.x + room.width},${room.y} ${room.x + room.width},${room.y + room.height} ${room.x},${room.y + room.height}`
}

function roomFill(room: CustomFloorplanDocument['rooms'][number]): string {
  if (room.tiled)
    return 'rgba(204, 240, 232, 0.88)'
  if (room.accent === 'sky')
    return 'rgba(232, 241, 251, 0.88)'
  if (room.accent === 'clay')
    return 'rgba(252, 239, 226, 0.88)'
  return 'rgba(251, 247, 240, 0.92)'
}

interface WallSegment {
  x1: number
  y1: number
  x2: number
  y2: number
  kind: NonNullable<PlanWall['height']>
}

function splitWallByOpenings(a: HomePoint, b: HomePoint, openings: PlanWall['openings'], kind: NonNullable<PlanWall['height']>): WallSegment[] {
  const length = Math.hypot(b.x - a.x, b.y - a.y)
  if (length <= 0.1)
    return []
  if (!openings || openings.length === 0)
    return [{ x1: a.x, y1: a.y, x2: b.x, y2: b.y, kind }]

  const sorted = [...openings]
    .map(gap => ({ start: Math.max(0, gap.at), end: Math.min(length, gap.at + gap.width) }))
    .filter(gap => gap.end > gap.start)
    .sort((left, right) => left.start - right.start)

  const segments: WallSegment[] = []
  let cursor = 0
  const pointAt = (dist: number) => ({
    x: a.x + ((b.x - a.x) * dist) / length,
    y: a.y + ((b.y - a.y) * dist) / length,
  })

  for (const gap of sorted) {
    if (gap.start > cursor + 0.5) {
      const p0 = pointAt(cursor)
      const p1 = pointAt(gap.start)
      segments.push({ x1: p0.x, y1: p0.y, x2: p1.x, y2: p1.y, kind })
    }
    cursor = Math.max(cursor, gap.end)
  }

  if (cursor < length - 0.5) {
    const p0 = pointAt(cursor)
    const p1 = pointAt(length)
    segments.push({ x1: p0.x, y1: p0.y, x2: p1.x, y2: p1.y, kind })
  }

  return segments
}

const walls = computed<WallSegment[]>(() => {
  const list = props.plan.walls ?? []
  const segments: WallSegment[] = []
  for (const wall of list) {
    const kind = wall.height ?? 'full'
    if (wall.points.length === 2) {
      segments.push(...splitWallByOpenings(wall.points[0]!, wall.points[1]!, wall.openings, kind))
      continue
    }
    for (let index = 0; index < wall.points.length - 1; index += 1) {
      const a = wall.points[index]!
      const b = wall.points[index + 1]!
      segments.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y, kind })
    }
  }
  return segments
})

const furnitureItems = computed(() => {
  return (props.plan.furniture ?? []).map((item) => {
    const info = FURNITURE_KINDS[item.kind]
    const w = (item.w ?? info.size.w) * 100
    const d = (item.d ?? info.size.d) * 100
    const cx = item.planX ?? (item.x ?? 0) * 100 + props.plan.width / 2
    const cy = item.planY ?? (item.z ?? 0) * 100 + props.plan.height / 2
    const rot = -(item.rotation ?? 0)
    return {
      id: item.id,
      kind: item.kind,
      label: info.name,
      cx,
      cy,
      w,
      d,
      rot,
      isFlat: item.kind === 'rug',
      isWindow: item.kind === 'window',
    }
  })
})
</script>

<template>
  <svg
    class="floorplan-preview-svg"
    :class="{ 'is-compact': compact }"
    :viewBox="viewBox"
    preserveAspectRatio="xMidYMid meet"
    role="img"
    :aria-label="`${plan.name} 平面预览`"
  >
    <g v-for="room in plan.rooms" :key="room.id">
      <polygon
        :points="roomPoints(room)"
        :fill="roomFill(room)"
        stroke="#8aa4ba"
        :stroke-width="compact ? 6 : 4"
      />
    </g>

    <g v-for="item in furnitureItems" :key="item.id" :transform="`translate(${item.cx} ${item.cy}) rotate(${item.rot})`">
      <rect
        :x="-item.w / 2"
        :y="-item.d / 2"
        :width="item.w"
        :height="item.d"
        :rx="item.isFlat ? 6 : 4"
        :fill="item.isWindow ? '#8ed4fb' : item.isFlat ? 'rgba(222, 200, 168, 0.42)' : 'rgba(255, 255, 255, 0.88)'"
        :stroke="item.isWindow ? '#2c8ac4' : '#769ab2'"
        :stroke-width="compact ? 3 : 2"
      />
      <text
        v-if="!compact && !item.isFlat && !item.isWindow && item.w >= 40 && item.d >= 30"
        y="4"
        :font-size="Math.min(18, Math.max(10, Math.min(item.w / (item.label.length + 0.6), item.d * 0.45)))"
        fill="#47657d"
        text-anchor="middle"
        dominant-baseline="central"
      >
        {{ item.label }}
      </text>
    </g>

    <g v-for="(wall, index) in walls" :key="index">
      <line
        :x1="wall.x1"
        :y1="wall.y1"
        :x2="wall.x2"
        :y2="wall.y2"
        :stroke="wall.kind === 'rail' ? '#3b82f6' : wall.kind === 'cut' ? '#5e7990' : '#263f56'"
        :stroke-width="wall.kind === 'full' ? (compact ? 14 : 11) : (compact ? 9 : 7)"
        stroke-linecap="round"
      />
    </g>

    <g v-if="!compact" class="floorplan-preview-svg__labels">
      <g v-for="room in plan.rooms" :key="`label-${room.id}`">
        <text
          :x="room.x + room.width / 2"
          :y="room.y + room.height / 2 - 8"
          :font-size="Math.max(16, Math.min(32, room.width / ((room.shortName || room.name).length + 1.4)))"
          text-anchor="middle"
          dominant-baseline="central"
        >
          {{ room.shortName || room.name }}
        </text>
        <text
          class="floorplan-preview-svg__dims"
          :x="room.x + room.width / 2"
          :y="room.y + room.height / 2 + 16"
          :font-size="Math.max(11, Math.min(18, room.width / 7.5))"
          text-anchor="middle"
          dominant-baseline="central"
        >
          {{ (room.width / 100).toFixed(1) }}×{{ (room.height / 100).toFixed(1) }}m
        </text>
      </g>
    </g>
  </svg>
</template>

<style scoped>
.floorplan-preview-svg {
  display: block;
  width: 100%;
  height: 100%;
}

.floorplan-preview-svg__labels text {
  fill: #1b3650;
  font-weight: 700;
  paint-order: stroke;
  stroke: rgba(255, 255, 255, 0.85);
  stroke-width: 5;
  stroke-linejoin: round;
  pointer-events: none;
}

.floorplan-preview-svg__labels .floorplan-preview-svg__dims {
  fill: #516f88;
  font-weight: 600;
  stroke-width: 4;
}
</style>
