import type { HeatLevel, HeatReading, HeatSource } from '@yunlefun-home/air-conditioner-core'
import { celsiusToHeatLevel, defaultHeatThresholds } from '@yunlefun-home/air-conditioner-core'
import type { HomeAssistantEntity } from '~/utils/home-assistant'

export interface HaTemperatureSensor {
  entityId: string
  name: string
  celsius: number | null
  available: boolean
}

export interface HaSensorHeatSourceOptions {
  /** Home Assistant `sensor.*` entity ID reporting Celsius temperature. */
  entityId: string
  /** Subscribe to the shared HA entity map for the bound device. */
  subscribe: (listener: (entities: Record<string, HomeAssistantEntity> | null) => void) => () => void
  /** Lower Celsius bounds for fair, serious, and critical levels. */
  thresholds?: readonly [number, number, number]
  /** Degrees below threshold required to step down a heat level. */
  hysteresis?: number
  /** Clock function for testing. */
  now?: () => number
}

const CELSIUS_UNITS = new Set(['°C', '℃', 'C'])

function isCelsiusTemperatureSensor(entity: HomeAssistantEntity) {
  if (!entity.entity_id.startsWith('sensor.'))
    return false
  const unit = typeof entity.attributes.unit_of_measurement === 'string'
    ? entity.attributes.unit_of_measurement.trim()
    : ''
  if (!CELSIUS_UNITS.has(unit))
    return false
  const deviceClass = entity.attributes.device_class
  return deviceClass === undefined || deviceClass === 'temperature'
}

/**
 * Parse a Home Assistant temperature sensor reading into Celsius.
 *
 * @param entity - Home Assistant entity state
 * @returns Finite Celsius reading, or `null` when unavailable or invalid
 */
export function parseHaCelsiusReading(entity: HomeAssistantEntity | undefined): number | null {
  if (!entity || !isCelsiusTemperatureSensor(entity))
    return null
  if (entity.state === 'unavailable' || entity.state === 'unknown')
    return null
  const value = Number.parseFloat(entity.state)
  if (!Number.isFinite(value) || value < -50 || value > 150)
    return null
  return Number(value.toFixed(1))
}

/**
 * Extract Celsius `sensor.*` temperature entities from a Home Assistant entity map.
 *
 * @param entities - Live Home Assistant entities keyed by `entity_id`
 * @returns Sorted list of candidate temperature sensors
 */
export function listHaTemperatureSensors(entities: Record<string, HomeAssistantEntity> | null): HaTemperatureSensor[] {
  if (!entities)
    return []
  return Object.values(entities)
    .filter(isCelsiusTemperatureSensor)
    .map((entity) => {
      const celsius = parseHaCelsiusReading(entity)
      const name = typeof entity.attributes.friendly_name === 'string' && entity.attributes.friendly_name.trim()
        ? entity.attributes.friendly_name.trim()
        : entity.entity_id
      return {
        entityId: entity.entity_id,
        name,
        celsius,
        available: celsius !== null,
      }
    })
    .sort((left, right) => left.name.localeCompare(right.name, 'zh-CN'))
}

/**
 * Create a `HeatSource` backed by a Home Assistant Celsius `sensor.*` entity.
 *
 * @param options - Entity identifier, HA subscription hook, and hysteresis config
 * @returns Core-compatible `HeatSource` emitting debounced Celsius heat levels
 */
export function createHaSensorHeatSource(options: HaSensorHeatSourceOptions): HeatSource {
  const thresholds = options.thresholds ?? defaultHeatThresholds
  const hysteresis = options.hysteresis ?? 5
  const now = options.now ?? (() => Date.now())
  const id = `ha-sensor:${options.entityId}`

  return {
    id,
    isSupported: () => /^sensor\.[a-z0-9_]+$/.test(options.entityId),
    start(listener: (reading: HeatReading) => void) {
      let previousLevel: HeatLevel | undefined
      return options.subscribe((entities) => {
        const entity = entities?.[options.entityId]
        const celsius = parseHaCelsiusReading(entity)
        if (celsius === null)
          return
        const level = celsiusToHeatLevel(celsius, thresholds, previousLevel, hysteresis)
        previousLevel = level
        listener({
          level,
          celsius,
          source: id,
          at: now(),
        })
      })
    },
  }
}
