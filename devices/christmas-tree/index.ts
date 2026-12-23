import type { ChristmasTreeAction, ChristmasTreeLightMode, ChristmasTreePalette } from '~/types'
import type { DevicePluginState } from '../types'
import { defineDevicePlugin } from '../registry'
import { isRecord, normalizeDate } from '../state-utils'
import { CHRISTMAS_TREE_LIGHT_MODES, CHRISTMAS_TREE_PALETTES, christmasTreeManifest } from './manifest'

const LIGHT_MODE_IDS = new Set<ChristmasTreeLightMode>(CHRISTMAS_TREE_LIGHT_MODES.map(item => item.id))
const PALETTE_IDS = new Set<ChristmasTreePalette>(CHRISTMAS_TREE_PALETTES.map(item => item.id))

const LIGHT_MODE_LABELS = Object.fromEntries(
  CHRISTMAS_TREE_LIGHT_MODES.map(item => [item.id, item.label]),
) as Record<ChristmasTreeLightMode, string>

const PALETTE_LABELS = Object.fromEntries(
  CHRISTMAS_TREE_PALETTES.map(item => [item.id, item.label]),
) as Record<ChristmasTreePalette, string>

function isLightMode(value: unknown): value is ChristmasTreeLightMode {
  return typeof value === 'string' && LIGHT_MODE_IDS.has(value as ChristmasTreeLightMode)
}

function isPalette(value: unknown): value is ChristmasTreePalette {
  return typeof value === 'string' && PALETTE_IDS.has(value as ChristmasTreePalette)
}

const state: DevicePluginState<'christmas-tree'> = {
  create: changedAt => ({
    power: true,
    lightMode: 'twinkle',
    palette: 'classic',
    topper: true,
    snowDust: true,
    stateChangedAt: changedAt,
  }),
  normalize(value) {
    const record = isRecord(value) ? value : {}
    return {
      power: record.power === true,
      lightMode: isLightMode(record.lightMode) ? record.lightMode : 'twinkle',
      palette: isPalette(record.palette) ? record.palette : 'classic',
      topper: record.topper !== false,
      snowDust: record.snowDust !== false,
      stateChangedAt: normalizeDate(record.stateChangedAt),
    }
  },
  reduce(current, action, changedAt) {
    switch (action.type) {
      case 'toggle':
        return { ...current, power: !current.power, stateChangedAt: changedAt }
      case 'set-power':
        return { ...current, power: action.power, stateChangedAt: changedAt }
      case 'set-light-mode':
        return { ...current, power: true, lightMode: action.lightMode, stateChangedAt: changedAt }
      case 'set-palette':
        return { ...current, palette: action.palette, stateChangedAt: changedAt }
      case 'toggle-topper': {
        const nextTopper = !current.topper
        return { ...current, topper: nextTopper, power: nextTopper ? true : current.power, stateChangedAt: changedAt }
      }
      case 'toggle-snow-dust':
        return { ...current, snowDust: !current.snowDust, stateChangedAt: changedAt }
    }
  },
  isAction(value): value is ChristmasTreeAction {
    if (!isRecord(value) || typeof value.type !== 'string')
      return false
    switch (value.type) {
      case 'toggle':
      case 'toggle-topper':
      case 'toggle-snow-dust':
        return true
      case 'set-power':
        return typeof value.power === 'boolean'
      case 'set-light-mode':
        return isLightMode(value.lightMode)
      case 'set-palette':
        return isPalette(value.palette)
      default:
        return false
    }
  },
  isActive: current => current.power,
  statusText: current => current.power
    ? `${LIGHT_MODE_LABELS[current.lightMode]} · ${PALETTE_LABELS[current.palette]}`
    : '熄灯摆件',
  tone: current => !current.power ? 'idle' : current.palette === 'frost' ? 'cool' : 'warm',
  motionSpeed: current => !current.power ? 0 : current.lightMode === 'twinkle' ? 1.4 : current.lightMode === 'aurora' ? 1.15 : 0.75,
}

export { CHRISTMAS_TREE_LIGHT_MODES, CHRISTMAS_TREE_PALETTES, christmasTreeManifest }

export const christmasTreePlugin = defineDevicePlugin({
  manifest: christmasTreeManifest,
  state,
  components: {
    glyph: () => import('./ChristmasTreeGlyph.vue'),
    quickControl: () => import('./ChristmasTreeQuickControl.vue'),
    panel: () => import('./ChristmasTreePanel.vue'),
  },
})
