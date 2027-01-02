import type { SceneWeather } from '~/composables/scene-weather'

// Local preview preferences for the fifth set. Never shared with HA or device state.
export const zones = [
  ['lounge', '客厅', '六头吊灯'],
  ['office', '办公区', '桌面灯'],
  ['entry', '玄关', '门厅灯'],
  ['kitchen', '厨房', '橱柜灯'],
  ['main', '主卧', '吸顶灯'],
  ['second', '次卧', '吸顶灯'],
  ['bath', '卫生间', '镜前灯'],
  ['balcony', '阳台', '晾衣灯'],
] as const

export type Zone = (typeof zones)[number][0]
export type LightMode = 'off' | 'auto' | 'on'
export type RoomLighting = { modes: Partial<Record<Zone, LightMode>>; brightness: number }
export const defaultLighting: RoomLighting = { modes: {}, brightness: 100 }

export function changeLightMode(settings: RoomLighting, mode: LightMode, zone?: Zone): RoomLighting {
  const modes = { ...settings.modes }
  for (const [key] of zones) {
    if (zone && key !== zone) continue
    if (mode === 'auto') Reflect.deleteProperty(modes, key)
    else modes[key] = mode
  }
  return { ...settings, modes }
}

export const phaseLamp = { day: 0, dawn: 0.4, dusk: 0.75, night: 1 }
export const weatherLampFloor: Record<SceneWeather, number> = {
  clear: 0,
  cloudy: 0.25,
  rain: 0.55,
  snow: 0.22,
}

export function ambientLamp(phase: keyof typeof phaseLamp, weather: SceneWeather = 'clear') {
  return Math.max(phaseLamp[phase], weatherLampFloor[weather])
}

export function normaliseLighting(value: unknown): RoomLighting {
  const saved = value as Partial<RoomLighting> | null
  const modes: RoomLighting['modes'] = {}
  for (const [id] of zones) {
    const mode = saved?.modes?.[id]
    if (mode === 'on' || mode === 'off') modes[id] = mode
  }
  const level = saved?.brightness
  const brightness = typeof level === 'number' && Number.isFinite(level) ? Math.min(100, Math.max(10, level)) : 100
  return { modes, brightness }
}

export function intensity(id: Zone, settings: RoomLighting, ambient: number) {
  const mode = settings.modes[id] ?? 'auto'
  const auto = id === 'kitchen' ? Math.max(0.52, ambient) : ambient
  return ((mode === 'on' ? 1 : mode === 'off' ? 0 : auto) * settings.brightness) / 100
}
