import { describe, expect, it } from 'vitest'
import { resolveInitialWeather } from '~/composables/scene-weather'
import { ambientLamp, intensity, defaultLighting } from '~/utils/scene3d/home-lights'

describe('scene weather selection', () => {
  it.each(['clear', 'cloudy', 'rain', 'snow'])('respects stored %s in either theme', (weather) => {
    expect(resolveInitialWeather(weather, 'default')).toBe(weather)
    expect(resolveInitialWeather(weather, 'christmas')).toBe(weather)
  })

  it.each([null, '', 'storm', 'Snow'])('uses theme defaults for %s', (stored) => {
    expect(resolveInitialWeather(stored, 'default')).toBe('clear')
    expect(resolveInitialWeather(stored, 'christmas')).toBe('snow')
  })

  it('raises automatic ambient lamp level for cloudy, rainy and snowy daytime', () => {
    expect(ambientLamp('day', 'clear')).toBe(0)
    expect(ambientLamp('day', 'cloudy')).toBe(0.25)
    expect(ambientLamp('day', 'rain')).toBe(0.55)
    expect(ambientLamp('day', 'snow')).toBe(0.22)
    expect(ambientLamp('night', 'snow')).toBe(1)
    expect(intensity('lounge', defaultLighting, ambientLamp('day', 'snow'))).toBeCloseTo(0.22)
    expect(intensity('lounge', defaultLighting, ambientLamp('day', 'clear'))).toBe(0)
  })
})
