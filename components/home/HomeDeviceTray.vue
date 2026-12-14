<script setup lang="ts">
import { computed, shallowRef } from 'vue'
import type { DeviceTone } from '~/devices/types'
import type { DeviceKind, DevicePlacement, HomeRoom } from '~/types'
import { HOME_DEVICES, HOME_DEVICE_ORDER } from '~/constants/home'

const props = defineProps<{
  placements: DevicePlacement[]
  selectedDeviceId: DeviceKind | null
  rooms: HomeRoom[]
  activeRoomId: string | null
  activeRoomName: string
  editMode: boolean
  deviceStatuses: Record<DeviceKind, string>
  activeDevices: DeviceKind[]
  deviceTones?: Partial<Record<DeviceKind, DeviceTone>>
  /** App icon motion speed of each device */
  deviceMotionSpeeds?: Partial<Record<DeviceKind, number>>
  /** Installed devices, in tray order */
  deviceIds?: DeviceKind[]
}>()

const emit = defineEmits<{
  select: [deviceId: DeviceKind]
  dragStart: [deviceId: DeviceKind, event: PointerEvent]
  dragMove: [deviceId: DeviceKind, event: PointerEvent]
  dragEnd: [deviceId: DeviceKind, event: PointerEvent]
  moveRoom: [deviceId: DeviceKind, roomId: string]
  requestEdit: []
}>()

const dragging = shallowRef<DeviceKind | null>(null)
const roomNameById = computed(() => Object.fromEntries(props.rooms.map(room => [room.id, room.name])))
const devices = computed(() => (props.deviceIds ?? HOME_DEVICE_ORDER).map((deviceId) => {
  const placement = props.placements.find(item => item.deviceId === deviceId)
  return {
    ...HOME_DEVICES[deviceId],
    placement,
    placed: Boolean(placement?.surfaceId),
    active: props.activeDevices.includes(deviceId),
    tone: props.deviceTones?.[deviceId] ?? 'idle',
    motionSpeed: props.deviceMotionSpeeds?.[deviceId] ?? 1,
    roomName: placement?.roomId ? roomNameById.value[placement.roomId] : '',
  }
}))
const unplacedDevices = computed(() => devices.value.filter(device => !device.placed))
const currentDevices = computed(() => devices.value.filter((device) => {
  if (!device.placed)
    return false
  return props.activeRoomId === null || device.placement?.roomId === props.activeRoomId
}))
const groups = computed(() => {
  if (!props.editMode)
    return [{ id: 'current', title: '', devices: currentDevices.value }]
  return [
    { id: 'unplaced', title: '待安置', devices: unplacedDevices.value },
    { id: 'current', title: props.activeRoomId ? '本房间' : '已安置', devices: currentDevices.value },
  ].filter(group => group.devices.length > 0)
})
const headingSubtitle = computed(() => {
  if (props.editMode)
    return unplacedDevices.value.length > 0 ? `${unplacedDevices.value.length} 台待安置` : '拖动设备调整位置'
  return `${currentDevices.value.length} 台设备`
})

function deviceSubtitle(device: typeof devices.value[number]) {
  if (!device.placed)
    return '待安置 · 点击后再点房间'
  if (props.editMode)
    return '可拖动调整'
  const status = props.deviceStatuses[device.id]
  return props.activeRoomId === null ? `${device.roomName} · ${status}` : status
}

function onPointerDown(deviceId: DeviceKind, placed: boolean, event: PointerEvent) {
  if (placed || event.button !== 0)
    return
  emit('select', deviceId)
  dragging.value = deviceId
  if (event.currentTarget instanceof HTMLElement)
    event.currentTarget.setPointerCapture(event.pointerId)
  emit('dragStart', deviceId, event)
}

function onPointerMove(deviceId: DeviceKind, event: PointerEvent) {
  if (dragging.value === deviceId)
    emit('dragMove', deviceId, event)
}

function onPointerUp(deviceId: DeviceKind, event: PointerEvent) {
  if (dragging.value !== deviceId)
    return
  dragging.value = null
  emit('dragEnd', deviceId, event)
}

function onRoomChange(deviceId: DeviceKind, event: Event) {
  const roomId = (event.target as HTMLSelectElement).value
  if (roomId)
    emit('moveRoom', deviceId, roomId)
}
</script>

