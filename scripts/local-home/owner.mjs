import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { startAuthLogin, consumeAuthCallback, exchangeAuthCode } from '@yunlefun/auth/client'
import { createServerTokenGrant, fetchUserInfo, verifyAccessToken } from '@yunlefun/auth/server'

const resource = 'https://home.yunle.fun'
const clientId = 'home-web'
const redirectUri = resource + '/auth/callback'
const issuer = 'https://auth.yunle.fun/api/auth'
const randomId = () => randomBytes(32).toString('base64url')
const config = { resource, issuer, allowedClientIds: [clientId], requiredScopes: ['openid'], clockToleranceSeconds: 0 }

export function readOwner() {
  try {
    const file = join(homedir(), '.local/share/yun-home/credentials/home-owner.json')
    const { userId } = JSON.parse(readFileSync(file, 'utf8'))
    return typeof userId === 'string' && userId.trim() ? userId : null
  } catch {
    return null
  }
}

// Keep the verifier and YunLe tokens in the local process. Only an opaque, tab-scoped
// handle is returned to the UI. A successful login rotates the transaction handle.
export function ownerAccess({
  owner = readOwner,
  verify = verifyAccessToken,
  profile = fetchUserInfo,
  exchange = exchangeAuthCode,
  onClose = () => {},
  now = Date.now,
} = {}) {
  const pending = new Map()
  const active = new Map()
  function close(id) {
    const entry = active.get(id)
    if (!entry) return
    active.delete(id)
    entry.grant.clear()
    onClose(id)
  }
  function sweep() {
    for (const [key, v] of pending) if (v.until <= now()) pending.delete(key)
    for (const [key, v] of active) if (v.until <= now()) close(key)
  }
  async function begin() {
    sweep()
    if (!owner() || pending.size >= 24) return null
    const values = new Map()
    const storage = {
      getItem: (k) => values.get(k) ?? null,
      setItem: (k, v) => values.set(k, v),
      removeItem: (k) => values.delete(k),
    }
    const { url, state } = await startAuthLogin({
      issuer,
      clientId,
      resource,
      redirectUri,
      scope: 'openid profile offline_access',
      storage,
      navigate: () => {},
      ttlMs: 300000,
    })
    const target = new URL(url)
    target.searchParams.set('state', 'home-local.' + state)
    const ticket = randomId()
    pending.set(ticket, { storage, until: now() + 300000 })
    return { ticket, url: target.href }
  }
  async function authenticate(id, fresh = false) {
    sweep()
    const entry = active.get(id)
    if (!entry) return null
    try {
      const token = await entry.grant.getAccessToken()
      if (!token) throw Error()
      const { userId } = await verify(token, config)
      if (!userId || userId !== owner() || (entry.user && entry.user.id !== userId)) throw Error()
      if (fresh || now() >= entry.recheck) {
        const user = await profile(token, { issuer, timeoutMs: 5000 })
        if (user.userId !== userId) throw Error()
        entry.user = { id: userId, name: user.name || user.preferredUsername || '屋主' }
        entry.recheck = now() + 30000
      }
      if (active.get(id) !== entry || entry.until <= now() || userId !== owner()) throw Error()
      return entry.user
    } catch {
      close(id)
      return null
    }
  }
  async function finish(ticket, search) {
    sweep()
    const tx = pending.get(ticket)
    pending.delete(ticket)
    if (!tx || typeof search !== 'string' || !owner() || active.size >= 12) return null
    const callback = consumeAuthCallback({
      search,
      storage: tx.storage,
      expectedIssuer: issuer,
      scrubUrl: false,
      requireIss: true,
    })
    if (!callback?.ok || callback.clientId !== clientId || callback.redirectUri !== redirectUri || callback.resource !== resource)
      return null
    const tokens = await exchange(callback, { timeoutMs: 8000 })
    const id = randomId()
    active.set(id, {
      grant: createServerTokenGrant(tokens, { issuer, clientId, resource }),
      until: now() + 8 * 3600000,
      recheck: 0,
    })
    const user = await authenticate(id, true)
    return user ? { id, user } : null
  }
  return { begin, finish, authenticate, close, sweep }
}
