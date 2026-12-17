import type { AiProviderSettings, FloorplanCompileResult } from '~/types'
import { compileCustomFloorplan } from './floorplan'

export const AI_SETTINGS_STORAGE_KEY = 'yun-home:ai-settings:v1'

export interface AiProviderPreset {
  id: string
  label: string
  baseUrl: string
  model: string
  needsKey: boolean
}

export const AI_PROVIDER_PRESETS: AiProviderPreset[] = [
  { id: 'openai', label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini', needsKey: true },
  { id: 'deepseek', label: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat', needsKey: true },
  { id: 'openrouter', label: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', model: 'openai/gpt-4o-mini', needsKey: true },
  { id: 'ollama', label: 'Ollama 本机', baseUrl: 'http://127.0.0.1:11434/v1', model: 'qwen2.5:14b', needsKey: false },
]

export const DEFAULT_AI_SETTINGS: AiProviderSettings = {
  baseUrl: 'https://api.openai.com/v1',
  apiKey: '',
  model: 'gpt-4o-mini',
}

export function normalizeAiBaseUrl(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed)
    throw new Error('请填写 AI 接口地址（Base URL）')

  let parsed: URL
  try {
    parsed = new URL(trimmed)
  }
  catch {
    throw new Error('AI 接口地址格式无效，请输入完整的 http:// 或 https:// 地址')
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:')
    throw new Error('AI 接口地址仅支持 http 或 https 协议')

  const cleanedPath = parsed.pathname
    .replace(/\/+$/, '')
    .replace(/\/chat\/completions$/i, '')

  return `${parsed.origin}${cleanedPath}`
}

export function loadAiSettings(): AiProviderSettings {
  if (typeof window === 'undefined')
    return { ...DEFAULT_AI_SETTINGS }
  try {
    const raw = localStorage.getItem(AI_SETTINGS_STORAGE_KEY)
    if (!raw)
      return { ...DEFAULT_AI_SETTINGS }
    const parsed = JSON.parse(raw) as Partial<AiProviderSettings>
    return {
      baseUrl: typeof parsed.baseUrl === 'string' && parsed.baseUrl.trim() ? parsed.baseUrl : DEFAULT_AI_SETTINGS.baseUrl,
      apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey : '',
      model: typeof parsed.model === 'string' && parsed.model.trim() ? parsed.model : DEFAULT_AI_SETTINGS.model,
    }
  }
  catch {
    return { ...DEFAULT_AI_SETTINGS }
  }
}

export function saveAiSettings(settings: AiProviderSettings): void {
  if (typeof window === 'undefined')
    return
  try {
    localStorage.setItem(AI_SETTINGS_STORAGE_KEY, JSON.stringify({
      baseUrl: settings.baseUrl,
      apiKey: settings.apiKey,
      model: settings.model,
    }))
  }
  catch {
    // Ignore storage quota errors in restricted browsing contexts.
  }
}

export function clearAiSettings(): void {
  if (typeof window === 'undefined')
    return
  try {
    localStorage.removeItem(AI_SETTINGS_STORAGE_KEY)
  }
  catch {
    // Ignore restricted storage errors.
  }
}

function extractMessageText(content: unknown): string {
  if (typeof content === 'string')
    return content
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === 'string')
          return part
        if (part && typeof part === 'object' && 'text' in part && typeof (part as { text?: unknown }).text === 'string')
          return (part as { text: string }).text
        return ''
      })
      .join('\n')
  }
  return ''
}

function safeErrorText(raw: string, apiKey: string): string {
  const trimmed = raw.trim().slice(0, 180)
  const cleanKey = apiKey.trim()
  if (cleanKey && trimmed.includes(cleanKey))
    return trimmed.split(cleanKey).join('[REDACTED]')
  return trimmed
}

