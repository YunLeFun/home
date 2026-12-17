import { computed } from 'vue'
import type { LocalModelMeta } from '~/types'
import {
  ACTIVE_LOCAL_MODEL_STORAGE_KEY,
  idbDeleteLocalModel,
  idbGetLocalModel,
  idbListLocalModels,
  idbPutLocalModel,
  idbRenameLocalModel,
  isLocalModelStorageSupported,
  LOCAL_MODEL_ID_PREFIX,
  MAX_LOCAL_MODELS,
  sanitizeModelName,
  validateLocalModelFile,
} from '~/utils/local-models'

export function useLocalModels() {
  const models = useState<LocalModelMeta[]>('local-models-list', () => [])
  const activeModelId = useState<string | null>('local-models-active', () => null)
  const hydrated = useState<boolean>('local-models-hydrated', () => false)
  const supported = useState<boolean>('local-models-supported', () => true)

  const activeModel = computed(() => models.value.find(item => item.id === activeModelId.value) ?? null)

  async function hydrate() {
    if (typeof window === 'undefined' || hydrated.value)
      return
    hydrated.value = true
    supported.value = isLocalModelStorageSupported()
    if (!supported.value)
      return

    try {
      const list = await idbListLocalModels()
      models.value = list
      const storedActive = localStorage.getItem(ACTIVE_LOCAL_MODEL_STORAGE_KEY)
      if (storedActive && list.some(item => item.id === storedActive))
        activeModelId.value = storedActive
      else if (storedActive)
        localStorage.removeItem(ACTIVE_LOCAL_MODEL_STORAGE_KEY)
    }
    catch {
      supported.value = false
    }
  }

  function selectModel(id: string | null) {
    activeModelId.value = id
    if (typeof window === 'undefined')
      return
    try {
      if (id)
        localStorage.setItem(ACTIVE_LOCAL_MODEL_STORAGE_KEY, id)
      else
        localStorage.removeItem(ACTIVE_LOCAL_MODEL_STORAGE_KEY)
    }
    catch {
      // Ignore storage quota errors in restricted browsing contexts.
    }
  }

  async function uploadModelFile(file: File, customName?: string): Promise<{ ok: true, meta: LocalModelMeta } | { ok: false, error: string }> {
    if (!isLocalModelStorageSupported())
      return { ok: false, error: '当前浏览器不支持 IndexedDB 本机模型存储' }
    if (models.value.length >= MAX_LOCAL_MODELS)
      return { ok: false, error: `最多保存 ${MAX_LOCAL_MODELS} 个本机 3D 模型，请先删除不常用的模型` }

    let buffer: ArrayBuffer
    try {
      buffer = await file.arrayBuffer()
    }
    catch {
      return { ok: false, error: '读取模型文件失败，请重新选择' }
    }

    const valid = validateLocalModelFile(file.name, new Uint8Array(buffer))
    if (!valid.ok)
      return valid

    const now = new Date().toISOString()
    const meta: LocalModelMeta = {
      id: `${LOCAL_MODEL_ID_PREFIX}${crypto.randomUUID()}`,
      name: sanitizeModelName(customName || valid.defaultName),
      fileName: file.name,
      format: valid.format,
      sizeBytes: buffer.byteLength,
      createdAt: now,
      updatedAt: now,
    }

    try {
      const mimeType = valid.format === 'glb' ? 'model/gltf-binary' : 'model/gltf+json'
      await idbPutLocalModel(meta, new Blob([buffer], { type: mimeType }))
      models.value = [meta, ...models.value.filter(item => item.id !== meta.id)]
      return { ok: true, meta }
    }
    catch {
      return { ok: false, error: '保存模型到本机存储失败，可能是浏览器磁盘空间不足' }
    }
  }

  async function loadModelBuffer(id: string): Promise<{ meta: LocalModelMeta, buffer: ArrayBuffer } | null> {
    const record = await idbGetLocalModel(id)
    if (!record)
      return null
    return {
      meta: record.meta,
      buffer: await record.blob.arrayBuffer(),
    }
  }

  async function renameModel(id: string, name: string): Promise<LocalModelMeta | null> {
    const updated = await idbRenameLocalModel(id, name)
    if (!updated)
      return null
    models.value = models.value.map(item => item.id === id ? updated : item)
    return updated
  }

  async function removeModel(id: string): Promise<boolean> {
    const deleted = await idbDeleteLocalModel(id)
    models.value = models.value.filter(item => item.id !== id)
    if (activeModelId.value === id)
      selectModel(null)
    return deleted
  }

  async function downloadModel(id: string): Promise<boolean> {
    if (typeof window === 'undefined')
      return false
    const record = await idbGetLocalModel(id)
    if (!record)
      return false
    const url = URL.createObjectURL(record.blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `${record.meta.name}.${record.meta.format}`
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    return true
  }

  return {
    models,
    activeModelId,
    activeModel,
    hydrated,
    supported,
    hydrate,
    selectModel,
    uploadModelFile,
    loadModelBuffer,
    renameModel,
    removeModel,
    downloadModel,
  }
}
