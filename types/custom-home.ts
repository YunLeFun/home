import type { CustomFloorplanDocument } from './floorplan'

export type LocalModelFormat = 'glb' | 'gltf'

export interface LocalModelMeta {
  id: string
  name: string
  fileName: string
  format: LocalModelFormat
  sizeBytes: number
  createdAt: string
  updatedAt: string
  description?: string
}

export interface LocalModelStats {
  meshes: number
  triangles: number
  animations: number
  dimensions: { w: number, h: number, d: number }
}

export interface AiProviderSettings {
  baseUrl: string
  apiKey: string
  model: string
}

export interface FloorplanAiPromptOptions {
  description?: string
  hasReferenceImage?: boolean
  basePlan?: CustomFloorplanDocument | null
  previousErrors?: string[]
  previousDraft?: string
}

export type FloorplanModalTab = 'ai' | 'sketch' | 'model' | 'library'
