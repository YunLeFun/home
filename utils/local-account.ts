import type { YunleSessionUser } from '~/types'

const sessionKey = 'yun-home:owner-session'
const ticketKey = 'yun-home:owner-login'
export function isLocalPanel() {
  return import.meta.client && location.hostname === '127.0.0.1' && !!document.querySelector('meta[name=local-home-bridge]')
}

export function ownerHeaders() {
  return { 'X-Home-Session': sessionStorage.getItem(sessionKey) ?? '' }
}

async function request<T>(op: string, body = {}, id = ownerHeaders()['X-Home-Session']): Promise<T> {
  const response = await fetch('/__home/account/' + op, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Home-Session': id },
    body: JSON.stringify(body),
    redirect: 'error',
    cache: 'no-store',
    keepalive: op === 'logout',
    signal: AbortSignal.timeout(15000),
  })
  if (!response.ok)
    throw new Error('owner_required')
  return response.json()
}

export async function loginLocalOwner() {
  const { ticket, url } = await request<{ ticket: string, url: string }>('login')
  if (new URL(url).origin !== 'https://auth.yunle.fun')
    throw new Error('invalid_issuer')
  sessionStorage.setItem(ticketKey, ticket)
  location.assign(url)
}

let pending: Promise<YunleSessionUser | null> | undefined
export function restoreLocalOwner() {
  pending ??= restore().finally(() => { pending = undefined })
  return pending
}

async function restore() {
  const ticket = sessionStorage.getItem(ticketKey)
  const result = sessionStorage.getItem('yun-home:owner-result')
  sessionStorage.removeItem('yun-home:owner-result')
  if (ticket && result) {
    const search = decodeURIComponent(result)
    sessionStorage.removeItem(ticketKey)
    const entry = await request<{ id: string, user: YunleSessionUser }>('finish', { search }, ticket)
    sessionStorage.setItem(sessionKey, entry.id)
    return entry.user
  }
  const id = sessionStorage.getItem(sessionKey)
  if (!id)
    return null
  try {
    const { user } = await request<{ user: YunleSessionUser }>('me')
    return sessionStorage.getItem(sessionKey) === id ? user : null
  }
  catch {
    sessionStorage.removeItem(sessionKey)
    return null
  }
}

export async function logoutLocalOwner() {
  const result = request('logout')
  sessionStorage.removeItem(sessionKey)
  await result
}
