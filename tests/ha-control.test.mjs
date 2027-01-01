import { describe, expect, it, vi } from 'vitest'
import { executeOp, plan, WASHER_SOAK_DRY_LABEL, WASHER_SOAK_DRY_PRESET } from '../scripts/local-home/ha-control.mjs'

const washerIds = {
  washer: 'sensor.mibx5_cn_992116348_f56_status_p_2_2',
  remaining: 'sensor.mibx5_cn_992116348_f56_left_time_p_2_10',
  remote: 'binary_sensor.mibx5_cn_992116348_f56_child_protected_status_p_2_29',
  startWash: 'button.mibx5_cn_992116348_f56_start_wash_a_2_2',
  pauseWash: 'button.mibx5_cn_992116348_f56_pause_a_2_3',
  stopWash: 'button.mibx5_cn_992116348_f56_stop_washing_a_2_1',
  washerPower: 'switch.mibx5_cn_992116348_f56_on_p_2_1',
  washerMode: 'select.mibx5_cn_992116348_f56_mode_p_2_3',
  washerSoak: 'number.mibx5_cn_992116348_f56_soak_time_p_2_36',
  washerDryLevel: 'select.mibx5_cn_992116348_f56_drying_level_p_2_26',
  washerDryDegree: 'select.mibx5_cn_992116348_f56_drying_degree_p_2_31',
  washerDoor: 'sensor.mibx5_cn_992116348_f56_door_state_p_2_9',
}

function makeStates(overrides = {}) {
  return {
    washer: { state: '已关机', attributes: {} },
    remaining: { state: '0', attributes: { unit_of_measurement: 'min' } },
    remote: { state: 'on', attributes: {} },
    startWash: { state: 'unknown', attributes: {} },
    pauseWash: { state: 'unknown', attributes: {} },
    stopWash: { state: 'unknown', attributes: {} },
    washerPower: { state: 'off', attributes: {} },
    washerMode: { state: '智能洗', attributes: { options: ['混合洗', '智能洗', '快速洗'] } },
    washerSoak: { state: '0', attributes: { min: 0, max: 120, step: 1 } },
    washerDryLevel: { state: '不烘干', attributes: { options: ['不烘干', '智能烘干', '定时烘干'] } },
    washerDryDegree: { state: 'Close', attributes: { options: ['Ironing', 'Wear Immediately', 'Store', 'Close'] } },
    washerDoor: { state: '舱门关闭且可被打开', attributes: {} },
    ...overrides,
  }
}

describe('washer soak + dry preset planning', () => {
  it('plans power-on followed by mode, soak, drying level, drying degree, and start when powered off', () => {
    const ops = plan('washer', makeStates(), washerIds)
    const preset = ops.find((op) => op.label === WASHER_SOAK_DRY_LABEL)
    expect(preset).toBeDefined()
    expect(preset.steps).toEqual([
      {
        domain: 'switch',
        service: 'turn_on',
        data: { entity_id: washerIds.washerPower },
        delayMs: WASHER_SOAK_DRY_PRESET.powerOnDelayMs,
      },
      {
        domain: 'select',
        service: 'select_option',
        data: { entity_id: washerIds.washerMode, option: '智能洗' },
        delayMs: WASHER_SOAK_DRY_PRESET.stepDelayMs,
      },
      {
        domain: 'number',
        service: 'set_value',
        data: { entity_id: washerIds.washerSoak, value: 20 },
        delayMs: WASHER_SOAK_DRY_PRESET.stepDelayMs,
      },
      {
        domain: 'select',
        service: 'select_option',
        data: { entity_id: washerIds.washerDryLevel, option: '智能烘干' },
        delayMs: WASHER_SOAK_DRY_PRESET.stepDelayMs,
      },
      {
        domain: 'select',
        service: 'select_option',
        data: { entity_id: washerIds.washerDryDegree, option: 'Store' },
        delayMs: WASHER_SOAK_DRY_PRESET.stepDelayMs,
      },
      {
        domain: 'button',
        service: 'press',
        data: { entity_id: washerIds.startWash },
      },
    ])
  })

  it.each(['待机中', '洗涤完成'])('omits power-on when status is %s and switch is already on', (status) => {
    const states = makeStates({
      washer: { state: status, attributes: {} },
      washerPower: { state: 'on', attributes: {} },
    })
    const ops = plan('washer', states, washerIds)
    const preset = ops.find((op) => op.label === WASHER_SOAK_DRY_LABEL)
    expect(preset).toBeDefined()
    expect(preset.steps).toHaveLength(5)
    expect(preset.steps[0].domain).toBe('select')
    expect(preset.steps[0].data.option).toBe('智能洗')
    expect(preset.steps.at(-1)).toEqual({
      domain: 'button',
      service: 'press',
      data: { entity_id: washerIds.startWash },
    })
  })

  it('powers on when status is 待机中 but washerPower switch still reports off', () => {
    const states = makeStates({
      washer: { state: '待机中', attributes: {} },
      washerPower: { state: 'off', attributes: {} },
    })
    const preset = plan('washer', states, washerIds).find((op) => op.label === WASHER_SOAK_DRY_LABEL)
    expect(preset).toBeDefined()
    expect(preset.steps[0].service).toBe('turn_on')
  })

  it('omits all washer ops when remote control permission is off', () => {
    const ops = plan('washer', makeStates({ remote: { state: 'off' } }), washerIds)
    expect(ops).toEqual([])
  })

  it.each(['工作中', '暂停中', '预约中'])('omits soak + dry preset when washer status is %s', (status) => {
    const states = makeStates({
      washer: { state: status, attributes: {} },
      washerPower: { state: 'on', attributes: {} },
    })
    const ops = plan('washer', states, washerIds)
    expect(ops.find((op) => op.label === WASHER_SOAK_DRY_LABEL)).toBeUndefined()
  })

  it('omits soak + dry preset when door is open', () => {
    const states = makeStates({
      washerDoor: { state: '舱门已开', attributes: {} },
    })
    const ops = plan('washer', states, washerIds)
    expect(ops.find((op) => op.label === WASHER_SOAK_DRY_LABEL)).toBeUndefined()
  })

  it('omits soak + dry preset when any required entity is unavailable or power switch is unavailable while off', () => {
    const missingSoak = makeStates({ washerSoak: { state: 'unavailable', attributes: {} } })
    expect(plan('washer', missingSoak, washerIds).find((op) => op.label === WASHER_SOAK_DRY_LABEL)).toBeUndefined()

    const missingPowerWhileOff = makeStates({ washerPower: { state: 'unavailable', attributes: {} } })
    expect(plan('washer', missingPowerWhileOff, washerIds).find((op) => op.label === WASHER_SOAK_DRY_LABEL)).toBeUndefined()
  })

  it('omits soak + dry preset when attributes disallow the preset options or soak range', () => {
    const noSmartWash = makeStates({ washerMode: { state: '混合洗', attributes: { options: ['混合洗'] } } })
    expect(plan('washer', noSmartWash, washerIds).find((op) => op.label === WASHER_SOAK_DRY_LABEL)).toBeUndefined()

    const lowSoakMax = makeStates({ washerSoak: { state: '0', attributes: { min: 0, max: 10, step: 1 } } })
    expect(plan('washer', lowSoakMax, washerIds).find((op) => op.label === WASHER_SOAK_DRY_LABEL)).toBeUndefined()

    const noSmartDry = makeStates({ washerDryLevel: { state: '不烘干', attributes: { options: ['不烘干'] } } })
    expect(plan('washer', noSmartDry, washerIds).find((op) => op.label === WASHER_SOAK_DRY_LABEL)).toBeUndefined()

    const noStoreDegree = makeStates({ washerDryDegree: { state: 'Ironing', attributes: { options: ['Ironing'] } } })
    expect(plan('washer', noStoreDegree, washerIds).find((op) => op.label === WASHER_SOAK_DRY_LABEL)).toBeUndefined()
  })
})

