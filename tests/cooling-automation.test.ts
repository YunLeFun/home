import type { CoolingPlan, HeatLevel, HeatReading } from '@yunlefun-home/air-conditioner-core'
import { describe, expect, it } from 'vitest'
import {
  COOLING_GOVERNOR_DWELL_MS,
  createCoolingAutomation,
  MANUAL_ACTION_PAUSE_MS,
  MIN_COOLING_COMMAND_INTERVAL_MS,
} from '~/devices/air-conditioner/cooling-automation'
import {
  createHaSensorHeatSource,
  listHaTemperatureSensors,
} from '~/devices/air-conditioner/ha-heat-source'
import type { HomeAssistantEntity } from '~/utils/home-assistant'

function makeSensor(entityId: string, state: string, unit = '°C', extra: Record<string, unknown> = {}): HomeAssistantEntity {
  return {
    entity_id: entityId,
    state,
    attributes: {
      friendly_name: entityId,
      device_class: 'temperature',
      unit_of_measurement: unit,
      ...extra,
    },
    last_updated: '2026-12-04T00:00:00.000Z',
  }
}

describe('HA sensor heat source', () => {
  it('filters only Celsius sensor entities and parses numeric readings safely', () => {
    const sensors = listHaTemperatureSensors({
      'sensor.cpu_temp': makeSensor('sensor.cpu_temp', '68.4', '°C', { friendly_name: '书房主机温度' }),
      'sensor.fahrenheit': makeSensor('sensor.fahrenheit', '150', '°F'),
      'sensor.humidity': {
        entity_id: 'sensor.humidity',
        state: '55',
        attributes: { device_class: 'humidity', unit_of_measurement: '%' },
        last_updated: '2026-12-04T00:00:00.000Z',
      },
      'sensor.offline_temp': makeSensor('sensor.offline_temp', 'unavailable', '°C', { friendly_name: '离线传感器' }),
      'climate.living_room': makeSensor('climate.living_room', '26', '°C'),
    })

    expect(sensors).toHaveLength(2)
    expect(sensors.find(item => item.entityId === 'sensor.cpu_temp')).toMatchObject({
      name: '书房主机温度',
      celsius: 68.4,
      available: true,
    })
    expect(sensors.find(item => item.entityId === 'sensor.offline_temp')).toMatchObject({
      celsius: null,
      available: false,
    })
  })

  it('applies Celsius thresholds with hysteresis to avoid flickering', () => {
    let listener: ((entities: Record<string, HomeAssistantEntity> | null) => void) | null = null
    let clock = 1_000
    const source = createHaSensorHeatSource({
      entityId: 'sensor.pc_cpu',
      subscribe: (cb) => {
        listener = cb
        return () => { listener = null }
      },
      now: () => clock,
    })
    expect(source.isSupported()).toBe(true)

    const readings: HeatReading[] = []
    const stop = source.start(reading => readings.push(reading))

    listener!({ 'sensor.pc_cpu': makeSensor('sensor.pc_cpu', '62') })
    clock += 1_000
    // 58°C is within the 5°C hysteresis band below 60°C, so level stays fair.
    listener!({ 'sensor.pc_cpu': makeSensor('sensor.pc_cpu', '58') })
    clock += 1_000
    // 54°C drops below 60 - 5 = 55°C, returning to nominal.
    listener!({ 'sensor.pc_cpu': makeSensor('sensor.pc_cpu', '54') })
    clock += 1_000
    listener!({ 'sensor.pc_cpu': makeSensor('sensor.pc_cpu', '91') })

    expect(readings.map(r => r.level)).toEqual(['fair', 'fair', 'nominal', 'critical'])
    expect(readings.map(r => r.celsius)).toEqual([62, 58, 54, 91])

    stop()
    expect(listener).toBeNull()
  })
})

