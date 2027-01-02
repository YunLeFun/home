import { describe, expect, it } from 'vitest'
import { computeCapsuleClearance, resolveHomeHostCapabilities } from '~/composables/yunle-host'

describe('yunle host capsule clearance', () => {
  it('reserves right clearance in immersive mode when capsule overlaps the top-right edge', () => {
    expect(computeCapsuleClearance({
      titleBarVisible: false,
      capsuleVisible: true,
      capsuleRect: { x: 294, y: 12, width: 84, height: 34 },
      viewportWidth: 390,
    })).toBe(104)
  })

  it('returns zero clearance when native titlebar is visible', () => {
    expect(computeCapsuleClearance({
      titleBarVisible: true,
      capsuleVisible: true,
      capsuleRect: { x: 294, y: -44, width: 84, height: 34 },
      viewportWidth: 390,
    })).toBe(0)
  })

  it('returns zero clearance when capsule is hidden or outside top-right area', () => {
    expect(computeCapsuleClearance({
      titleBarVisible: false,
      capsuleVisible: false,
      capsuleRect: { x: 294, y: 12, width: 84, height: 34 },
      viewportWidth: 390,
    })).toBe(0)

    expect(computeCapsuleClearance({
      titleBarVisible: false,
      capsuleVisible: true,
      capsuleRect: { x: 12, y: 12, width: 84, height: 34 },
      viewportWidth: 390,
    })).toBe(0)
  })
})

describe('yunle host capability negotiation', () => {
  it('uses explicit env.capabilities while enforcing bridge permissions', () => {
    expect(resolveHomeHostCapabilities({
      envCapabilities: ['native.navigation', 'native.bar.segments', 'native.overlay.confirm'],
      version: 9,
      canNavigation: true,
      canPanel: true,
      canActionSheet: true,
      canConfirm: false,
    })).toEqual({
      navigation: true,
      panel: false,
      bars: true,
      barKinds: { header: false, segments: true, tools: false },
      actionSheet: false,
      confirm: false,
    })
  })

  it('falls back to legacy bridge version when env.capabilities is absent', () => {
    expect(resolveHomeHostCapabilities({
      envCapabilities: undefined,
      version: 9,
      canNavigation: true,
      canPanel: true,
      canConfirm: true,
    })).toEqual({
      navigation: true,
      panel: true,
      bars: true,
      barKinds: { header: true, segments: true, tools: true },
      actionSheet: false,
      confirm: true,
    })

    expect(resolveHomeHostCapabilities({
      envCapabilities: [],
      version: 8,
      canNavigation: true,
      canPanel: false,
    })).toEqual({
      navigation: true,
      panel: false,
      bars: false,
      barKinds: { header: false, segments: false, tools: false },
      actionSheet: false,
      confirm: false,
    })
  })
})
