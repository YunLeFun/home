import type { HassEntities } from 'home-assistant-js-websocket'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  buildHaHubSnapshot,
  clearHaHubConfig,
  discoverHaHubEntities,
  executeHaHubOp,
  HaHubStepError,
  loadHaHubConfig,
  planHaHubCommands,
  resolveHaHubIds,
  saveHaHubConfig,
  summarizeWasherSupport,
  WASHER_SOAK_DRY_LABEL,
  WASHER_SOAK_DRY_PRESET,
} from '~/utils/ha-hub'
import type { HaHubRegistryContext } from '~/utils/ha-hub'
import { createHaConnectionPool } from '~/utils/home-assistant-client'
import { FakeHaWebSocket, MemoryStorage } from './helpers/ha-fixture'

const TS = '2027-01-01T18:00:00.000Z'

function ent(entity_id: string, state: string, attributes: Record<string, unknown> = {}) {
  return {
    entity_id,
    state,
    attributes,
    last_changed: TS,
    last_updated: TS,
    context: { id: 'ctx', parent_id: null, user_id: null },
  }
}

function makeHomeEntities(): HassEntities {
  const list = [
    // Washer (real MIoT layout)
    ent('sensor.mibx5_cn_1_f56_status_p_2_2', '已关机', { friendly_name: '米家洗衣机Pro 蓝氧 洗烘10kg  洗衣机上桶 工作状态' }),
    ent('sensor.mibx5_cn_1_f56_left_time_p_2_10', '0', { unit_of_measurement: 'min', friendly_name: '米家洗衣机Pro 蓝氧 洗烘10kg  洗衣机上桶 剩余时间' }),
    ent('binary_sensor.mibx5_cn_1_f56_child_protected_status_p_2_29', 'on', { friendly_name: '米家洗衣机Pro 蓝氧 洗烘10kg  洗衣机上桶 安全远程控制状态' }),
    ent('button.mibx5_cn_1_f56_start_wash_a_2_2', 'unknown', { friendly_name: '米家洗衣机Pro 蓝氧 洗烘10kg  洗衣机上桶 开始洗涤' }),
    ent('button.mibx5_cn_1_f56_pause_a_2_3', 'unknown', { friendly_name: '米家洗衣机Pro 蓝氧 洗烘10kg  洗衣机上桶 暂停' }),
    ent('button.mibx5_cn_1_f56_stop_washing_a_2_1', 'unknown', { friendly_name: '米家洗衣机Pro 蓝氧 洗烘10kg  洗衣机上桶 停止洗涤' }),
    ent('switch.mibx5_cn_1_f56_on_p_2_1', 'off', { friendly_name: '米家洗衣机Pro 蓝氧 洗烘10kg  洗衣机上桶 开关' }),
    ent('select.mibx5_cn_1_f56_mode_p_2_3', '智能洗', { options: ['混合洗', '智能洗', '快速洗'], friendly_name: '米家洗衣机Pro 蓝氧 洗烘10kg  洗衣机上桶 模式' }),
    ent('number.mibx5_cn_1_f56_soak_time_p_2_36', '0', { min: 0, max: 120, step: 1, friendly_name: '米家洗衣机Pro 蓝氧 洗烘10kg  洗衣机上桶 浸泡时长' }),
    ent('select.mibx5_cn_1_f56_drying_level_p_2_26', '不烘干', { options: ['不烘干', '智能烘干', '定时烘干'], friendly_name: '米家洗衣机Pro 蓝氧 洗烘10kg  洗衣机上桶 烘干级别' }),
    ent('select.mibx5_cn_1_f56_drying_degree_p_2_31', 'Close', { options: ['Ironing', 'Wear Immediately', 'Store', 'Close'], friendly_name: '米家洗衣机Pro 蓝氧 洗烘10kg  洗衣机上桶 烘干程度' }),
    ent('sensor.mibx5_cn_1_f56_door_state_p_2_9', '舱门关闭且可被打开', { friendly_name: '米家洗衣机Pro 蓝氧 洗烘10kg  洗衣机上桶 门状态' }),
    // Distractor: dishwasher sharing status_p_2_2 naming
    ent('sensor.xiaomi_cn_2_s2_status_p_2_2', '待机中', { friendly_name: '米家智能台式洗碗机5套 S2  洗碗机 工作状态' }),
    ent('button.xiaomi_cn_2_s2_start_wash_a_2_1', 'unknown', { friendly_name: '米家智能台式洗碗机5套 S2  洗碗机 开始洗涤' }),
    // Curtains + distractors
    ent('cover.xiaomi_cn_3_003_s_9_curtain', 'open', { device_class: 'curtain', current_position: 100, supported_features: 11, friendly_name: '米家智能窗帘 3 Pro  窗帘' }),
    ent('cover.xiaomi_cn_3_003_s_2_left_curtain', 'open', { device_class: 'curtain', current_position: 100, friendly_name: '米家智能窗帘 3 Pro  左窗帘' }),
    ent('cover.xiaomi_cn_3_003_s_3_right_curtain', 'open', { device_class: 'curtain', current_position: 100, friendly_name: '米家智能窗帘 3 Pro  右窗帘' }),
    // Climates + distractors
    ent('climate.xiaomi_cn_4_f53h00', 'off', { current_temperature: 22, temperature: 25, min_temp: 16, max_temp: 30, hvac_modes: ['off', 'cool', 'heat'], supported_features: 1, friendly_name: '空调 巨省电 柔风版 大2匹 一级能效  空调' }),
    ent('climate.xiaomi_cn_5_h40h00', 'heat', { current_temperature: 24, temperature: 26, min_temp: 16, max_temp: 30, hvac_modes: ['off', 'cool', 'heat'], supported_features: 1, friendly_name: '空调Pro 健康风 1.5匹超一级能效  空调' }),
    ent('climate.xiaomi_cn_6_h50h00', 'off', { current_temperature: 21, temperature: 24, min_temp: 16, max_temp: 30, hvac_modes: ['off', 'cool', 'heat'], supported_features: 1, friendly_name: '空调 人感风 1.5匹新一级能效  空调' }),
    ent('climate.lumi_cn_7_mcn02', 'off', { friendly_name: '空调插座2  空调' }),
    ent('climate.isleep_cn_8_hs2205', 'off', { friendly_name: '绘睡水暖垫HS2205  电热毯' }),
    // Lights + distractors
    ent('light.yeelink_cn_9_lamp1_s_2_light', 'off', { supported_color_modes: ['color_temp'], min_color_temp_kelvin: 2700, max_color_temp_kelvin: 6500, friendly_name: '台灯  灯' }),
    ent('light.xiaomi_cn_10_indicator_light', 'on', { friendly_name: '空调 指示灯' }),
    ent('light.mibx5_cn_1_f56_s_11_light', 'off', { friendly_name: '米家洗衣机Pro 蓝氧 洗烘10kg * 筒灯' }),
    // Vacuum
    ent('vacuum.xiaomi_cn_11_c107', 'docked', { supported_features: 8192 | 4 | 16, friendly_name: '米家全能扫拖机器人M30 Pro' }),
    // Media players + distractors
    ent('media_player.xiaomi_cn_12_mih1', 'off', { device_class: 'tv', supported_features: 128 | 256 | 1 | 16384 | 4 | 8, volume_level: 0.2, is_volume_muted: false, friendly_name: '客厅的小米电视S55  电视' }),
    ent('media_player.xiaomi_cn_13_lx04', 'idle', { friendly_name: '小爱触屏音箱  音箱' }),
    // Fans + distractors
    ent('fan.dmaker_cn_14_p23_s_5_fan', 'off', { supported_features: 32 | 16 | 1 | 2, oscillating: false, percentage: 33, friendly_name: '米家直流变频两季扇  风扇' }),
    ent('fan.dmaker_cn_15_swift_s_2_air_purifier', 'on', { friendly_name: '米家循环风空气净化器  空气净化器' }),
  ]
  return Object.fromEntries(list.map(e => [e.entity_id, e]))
}

