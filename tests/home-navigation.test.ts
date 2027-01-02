import { describe, expect, it, vi } from 'vitest'
import { navigationWriter } from '~/composables/home-navigation'
import { HOME_DEVICE_ORDER, HOME_TEMPLATES } from '~/constants/home'
import { createDefaultDeviceState, isDeviceAction } from '~/utils/device'
import { quickDevicePanel } from '~/utils/home-device-panel'
import { availablePanels, homeNavigation, navigationAction, type NavigationBar } from '~/utils/home-navigation'
import { devicesPanel, footprintsPanel, lightsPanel } from '~/utils/home-panels'
import { defaultLighting, zones } from '~/utils/scene3d/home-lights'

const navigation = homeNavigation({
  panels: availablePanels(true, true),
  selected: 'lights',
  night: true,
  christmas: false,
})
const toolbar: NavigationBar = {
  kind: 'tools',
  frame: { x: 12, y: 540, width: 320, height: 50 },
  items: [
    { id: 'time', icon: 'moon', title: '切换到夜晚', selected: false, disabled: false },
    { id: 'resident', icon: 'cloud', title: '小云搬家中', selected: false, disabled: true },
  ],
}
const panel = lightsPanel(defaultLighting, 1, vi.fn(), vi.fn()).payload

describe('mobile home navigation', () => {
  it('only accepts events declared in the corresponding navigation group', () => {
    expect(navigation.tabs.map(tab => tab.id)).toEqual(['home', 'devices', 'lights', 'footprints'])
    expect(navigation.appearance).toBe('dark')
    expect(navigationAction(navigation, { kind: 'tab', id: 'lights' })?.id).toBe('lights')
    expect(navigationAction(navigation, { kind: 'menu', id: 'ha' })?.id).toBe('ha')
    expect(navigationAction(navigation, { kind: 'menu', id: 'immersive' })?.id).toBe('immersive')
    expect(navigationAction(navigation, { kind: 'tab', id: 'immersive' })).toBeUndefined()
    expect(navigationAction(navigation, { kind: 'menu', id: 'lights' })).toBeUndefined()
    const bar = { ...navigation, bars: [toolbar] }
    expect(navigationAction(bar, { kind: 'tools', id: 'time' })?.id).toBe('time')
    expect(navigationAction(bar, { kind: 'tools', id: 'resident' })).toBeUndefined()
    expect(navigationAction(bar, { kind: 'segments', id: 'time' })).toBeUndefined()
    expect(navigationAction(navigation, null)).toBeUndefined()
  })

  it('drops tabs that are unavailable in the new home', () => {
    const compact = homeNavigation({
      panels: availablePanels(false, false), selected: 'lights', night: false, christmas: true,
    })
    expect(compact.selectedTab).toBe('home')
    expect(compact.tabs.map(tab => tab.id)).toEqual(['home', 'devices'])
    expect(navigationAction(compact, { kind: 'tab', id: 'lights' })).toBeUndefined()
    expect(compact).not.toHaveProperty('bars')
  })
})