describe('executeOp', () => {
  it('runs multi-step ops in order and waits only between steps', async () => {
    const log = []
    const callService = vi.fn(async (step) => {
      log.push(`call:${step.service}`)
    })
    const wait = vi.fn(async (ms) => {
      log.push(`wait:${ms}`)
    })
    const op = {
      label: WASHER_SOAK_DRY_LABEL,
      steps: [
        { domain: 'switch', service: 'turn_on', data: { entity_id: 'a' }, delayMs: 1500 },
        { domain: 'select', service: 'select_option', data: { entity_id: 'b', option: '智能洗' }, delayMs: 400 },
        { domain: 'button', service: 'press', data: { entity_id: 'c' } },
      ],
    }

    const result = await executeOp(op, callService, { wait })
    expect(result).toEqual({ completedSteps: 3, totalSteps: 3 })
    expect(log).toEqual(['call:turn_on', 'wait:1500', 'call:select_option', 'wait:400', 'call:press'])
  })

  it('supports legacy single-step ops', async () => {
    const callService = vi.fn(async () => {})
    const wait = vi.fn(async () => {})
    const result = await executeOp(
      { label: '开灯', domain: 'light', service: 'turn_on', data: { entity_id: 'light.lamp' } },
      callService,
      { wait },
    )
    expect(result).toEqual({ completedSteps: 1, totalSteps: 1 })
    expect(callService).toHaveBeenCalledWith({
      domain: 'light',
      service: 'turn_on',
      data: { entity_id: 'light.lamp' },
    })
    expect(wait).not.toHaveBeenCalled()
  })

  it('fails fast without running remaining steps when a step throws', async () => {
    const callService = vi.fn(async (step) => {
      if (step.service === 'set_value') throw Error('rejected')
    })
    const wait = vi.fn(async () => {})
    const op = {
      label: WASHER_SOAK_DRY_LABEL,
      steps: [
        { domain: 'select', service: 'select_option', data: { entity_id: 'm', option: '智能洗' }, delayMs: 400 },
        { domain: 'number', service: 'set_value', data: { entity_id: 's', value: 20 }, delayMs: 400 },
        { domain: 'button', service: 'press', data: { entity_id: 'start' } },
      ],
    }

    await expect(executeOp(op, callService, { wait })).rejects.toMatchObject({
      message: 'rejected',
      completedSteps: 1,
      totalSteps: 3,
    })
    expect(callService).toHaveBeenCalledTimes(2)
    expect(wait).toHaveBeenCalledTimes(1)
  })

  it('aborts with expired if session becomes invalid during wait', async () => {
    let alive = true
    const callService = vi.fn(async () => {})
    const wait = vi.fn(async () => {
      alive = false
    })
    const op = {
      label: WASHER_SOAK_DRY_LABEL,
      steps: [
        { domain: 'switch', service: 'turn_on', data: { entity_id: 'p' }, delayMs: 1500 },
        { domain: 'button', service: 'press', data: { entity_id: 'start' } },
      ],
    }

    await expect(executeOp(op, callService, { wait, isAlive: () => alive })).rejects.toThrow('expired')
    expect(callService).toHaveBeenCalledTimes(1)
  })
})
