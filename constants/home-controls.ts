import type { HaHubSlotKey } from '~/utils/ha-hub'

export const deviceGroups = [
  { name: '主卧', keys: ['night-light', 'main', 'television', 'fan'] },
  { name: '客厅', keys: ['air-conditioner', 'curtain', 'robot-vacuum'] },
  { name: '次卧与阳台', keys: ['second', 'washer'] },
] as const satisfies readonly { name: string, keys: readonly HaHubSlotKey[] }[]

export const deviceNames = {
  'night-light': '主卧米家台灯',
  washer: '阳台洗烘机',
  curtain: '电动窗帘',
  'robot-vacuum': '扫地机器人',
  television: '主卧电视',
  'air-conditioner': '客厅空调',
  main: '主卧空调',
  second: '次卧空调',
  fan: '两季扇',
} satisfies Record<HaHubSlotKey, string>
