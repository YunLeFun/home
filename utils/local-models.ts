import type { LocalModelFormat, LocalModelMeta } from '~/types'

export const LOCAL_MODEL_ID_PREFIX = 'local-model:'
export const LOCAL_MODELS_DB_NAME = 'yun-home-local-models-v1'
export const LOCAL_MODELS_STORE = 'models'
export const ACTIVE_LOCAL_MODEL_STORAGE_KEY = 'yun-home:active-model:v1'
export const MAX_LOCAL_MODELS = 12
export const MAX_LOCAL_MODEL_BYTES = 50 * 1024 * 1024

interface StoredLocalModelRecord {
  id: string
  meta: LocalModelMeta
  blob: Blob
}

export function isLocalModelId(value: unknown): value is string {
  return typeof value === 'string' && value.startsWith(LOCAL_MODEL_ID_PREFIX) && value.length > LOCAL_MODEL_ID_PREFIX.length
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0)
    return '0 B'
  if (bytes < 1024)
    return `${Math.round(bytes)} B`
  if (bytes < 1024 * 1024)
    return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function sanitizeModelName(raw: string, fallback = '我的 3D 小家'): string {
  const cleaned = raw.replace(/\s+/g, ' ').trim().slice(0, 30)
  return cleaned || fallback
}

function hasExternalUri(entry: unknown): boolean {
  if (!entry || typeof entry !== 'object')
    return false
  const uri = (entry as { uri?: unknown }).uri
  return typeof uri === 'string' && uri.trim().length > 0 && !uri.trim().toLowerCase().startsWith('data:')
}

export function validateLocalModelFile(
  fileName: string,
  bytes: Uint8Array,
): { ok: true, format: LocalModelFormat, defaultName: string } | { ok: false, error: string } {
  if (bytes.byteLength === 0)
    return { ok: false, error: '模型文件为空，请重新选择' }
  if (bytes.byteLength > MAX_LOCAL_MODEL_BYTES)
    return { ok: false, error: `单个模型文件不能超过 ${Math.round(MAX_LOCAL_MODEL_BYTES / (1024 * 1024))} MB` }

  const match = fileName.trim().match(/\.([^.]+)$/)
  const ext = match?.[1]?.toLowerCase()
  if (ext !== 'glb' && ext !== 'gltf')
    return { ok: false, error: '仅支持上传 .glb 或单文件 .gltf 格式的 3D 模型' }

  const baseName = fileName.trim().replace(/\.[^.]+$/, '')
  const defaultName = sanitizeModelName(baseName, '我的 3D 小家')

  if (ext === 'glb') {
    if (bytes.byteLength < 12)
      return { ok: false, error: '该 .glb 文件头不完整，可能已损坏' }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const magic = view.getUint32(0, true)
    const version = view.getUint32(4, true)
    if (magic !== 0x46546C67 || version !== 2)
      return { ok: false, error: '不是有效的 glTF 2.0 二进制 .glb 模型文件' }
    return { ok: true, format: 'glb', defaultName }
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(new TextDecoder().decode(bytes))
  }
  catch {
    return { ok: false, error: '该 .gltf 文件 JSON 解析失败，请检查文件是否完整' }
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
    return { ok: false, error: '无效的 .gltf 结构' }

  const doc = parsed as { asset?: { version?: unknown }, buffers?: unknown[], images?: unknown[] }
  if (!doc.asset || typeof doc.asset.version !== 'string')
    return { ok: false, error: '无效的 .gltf 文件：缺少 asset.version' }

  const externalBuffer = Array.isArray(doc.buffers) && doc.buffers.some(hasExternalUri)
  const externalImage = Array.isArray(doc.images) && doc.images.some(hasExternalUri)
  if (externalBuffer || externalImage) {
    return {
      ok: false,
      error: '该 .gltf 引用了外部贴图或 .bin 文件，浏览器无法单独加载；请在建模工具中导出为单文件 .glb 后上传',
    }
  }

  return { ok: true, format: 'gltf', defaultName }
}

export function isLocalModelStorageSupported(): boolean {
  return typeof window !== 'undefined' && typeof indexedDB !== 'undefined'
}

function openModelsDb(): Promise<IDBDatabase> {
  if (!isLocalModelStorageSupported())
    return Promise.reject(new Error('当前浏览器不支持 IndexedDB 本机存储'))

  return new Promise((resolve, reject) => {
    const request = indexedDB.open(LOCAL_MODELS_DB_NAME, 1)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(LOCAL_MODELS_STORE))
        db.createObjectStore(LOCAL_MODELS_STORE, { keyPath: 'id' })
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('打开本机模型存储失败'))
  })
}

export async function idbListLocalModels(): Promise<LocalModelMeta[]> {
  if (!isLocalModelStorageSupported())
    return []
  const db = await openModelsDb()
  try {
    return await new Promise<LocalModelMeta[]>((resolve, reject) => {
      const tx = db.transaction(LOCAL_MODELS_STORE, 'readonly')
      const store = tx.objectStore(LOCAL_MODELS_STORE)
      const request = store.getAll()
      request.onsuccess = () => {
        const records = (request.result as StoredLocalModelRecord[] | undefined) ?? []
        const list = records
          .map(record => record.meta)
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        resolve(list)
      }
      request.onerror = () => reject(request.error ?? new Error('读取本机模型列表失败'))
    })
  }
  finally {
    db.close()
  }
}

export async function idbPutLocalModel(meta: LocalModelMeta, blob: Blob): Promise<void> {
  const db = await openModelsDb()
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(LOCAL_MODELS_STORE, 'readwrite')
      const store = tx.objectStore(LOCAL_MODELS_STORE)
      store.put({ id: meta.id, meta, blob } satisfies StoredLocalModelRecord)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error ?? new Error('保存本机模型失败'))
    })
  }
  finally {
    db.close()
  }
}

export async function idbGetLocalModel(id: string): Promise<{ meta: LocalModelMeta, blob: Blob } | null> {
  if (!isLocalModelStorageSupported())
    return null
  const db = await openModelsDb()
  try {
    return await new Promise<{ meta: LocalModelMeta, blob: Blob } | null>((resolve, reject) => {
      const tx = db.transaction(LOCAL_MODELS_STORE, 'readonly')
      const store = tx.objectStore(LOCAL_MODELS_STORE)
      const request = store.get(id)
      request.onsuccess = () => {
        const record = request.result as StoredLocalModelRecord | undefined
        resolve(record ? { meta: record.meta, blob: record.blob } : null)
      }
      request.onerror = () => reject(request.error ?? new Error('读取本机模型失败'))
    })
  }
  finally {
    db.close()
  }
}

export async function idbRenameLocalModel(id: string, name: string): Promise<LocalModelMeta | null> {
  const existing = await idbGetLocalModel(id)
  if (!existing)
    return null
  const updated: LocalModelMeta = {
    ...existing.meta,
    name: sanitizeModelName(name, existing.meta.name),
    updatedAt: new Date().toISOString(),
  }
  await idbPutLocalModel(updated, existing.blob)
  return updated
}

export async function idbDeleteLocalModel(id: string): Promise<boolean> {
  if (!isLocalModelStorageSupported())
    return false
  const existing = await idbGetLocalModel(id)
  if (!existing)
    return false
  const db = await openModelsDb()
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(LOCAL_MODELS_STORE, 'readwrite')
      const store = tx.objectStore(LOCAL_MODELS_STORE)
      store.delete(id)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error ?? new Error('删除本机模型失败'))
    })
    return true
  }
  finally {
    db.close()
  }
}
