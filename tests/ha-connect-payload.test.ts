import { describe, expect, it } from 'vitest'
import {
  buildHaConnectPairingUrl,
  buildYunleAppPairingUrl,
  decodeHaConnectHash,
  encodeHaConnectHash,
  formatHaConnectJson,
  formatHaConnectLines,
  HA_CONNECT_HASH_PREFIX,
  parseHaConnectText,
  resolvePairingSiteOrigin,
  stashPendingHaConnect,
  takePendingHaConnect,
} from '~/utils/ha-connect-payload'

const SAMPLE_URL = 'https://ha.yunle.fun'
const SAMPLE_JWT = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ5dW5qdSIsImlhdCI6MTc5ODg4MDAwMH0.signature_part_12345'

function createMemoryStorage(): Storage {
  const map = new Map<string, string>()
  return {
    get length() { return map.size },
    clear: () => map.clear(),
    getItem: key => map.get(key) ?? null,
    key: index => [...map.keys()][index] ?? null,
    removeItem: key => void map.delete(key),
    setItem: (key, value) => void map.set(key, value),
  }
}

describe('ha-connect-payload', () => {
  it('round-trips pairing hash and URL', () => {
    const hash = encodeHaConnectHash(`${SAMPLE_URL}/`, ` ${SAMPLE_JWT} `)
    expect(hash.startsWith(HA_CONNECT_HASH_PREFIX)).toBe(true)
    expect(decodeHaConnectHash(hash)).toEqual({
      baseUrl: SAMPLE_URL,
      token: SAMPLE_JWT,
    })

    const url = buildHaConnectPairingUrl('https://home.yunle.fun/', SAMPLE_URL, SAMPLE_JWT)
    expect(url.startsWith('https://home.yunle.fun/ha#ha-connect=')).toBe(true)
    expect(decodeHaConnectHash(url)).toEqual({
      baseUrl: SAMPLE_URL,
      token: SAMPLE_JWT,
    })
    expect(formatHaConnectLines(`${SAMPLE_URL}/`, ` ${SAMPLE_JWT} `)).toBe(`${SAMPLE_URL}\n${SAMPLE_JWT}`)
  })

  it('rejects malformed hashes', () => {
    expect(decodeHaConnectHash('')).toBeNull()
    expect(decodeHaConnectHash('#ha-connect=')).toBeNull()
    expect(decodeHaConnectHash('#ha-connect=%%%not-base64%%%')).toBeNull()
    expect(decodeHaConnectHash('#ha-connect=e30')).toBeNull()
  })

  it('parses pairing links, JSON, multi-line text, reversed order, and Chinese labels', () => {
    const pairingUrl = buildHaConnectPairingUrl('https://home.yunle.fun', SAMPLE_URL, SAMPLE_JWT)
    expect(parseHaConnectText(pairingUrl)).toEqual({ baseUrl: SAMPLE_URL, token: SAMPLE_JWT })

    expect(parseHaConnectText(JSON.stringify({ url: SAMPLE_URL, token: SAMPLE_JWT }))).toEqual({
      baseUrl: SAMPLE_URL,
      token: SAMPLE_JWT,
    })
    expect(parseHaConnectText(JSON.stringify({ baseUrl: `${SAMPLE_URL}/`, accessToken: SAMPLE_JWT }))).toEqual({
      baseUrl: SAMPLE_URL,
      token: SAMPLE_JWT,
    })

    expect(parseHaConnectText(`${SAMPLE_URL}\n${SAMPLE_JWT}`)).toEqual({
      baseUrl: SAMPLE_URL,
      token: SAMPLE_JWT,
    })
    expect(parseHaConnectText(`${SAMPLE_JWT}\n${SAMPLE_URL}`)).toEqual({
      baseUrl: SAMPLE_URL,
      token: SAMPLE_JWT,
    })
    expect(parseHaConnectText(`HA 地址：${SAMPLE_URL}，令牌：${SAMPLE_JWT}`)).toEqual({
      baseUrl: SAMPLE_URL,
      token: SAMPLE_JWT,
    })
  })

  it('handles partial and empty inputs cleanly', () => {
    expect(parseHaConnectText(SAMPLE_URL)).toEqual({ baseUrl: SAMPLE_URL, token: undefined })
    expect(parseHaConnectText(SAMPLE_JWT)).toEqual({ baseUrl: undefined, token: SAMPLE_JWT })
    expect(parseHaConnectText('')).toBeNull()
    expect(parseHaConnectText('你好世界')).toBeNull()
  })

  it('stashes and consumes pending payload only once', () => {
    const storage = createMemoryStorage()
    stashPendingHaConnect(storage, { baseUrl: SAMPLE_URL, token: SAMPLE_JWT })
    expect(takePendingHaConnect(storage)).toEqual({ baseUrl: SAMPLE_URL, token: SAMPLE_JWT })
    expect(takePendingHaConnect(storage)).toBeNull()
  })

  it('uses public https siteOrigin instead of local origins for pairing links', () => {
    const fallback = 'https://home.yunle.fun'
    expect(resolvePairingSiteOrigin(fallback, 'http://localhost:3000')).toBe(fallback)
    expect(resolvePairingSiteOrigin(fallback, 'http://127.0.0.1:41977')).toBe(fallback)
    expect(resolvePairingSiteOrigin(fallback, 'https://localhost:3000')).toBe(fallback)
    expect(resolvePairingSiteOrigin(fallback, 'https://my-mac.local')).toBe(fallback)
    expect(resolvePairingSiteOrigin(fallback, 'https://home.yunle.fun')).toBe('https://home.yunle.fun')
    expect(resolvePairingSiteOrigin(fallback, 'https://preview.home.yunle.fun')).toBe('https://preview.home.yunle.fun')
  })

  it('formats compact JSON pairing payload for in-app text QR scanning', () => {
    const json = formatHaConnectJson(`${SAMPLE_URL}/`, ` ${SAMPLE_JWT} `)
    expect(json).toBe(JSON.stringify({ url: SAMPLE_URL, token: SAMPLE_JWT }))
    expect(parseHaConnectText(json)).toEqual({ baseUrl: SAMPLE_URL, token: SAMPLE_JWT })
  })

  it('builds universal apps.yunle.fun/app/yun-home pairing URLs', () => {
    const universal = buildYunleAppPairingUrl(`${SAMPLE_URL}/`, ` ${SAMPLE_JWT} `)
    expect(universal.startsWith('https://apps.yunle.fun/app/yun-home?path=%2Fha#ha-connect=')).toBe(true)
    expect(parseHaConnectText(universal)).toEqual({ baseUrl: SAMPLE_URL, token: SAMPLE_JWT })
  })
})
