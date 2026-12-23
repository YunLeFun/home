// @unocss-include
import { onMounted, onUnmounted, shallowRef, watch } from 'vue'
import { type HomeThemeId, useHomeTheme } from './home-theme'

export type SceneWeather = 'clear' | 'cloudy' | 'rain' | 'snow'

export const SCENE_WEATHER_STORAGE_KEY = 'yun-home:weather:v1'
export const SCENE_WEATHER_OPTIONS = [
  { id: 'clear', label: '晴朗', icon: 'i-carbon-sun' },
  { id: 'cloudy', label: '多云', icon: 'i-carbon-cloudy' },
  { id: 'rain', label: '细雨', icon: 'i-carbon-rain' },
  { id: 'snow', label: '飘雪', icon: 'i-carbon-snowflake' },
] as const

function isWeather(value: string | null): value is SceneWeather {
  return SCENE_WEATHER_OPTIONS.some(option => option.id === value)
}

export function resolveInitialWeather(stored: string | null, theme: HomeThemeId): SceneWeather {
  if (isWeather(stored))
    return stored
  return theme === 'christmas' ? 'snow' : 'clear'
}

export function useSceneWeather() {
  const homeTheme = useHomeTheme()
  const weather = useState<SceneWeather>('scene-weather', () => 'clear')
  const explicit = useState<boolean>('scene-weather-explicit', () => false)
  const hydrated = useState<boolean>('scene-weather-hydrated', () => false)

  onMounted(() => {
    if (hydrated.value) {
      if (!explicit.value)
        weather.value = resolveInitialWeather(null, homeTheme.theme.value)
      return
    }
    let stored: string | null
    try {
      stored = localStorage.getItem(SCENE_WEATHER_STORAGE_KEY)
    }
    catch {
      stored = null
    }
    explicit.value = isWeather(stored)
    weather.value = resolveInitialWeather(stored, homeTheme.theme.value)
    hydrated.value = true
  })

  watch(homeTheme.theme, (theme) => {
    if (!explicit.value)
      weather.value = resolveInitialWeather(null, theme)
  })

  function setWeather(next: SceneWeather) {
    weather.value = next
    explicit.value = true
    try {
      localStorage.setItem(SCENE_WEATHER_STORAGE_KEY, next)
    }
    catch {
      /* Keep the session preference when storage is unavailable. */
    }
  }

  function cycleWeather() {
    const index = SCENE_WEATHER_OPTIONS.findIndex(option => option.id === weather.value)
    setWeather((SCENE_WEATHER_OPTIONS[index + 1] ?? SCENE_WEATHER_OPTIONS[0]).id)
  }

  return { weather, explicit, setWeather, cycleWeather }
}

export function useRainAmbiance() {
  const playing = shallowRef(false)
  let context: AudioContext | undefined
  let volume: GainNode | undefined

  function stop() {
    const audio = context
    context = undefined
    playing.value = false
    if (!audio)
      return
    const gain = volume?.gain
    volume = undefined
    if (gain && audio.state === 'running') {
      const now = audio.currentTime
      const level = gain.value
      gain.cancelScheduledValues(now)
      gain.setValueAtTime(level, now)
      gain.linearRampToValueAtTime(0, now + 0.3)
      window.setTimeout(() => audio.close().catch(() => {}), 350)
    }
    else {
      void audio.close().catch(() => {})
    }
  }

  async function start() {
    if (context || typeof window === 'undefined' || !window.AudioContext)
      return
    let audio: AudioContext | undefined
    try {
      audio = new window.AudioContext()
      context = audio
      if (audio.state === 'suspended')
        await audio.resume()
      if (context !== audio)
        return
      if (audio.state !== 'running') {
        stop()
        return
      }

      const buffer = audio.createBuffer(1, audio.sampleRate * 5, audio.sampleRate)
      const samples = buffer.getChannelData(0)
      for (let i = 0; i < samples.length; i++)
        samples[i] = Math.random() * 2 - 1
      const source = audio.createBufferSource()
      source.buffer = buffer
      source.loop = true
      const low = audio.createBiquadFilter()
      low.type = 'lowpass'
      low.frequency.value = 1800
      const high = audio.createBiquadFilter()
      high.type = 'highpass'
      high.frequency.value = 150
      volume = audio.createGain()
      volume.gain.setValueAtTime(0, audio.currentTime)
      volume.gain.linearRampToValueAtTime(0.16, audio.currentTime + 0.8)
      source.connect(low).connect(high).connect(volume).connect(audio.destination)
      source.start()
      playing.value = true
    }
    catch {
      if (audio === context)
        stop()
    }
  }

  function toggle() {
    if (context)
      stop()
    else
      void start()
  }

  onUnmounted(stop)
  return { playing, start, stop, toggle }
}
