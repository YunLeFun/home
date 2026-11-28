import type { AcSoundMode } from '@yunlefun-home/air-conditioner-core'

export type AcToneKind = 'beep' | 'on' | 'off'

let audioContext: AudioContext | null = null

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined')
    return null
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!Ctor)
    return null
  try {
    audioContext ??= new Ctor()
    if (audioContext.state === 'suspended')
      void audioContext.resume().catch(() => {})
    return audioContext
  }
  catch {
    return null
  }
}

function scheduleNote(ctx: AudioContext, frequency: number, startOffset: number, duration: number, peakGain: number) {
  const start = ctx.currentTime + startOffset
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.type = 'sine'
  osc.frequency.setValueAtTime(frequency, start)
  gain.gain.setValueAtTime(0.0001, start)
  gain.gain.exponentialRampToValueAtTime(peakGain, start + 0.008)
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration)
  osc.connect(gain)
  gain.connect(ctx.destination)
  osc.start(start)
  osc.stop(start + duration + 0.01)
}

/**
 * Play a short tactile synthesized tone for air conditioner actions.
 *
 * @param kind - Interaction sound type
 * @param mode - Current sound mode (`normal` | `sleep` | `mute`)
 */
export function playAcTone(kind: AcToneKind, mode: AcSoundMode): void {
  if (mode === 'mute')
    return
  const ctx = getAudioContext()
  if (!ctx)
    return
  const peak = mode === 'sleep' ? 0.035 : 0.09
  try {
    if (kind === 'beep') {
      scheduleNote(ctx, 2400, 0, 0.055, peak)
    }
    else if (kind === 'on') {
      scheduleNote(ctx, 1760, 0, 0.075, peak)
      scheduleNote(ctx, 2349, 0.068, 0.11, peak * 0.95)
    }
    else {
      scheduleNote(ctx, 1976, 0, 0.07, peak * 0.9)
      scheduleNote(ctx, 1480, 0.065, 0.11, peak * 0.8)
    }
  }
  catch {
    // Audio playback is strictly decorative; ignore browser autoplay restrictions.
  }
}
