import type { AcLimits, CoolingPlan, HeatLevel, HeatReading } from '@yunlefun-home/air-conditioner-core'
import { createHeatGovernor, planCooling } from '@yunlefun-home/air-conditioner-core'

/** Minimum cooldown between automated commands sent to a real air conditioner (10 min). */
export const MIN_COOLING_COMMAND_INTERVAL_MS = 10 * 60 * 1000
/** Duration automated real-device cooling pauses after any manual user action (30 min). */
export const MANUAL_ACTION_PAUSE_MS = 30 * 60 * 1000
/** Default dwell time before stepping down a heat level (30 s). */
export const COOLING_GOVERNOR_DWELL_MS = 30 * 1000

export interface CoolingAutomationSnapshot {
  enabled: boolean
  level: HeatLevel | null
  lastCelsius: number | null
  pausedUntil: number | null
  cooldownUntil: number | null
  lastDispatchedAt: number | null
  lastDispatchedLevel: HeatLevel | null
  lastPlan: CoolingPlan | null
}

export interface CoolingAutomationOptions {
  /** Minimum interval between two real-device commands in milliseconds. */
  minIntervalMs?: number
  /** Pause duration after a manual user operation in milliseconds. */
  manualPauseMs?: number
  /** Step-down dwell window for the core heat governor in milliseconds. */
  dwellMs?: number
  /** Return current target device temperature limits. */
  getLimits: () => AcLimits
  /** Return whether the bound real device is online and supports cooling. */
  isDeviceReady: () => boolean
  /** Dispatch a planned cooling state through the existing HA confirmation flow. */
  onCommand: (plan: CoolingPlan, level: HeatLevel) => void
  /** Optional hook invoked when internal snapshot changes. */
  onStatusChange?: (snapshot: CoolingAutomationSnapshot) => void
  /** Clock function for testing. */
  now?: () => number
}

export interface CoolingAutomationController {
  /** Opt in or out of real air-conditioner automation. Disabled by default. */
  setEnabled: (enabled: boolean) => boolean
  /** Feed a new reading from the active heat source. */
  handleReading: (reading: HeatReading) => CoolingPlan | null
  /** Pause automation for 30 minutes after any explicit manual user control. */
  notifyManualAction: (at?: number) => void
  /** Immediately disable automation when offline, unbound, or switching accounts. */
  stop: () => void
  /** Inspect the current automation state and pause/cooldown timestamps. */
  getSnapshot: () => CoolingAutomationSnapshot
}

/**
 * Policy controller that translates settled heat readings into throttled,
 * opt-in real air-conditioner commands following the Home safety guardrails.
 *
 * @param options - Device readiness, limits, command sink, and timing options
 * @returns Automation controller instance
 */
export function createCoolingAutomation(options: CoolingAutomationOptions): CoolingAutomationController {
  const minIntervalMs = options.minIntervalMs ?? MIN_COOLING_COMMAND_INTERVAL_MS
  const manualPauseMs = options.manualPauseMs ?? MANUAL_ACTION_PAUSE_MS
  const dwellMs = options.dwellMs ?? COOLING_GOVERNOR_DWELL_MS
  const now = options.now ?? (() => Date.now())

  let governor = createHeatGovernor({ dwellMs })
  let enabled = false
  let level: HeatLevel | null = null
  let lastCelsius: number | null = null
  let pausedUntil: number | null = null
  let lastDispatchedAt: number | null = null
  let lastDispatchedLevel: HeatLevel | null = null
  let lastPlan: CoolingPlan | null = null

  function getSnapshot(): CoolingAutomationSnapshot {
    const current = now()
    const activePause = pausedUntil !== null && pausedUntil > current ? pausedUntil : null
    const cooldownEnd = lastDispatchedAt !== null ? lastDispatchedAt + minIntervalMs : null
    const activeCooldown = cooldownEnd !== null && cooldownEnd > current ? cooldownEnd : null
    return {
      enabled,
      level,
      lastCelsius,
      pausedUntil: activePause,
      cooldownUntil: activeCooldown,
      lastDispatchedAt,
      lastDispatchedLevel,
      lastPlan,
    }
  }

  function emit() {
    options.onStatusChange?.(getSnapshot())
  }

  function stop() {
    const changed = enabled || level !== null || pausedUntil !== null || lastDispatchedLevel !== null || lastPlan !== null
    enabled = false
    level = null
    lastCelsius = null
    pausedUntil = null
    lastDispatchedLevel = null
    lastPlan = null
    governor = createHeatGovernor({ dwellMs })
    if (changed)
      emit()
  }

  function setEnabled(next: boolean) {
    if (!next) {
      stop()
      return false
    }
    if (!options.isDeviceReady()) {
      stop()
      return false
    }
    enabled = true
    pausedUntil = null
    lastDispatchedLevel = null
    governor = createHeatGovernor({ dwellMs })
    emit()
    return true
  }

  function notifyManualAction(at = now()) {
    if (!enabled)
      return
    pausedUntil = at + manualPauseMs
    // Clear last dispatched level so automation can re-evaluate cleanly once the pause ends.
    lastDispatchedLevel = null
    emit()
  }

  function handleReading(reading: HeatReading): CoolingPlan | null {
    if (!enabled)
      return null
    if (!options.isDeviceReady()) {
      stop()
      return null
    }

    const at = Number.isFinite(reading.at) ? reading.at : now()
    const settled = governor({ ...reading, at })
    level = settled
    lastCelsius = typeof reading.celsius === 'number' && Number.isFinite(reading.celsius) ? reading.celsius : null

    if (pausedUntil !== null && at < pausedUntil) {
      emit()
      return null
    }
    if (pausedUntil !== null && at >= pausedUntil)
      pausedUntil = null

    if (settled === 'nominal') {
      lastDispatchedLevel = 'nominal'
      emit()
      return null
    }

    if (settled === lastDispatchedLevel) {
      emit()
      return null
    }

    if (lastDispatchedAt !== null && at - lastDispatchedAt < minIntervalMs) {
      emit()
      return null
    }

    const plan = planCooling(settled, options.getLimits())
    if (!plan) {
      emit()
      return null
    }

    lastDispatchedAt = at
    lastDispatchedLevel = settled
    lastPlan = plan
    options.onCommand(plan, settled)
    emit()
    return plan
  }

  return {
    setEnabled,
    handleReading,
    notifyManualAction,
    stop,
    getSnapshot,
  }
}