const REGISTRY: HaHubRegistryContext = {
  areas: [
    { area_id: 'ke_ting', name: '客厅' },
    { area_id: 'zhu_wo', name: '主卧' },
    { area_id: 'ci_wo', name: '次卧' },
    { area_id: 'yang_tai', name: '阳台' },
  ],
  devices: [
    { id: 'dev-ac-living', area_id: 'ke_ting', model: 'xiaomi.airc.f53h00', name: '客厅空调' },
    { id: 'dev-ac-main', area_id: 'zhu_wo', model: 'xiaomi.airc.h40h00', name: '主卧空调' },
    { id: 'dev-ac-second', area_id: 'ci_wo', model: 'xiaomi.airc.h50h00', name: '次卧空调' },
  ],
  entities: [
    { entity_id: 'climate.xiaomi_cn_4_f53h00', device_id: 'dev-ac-living' },
    { entity_id: 'climate.xiaomi_cn_5_h40h00', device_id: 'dev-ac-main' },
    { entity_id: 'climate.xiaomi_cn_6_h50h00', device_id: 'dev-ac-second' },
  ],
}

describe('HA Hub discovery & sibling resolution', () => {
  it('auto-discovers all 9 devices using states only (non-admin token safe)', () => {
    const discovered = discoverHaHubEntities(makeHomeEntities())
    expect(discovered).toEqual({
      washer: 'sensor.mibx5_cn_1_f56_status_p_2_2',
      'night-light': 'light.yeelink_cn_9_lamp1_s_2_light',
      curtain: 'cover.xiaomi_cn_3_003_s_9_curtain',
      'robot-vacuum': 'vacuum.xiaomi_cn_11_c107',
      television: 'media_player.xiaomi_cn_12_mih1',
      fan: 'fan.dmaker_cn_14_p23_s_5_fan',
      'air-conditioner': 'climate.xiaomi_cn_4_f53h00',
      main: 'climate.xiaomi_cn_5_h40h00',
      second: 'climate.xiaomi_cn_6_h50h00',
    })
  })

  it('auto-discovers all 9 devices with registry areas and resolves washer & curtain siblings', () => {
    const entities = makeHomeEntities()
    const discovered = discoverHaHubEntities(entities, REGISTRY)
    const ids = resolveHaHubIds(discovered, entities, REGISTRY)
    expect(ids.remaining).toBe('sensor.mibx5_cn_1_f56_left_time_p_2_10')
    expect(ids.remote).toBe('binary_sensor.mibx5_cn_1_f56_child_protected_status_p_2_29')
    expect(ids.startWash).toBe('button.mibx5_cn_1_f56_start_wash_a_2_2')
    expect(ids.pauseWash).toBe('button.mibx5_cn_1_f56_pause_a_2_3')
    expect(ids.stopWash).toBe('button.mibx5_cn_1_f56_stop_washing_a_2_1')
    expect(ids.washerPower).toBe('switch.mibx5_cn_1_f56_on_p_2_1')
    expect(ids.washerMode).toBe('select.mibx5_cn_1_f56_mode_p_2_3')
    expect(ids.washerSoak).toBe('number.mibx5_cn_1_f56_soak_time_p_2_36')
    expect(ids.washerDryLevel).toBe('select.mibx5_cn_1_f56_drying_level_p_2_26')
    expect(ids.washerDryDegree).toBe('select.mibx5_cn_1_f56_drying_degree_p_2_31')
    expect(ids.washerDoor).toBe('sensor.mibx5_cn_1_f56_door_state_p_2_9')
    expect(ids.left).toBe('cover.xiaomi_cn_3_003_s_2_left_curtain')
    expect(ids.right).toBe('cover.xiaomi_cn_3_003_s_3_right_curtain')

    expect(summarizeWasherSupport(discovered.washer, entities, REGISTRY)).toEqual({
      hasStartStop: true,
      hasSoakDryPreset: true,
      remoteState: 'on',
    })
  })
})