<template>
  <aside class="device-tray" :class="{ 'is-editing': editMode }" aria-label="智能设备库">
    <div class="device-tray__heading">
      <span>{{ activeRoomName }}</span><small>{{ headingSubtitle }}</small>
    </div>

    <div v-if="groups.some(group => group.devices.length > 0)" class="device-tray__groups">
      <section v-for="group in groups" :key="group.id" class="device-tray__group" :aria-label="group.title || activeRoomName">
        <header v-if="group.title" class="device-tray__group-title">
          {{ group.title }}<small>{{ group.devices.length }}</small>
        </header>
        <TransitionGroup tag="div" name="tray-card" class="device-tray__list" appear>
          <div v-for="(device, index) in group.devices" :key="device.id" class="device-tray__card" :style="{ '--stagger': index }">
            <button
              class="device-tray__item"
              :class="{ 'is-selected': selectedDeviceId === device.id, 'is-dragging': dragging === device.id, 'is-active': device.active }"
              :data-placed="device.placed"
              :data-tone="device.tone"
              :aria-label="`${device.name}，${deviceSubtitle(device)}`"
              :aria-pressed="selectedDeviceId === device.id"
              type="button"
              @click="emit('select', device.id)"
              @pointerdown="onPointerDown(device.id, device.placed, $event)"
              @pointermove="onPointerMove(device.id, $event)"
              @pointerup="onPointerUp(device.id, $event)"
              @pointercancel="onPointerUp(device.id, $event)"
            >
              <span class="device-tray__image"><PluginIcon :icon="device.appIcon" :size="48" :active="device.active" :tone="device.tone" :speed="device.motionSpeed" /></span>
              <span class="device-tray__copy"><strong>{{ device.name }}</strong><small>{{ deviceSubtitle(device) }}</small></span>
              <span class="device-tray__badge" :class="device.active ? 'i-carbon-play-filled-alt' : device.placed ? 'i-carbon-checkmark-filled' : 'i-carbon-add-alt'" />
            </button>

            <label v-if="editMode" class="device-tray__room-select" @click.stop @pointerdown.stop>
              <span class="sr-only">设置{{ device.name }}所在房间</span>
              <span class="i-carbon-location" />
              <select :value="device.placement?.roomId ?? ''" @change="onRoomChange(device.id, $event)">
                <option value="" disabled>选择房间</option>
                <option v-for="room in rooms" :key="room.id" :value="room.id">
                  {{ room.shortName }}
                </option>
              </select>
              <span class="i-carbon-chevron-down" />
            </label>
          </div>
        </TransitionGroup>
      </section>
    </div>

    <div v-else class="device-tray__empty">
      <span class="i-carbon-cube" />
      <span><strong>这个房间还没有设备</strong><small>进入编辑模式，把已添加设备放进来</small></span>
      <button type="button" @click="emit('requestEdit')">
        安置设备
      </button>
    </div>

    <button v-if="!editMode && unplacedDevices.length" class="device-tray__unplaced" type="button" @click="emit('requestEdit')">
      <span class="i-carbon-inbox" />
      <span><strong>待安置设备</strong><small>{{ unplacedDevices.length }} 台设备等待选择房间</small></span>
      <span class="i-carbon-arrow-right" />
    </button>
  </aside>
</template>

<style scoped>
.device-tray { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 18px; margin: 0 22px 18px; padding: 12px 16px; border: 1px solid var(--brand-line); border-radius: var(--ylf-radius-xl); background: var(--brand-glass); box-shadow: var(--shadow-md), inset 0 1px 0 var(--brand-highlight); backdrop-filter: blur(20px) saturate(1.2); }
.device-tray__heading { display: grid; gap: 2px; min-width: 84px; padding-left: 4px; }
.device-tray__heading span { font-size: 14px; font-weight: 750; letter-spacing: -0.01em; }
.device-tray__heading small { color: var(--brand-muted); font-size: 10px; white-space: nowrap; }
.device-tray__groups { display: flex; align-items: stretch; gap: 14px; min-width: 0; overflow-x: auto; padding: 4px 2px; scrollbar-width: none; }
.device-tray__group { flex: none; display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; gap: 8px; min-width: 0; }
.device-tray__group + .device-tray__group { padding-left: 14px; border-left: 1px solid var(--brand-line); }
.device-tray__group-title { display: grid; justify-items: center; gap: 4px; color: var(--brand-muted); font-size: 9px; font-weight: 700; white-space: nowrap; }
.device-tray__group-title small { display: grid; place-items: center; width: 18px; height: 18px; border-radius: 50%; background: var(--brand-glass-sunken); color: var(--brand-ink); font-size: 8px; }
.device-tray__list { display: flex; gap: 9px; min-width: 0; }
.device-tray__card { position: relative; flex: 0 0 clamp(166px, 13.4vw, 204px); min-width: 0; }