describe('real AC cooling automation', () => {
  it('stays disabled by default and refuses to enable when device is not ready', () => {
    const commands: CoolingPlan[] = []
    let ready = false
    const controller = createCoolingAutomation({
      getLimits: () => ({ min: 16, max: 31, step: 0.5 }),
      isDeviceReady: () => ready,
      onCommand: plan => commands.push(plan),
    })

    expect(controller.getSnapshot().enabled).toBe(false)
    expect(controller.setEnabled(true)).toBe(false)
    expect(controller.handleReading({ level: 'critical', source: 'test', at: 1_000 })).toBeNull()
    expect(commands).toEqual([])

    ready = true
    expect(controller.setEnabled(true)).toBe(true)
    expect(controller.getSnapshot().enabled).toBe(true)
  })

  it('throttles commands to 10 minutes, ignores nominal, and pauses 30 minutes after manual actions', () => {
    let clock = 1_000_000
    let ready = true
    const sent: Array<{ plan: CoolingPlan, level: HeatLevel }> = []
    const controller = createCoolingAutomation({
      getLimits: () => ({ min: 16, max: 31, step: 0.5 }),
      isDeviceReady: () => ready,
      onCommand: (plan, level) => sent.push({ plan, level }),
      now: () => clock,
    })

    controller.setEnabled(true)

    // Nominal leaves control to the user.
    expect(controller.handleReading({ level: 'nominal', source: 'test', at: clock })).toBeNull()
    expect(sent).toHaveLength(0)

    // Escalation to fair dispatches immediately.
    clock += 1_000
    const first = controller.handleReading({ level: 'fair', celsius: 65, source: 'test', at: clock })
    expect(first).toMatchObject({ status: true, mode: 'cold', temperature: 26 })
    expect(sent).toHaveLength(1)

    // Escalation within 10-minute cooldown is throttled.
    clock += 5 * 60 * 1000
    expect(controller.handleReading({ level: 'serious', celsius: 78, source: 'test', at: clock })).toBeNull()
    expect(sent).toHaveLength(1)

    // After 10-minute cooldown passes, serious dispatches.
    clock += MIN_COOLING_COMMAND_INTERVAL_MS
    const second = controller.handleReading({ level: 'serious', celsius: 80, source: 'test', at: clock })
    expect(second).toMatchObject({ status: true, mode: 'cold', temperature: 24 })
    expect(sent).toHaveLength(2)

    // Same level does not re-dispatch even after cooldown.
    clock += MIN_COOLING_COMMAND_INTERVAL_MS + 1_000
    expect(controller.handleReading({ level: 'serious', celsius: 81, source: 'test', at: clock })).toBeNull()
    expect(sent).toHaveLength(2)

    // Manual user action pauses automation for 30 minutes.
    controller.notifyManualAction(clock)
    expect(controller.getSnapshot().pausedUntil).toBe(clock + MANUAL_ACTION_PAUSE_MS)

    clock += 15 * 60 * 1000
    expect(controller.handleReading({ level: 'critical', celsius: 92, source: 'test', at: clock })).toBeNull()
    expect(sent).toHaveLength(2)

    // Once 30-minute pause expires, automation resumes on next reading.
    clock += 16 * 60 * 1000
    const third = controller.handleReading({ level: 'critical', celsius: 93, source: 'test', at: clock })
    expect(third).toMatchObject({ status: true, mode: 'cold', temperature: 22 })
    expect(sent).toHaveLength(3)

    // Step-down respects the 30-second governor dwell.
    clock += MIN_COOLING_COMMAND_INTERVAL_MS
    expect(controller.handleReading({ level: 'fair', celsius: 62, source: 'test', at: clock })).toBeNull()
    clock += COOLING_GOVERNOR_DWELL_MS + 1_000
    const fourth = controller.handleReading({ level: 'fair', celsius: 62, source: 'test', at: clock })
    expect(fourth).toMatchObject({ status: true, mode: 'cold', temperature: 26 })
    expect(sent).toHaveLength(4)

    // Going offline stops automation immediately.
    ready = false
    clock += MIN_COOLING_COMMAND_INTERVAL_MS
    expect(controller.handleReading({ level: 'critical', celsius: 95, source: 'test', at: clock })).toBeNull()
    expect(controller.getSnapshot().enabled).toBe(false)
  })
})
