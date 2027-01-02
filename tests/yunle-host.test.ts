import { describe, expect, it } from 'vitest'
import { computeCapsuleClearance } from '~/composables/yunle-host'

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