.device-tray__item {
  --item-tone: var(--tone-active);
  position: relative;
  display: grid;
  grid-template-columns: 50px 1fr auto;
  align-items: center;
  gap: 9px;
  width: 100%;
  min-width: 0;
  height: 64px;
  overflow: hidden;
  padding: 6px 9px;
  border: 1px solid transparent;
  border-radius: 18px;
  background: color-mix(in srgb, var(--brand-glass-sunken) 65%, transparent);
  color: var(--brand-ink);
  text-align: left;
  cursor: pointer;
  transition: border-color var(--dur-2) ease, background var(--dur-2) ease, transform var(--dur-3) var(--ease-spring), box-shadow var(--dur-2) ease;
}

.device-tray__item[data-placed="false"] { touch-action: none; }
.device-tray__item[data-tone="cool"] { --item-tone: var(--tone-cool); }
.device-tray__item[data-tone="heat"] { --item-tone: var(--tone-heat); }
.device-tray__item[data-tone="warm"] { --item-tone: var(--tone-warm); }
.device-tray__item:hover { transform: translateY(-3px); box-shadow: var(--shadow-md); background: var(--brand-glass-strong); }
.device-tray__item:active { transform: scale(0.97); }
.device-tray__item.is-selected { border-color: var(--brand-line-strong); background: var(--brand-glass-strong); box-shadow: var(--shadow-sm); }
.device-tray__item.is-active { background: linear-gradient(120deg, color-mix(in oklab, var(--item-tone) 14%, var(--brand-glass-strong)), var(--brand-glass-strong)); }

/* Light sweep across running devices */
.device-tray__item.is-active::after { position: absolute; inset: 0; background: linear-gradient(100deg, transparent 35%, color-mix(in oklab, var(--item-tone) 18%, transparent) 50%, transparent 65%); content: ''; animation: tray-sheen 3.6s var(--ease-in-out) infinite; pointer-events: none; }
.device-tray__item.is-dragging { transform: scale(0.95); }
.device-tray__image { display: grid; place-items: center; width: 48px; height: 48px; transition: transform var(--dur-3) var(--ease-spring); }
.device-tray__item:hover .device-tray__image { transform: rotate(-4deg) scale(1.06); }
.device-tray__copy { display: grid; min-width: 0; gap: 3px; }
.device-tray__copy strong { overflow: hidden; font-size: 13px; text-overflow: ellipsis; white-space: nowrap; }
.device-tray__copy small { overflow: hidden; color: var(--brand-muted); font-size: 11px; text-overflow: ellipsis; white-space: nowrap; }
.device-tray__badge { color: var(--brand-faint); font-size: 15px; transition: color var(--dur-2) ease, transform var(--dur-3) var(--ease-spring); }
.device-tray__item.is-active .device-tray__badge { color: var(--item-tone); transform: scale(1.1); }
.device-tray__item[data-placed="false"] .device-tray__badge { color: var(--brand-warm); }
.device-tray__room-select { display: flex; align-items: center; gap: 6px; margin-top: 4px; padding-inline: 10px; border: 1px solid var(--brand-line); border-radius: 8px; background: var(--brand-glass-strong); color: var(--brand-muted); font-size: 12px; animation: rise-in var(--dur-2) var(--ease-out); }
.device-tray__room-select:focus-within { outline: 2px solid var(--brand-primary); }
.device-tray__room-select select { min-width: 0; flex: 1; min-height: 32px; border: 0; outline: 0; appearance: none; background: transparent; color: var(--brand-ink); font: inherit; cursor: pointer; }
.device-tray__room-select > span:last-child { font-size: 8px; pointer-events: none; }
.device-tray__empty { display: flex; align-items: center; justify-content: center; gap: 10px; min-height: 64px; color: var(--brand-muted); }
.device-tray__empty > span:first-child { color: var(--brand-secondary); font-size: 24px; animation: float-y 3s ease-in-out infinite; }
.device-tray__empty > span:nth-child(2) { display: grid; gap: 2px; }
.device-tray__empty strong { color: var(--brand-ink); font-size: 11px; }
.device-tray__empty small { font-size: 9px; }
.device-tray__empty button { min-height: 32px; padding: 0 12px; border: 0; border-radius: 10px; background: var(--brand-primary); color: var(--ylf-c-text-on-accent); font-size: 10px; font-weight: 700; cursor: pointer; transition: transform var(--dur-2) var(--ease-spring); }
.device-tray__empty button:active { transform: scale(0.95); }
.device-tray__unplaced { display: grid; grid-template-columns: auto 1fr auto; align-items: center; gap: 8px; min-width: 178px; padding: 9px 10px; border: 1px dashed color-mix(in oklab, var(--brand-warm) 60%, transparent); border-radius: 14px; background: var(--tone-warm-soft); color: var(--brand-ink); text-align: left; cursor: pointer; transition: transform var(--dur-3) var(--ease-spring); }
.device-tray__unplaced:hover { transform: translateY(-2px); }
.device-tray__unplaced > span:first-child { color: var(--brand-warm); }
.device-tray__unplaced > span:nth-child(2) { display: grid; gap: 2px; }
.device-tray__unplaced strong { font-size: 10px; }
.device-tray__unplaced small { color: var(--brand-muted); font-size: 8px; }

