import { describe, expect, it } from 'vitest'
import { isChristmasSeason, resolveInitialHomeTheme } from '~/composables/home-theme'

describe('home theme selection', () => {
  it('detects the Dec 20–28 Christmas season window', () => {
    expect(isChristmasSeason(new Date(2026, 11, 19))).toBe(false)
    expect(isChristmasSeason(new Date(2026, 11, 20))).toBe(true)
    expect(isChristmasSeason(new Date(2026, 11, 24))).toBe(true)
    expect(isChristmasSeason(new Date(2026, 11, 28))).toBe(true)
    expect(isChristmasSeason(new Date(2026, 11, 29))).toBe(false)
    expect(isChristmasSeason(new Date(2026, 6, 15))).toBe(false)
  })

  it('prefers explicit stored theme over the season default', () => {
    const christmasEve = new Date(2026, 11, 24)
    const summerDay = new Date(2026, 6, 15)

    expect(resolveInitialHomeTheme('default', christmasEve)).toBe('default')
    expect(resolveInitialHomeTheme('christmas', summerDay)).toBe('christmas')
    expect(resolveInitialHomeTheme(null, christmasEve)).toBe('christmas')
    expect(resolveInitialHomeTheme(null, summerDay)).toBe('default')
    expect(resolveInitialHomeTheme('invalid-value', christmasEve)).toBe('christmas')
    expect(resolveInitialHomeTheme('invalid-value', summerDay)).toBe('default')
  })
})
