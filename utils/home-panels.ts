import { deviceGroups, deviceNames } from '~/constants/home-controls'
import type { HomeTemplate } from '~/types'
import type { HaHubSlotKey } from './ha-hub'
import type { MobilePanel } from './home-navigation'
import { changeLightMode, intensity, type RoomLighting, zones } from './scene3d/home-lights'

interface Option { id: string, title: string }
type Control = Option & (
  | { kind: 'action', icon: string, selected: boolean }
  | { kind: 'choice', options: Option[], value?: string }
  | { kind: 'slider', min: number, max: number, step: number, value: number }
)

export interface AppPanel {
  version: 1
  id: MobilePanel
  title: string
  subtitle?: string
  preferredHeight?: number
  sections: { title?: string, rows: Control[] }[]
}

// Keep callbacks, routes and device identifiers out of the payload sent to WebKit.
export interface PanelRow {
  control: Control
  perform: (value: unknown) => void
}

export function action(id: string, title: string, icon: string, perform: () => void, selected = false): PanelRow {
  return { control: { kind: 'action', id, title, icon, selected }, perform }
}

export function choice<T extends string>(id: string, title: string, options: Record<T, string>, value: T | undefined, select: (value: T) => void): PanelRow {
  const items = (Object.keys(options) as T[]).map(id => ({ id, title: options[id] }))
  return {
    control: { kind: 'choice', id, title, options: items, ...(value ? { value } : {}) },
    perform(next) {
      const item = items.find(item => item.id === next)
      if (item)
        select(item.id)
    },
  }
}

export function slider(id: string, title: string, min: number, step: number, value: number, update: (value: number) => void): PanelRow {
  return {
    control: { kind: 'slider', id, title, min, max: 100, step, value },
    perform(next) {
      if (typeof next === 'number' && Number.isInteger(next) && next >= min && next <= 100 && (next - min) % step === 0)
        update(next)
    },
  }
}

export function declarePanel(
  header: Pick<AppPanel, 'id' | 'title' | 'subtitle' | 'preferredHeight'>,
  sections: { title?: string, rows: PanelRow[] }[],
  dismiss: () => void,
) {
  const payload: AppPanel = {
    version: 1,
    ...header,
    sections: sections.map(({ rows, ...group }) => ({ ...group, rows: rows.map(row => row.control) })),
  }
  function receive(detail: unknown) {
    if (!detail || typeof detail !== 'object' || !('panel' in detail) || detail.panel !== payload.id || !('kind' in detail))
      return
    if (detail.kind === 'dismiss')
      return dismiss()
    if (!('id' in detail))
      return
    const row = sections.flatMap(group => group.rows).find(row => row.control.id === detail.id && row.control.kind === detail.kind)
    row?.perform('value' in detail ? detail.value : undefined)
  }
  return { payload, receive }
}

export type PanelDeclaration = ReturnType<typeof declarePanel>

export function lightsPanel(settings: RoomLighting, ambient: number, update: (next: RoomLighting) => void, dismiss: () => void) {
  const count = zones.filter(([zone]) => intensity(zone, settings, ambient) > 0).length
  const mode = settings.modes[zones[0][0]] ?? 'auto'
  const preset = zones.every(([zone]) => (settings.modes[zone] ?? 'auto') === mode) ? mode : undefined
  return declarePanel({ id: 'lights', title: '分区灯光', subtitle: `模拟 · ${count} 盏亮起` }, [
    {
      rows: [
        choice('preset', '全屋', { auto: '跟随昼夜', on: '全开', off: '全关' }, preset, value => update(changeLightMode(settings, value))),
        slider('brightness', '亮度', 10, 5, settings.brightness, brightness => update({ ...settings, brightness })),
      ],
    },
    {
      title: '仅调节模型灯光',
      rows: zones.map(([zone, name, fixture]) => choice(
        `zone-${zone}`, `${name} · ${fixture}`, { auto: '自动', on: '开', off: '关' }, settings.modes[zone] ?? 'auto',
        value => update(changeLightMode(settings, value, zone)),
      )),
    },
  ], dismiss)
}

const deviceSymbols: Record<HaHubSlotKey, string> = {
  'night-light': 'lamp.desk', television: 'tv', fan: 'fanblades',
  'air-conditioner': 'air.conditioner.horizontal', main: 'air.conditioner.horizontal', second: 'air.conditioner.horizontal',
  curtain: 'curtains.open', 'robot-vacuum': 'circle.dotted', washer: 'washer',
}

export function devicesPanel(select: (id: HaHubSlotKey) => void, manage: () => void, dismiss: () => void) {
  return declarePanel({ id: 'devices', title: '设备', subtitle: '模拟模式' }, [
    ...deviceGroups.map(group => ({
      title: group.name,
      rows: group.keys.map(id => action(id, deviceNames[id], deviceSymbols[id], () => select(id))),
    })),
    { rows: [action('connection', '连接 Home Assistant', 'link', manage)] },
  ], dismiss)
}

export function footprintsPanel(plans: HomeTemplate[], active: string, select: (id: string) => void, dismiss: () => void) {
  return declarePanel({ id: 'footprints', title: '家的足迹' }, [{
    rows: plans.map((plan, index) => action(`plan${index}`, plan.name, 'house', () => select(plan.id), active === plan.id)),
  }], dismiss)
}