.tray-card-enter-active { transition: opacity var(--dur-3) var(--ease-out), transform var(--dur-3) var(--ease-spring); transition-delay: calc(var(--stagger, 0) * 45ms); }
.tray-card-leave-active { position: absolute; transition: opacity var(--dur-1) ease, transform var(--dur-2) ease; }
.tray-card-enter-from { opacity: 0; transform: translateY(14px) scale(0.94); }
.tray-card-leave-to { opacity: 0; transform: scale(0.9); }
.tray-card-move { transition: transform var(--dur-3) var(--ease-spring); }

@keyframes tray-sheen {
  0%, 30% { transform: translateX(-100%); }
  70%, 100% { transform: translateX(100%); }
}

@media (min-width: 721px) {
  .device-tray:not(.is-editing) .device-tray__groups { container: device-tray / inline-size; }
  .device-tray:not(.is-editing) .device-tray__group:only-child { display: block; flex: 1; }
  .device-tray:not(.is-editing) .device-tray__card { flex: 1 0 164px; max-width: 230px; }
  .device-tray:not(.is-editing) .device-tray__item { gap: 6px; padding-inline: 6px; }
}
@container device-tray (max-width: 1040px) {
  .device-tray:not(.is-editing) .device-tray__card { flex-basis: 132px; }
  .device-tray:not(.is-editing) .device-tray__item { grid-template-columns: 44px minmax(0, 1fr); }
  .device-tray__badge { display: none; }
  .device-tray__image { width: 44px; }
  .device-tray__copy strong { font-size: 12px; }
}
@media (max-width: 980px) {
  .device-tray { grid-template-columns: 1fr; gap: 8px; }
  .device-tray__heading { display: flex; justify-content: space-between; }
  .device-tray__groups { overflow-x: auto; padding-bottom: 2px; }
  .device-tray__unplaced { grid-row: 2; width: 100%; }
}

@media (max-width: 720px) {
  .device-tray { margin: 0 10px 10px; padding: 10px; border-radius: 20px; }
  .device-tray__groups { gap: 10px; }
  .device-tray__group { grid-template-columns: 1fr; align-items: stretch; }
  .device-tray__group + .device-tray__group { padding-left: 10px; }
  .device-tray__group-title { display: flex; justify-content: flex-start; }
  .device-tray__card { flex-basis: 160px; }
  .device-tray:not(.is-editing) .device-tray__groups,
  .device-tray:not(.is-editing) .device-tray__list { display: grid; }
  .device-tray:not(.is-editing) .device-tray__list { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .device-tray__item { grid-template-columns: 44px minmax(0, 1fr); height: 60px; padding: 6px 8px; }
  .device-tray__image { width: 42px; height: 42px; }
  .device-tray__image .plugin-icon { --pi-size: 42px !important; }
  .device-tray__badge { display: none; }
  .device-tray__empty { justify-content: flex-start; }
}

@media (max-width: 359px) {
  .device-tray__item { grid-template-columns: 36px minmax(0, 1fr); gap: 5px; padding-inline: 5px; }
  .device-tray__image { width: 36px; height: 36px; }
  .device-tray__image .plugin-icon { --pi-size: 36px !important; }
  .device-tray__copy strong { font-size: 12px; }
}
</style>
