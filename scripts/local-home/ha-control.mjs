import { vault } from './ha-keychain.mjs'
import { randomBytes } from 'node:crypto'
import { homedir } from 'node:os'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const ha = 'http://127.0.0.1:8123'
const nonce = () => randomBytes(32).toString('hex')
const sessions = new Map()
const washer = 'mibx5.washer.f56'
const models = {
  'night-light': ['yeelink.light.lamp1', 'light', '灯'],
  washer: [washer, 'sensor', '洗衣机上桶 工作状态'],
  remaining: [washer, 'sensor', '洗衣机上桶 剩余时间'],
  remote: [washer, 'binary_sensor', '洗衣机上桶 安全远程控制状态'],
  startWash: [washer, 'button', '洗衣机上桶 开始洗涤'],
  pauseWash: [washer, 'button', '洗衣机上桶 暂停'],
  stopWash: [washer, 'button', '洗衣机上桶 停止洗涤'],
  curtain: ['xiaomi.curtain.003', 'cover', '窗帘'],
  left: ['xiaomi.curtain.003', 'cover', '左窗帘'],
  right: ['xiaomi.curtain.003', 'cover', '右窗帘'],
  'air-conditioner': ['xiaomi.airc.f53h00', 'climate'],
  main: ['xiaomi.airc.h40h00', 'climate'],
  second: ['xiaomi.airc.h50h00', 'climate'],
  'robot-vacuum': ['xiaomi.vacuum.c107', 'vacuum'],
  television: ['xiaomi.tv.mih1', 'media_player'],
  fan: ['dmaker.fan.p23', 'fan'],
}
export function lookup() {
  const registry = (kind) =>
    JSON.parse(readFileSync(join(homedir(), '.local/share/yun-home/home-assistant/.storage/core.' + kind + '_registry'), 'utf8'))
      .data
  const devices = registry('device').devices,
    entities = registry('entity').entities
  const ids = {}
  for (const [key, [model, domain, label]] of Object.entries(models)) {
    const ds = devices.filter((d) => d.model === model)
    if (ds.length !== 1) continue
    const match = entities.filter(
      (e) =>
        e.device_id === ds[0].id &&
        !e.disabled_by &&
        e.entity_id.startsWith(domain + '.') &&
        (!label || e.original_name?.trim() === label),
    )
    if (match.length === 1) ids[key] = match[0].entity_id
  }
  return ids
}
const ok = (x) => x && !['unavailable', 'unknown', 'unbound'].includes(x.state)
export function plan(key, states, ids) {
  const row = states[key],
    a = row?.attributes || {},
    ops = []
  if (!ok(row)) return ops
  const domain = ids[key].split('.')[0]
  const add = (label, service, extra = {}, target = key) =>
    ops.push({ label, domain: ids[target].split('.')[0], service, data: { entity_id: ids[target], ...extra } })
  const feature = (bit, label, service) => {
    if (a.supported_features & bit) add(label, service)
  }
  if (key === 'washer') {
    if (states.remote?.state !== 'on') return ops
    for (const [name, target] of [
      ['开始洗涤', 'startWash'],
      ['暂停洗涤', 'pauseWash'],
      ['停止洗涤', 'stopWash'],
    ]) {
      if (!states[target] || states[target].state === 'unavailable') continue
      if (target === 'startWash' && /工作中|洗涤中|运行中/.test(row.state)) continue
      add(name, 'press', {}, target)
    }
  } else if (key === 'night-light' && domain === 'light') {
    if (row.state === 'off') add('开灯', 'turn_on')
    if (row.state === 'on') {
      add('关灯', 'turn_off')
      const modes = a.supported_color_modes ?? []
      if (modes.includes('brightness') || modes.includes('color_temp')) {
        for (const pct of [10, 30, 60, 100]) add('亮度 ' + pct + '%', 'turn_on', { brightness_pct: pct })
      }
      if (modes.includes('color_temp')) {
        for (const kelvin of [2700, 4000, 5000, 6500])
          if (kelvin >= a.min_color_temp_kelvin && kelvin <= a.max_color_temp_kelvin)
            add('色温 ' + kelvin + ' K', 'turn_on', { color_temp_kelvin: kelvin })
      }
    }
  } else if (domain === 'climate') {
    for (const [mode, label] of [
      ['cool', '制冷'],
      ['heat', '制热'],
      ['off', '关机'],
    ])
      if (a.hvac_modes?.includes(mode) && row.state !== mode) add(label, 'set_hvac_mode', { hvac_mode: mode })
    if (row.state !== 'off' && a.supported_features & 1 && Number.isFinite(a.temperature))
      for (const step of [-1, 1]) {
        const temperature = a.temperature + step
        if (temperature >= Math.max(a.min_temp ?? 16, 16) && temperature <= Math.min(30, a.max_temp ?? 30))
          add('设为 ' + temperature + '°C', 'set_temperature', { temperature })
      }
  } else if (domain === 'cover') {
    feature(1, '打开', 'open_cover')
    feature(8, '停止', 'stop_cover')
    feature(2, '合上', 'close_cover')
  } else if (domain === 'vacuum') {
    if (row.state !== 'cleaning') feature(8192, '开始清扫', 'start')
    if (row.state === 'cleaning') feature(4, '暂停', 'pause')
    if (row.state !== 'docked') feature(16, '回充', 'return_to_base')
  } else if (domain === 'media_player') {
    if (row.state === 'off') feature(128, '开机', 'turn_on')
    else {
      if (row.state === 'playing') feature(1, '暂停', 'media_pause')
      else feature(16384, '播放', 'media_play')
      feature(256, '关机', 'turn_off')
    }

    if (row.state !== 'off') {
      if (a.supported_features & 4 && Number.isFinite(a.volume_level))
        for (let i = 0; i <= 100; i++) add('音量 ' + i + '%', 'volume_set', { volume_level: i / 100 })
      if (a.supported_features & 8 && typeof a.is_volume_muted === 'boolean')
        add(a.is_volume_muted ? '取消静音' : '静音', 'volume_mute', { is_volume_muted: !a.is_volume_muted })
    }
  } else if (domain === 'fan') {
    if (row.state === 'on') {
      if (a.supported_features & 1)
        for (let i = 1; i <= 3; i++) add('风速 ' + i + ' 档', 'set_percentage', { percentage: Math.round((i * 100) / 3) })
      if (a.supported_features & 2 && typeof a.oscillating === 'boolean')
        add(a.oscillating ? '关闭摇头' : '开启摇头', 'oscillate', { oscillating: !a.oscillating })
    }
    if (row.state === 'off') feature(32, '打开', 'turn_on')
    else feature(16, '关闭', 'turn_off')
  }
  return ops
}
async function request(path, options = {}) {
  const r = await fetch(ha + path, { ...options, redirect: 'error', signal: AbortSignal.timeout(5000) })
  if (!r.ok) throw Error(r.status === 401 ? 'expired' : 'rejected')
  return r.json()
}
async function current(s) {
  const all = await request('/api/states', { headers: { Authorization: 'Bearer ' + s.access } })
  const ids = lookup(),
    states = {},
    items = {},
    commands = {}
  for (const [key, id] of Object.entries(ids)) states[key] = all.find((r) => r.entity_id === id)
  for (const key of Object.keys(models)) {
    const r = states[key],
      a = r?.attributes || {}
    items[key] = {
      state: r?.state ?? 'unbound',
      ts: r ? Date.parse(r.last_updated) / 1000 : null,
      pos: a.current_position,
      temp: a.current_temperature,
      target: a.temperature,
      brightness: a.brightness,
      kelvin: a.color_temp_kelvin,
      volume: Number.isFinite(a.volume_level) ? Math.round(a.volume_level * 100) : null,
      muted: a.is_volume_muted,
      oscillating: a.oscillating,
      speed: Number.isFinite(a.percentage) ? Math.round((a.percentage * 3) / 100) : null,
      min: Math.max(a.min_temp ?? 16, 16),
      max: Math.min(a.max_temp ?? 30, 30),
      unit: a.unit_of_measurement,
    }
    if (!['remaining', 'remote', 'startWash', 'pauseWash', 'stopWash'].includes(key)) commands[key] = plan(key, states, ids)
  }
  return { items, commands, ids }
}
function release(id) {
  const s = sessions.get(id)
  sessions.delete(id)
  revokeTemporary(s)
}
function revokeTemporary(s) {
  if (s?.refresh && !s.saved)
    fetch(ha + '/auth/token', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(3000),
      body: new URLSearchParams({ action: 'revoke', token: s.refresh }),
    }).catch(() => {})
}
setInterval(() => {
  for (const [id, s] of sessions) if (Date.now() > s.until) release(id)
}, 30000).unref()
async function renew(s, client_id) {
  if (s.renewing) return s.renewing
  s.renewing = (async () => {
    const r = await fetch(ha + '/auth/token', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
      body: new URLSearchParams({ grant_type: 'refresh_token', client_id, refresh_token: s.refresh }),
    })
    if (!r.ok) {
      if (r.status === 401 || (r.status === 400 && (await r.json()).error === 'invalid_grant')) {
        s.store?.remove()
        throw Error('expired')
      }
      throw Error('rejected')
    }
    const t = await r.json()
    if (!t.access_token) throw Error('rejected')
    s.access = t.access_token
    s.expires = Date.now() + (t.expires_in || 1800) * 1000
  })()
  try {
    await s.renewing
  } finally {
    delete s.renewing
  }
}
export function closeControls(ownerId) {
  for (const [id, entry] of sessions) if (entry.ownerId === ownerId) release(id)
}

