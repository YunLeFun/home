import { ownerAccess } from './owner.mjs'
import { closeControls, handleControl } from './ha-control.mjs'
import { snapshot } from './ha-read.mjs'
import { readFileSync, statSync } from 'node:fs'
import { extname, join, resolve, sep } from 'node:path'
import { createServer } from 'node:http'
import { execFile } from 'node:child_process'
const dir = import.meta.dirname
const app = resolve(dir, process.argv.includes('--installed') ? '../../.output/owner-panel' : '../../.output/public')
const port = Number(process.env.HOME_REVIEW_PORT || '41977')
const access = ownerAccess({ onClose: closeControls })
setInterval(access.sweep, 30000).unref()
const addr = '127.0.0.1:' + port
// Capture before Nuxt saves the initial route and restores its fragment.
const seed = `<meta name="local-home-bridge" content="enabled"><script>
if(location.hash.startsWith('#home-login=')){
  const fragment=location.hash.slice('#home-login='.length)
  history.replaceState(null,'','/')
  if(sessionStorage.getItem('yun-home:owner-login')) sessionStorage.setItem('yun-home:owner-result',fragment)
}
</script>`
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.glb': 'model/gltf-binary',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
}
function open() {
  if (process.argv.includes('--open')) execFile('open', ['http://' + addr + '/'])
}
async function account(req, res) {
  const id = req.headers['x-home-session']
  const reply = (status, data = {}) => {
    res.writeHead(status, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify(data))
  }
  if (
    req.method !== 'POST' ||
    req.headers.origin !== 'http://' + addr ||
    req.headers['sec-fetch-site'] !== 'same-origin' ||
    req.headers['content-type'] !== 'application/json'
  )
    return reply(403)
  if (req.url === '/__home/account/login') {
    if (port !== 41977) return reply(403)
    const start = await access.begin()
    return start ? reply(200, start) : reply(403)
  }
  if (req.url === '/__home/account/finish') {
    let body = ''
    for await (const chunk of req) {
      body += chunk
      if (body.length > 8192) return reply(413)
    }
    const entry = await access.finish(id, JSON.parse(body).search)
    return entry ? reply(200, entry) : reply(403)
  }
  if (req.url === '/__home/account/logout') {
    access.close(id)
    return reply(200)
  }
  if (req.url === '/__home/account/me') {
    const user = await access.authenticate(id)
    return user ? reply(200, { user }) : reply(403)
  }
  reply(404)
}
const server = createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self' blob: data:; connect-src 'self' blob: data:; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; form-action 'none'; worker-src 'none'",
  )
  if (req.headers.host !== addr) {
    res.writeHead(403)
    return res.end()
  }
  if (req.url.startsWith('/__home/account/')) {
    try {
      await account(req, res)
    } catch {
      res.writeHead(403)
      res.end('{}')
    }
    return
  }
  if (req.url.startsWith('/__home/control/')) {
    handleControl(req, res, addr, access).catch((e) => {
      if (!res.headersSent) res.writeHead(e.message === 'expired' ? 401 : 502)
      res.end('{}')
    })
    return
  }
  if (
    req.headers.host !== addr ||
    !['GET', 'HEAD'].includes(req.method) ||
    (req.headers['sec-fetch-site'] === 'cross-site' && req.headers['sec-fetch-dest'] !== 'document')
  ) {
    res.writeHead(403)
    return res.end()
  }
  try {
    const path = decodeURIComponent(new URL(req.url, 'http://' + addr).pathname)
    if (path === '/__home/ha') {
      if (
        !(await access.authenticate(req.headers['x-home-session'])) ||
        req.headers['x-home-preview'] !== 'state' ||
        req.headers['sec-fetch-site'] !== 'same-origin' ||
        req.method !== 'GET'
      ) {
        res.writeHead(403)
        return res.end()
      }
      res.setHeader('Content-Type', 'application/json')
      snapshot()
        .then((data) => res.end(JSON.stringify(data)))
        .catch(() => {
          res.writeHead(503)
          res.end('{}')
        })
      return
    }
    let file = resolve(app, '.' + path)
    if (file !== app && !file.startsWith(app + sep)) throw Error()
    if (statSync(file).isDirectory()) file = join(file, 'index.html')
    const data = readFileSync(file)
    res.setHeader('Content-Type', mime[extname(file)] || 'application/octet-stream')
    res.end(path === '/' || path === '/index.html' ? data.toString().replace('<head>', () => '<head>' + seed) : data)
  } catch {
    res.writeHead(404)
    res.end()
  }
})
server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') open()
  else throw e
})
server.listen(port, '127.0.0.1', () => {
  console.log('云之彼端  http://' + addr + '/    关闭终端或按 Ctrl+C 停止')
  open()
})
