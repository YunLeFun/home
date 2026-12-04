import { computed } from 'vue'
import { isUnknownRecord } from '~/utils/cloud-sync'

export interface CloudSyncRecord<T> {
  id: string
  state: T
  changedAt: string
}

interface CloudRecordOptions {
  collection: string
  keyField: 'deviceId' | 'slot'
  keyValue: string
  ownerId?: string
}

class CloudSyncUnauthorizedError extends Error {
  statusCode = 401

  constructor(message = '登录 YunLe 后即可同步到云端') {
    super(message)
    this.name = 'CloudSyncUnauthorizedError'
  }
}

export function isCloudSyncUnauthorizedError(error: unknown) {
  return error instanceof CloudSyncUnauthorizedError
    || (isUnknownRecord(error) && error.statusCode === 401)
}

export function useCloudSync() {
  const isConfigured = computed(() => false)

  async function readRecord<T>(_options: CloudRecordOptions): Promise<CloudSyncRecord<T> | null> {
    return null
  }

  async function writeRecord<T>(
    _options: CloudRecordOptions,
    _state: T,
    _changedAt: string,
    _current?: CloudSyncRecord<T> | null,
  ): Promise<CloudSyncRecord<T> | null> {
    return null
  }

  return {
    isConfigured,
    readRecord,
    writeRecord,
  }
}