describe('declarative interaction panels', () => {
  it.each(HOME_DEVICE_ORDER)('uses the local %s reducer without passing its state to iOS', (kind) => {
    const dispatch = vi.fn()
    const device = <K extends typeof HOME_DEVICE_ORDER[number]>(id: K) => ({
      state: { value: createDefaultDeviceState(id, '2026-07-15T08:00:00.000Z') },
      dispatch,
    })
    const devices = {
      'air-conditioner': device('air-conditioner'),
      'fan': device('fan'),
      'television': device('television'),
      'robot-vacuum': device('robot-vacuum'),
      'hand-warmer': device('hand-warmer'),
      'night-light': device('night-light'),
      'christmas-tree': device('christmas-tree'),
    }
    const open = vi.fn()
    const quick = quickDevicePanel(kind, devices, '模拟', open, vi.fn())
    expect(quick.payload.preferredHeight).toBeLessThanOrEqual(390)
    expect(JSON.stringify(quick.payload)).not.toMatch(/https?:|sourceUrl|stateChangedAt|dispatch/)
    for (const row of quick.payload.sections[0]!.rows) {
      const value = row.kind === 'choice' ? row.options[1]!.id : row.kind === 'slider' ? 40 : undefined
      quick.receive({ panel: 'devices', kind: row.kind, id: row.id, value })
      expect(dispatch).toHaveBeenCalledOnce()
      expect(isDeviceAction(kind, dispatch.mock.calls[0]![0])).toBe(true)
      dispatch.mockClear()
    }
    quick.receive({ panel: 'devices', kind: 'action', id: 'details' })
    expect(open).toHaveBeenCalledOnce()
    expect(dispatch).not.toHaveBeenCalled()
  })

  it('bounds brightness and ignores stale events, invalid options and mismatched control kinds', () => {
    const update = vi.fn()
    const dismiss = vi.fn()
    const light = lightsPanel(defaultLighting, 0, update, dismiss)
    const brightness = { panel: 'lights', id: 'brightness', kind: 'slider', value: 75 }
    for (const value of [0, 9, 14, Infinity, 105, '75', null])
      light.receive({ ...brightness, value })
    light.receive({ ...brightness, panel: 'devices' })
    light.receive({ ...brightness, kind: 'choice' })
    light.receive({ ...brightness, id: 'zone-lounge' })
    light.receive({ panel: 'lights', kind: 'choice', id: 'preset', value: 'toggle' })
    light.receive({ panel: 'devices', kind: 'dismiss' })
    expect(update).not.toHaveBeenCalled()
    expect(dismiss).not.toHaveBeenCalled()
    light.receive(brightness)
    expect(update).toHaveBeenLastCalledWith({ modes: {}, brightness: 75 })
    light.receive({ panel: 'lights', kind: 'choice', id: 'zone-lounge', value: 'off' })
    expect(update).toHaveBeenLastCalledWith({ modes: { lounge: 'off' }, brightness: 100 })
    light.receive({ panel: 'lights', kind: 'choice', id: 'preset', value: 'on' })
    expect(update.mock.lastCall?.[0].modes).toEqual(Object.fromEntries(zones.map(([key]) => [key, 'on'])))
    expect(defaultLighting.modes).toEqual({})
    light.receive({ panel: 'lights', kind: 'dismiss' })
    expect(dismiss).toHaveBeenCalledOnce()
  })

  it('keeps callbacks and internal identifiers out of WebKit payloads', () => {
    const select = vi.fn()
    const devices = devicesPanel(select, vi.fn(), vi.fn())
    const visit = footprintsPanel([HOME_TEMPLATES['cloud-apartment']], 'cloud-apartment', select, vi.fn())
    for (const payload of [devices.payload, visit.payload, panel]) {
      expect(JSON.parse(JSON.stringify(payload))).toStrictEqual(payload)
      expect(JSON.stringify(payload)).not.toMatch(/perform|cloud-apartment|https?:|entity_id/)
    }
    visit.receive({ kind: 'action', panel: 'footprints', id: 'plan0' })
    devices.receive({ kind: 'action', panel: 'devices', id: 'night-light' })
    expect(select.mock.calls).toEqual([['cloud-apartment'], ['night-light']])
  })
})

describe('iOS host acknowledgements', () => {
  it('serializes a slow reply and removes controls before a pending exit resolves', async () => {
    const calls: unknown[] = []
    let accept!: (value: boolean) => void
    const reply = new Promise<boolean>((resolve) => { accept = resolve })
    const acknowledge = vi.fn()
    const send = navigationWriter(() => ({
      setAppNavigation: (next) => {
        calls.push(next?.selectedTab ?? 'clear')
        return next ? reply : Promise.resolve(true)
      },
    }), acknowledge)
    const first = send({ navigation, panel: null })
    await Promise.resolve()
    void send({ navigation: { ...navigation, selectedTab: 'home' }, panel: null })
    const clear = send(null)
    accept(true)
    await Promise.all([first, clear])
    expect(calls).toEqual(['lights', 'clear'])
    expect(acknowledge.mock.calls).toEqual([[null]])
  })

  it('keeps navigation when a panel write fails and clears a previous panel', async () => {
    const acknowledge = vi.fn()
    const setAppNavigation = vi.fn().mockResolvedValue(true)
    const setAppPanel = vi.fn().mockResolvedValueOnce(true).mockRejectedValueOnce(new Error('rejected')).mockResolvedValue(true)
    const send = navigationWriter(() => ({ setAppNavigation, setAppPanel }), acknowledge)
    await send({ navigation, panel })
    expect(acknowledge).toHaveBeenLastCalledWith({ navigation, panel })
    await send({ navigation, panel: { ...panel, subtitle: '新的状态' } })
    expect(setAppPanel).toHaveBeenLastCalledWith(null)
    expect(setAppNavigation).toHaveBeenCalledOnce()
    expect(acknowledge).toHaveBeenLastCalledWith({ navigation, panel: null })
  })

  it('retries without accessories and recovers after host failures', async () => {
    const acknowledge = vi.fn()
    const setAppNavigation = vi.fn()
      .mockResolvedValueOnce(false).mockResolvedValueOnce(true)
      .mockImplementationOnce(() => { throw new Error('document changed') })
      .mockResolvedValue(true)
    const send = navigationWriter(() => ({ setAppNavigation }), acknowledge)
    await send({ navigation: { ...navigation, bars: [toolbar] }, panel })
    expect(setAppNavigation).toHaveBeenLastCalledWith(navigation)
    expect(acknowledge).toHaveBeenLastCalledWith({ navigation, panel: null })
    await send({ navigation, panel: null })
    expect(setAppNavigation).toHaveBeenLastCalledWith(null)
    expect(acknowledge).toHaveBeenLastCalledWith(null)
    await send({ navigation, panel: null })
    expect(acknowledge).toHaveBeenLastCalledWith({ navigation, panel: null })
  })
})
