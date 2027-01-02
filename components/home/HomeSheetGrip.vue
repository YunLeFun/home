<script setup lang="ts">
import { onBeforeUnmount, shallowRef, watch } from 'vue'

const props = defineProps<{ active: boolean }>()
const emit = defineEmits<{ dismiss: [] }>()
const grip = shallowRef<HTMLElement | null>(null)
let press: { id: number, top: number, time: number, sheet: HTMLElement } | undefined

function start(event: PointerEvent) {
  const sheet = grip.value?.parentElement
  if (!props.active || !sheet || !event.isPrimary || event.button !== 0)
    return
  grip.value?.setPointerCapture(event.pointerId)
  press = { id: event.pointerId, top: event.clientY, time: event.timeStamp, sheet }
  sheet.classList.add('is-pulling')
}

function move(event: PointerEvent) {
  if (!press || event.pointerId !== press.id)
    return
  const distance = event.clientY - press.top
  const pull = distance < 0 ? -Math.sqrt(-distance) : distance
  press.sheet.style.setProperty('--sheet-pull', `${pull}px`)
}

function reset() {
  press?.sheet.style.removeProperty('--sheet-pull')
  press?.sheet.classList.remove('is-pulling')
  press = undefined
}

function end(event: PointerEvent) {
  if (!press || event.pointerId !== press.id)
    return
  const distance = event.clientY - press.top
  const velocity = distance / Math.max(1, event.timeStamp - press.time)
  const threshold = Math.min(96, press.sheet.offsetHeight * 0.28)
  reset()
  if (distance >= threshold || (distance > 24 && velocity > 0.55))
    emit('dismiss')
}

watch(() => props.active, reset)
onBeforeUnmount(reset)
</script>

<template>
  <div
    ref="grip"
    class="sheet-grip"
    aria-hidden="true"
    @pointerdown="start"
    @pointermove="move"
    @pointerup="end"
    @lostpointercapture="reset"
    @pointercancel="reset"
  />
</template>

<style scoped>
.sheet-grip { display: none; }
@media (max-width: 720px), (max-width: 960px) and (pointer: coarse) {
  .sheet-grip {
    display: grid;
    position: absolute;
    inset: 0 52px auto;
    z-index: 2;
    justify-items: center;
    height: 38px;
    padding-top: 10px;
    cursor: grab;
    touch-action: none;
    user-select: none;
  }
  .sheet-grip:active { cursor: grabbing; }
  .sheet-grip::before {
    content: '';
    width: 36px;
    height: 5px;
    border-radius: 99px;
    background: color-mix(in srgb, var(--muted) 45%, transparent);
    transition: width 180ms var(--ease-out), background 180ms ease;
  }
  .sheet-grip:active::before { width: 46px; background: var(--accent); }
}
</style>