export async function handleControl(req, res, addr, access) {
  const origin = 'http://' + addr,
    url = new URL(req.url, origin)
  const client_id = origin + '/',
    redirect_uri = origin + '/__home/control/callback'
  const json = (status, value = {}) => {
    res.writeHead(status, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify(value))
  }
  res.setHeader('Referrer-Policy', 'no-referrer')
  if (req.headers.host !== addr) return json(403)
  if (req.method === 'GET' && url.pathname === '/__home/control/callback') {
    const state = url.searchParams.get('state'),
      code = url.searchParams.get('code')
    const s = [...sessions.values()].find((s) => s.state && s.state === state && s.until > Date.now())
    if (!s || !code || !(await access.authenticate(s.ownerId, true)) || s.state !== state) return json(403)
    delete s.state
    const token = await request('/auth/token', {
      method: 'POST',
      body: new URLSearchParams({ grant_type: 'authorization_code', client_id, code }),
    })
    if (!token.access_token) return json(403)
    s.access = token.access_token
    s.refresh = token.refresh_token
    s.expires = Date.now() + (token.expires_in || 1800) * 1000
    s.until = Date.now() + 1800000
    if (![...sessions.values()].includes(s)) {
      revokeTemporary(s)
      return json(403)
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    return res.end(
      '<meta charset=utf-8><title>授权完成</title>授权完成，可以返回 3D 家园。<script>history.replaceState(null,"","/");window.close()</script>',
    )
  }
  if (
    req.method !== 'POST' ||
    req.headers.origin !== origin ||
    req.headers['sec-fetch-site'] !== 'same-origin' ||
    req.headers['x-home-preview'] !== 'control' ||
    req.headers['content-type'] !== 'application/json'
  )
    return json(403)
  const ownerId = req.headers['x-home-session']
  if (!(await access.authenticate(ownerId, url.pathname.endsWith('/send')))) return json(403)
  let raw = ''
  for await (const chunk of req) {
    raw += chunk
    if (raw.length > 1024) return json(413)
  }
  const { session, key, label, binding, remember } = JSON.parse(raw)
  const operation = url.pathname.slice('/__home/control/'.length)
  if (operation === 'forget') {
    const store = vault(binding, addr)
    const token = store.read()
    store.remove()
    for (const [id, row] of sessions) if (row.binding === binding) sessions.delete(id)
    let revoked = !token
    if (token)
      try {
        const r = await fetch(ha + '/auth/token', {
          method: 'POST',
          redirect: 'error',
          signal: AbortSignal.timeout(4000),
          body: new URLSearchParams({ action: 'revoke', token }),
        })
        revoked = r.ok
      } catch {
        revoked = false
      }
    return json(200, { revoked })
  }
  if (operation === 'resume') {
    if (sessions.size >= 12) return json(429)
    const store = vault(binding, addr),
      refresh = store.read()
    if (!refresh) return json(401)
    const row = { ownerId, binding, store, refresh, saved: true, until: Date.now() + 1800000 }
    await renew(row, client_id)
    if (store.read() !== refresh) return json(401)
    const id = nonce()
    sessions.set(id, row)
    return json(200, { session: id })
  }
  if (operation === 'authorize') {
    if (sessions.size >= 12) return json(429)
    const state = nonce(),
      id = nonce()
    sessions.set(id, { ownerId, state, binding: remember === true ? nonce() : null, until: Date.now() + 180000 })
    return json(200, {
      session: id,
      url: ha + '/auth/authorize?' + new URLSearchParams({ client_id, redirect_uri, state, response_type: 'code' }),
    })
  }
  const s = sessions.get(session)
  if (!s || s.ownerId !== ownerId || s.until < Date.now()) return json(401)
  if (operation === 'release') {
    release(session)
    return json(200)
  }
  if (!s.access) return json(202, { waiting: true })
  if (s.expires < Date.now() + 60000 && s.refresh) await renew(s, client_id)
  if (sessions.get(session) !== s) return json(401)
  s.until = Date.now() + 1800000
  if (operation === 'read') {
    const { items, commands, ids } = await current(s)
    if (sessions.get(session) !== s) return json(401)
    if (s.binding && s.refresh && !s.store) {
      s.store = vault(s.binding, addr)
      try {
        s.store.save(s.refresh)
        s.saved = true
      } catch {
        s.saved = false
      }
    }
    s.ids = ids
    return json(200, {
      at: Date.now(),
      binding: s.saved ? s.binding : null,
      items,
      actions: Object.fromEntries(Object.entries(commands).map(([k, v]) => [k, v.map((o) => o.label)])),
    })
  }
  if (operation !== 'send' || !Object.hasOwn(models, key) || typeof label !== 'string' || !s.ids) return json(400)
  if (s.busy || Date.now() - s.last < 1600) return json(429)
  s.busy = true
  try {
    const { commands, ids } = await current(s)
    const op = commands[key]?.find((o) => o.label === label)
    if (!op || JSON.stringify(ids) !== JSON.stringify(s.ids) || sessions.get(session) !== s) return json(409)
    s.last = Date.now()
    await request('/api/services/' + op.domain + '/' + op.service, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + s.access, 'Content-Type': 'application/json' },
      body: JSON.stringify(op.data),
    })
    json(200, { accepted: true })
  } finally {
    s.busy = false
  }
}