describe('HA Hub command planning & snapshot', () => {
  it('plans full 6-step washer soak + dry preset and other 8 device commands', () => {
    const entities = makeHomeEntities()
    const ids = resolveHaHubIds(discoverHaHubEntities(entities, REGISTRY), entities, REGISTRY)
    const { snapshot, commands } = buildHaHubSnapshot(entities, ids)

    const preset = commands.washer?.find(o => o.label === WASHER_SOAK_DRY_LABEL)
    expect(preset?.steps).toEqual([
      { domain: 'switch', service: 'turn_on', data: { entity_id: ids.washerPower }, delayMs: WASHER_SOAK_DRY_PRESET.powerOnDelayMs },
      { domain: 'select', service: 'select_option', data: { entity_id: ids.washerMode, option: '智能洗' }, delayMs: WASHER_SOAK_DRY_PRESET.stepDelayMs },
      { domain: 'number', service: 'set_value', data: { entity_id: ids.washerSoak, value: 20 }, delayMs: WASHER_SOAK_DRY_PRESET.stepDelayMs },
      { domain: 'select', service: 'select_option', data: { entity_id: ids.washerDryLevel, option: '智能烘干' }, delayMs: WASHER_SOAK_DRY_PRESET.stepDelayMs },
      { domain: 'select', service: 'select_option', data: { entity_id: ids.washerDryDegree, option: 'Store' }, delayMs: WASHER_SOAK_DRY_PRESET.stepDelayMs },
      { domain: 'button', service: 'press', data: { entity_id: ids.startWash } },
    ])

    expect(snapshot.actions['night-light']).toEqual(['开灯'])
    expect(snapshot.actions['air-conditioner']).toEqual(['制冷', '制热'])
    expect(snapshot.actions.main).toEqual(['制冷', '关机', '设为 25°C', '设为 27°C'])
    expect(snapshot.actions.curtain).toEqual(['打开', '停止', '合上'])
    expect(snapshot.actions['robot-vacuum']).toEqual(['开始清扫'])
    expect(snapshot.actions.television).toEqual(['开机'])
    expect(snapshot.actions.fan).toEqual(['打开'])
  })

  it('blocks washer ops when remote is off, door is open, or washer is busy', () => {
    const entities = makeHomeEntities()
    const ids = resolveHaHubIds(discoverHaHubEntities(entities, REGISTRY), entities, REGISTRY)

    entities[ids.remote!] = ent(ids.remote!, 'off')
    expect(planHaHubCommands('washer', entities, ids)).toEqual([])

    entities[ids.remote!] = ent(ids.remote!, 'on')
    entities[ids.washerDoor!] = ent(ids.washerDoor!, '舱门已开')
    expect(planHaHubCommands('washer', entities, ids).find(o => o.label === WASHER_SOAK_DRY_LABEL)).toBeUndefined()

    entities[ids.washerDoor!] = ent(ids.washerDoor!, '舱门关闭且可被打开')
    entities[ids.washer!] = ent(ids.washer!, '工作中')
    expect(planHaHubCommands('washer', entities, ids).find(o => o.label === WASHER_SOAK_DRY_LABEL)).toBeUndefined()
  })

  it('returns vacuum pause label matching HaQuick action mapping', () => {
    const entities = makeHomeEntities()
    entities['vacuum.xiaomi_cn_11_c107'] = ent('vacuum.xiaomi_cn_11_c107', 'cleaning', { supported_features: 8192 | 4 | 16 })
    const ids = resolveHaHubIds(discoverHaHubEntities(entities, REGISTRY), entities, REGISTRY)
    expect(planHaHubCommands('robot-vacuum', entities, ids).map(o => o.label)).toEqual(['暂停', '回充'])
  })
})

