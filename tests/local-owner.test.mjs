import { generateKeyPairSync, sign } from 'node:crypto'
import { verifyAccessToken } from '@yunlefun/auth/server'
import { expect, it, vi } from 'vitest'
import { ownerAccess } from '../scripts/local-home/owner.mjs'

const issuer = 'https://auth.yunle.fun/api/auth'
const { publicKey, privateKey } = generateKeyPairSync('ed25519')
function loginFixture(overrides = {}) {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')
  const now = Math.floor(Date.now() / 1000)
  const payload = {
    iss: issuer,
    aud: 'https://home.yunle.fun',
    sub: 'owner',
    azp: 'home-web',
    client_id: 'home-web',
    scope: 'openid profile',
    iat: now,
    exp: now + 900,
    ...overrides,
  }
  const content = encode({ typ: 'at+jwt', alg: 'EdDSA' }) + '.' + encode(payload)
  const accessToken = content + '.' + sign(null, Buffer.from(content), privateKey).toString('base64url')
  const exchange = vi.fn(async () => ({ accessToken, expiresIn: 900 }))
  const profile = vi.fn(async () => ({ userId: payload.sub, name: 'same display name' }))
  const onClose = vi.fn()
  const access = ownerAccess({
    owner: () => 'owner',
    exchange,
    profile,
    onClose,
    verify: (token, config) => verifyAccessToken(token, config, { key: publicKey }),
  })
  async function start() {
    const { ticket, url } = await access.begin()
    const params = new URL(url).searchParams
    expect(params.get('code_challenge_method')).toBe('S256')
    expect(params.get('redirect_uri')).toBe('https://home.yunle.fun/auth/callback')
    const state = params.get('state').replace(/^home-local\./, '')
    return { ticket, search: '?' + new URLSearchParams({ state, iss: issuer, code: 'test-code' }) }
  }
  return { access, start, exchange, profile, onClose }
}

it('requires a configured owner, rejects guests and consumes a PKCE transaction only once', async () => {
  expect(await ownerAccess({ owner: () => null }).begin()).toBeNull()
  const { access, start, exchange, onClose } = loginFixture()
  expect(await access.authenticate('fake')).toBeNull()
  const { ticket, search } = await start()
  const login = await access.finish(ticket, search)
  expect(login?.user.id).toBe('owner')
  expect(login.id).not.toBe(ticket)
  expect(await access.finish(ticket, search)).toBeNull()
  expect(exchange).toHaveBeenCalledTimes(1)
  access.close(login.id)
  expect(onClose).toHaveBeenCalledWith(login.id)
  expect(await access.authenticate(login.id)).toBeNull()
})

it.each([
  { sub: 'other' },
  { aud: 'https://other.invalid' },
  { client_id: 'other', azp: 'other' },
  { scope: 'profile' },
  { exp: 1 },
  { iss: 'https://other.invalid' },
])('rejects even signed tokens with %j', async (claims) => {
  const { access, start } = loginFixture(claims)
  const { ticket, search } = await start()
  expect(await access.finish(ticket, search)).toBeNull()
})

it('rejects a swapped callback and invalidates a grant if the authoritative account changes', async () => {
  const { access, start, exchange, profile } = loginFixture()
  const a = await start(),
    b = await start()
  expect(await access.finish(a.ticket, b.search)).toBeNull()
  expect(exchange).not.toHaveBeenCalled()
  const login = await access.finish(b.ticket, b.search)
  profile.mockResolvedValue({ userId: 'other' })
  expect(await access.authenticate(login.id, true)).toBeNull()
  expect(await access.authenticate(login.id)).toBeNull()
})
