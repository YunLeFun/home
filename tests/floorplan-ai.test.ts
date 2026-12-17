import { afterEach, describe, expect, it, vi } from 'vitest'
import { hasHomeTemplate } from '~/utils/floorplan-registry'
import { FURNITURE_KINDS } from '~/constants/furniture'
import { buildFloorplanAiPrompt, compileCustomFloorplan, extractJsonFromText, SAMPLE_CUSTOM_FLOORPLANS } from '~/utils/floorplan'
import { generateFloorplanWithAi, normalizeAiBaseUrl } from '~/utils/floorplan-ai'
import { canEditPlanInSketch } from '~/utils/sketch'

describe('floorplan AI utilities and JSON extraction', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('extracts a single JSON object from prose or a single Markdown block while rejecting ambiguity', () => {
    expect(hasHomeTemplate('my-home')).toBe(true)
    const sample = SAMPLE_CUSTOM_FLOORPLANS[0]!
    const json = JSON.stringify(sample)

    expect(compileCustomFloorplan(`我为你设计了一套户型：\n${json}\n希望你喜欢！`).ok).toBe(true)
    expect(compileCustomFloorplan(`说明文字：\n\`\`\`json\n${json}\n\`\`\`\n请查收`).ok).toBe(true)
    expect(extractJsonFromText(`前文 {"a": "\\"{escaped}\\""} 后文`)).toBe('{"a": "\\"{escaped}\\""}')

    // Multiple JSON objects or fenced blocks must stay untouched so strict parsing fails loudly.
    expect(compileCustomFloorplan(`方案一：${json}\n方案二：${json}`).ok).toBe(false)
    expect(compileCustomFloorplan(`\`\`\`json\n${json}\n\`\`\`\n\`\`\`json\n${json}\n\`\`\``).ok).toBe(false)
  })

  it('builds tailored AI prompts with description, reference image guidance, base plan and repair errors', () => {
    const prompt = buildFloorplanAiPrompt({
      description: '两室一厅带南向阳台',
      hasReferenceImage: true,
      basePlan: SAMPLE_CUSTOM_FLOORPLANS[1]!,
      previousErrors: ['rooms[0].width 必须大于 60'],
      previousDraft: '{"id":"broken"}',
    })

    expect(prompt).toContain('两室一厅带南向阳台')
    expect(prompt).toContain('参考户型图识别要求')
    expect(prompt).toContain('cyber-studio-pro')
    expect(prompt).toContain('rooms[0].width 必须大于 60')
    expect(prompt).toContain('{"id":"broken"}')
    for (const kind of Object.keys(FURNITURE_KINDS))
      expect(prompt).toContain(kind)
  })

  it('normalizes OpenAI-compatible base URLs and rejects unsafe schemes', () => {
    expect(normalizeAiBaseUrl('https://api.openai.com/v1/')).toBe('https://api.openai.com/v1')
    expect(normalizeAiBaseUrl('https://api.deepseek.com/v1/chat/completions')).toBe('https://api.deepseek.com/v1')
    expect(normalizeAiBaseUrl('http://127.0.0.1:11434/v1/')).toBe('http://127.0.0.1:11434/v1')
    expect(() => normalizeAiBaseUrl('')).toThrow(/Base URL/)
    expect(() => normalizeAiBaseUrl('javascript:alert(1)')).toThrow(/http/)
  })

  it('calls OpenAI-compatible chat completions with optional key and multimodal image, compiling the result', async () => {
    const sample = SAMPLE_CUSTOM_FLOORPLANS[1]!
    const calls: Array<{ url: string, init: RequestInit }> = []
    const mockFetch: typeof fetch = async (input, init) => {
      calls.push({ url: String(input), init: init! })
      return new Response(JSON.stringify({
        choices: [{ message: { content: `\`\`\`json\n${JSON.stringify(sample)}\n\`\`\`` } }],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } })
    }

    const res = await generateFloorplanWithAi({
      settings: { baseUrl: 'http://127.0.0.1:11434/v1/', apiKey: '', model: 'qwen2.5:14b' },
      prompt: '生成一个极客小屋',
      imageDataUrl: 'data:image/jpeg;base64,AAAA',
      fetchImpl: mockFetch,
    })

    expect(calls).toHaveLength(1)
    expect(calls[0]!.url).toBe('http://127.0.0.1:11434/v1/chat/completions')
    const headers = calls[0]!.init.headers as Record<string, string>
    expect(headers.Authorization).toBeUndefined()
    const body = JSON.parse(String(calls[0]!.init.body))
    expect(body.model).toBe('qwen2.5:14b')
    expect(Array.isArray(body.messages[1].content)).toBe(true)
    expect(res.compiled.ok).toBe(true)
    if (res.compiled.ok)
      expect(res.compiled.plan.id).toBe(sample.id)
  })

  it('handles array content parts, invalid AI JSON, HTTP errors without leaking keys, and aborts', async () => {
    const sample = SAMPLE_CUSTOM_FLOORPLANS[0]!
    const arrayFetch: typeof fetch = async (_url, init) => {
      const headers = init?.headers as Record<string, string>
      expect(headers.Authorization).toBe('Bearer secret-key-123')
      return new Response(JSON.stringify({
        choices: [{ message: { content: [{ type: 'text', text: JSON.stringify({ ...sample, width: 50 }) }] } }],
      }), { status: 200 })
    }

    const invalidResult = await generateFloorplanWithAi({
      settings: { baseUrl: 'https://api.openai.com/v1', apiKey: 'secret-key-123', model: 'gpt-4o-mini' },
      prompt: 'test',
      fetchImpl: arrayFetch,
    })
    expect(invalidResult.compiled.ok).toBe(false)
    expect(invalidResult.rawText).toContain('"width":50')

    const authFailFetch: typeof fetch = async () => new Response('unauthorized', { status: 401 })
    await expect(generateFloorplanWithAi({
      settings: { baseUrl: 'https://api.openai.com/v1', apiKey: 'secret-key-123', model: 'gpt-4o-mini' },
      prompt: 'test',
      fetchImpl: authFailFetch,
    })).rejects.toThrow(/401\/403/)

    const leakFetch: typeof fetch = async () => new Response(JSON.stringify({
      error: { message: 'bad token secret-key-123' },
    }), { status: 500 })
    let caught = ''
    try {
      await generateFloorplanWithAi({
        settings: { baseUrl: 'https://api.openai.com/v1', apiKey: 'secret-key-123', model: 'gpt-4o-mini' },
        prompt: 'test',
        fetchImpl: leakFetch,
      })
    }
    catch (err) {
      caught = (err as Error).message
    }
    expect(caught).not.toContain('secret-key-123')
    expect(caught).toContain('[REDACTED]')

    const abortFetch: typeof fetch = async () => {
      const err = new Error('aborted')
      err.name = 'AbortError'
      throw err
    }
    await expect(generateFloorplanWithAi({
      settings: { baseUrl: 'https://api.openai.com/v1', apiKey: '', model: 'gpt-4o-mini' },
      prompt: 'test',
      fetchImpl: abortFetch,
    })).rejects.toThrow(/已取消/)
  })

  it('determines whether compiled custom floorplans can open in the 2D rectangular sketcher', () => {
    const compiled = compileCustomFloorplan(SAMPLE_CUSTOM_FLOORPLANS[0]!)
    expect(compiled.ok).toBe(true)
    if (compiled.ok)
      expect(canEditPlanInSketch(compiled.plan)).toBe(true)

    expect(canEditPlanInSketch({
      ...SAMPLE_CUSTOM_FLOORPLANS[0]!,
      rooms: [
        {
          id: 'l-room',
          name: 'L型客厅',
          x: 0,
          y: 0,
          width: 400,
          height: 400,
          outline: [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 200 }, { x: 200, y: 400 }, { x: 0, y: 400 }],
        },
      ],
    })).toBe(false)

    expect(canEditPlanInSketch({
      ...SAMPLE_CUSTOM_FLOORPLANS[0]!,
      walls: [{ points: [{ x: 0, y: 0 }, { x: 200, y: 200 }] }],
    })).toBe(false)
  })
})
