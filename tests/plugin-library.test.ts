import { describe, expect, it } from 'vitest'
import { CLOUD_SYNC_EPOCH, selectCloudSyncDirection } from '~/utils/cloud-sync'
import {
  createPluginLibrarySnapshot,
  normalizeRemovedPlugins,
  parsePluginLibrarySnapshot,
} from '~/utils/plugin-library'

describe('plugin library persistence and sync', () => {
  it('migrates legacy plugin IDs into canonical device kinds in stable order', () => {
    expect(normalizeRemovedPlugins(['cn.elpsy.electric-fan', 'fun.yunle.air-conditioner', 'unknown', 42]))
      .toEqual(['air-conditioner', 'fan'])
    expect(normalizeRemovedPlugins(['fun.yunle.electric-fan', 'fun.yunle.night-light', 'fan']))
      .toEqual(['fan', 'night-light'])
  })

  it('migrates legacy plain-array localStorage records at the sync epoch so cloud wins', () => {
    const snapshot = parsePluginLibrarySnapshot(['cn.elpsy.electric-fan', 'television'])
    expect(snapshot).toEqual({
      version: 1,
      state: { removed: ['television', 'fan'] },
      changedAt: CLOUD_SYNC_EPOCH,
    })
    expect(selectCloudSyncDirection(snapshot.changedAt, '2026-12-04T00:00:00.000Z')).toBe('pull')
  })

  it('round-trips versioned snapshots with normalized timestamps', () => {
    const changedAt = '2026-12-04T03:15:00.000Z'
    const created = createPluginLibrarySnapshot(['night-light', 'fan'], changedAt)
    expect(parsePluginLibrarySnapshot(created)).toEqual({
      version: 1,
      state: { removed: ['fan', 'night-light'] },
      changedAt,
    })
  })
})
