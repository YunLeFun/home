<script setup lang="ts">
import { computed, inject } from 'vue'
import RollingNumber from '~/components/ui/RollingNumber.vue'

const props = withDefaults(defineProps<{
  deviceId?: string
}>(), {
  deviceId: 'fan',
})

const SPEEDS = [1, 2, 3] as const

const haDevice = inject<(ReturnType<typeof useDeviceState<'fan'>> & { allows: (action: unknown) => boolean }) | null>('home-ha-quick', null)
const device = haDevice ?? useDeviceState('fan', props.deviceId)
const state = computed(() => device.state.value)
const caption = computed(() => {
  if (!state.value.power)
    return '待机'
  return state.value.oscillating ? '柔风摇头中' : '定向送风中'
})
</script>

<template>
  <div class="fan-quick">
    <div class="ui-hero">
      <button class="ui-orb" data-tone="cool" :class="{ 'is-on': state.power }" type="button" :aria-label="state.power ? '关闭风扇' : '开启风扇'" :aria-pressed="state.power" :disabled="(!!haDevice && !haDevice.allows({ type: 'toggle' }))" @click="device.dispatch({ type: 'toggle' })">
        <span class="i-carbon-power" />
      </button>
      <div><strong v-if="state.speed!=null"><RollingNumber :value="state.speed" /><sup>档</sup></strong><small>{{ caption }}</small></div>
    </div>
    <div class="ui-segments" :data-empty="!state.speed" :style="{ '--count': 3, '--index': state.speed - 1 }" role="group" aria-label="风速">
      <button v-for="speed in SPEEDS" :key="speed" type="button" :aria-pressed="state.speed === speed" style="--segment-tone: var(--tone-cool-text)" :disabled="(!!haDevice && !haDevice.allows({ type: 'set-speed', speed }))" @click="device.dispatch({ type: 'set-speed', speed })">
        {{ speed }} 档
      </button>
    </div>
    <button class="ui-wide" type="button" :aria-pressed="state.oscillating" :disabled="(!!haDevice && !haDevice.allows({ type: 'toggle-oscillation' }))" @click="device.dispatch({ type: 'toggle-oscillation' })">
      <span class="i-carbon-renew" :class="{ 'is-spinning': state.power && state.oscillating }" />{{ state.oscillating ? '摇头已开启' : '开启摇头' }}
    </button>
  </div>
</template>

<style scoped>
.fan-quick { display: grid; gap: 14px; }
.is-spinning { animation: spin 2.4s linear infinite; }
</style>