export async function generateFloorplanWithAi(params: {
  settings: AiProviderSettings
  prompt: string
  imageDataUrl?: string | null
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}): Promise<{ rawText: string, compiled: FloorplanCompileResult }> {
  const baseUrl = normalizeAiBaseUrl(params.settings.baseUrl)
  const model = params.settings.model.trim()
  if (!model)
    throw new Error('请填写模型名称（Model）')

  const apiKey = params.settings.apiKey.trim()
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  }
  if (apiKey)
    headers.Authorization = `Bearer ${apiKey}`

  const userContent = params.imageDataUrl
    ? [
        { type: 'text', text: params.prompt },
        { type: 'image_url', image_url: { url: params.imageDataUrl } },
      ]
    : params.prompt

  const endpoint = `${baseUrl}/chat/completions`
  const fetchFn = params.fetchImpl ?? fetch

  let response: Response
  try {
    response = await fetchFn(endpoint, {
      method: 'POST',
      headers,
      signal: params.signal,
      body: JSON.stringify({
        model,
        temperature: 0.2,
        messages: [
          {
            role: 'system',
            content: '你是 YunHome 3D 家园的户型建模助手。只输出符合 YunHome Floorplan JSON v1 规范的纯 JSON 对象，不要附加额外解释。',
          },
          {
            role: 'user',
            content: userContent,
          },
        ],
      }),
    })
  }
  catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError')
      throw new Error('已取消本次 AI 生成', { cause: error })
    if (error instanceof Error && error.name === 'AbortError')
      throw new Error('已取消本次 AI 生成', { cause: error })
    throw new Error('无法连接到 AI 接口（可能是网络问题或该接口未开启浏览器跨域 CORS），可改用「复制专属提示词」发给任意 AI', { cause: error })
  }

  if (!response.ok) {
    if (response.status === 401 || response.status === 403)
      throw new Error('API Key 无效或无权访问该模型（401/403）')
    if (response.status === 404)
      throw new Error('接口地址或模型名称不存在（404），请检查 Base URL 与 Model')
    if (response.status === 429)
      throw new Error('请求过于频繁或额度不足（429），请稍后重试')

    let detail = ''
    try {
      const bodyText = await response.text()
      try {
        const parsed = JSON.parse(bodyText) as { error?: { message?: unknown } }
        detail = typeof parsed.error?.message === 'string' ? parsed.error.message : bodyText
      }
      catch {
        detail = bodyText
      }
    }
    catch {
      // Ignore body read failures when building HTTP error details.
    }
    const safeDetail = safeErrorText(detail, apiKey)
    throw new Error(`AI 接口返回错误（${response.status}）${safeDetail ? `：${safeDetail}` : ''}`)
  }

  const payload = await response.json() as {
    choices?: Array<{ message?: { content?: unknown } }>
  }
  const rawText = extractMessageText(payload.choices?.[0]?.message?.content).trim()
  if (!rawText)
    throw new Error('AI 未返回有效内容，请调整描述或更换模型后重试')

  return {
    rawText,
    compiled: compileCustomFloorplan(rawText),
  }
}

const MAX_REFERENCE_IMAGE_BYTES = 15 * 1024 * 1024

export async function compressImageToDataUrl(file: File, maxEdge = 1280, quality = 0.82): Promise<string> {
  if (!file.type.startsWith('image/'))
    throw new Error('请选择图片格式的参考户型图（PNG / JPG / WebP）')
  if (file.size > MAX_REFERENCE_IMAGE_BYTES)
    throw new Error('参考图片不能超过 15 MB')

  const objectUrl = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image()
      image.onload = () => resolve(image)
      image.onerror = () => reject(new Error('无法解析该图片，请换一张再试'))
      image.src = objectUrl
    })
    const scale = Math.min(1, maxEdge / Math.max(img.naturalWidth || 1, img.naturalHeight || 1))
    const width = Math.max(1, Math.round(img.naturalWidth * scale))
    const height = Math.max(1, Math.round(img.naturalHeight * scale))
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context)
      throw new Error('浏览器不支持画布压缩，请换用文本描述')
    context.drawImage(img, 0, 0, width, height)
    return canvas.toDataURL('image/jpeg', quality)
  }
  finally {
    URL.revokeObjectURL(objectUrl)
  }
}
