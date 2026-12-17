import { handleControl } from './ha-control.mjs'
import { snapshot } from './ha-read.mjs'
import { readFileSync, statSync } from 'node:fs'
import { extname, join, resolve, sep } from 'node:path'
import { createServer } from 'node:http'
import { execFile } from 'node:child_process'
const dir = import.meta.dirname
const app = resolve(dir, '../../.output/public')
const port = Number(process.env.HOME_REVIEW_PORT || '41977')
const addr = '127.0.0.1:' + port
const seed = '<meta name="local-home-bridge" content="enabled">'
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
const server = createServer((req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self' blob: data:; connect-src 'self' blob: data:; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; form-action 'none'; worker-src 'none'",
  )
  if (req.url.startsWith('/__home/control/')) {
    handleControl(req, res, addr).catch((e) => {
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
      if (req.headers['x-home-preview'] !== 'state' || req.headers['sec-fetch-site'] !== 'same-origin' || req.method !== 'GET') {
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
