import { describe, expect, it, vi } from 'vitest'
import { HOME_DEVICE_ORDER } from '~/constants/home'
import { createDefaultDeviceState, isDeviceAction } from '~/utils/device'
import { quickDevicePanel } from '~/utils/home-device-panel'
import { availablePanels, homeNavigation, homeTopControls, menuAction } from '~/utils/home-navigation'
import { devicesPanel, lightsPanel } from '~/utils/home-panels'
import { defaultLighting, zones } from '~/utils/scene3d/home-lights'

const navigation = homeNavigation({
  panels: availablePanels(true, true),
  selected: 'lights',
  night: true,
  christmas: false,
})
const panel = lightsPanel(defaultLighting, 1, vi.fn(), vi.fn()).payload

describe('mobile home navigation', () => {
  it('only exposes the menus for the current screen', () => {
    expect(navigation.tabs.map(tab => tab.id)).toEqual(['home', 'devices', 'lights', 'footprints'])
    expect(navigation.appearance).toBe('dark')
    expect(menuAction(navigation, 'ha')).toBe('ha')
    expect(menuAction(navigation, 'immersive')).toBe('immersive')
    expect(menuAction(navigation, 'lights')).toBeUndefined()
  })

  const options = {
    capabilities: new Set(['native.bar.header', 'native.bar.segments', 'native.bar.placement']),
    currentHome: true,
    rooms: [{ id: 'private-id', shortName: '客厅' }, { id: 'bedroom', shortName: '卧室' }],
    title: '自己的小家',
    activeRoom: 'private-id',
    signedIn: false,
    pending: true,
  }

  it('keeps header and rooms on Web for partial capabilities, private plans and rich counters', () => {
    for (const bit of options.capabilities) {
      const capabilities = new Set(options.capabilities)
      capabilities.delete(bit)
      expect(homeTopControls({ ...options, capabilities })).toBeNull()
    }
    expect(homeTopControls({ ...options, currentHome: false, title: 'private plan name' })).toBeNull()
    expect(homeTopControls({ ...options, rooms: [] })).toBeNull()
    expect(homeTopControls({ ...options, rooms: Array.from({ length: 10 }, () => options.rooms[0]!) })).toBeNull()
  })

  it('sends display fields and stable opaque action IDs with exactly one selected room', () => {
    const top = homeTopControls(options)
    expect(top?.header.find(item => item.id === 'account')).toMatchObject({ disabled: true, selected: false })
    expect(top?.segments.filter(item => item.selected).map(item => item.id)).toEqual(['room0'])
    expect(JSON.stringify(top)).not.toMatch(/private-id|bedroom|frame|perform/)
    const stale = homeTopControls({ ...options, activeRoom: 'missing' })
    expect(stale?.segments.filter(item => item.selected).map(item => item.id)).toEqual(['overview'])
  })

  it('drops tabs that are unavailable in the new home', () => {
    const compact = homeNavigation({
      panels: availablePanels(false, false), selected: 'lights', night: false, christmas: true,
    })
    expect(compact.selectedTab).toBe('home')
    expect(compact.tabs.map(tab => tab.id)).toEqual(['home', 'devices'])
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
    for (const payload of [devices.payload, panel]) {
      expect(JSON.parse(JSON.stringify(payload))).toStrictEqual(payload)
      expect(JSON.stringify(payload)).not.toMatch(/perform|cloud-apartment|https?:|entity_id/)
    }
    devices.receive({ kind: 'action', panel: 'devices', id: 'night-light' })
    expect(select.mock.calls).toEqual([['night-light']])
  })
})