describe('HA Hub sequential execution & per-user config isolation', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    FakeHaWebSocket.reset()
    vi.stubGlobal('WebSocket', FakeHaWebSocket)
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('isolates config per userId and never stores tokens in hub config', () => {
    const storage = new MemoryStorage()
    saveHaHubConfig(storage, 'user-a', {
      baseUrl: 'https://ha-a.example.com/',
      entities: { washer: 'sensor.mibx5_cn_1_f56_status_p_2_2', fan: 'invalid-id' },
      enabled: true,
    })
    expect(loadHaHubConfig(storage, 'user-a')).toEqual({
      baseUrl: 'https://ha-a.example.com',
      entities: { washer: 'sensor.mibx5_cn_1_f56_status_p_2_2' },
      enabled: true,
    })
    expect(loadHaHubConfig(storage, 'user-b')).toBeNull()
    clearHaHubConfig(storage, 'user-a')
    expect(loadHaHubConfig(storage, 'user-a')).toBeNull()
  })

  it('fails fast with HaHubStepError when a step fails and aborts on expired liveness', async () => {
    const op = {
      label: WASHER_SOAK_DRY_LABEL,
      steps: [
        { domain: 'switch', service: 'turn_on', data: { entity_id: 'switch.a' }, delayMs: 1500 },
        { domain: 'number', service: 'set_value', data: { entity_id: 'number.b', value: 20 }, delayMs: 400 },
        { domain: 'button', service: 'press', data: { entity_id: 'button.c' } },
      ],
    }
    const call = vi.fn(async (step) => {
      if (step.service === 'set_value')
        throw new Error('rejected')
    })
    await expect(executeHaHubOp(op, call, { wait: async () => {} })).rejects.toBeInstanceOf(HaHubStepError)
    expect(call).toHaveBeenCalledTimes(2)

    let alive = true
    const call2 = vi.fn(async () => {})
    await expect(
      executeHaHubOp(op, call2, { wait: async () => { alive = false }, isAlive: () => alive }),
    ).rejects.toThrow('expired')
    expect(call2).toHaveBeenCalledTimes(1)
  })

  it('sends ordered WebSocket call_service frames for washer soak + dry preset', async () => {
    const entities = makeHomeEntities()
    FakeHaWebSocket.entities = Object.values(entities)
    const pool = createHaConnectionPool()
    const lease = await pool.acquire('https://ha.example.com', 'test-token')
    await vi.advanceTimersByTimeAsync(0)

    const ids = resolveHaHubIds(discoverHaHubEntities(entities, REGISTRY), entities, REGISTRY)
    const preset = planHaHubCommands('washer', entities, ids).find(o => o.label === WASHER_SOAK_DRY_LABEL)!

    await executeHaHubOp(
      preset,
      (step) => {
        const { entity_id: entityId, ...rest } = step.data
        return lease.callService(step.domain, step.service, rest, { entity_id: String(entityId) })
      },
      { wait: async () => {} },
    )

    expect(FakeHaWebSocket.calls.map(c => ({
      domain: c.domain,
      service: c.service,
      data: c.service_data,
      target: c.target?.entity_id,
    }))).toEqual([
      { domain: 'switch', service: 'turn_on', data: {}, target: ids.washerPower },
      { domain: 'select', service: 'select_option', data: { option: '智能洗' }, target: ids.washerMode },
      { domain: 'number', service: 'set_value', data: { value: 20 }, target: ids.washerSoak },
      { domain: 'select', service: 'select_option', data: { option: '智能烘干' }, target: ids.washerDryLevel },
      { domain: 'select', service: 'select_option', data: { option: 'Store' }, target: ids.washerDryDegree },
      { domain: 'button', service: 'press', data: {}, target: ids.startWash },
    ])

    lease.release()
    pool.close()
  })
})
