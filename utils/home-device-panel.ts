import type { DeviceActionMap, DeviceKind, DeviceStateMap } from '~/types'
import { HOME_DEVICES } from '~/constants/home'
import { action, choice, declarePanel, type PanelRow, slider } from './home-panels'

type Devices = {
  [K in DeviceKind]: {
    state: { readonly value: DeviceStateMap[K] }
    dispatch: (input: DeviceActionMap[K]) => void
  }
}

function power(on: boolean, toggle: () => void) {
  return action('power', on ? '关闭电源' : '打开电源', 'power', toggle)
}

/** The same local reducers as the web quick controls. Bound devices use their plugin's own UI. */
function quickRows(id: DeviceKind, devices: Devices): PanelRow[] {
  switch (id) {
    case 'night-light': {
      const { state, dispatch } = devices[id]
      return [action('power', state.value.power ? '关闭小夜灯' : '开启小夜灯', 'lightbulb', () => dispatch({ type: 'set-power', power: !state.value.power }))]
    }
    case 'air-conditioner': {
      const { state, dispatch } = devices[id]
      return [
        power(state.value.status, () => dispatch({ type: 'toggleStatus' })),
        choice('mode', '模式', { cold: '制冷', hot: '制热' }, state.value.mode, mode => dispatch({ type: 'mode', mode })),
        action('cooler', '降低温度', 'minus.circle', () => dispatch({ type: 'decrement' })),
        action('warmer', '升高温度', 'plus.circle', () => dispatch({ type: 'increment' })),
      ]
    }
    case 'fan': {
      const { state, dispatch } = devices[id]
      const speeds = ['low', 'medium', 'high'] as const
      return [
        power(state.value.power, () => dispatch({ type: 'toggle' })),
        choice('speed', '风速', { low: '1 档', medium: '2 档', high: '3 档' }, speeds[state.value.speed - 1],
          key => dispatch({ type: 'set-speed', speed: key === 'low' ? 1 : key === 'medium' ? 2 : 3 })),
        action('turn', '摇头', 'arrow.left.and.right', () => dispatch({ type: 'toggle-oscillation' }), state.value.oscillating),
      ]
    }
    case 'robot-vacuum': {
      const { state, dispatch } = devices[id]
      const cleaning = state.value.status === 'cleaning'
      return [
        action('clean', cleaning ? '暂停清扫' : '开始清扫', cleaning ? 'pause' : 'play', () => dispatch({ type: cleaning ? 'pause' : 'start' })),
        choice('mode', '清扫模式', { quiet: '安静', standard: '标准', turbo: '强力' }, state.value.mode, mode => dispatch({ type: 'set-mode', mode })),
        action('return', '返回基站', 'house', () => dispatch({ type: 'return' })),
      ]
    }
    case 'television': {
      const { state, dispatch } = devices[id]
      const rows = [power(state.value.power, () => dispatch({ type: 'toggle-power' }))]
      if (state.value.power) {
        rows.push(
          slider('volume', '音量', 0, 1, state.value.volume, volume => dispatch({ type: 'set-volume', volume })),
          action('mute', '静音', 'speaker.slash', () => dispatch({ type: 'toggle-muted' }), state.value.muted),
        )
      }
      return rows
    }
    case 'hand-warmer': {
      const { state, dispatch } = devices[id]
      return [
        power(state.value.power, () => dispatch({ type: 'toggle' })),
        choice('level', '温度', { low: '低温', medium: '舒适', high: '高温' }, state.value.level, level => dispatch({ type: 'set-level', level })),
      ]
    }
    case 'christmas-tree': {
      const { state, dispatch } = devices[id]
      return [
        power(state.value.power, () => dispatch({ type: 'toggle' })),
        choice('mode', '灯效', { warm: '常亮', twinkle: '闪烁', breathe: '呼吸', aurora: '极光' }, state.value.lightMode,
          lightMode => dispatch({ type: 'set-light-mode', lightMode })),
        choice('palette', '配色', { classic: '红金', frost: '冰蓝', pastel: '粉彩' }, state.value.palette, palette => dispatch({ type: 'set-palette', palette })),
        action('topper', '树顶星', 'star', () => dispatch({ type: 'toggle-topper' }), state.value.topper),
        action('snow', '飘雪', 'snowflake', () => dispatch({ type: 'toggle-snow-dust' }), state.value.snowDust),
      ]
    }
  }
}

export function quickDevicePanel(id: DeviceKind, devices: Devices, status: string, open: () => void, dismiss: () => void) {
  const rows = quickRows(id, devices)
  const preferredHeight = Math.min(390, 150 + rows.length * 48)
  return declarePanel({ id: 'devices', title: HOME_DEVICES[id].name, subtitle: status, preferredHeight }, [
    { rows },
    { rows: [action('details', '完整控制', 'arrow.right.circle', open)] },
  ], dismiss)
}
