import type { DeviceKind } from '~/types'
import { HOME_DEVICE_ORDER } from '~/constants/home'
import { CLOUD_SYNC_EPOCH, isUnknownRecord, normalizeSyncTimestamp } from './cloud-sync'

export interface PluginLibraryState {
  removed: DeviceKind[]
}

export interface PluginLibrarySnapshot {
  version: 1
  state: PluginLibraryState
  changedAt: string
}

const LEGACY_PLUGIN_KIND_ALIASES: Record<string, DeviceKind> = {
  'fun.yunle.air-conditioner': 'air-conditioner',
  'cn.elpsy.electric-fan': 'fan',
  'fun.yunle.electric-fan': 'fan',
  'fun.yunle.night-light': 'night-light',
  'fun.yunle.christmas-tree': 'christmas-tree',
}

/**
 * Normalize a list of removed plugin identifiers or device kinds into the
 * canonical device kind order, migrating historical plugin IDs.
 *
 * @param value - Untrusted array of device kinds or legacy plugin IDs
 * @returns Canonical deduplicated list of removed device kinds
 */
export function normalizeRemovedPlugins(value: unknown): DeviceKind[] {
  if (!Array.isArray(value))
    return []
  const normalized = value.map(item => typeof item === 'string' ? (LEGACY_PLUGIN_KIND_ALIASES[item] ?? item) : item)
  return HOME_DEVICE_ORDER.filter(kind => normalized.includes(kind))
}

/**
 * Parse a persisted localStorage or CloudBase plugin-library payload.
 * Legacy plain arrays migrate with the epoch timestamp so newer cloud state wins.
 *
 * @param value - Parsed JSON from storage or cloud record
 * @returns Normalized versioned snapshot
 */
export function parsePluginLibrarySnapshot(value: unknown): PluginLibrarySnapshot {
  if (Array.isArray(value)) {
    return {
      version: 1,
      state: { removed: normalizeRemovedPlugins(value) },
      changedAt: CLOUD_SYNC_EPOCH,
    }
  }
  if (isUnknownRecord(value)) {
    const stateRecord = isUnknownRecord(value.state) ? value.state : value
    return {
      version: 1,
      state: { removed: normalizeRemovedPlugins(stateRecord.removed) },
      changedAt: normalizeSyncTimestamp(value.changedAt),
    }
  }
  return {
    version: 1,
    state: { removed: [] },
    changedAt: CLOUD_SYNC_EPOCH,
  }
}

/**
 * Build a versioned plugin-library snapshot for persistence.
 *
 * @param removed - Removed device kinds
 * @param changedAt - ISO timestamp of the latest change
 * @returns Versioned snapshot ready for storage or cloud sync
 */
export function createPluginLibrarySnapshot(removed: DeviceKind[], changedAt: string): PluginLibrarySnapshot {
  return {
    version: 1,
    state: { removed: normalizeRemovedPlugins(removed) },
    changedAt: normalizeSyncTimestamp(changedAt),
  }
}
