import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const rootDir = path.resolve(fileURLToPath(new URL('..', import.meta.url)))
const publicDir = path.join(rootDir, 'public')

const SKY_BLUE = '#2563eb'
const SKY_BG = '#eff6ff'
const LEGACY_COLORS = ['#f4f5ef', '#28312f']

const RASTER_TARGETS = [
  { file: 'favicon-32x32.png', source: 'brand-mark.svg', size: 32 },
  { file: 'apple-touch-icon.png', source: 'brand-mark-maskable.svg', size: 180 },
  { file: 'pwa-192x192.png', source: 'brand-mark.svg', size: 192 },
  { file: 'pwa-512x512.png', source: 'brand-mark.svg', size: 512 },
  { file: 'maskable-icon.png', source: 'brand-mark-maskable.svg', size: 512 },
]

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])

function extractMaskSignature(svg) {
  const maskMatch = svg.match(/<mask\b[^>]*>([\s\S]*?)<\/mask>/i)
  if (!maskMatch)
    return null
  // Compare attribute order independently between hand-authored and SVGO-formatted masks.
  const shapes = [...maskMatch[1].matchAll(/<(rect|circle|path)\b([^>]*?)\/?>/gi)].map((match) => {
    const tag = match[1].toLowerCase()
    const attrs = [...match[2].matchAll(/([a-zA-Z:-]+)="([^"]*)"/g)]
      .map(([, key, value]) => `${key.toLowerCase()}=${value.toLowerCase()}`)
      .sort()
      .join(' ')
    return `${tag}(${attrs})`
  })
  return shapes.length > 0 ? JSON.stringify(shapes) : null
}

function readPngSize(buffer) {
  if (buffer.length < 24 || !buffer.subarray(0, 8).equals(PNG_SIGNATURE))
    return null
  if (buffer.toString('ascii', 12, 16) !== 'IHDR')
    return null
  return {
    width: buffer.readUInt32BE(16),
    height: buffer.readUInt32BE(20),
  }
}

function isValidIco(buffer) {
  return buffer.length >= 22
    && buffer.readUInt16LE(0) === 0
    && buffer.readUInt16LE(2) === 1
    && buffer.readUInt16LE(4) >= 1
}

function buildSinglePngIco(pngBuffer, size) {
  const header = Buffer.alloc(6)
  header.writeUInt16LE(0, 0) // reserved
  header.writeUInt16LE(1, 2) // type: icon
  header.writeUInt16LE(1, 4) // image count

  const entry = Buffer.alloc(16)
  entry.writeUInt8(size >= 256 ? 0 : size, 0)
  entry.writeUInt8(size >= 256 ? 0 : size, 1)
  entry.writeUInt8(0, 2) // palette
  entry.writeUInt8(0, 3) // reserved
  entry.writeUInt16LE(1, 4) // color planes
  entry.writeUInt16LE(32, 6) // bits per pixel
  entry.writeUInt32LE(pngBuffer.length, 8)
  entry.writeUInt32LE(header.length + entry.length, 12)

  return Buffer.concat([header, entry, pngBuffer])
}

function resolveIconsSourceDir(explicitSource) {
  if (explicitSource) {
    const candidate = path.join(path.resolve(explicitSource), 'packages', 'icons', 'svg')
    if (existsSync(candidate))
      return candidate
    const direct = path.resolve(explicitSource)
    if (existsSync(path.join(direct, 'home-app-icon.svg')))
      return direct
    throw new Error(`Cannot locate YunLeFun/icons SVG directory from --source ${explicitSource}`)
  }
  const installed = path.join(rootDir, 'node_modules', '@yunlefun', 'icons', 'svg')
  if (existsSync(path.join(installed, 'home-app-icon.svg')))
    return installed
  return null
}

function assertSvgPalette(label, svg, expectedColors, errors) {
  const lower = svg.toLowerCase()
  for (const legacy of LEGACY_COLORS) {
    if (lower.includes(legacy))
      errors.push(`${label} still contains legacy color ${legacy}`)
  }
  for (const color of expectedColors) {
    if (!lower.includes(color))
      errors.push(`${label} is missing expected color ${color}`)
  }
}

function runExport() {
  for (const target of RASTER_TARGETS) {
    const sourcePath = path.join(publicDir, target.source)
    const outputPath = path.join(publicDir, target.file)
    execFileSync('rsvg-convert', [
      '-w',
      String(target.size),
      '-h',
      String(target.size),
      '-f',
      'png',
      '-o',
      outputPath,
      sourcePath,
    ], { stdio: 'inherit' })
  }
  const faviconPng = readFileSync(path.join(publicDir, 'favicon-32x32.png'))
  writeFileSync(path.join(publicDir, 'favicon.ico'), buildSinglePngIco(faviconPng, 32))
  console.log('Exported brand PNG icons and favicon.ico from public/brand-mark*.svg.')
}

function runCheck(explicitSource) {
  const errors = []
  const brandMarkSvg = readFileSync(path.join(publicDir, 'brand-mark.svg'), 'utf8')
  const brandSignature = extractMaskSignature(brandMarkSvg)
  assertSvgPalette('public/brand-mark.svg', brandMarkSvg, [SKY_BG, SKY_BLUE], errors)
  if (!brandSignature)
    errors.push('Missing <mask> geometry in public/brand-mark.svg')

  const checks = [
    { label: 'public/brand-mark-maskable.svg', path: path.join(publicDir, 'brand-mark-maskable.svg'), colors: [SKY_BG, SKY_BLUE] },
  ]
  const iconsSvgDir = resolveIconsSourceDir(explicitSource)
  if (iconsSvgDir) {
    checks.push(
      { label: 'home-app-icon.svg', path: path.join(iconsSvgDir, 'home-app-icon.svg'), colors: [SKY_BG, SKY_BLUE] },
      { label: 'home-mark.svg', path: path.join(iconsSvgDir, 'home-mark.svg'), colors: [SKY_BLUE] },
    )
  }

  for (const target of checks) {
    const svg = readFileSync(target.path, 'utf8')
    assertSvgPalette(target.label, svg, target.colors, errors)
    const signature = extractMaskSignature(svg)
    if (!signature)
      errors.push(`Missing <mask> geometry in ${target.label}`)
    else if (brandSignature && signature !== brandSignature)
      errors.push(`${target.label} mask geometry drifted from public/brand-mark.svg`)
  }

  for (const target of RASTER_TARGETS) {
    const filePath = path.join(publicDir, target.file)
    if (!existsSync(filePath)) {
      errors.push(`Missing raster asset: public/${target.file}`)
      continue
    }
    const size = readPngSize(readFileSync(filePath))
    if (!size || size.width !== target.size || size.height !== target.size)
      errors.push(`Invalid PNG dimensions for public/${target.file}: expected ${target.size}x${target.size}, got ${size ? `${size.width}x${size.height}` : 'invalid'}`)
  }

  const icoPath = path.join(publicDir, 'favicon.ico')
  if (!existsSync(icoPath) || !isValidIco(readFileSync(icoPath)))
    errors.push('Missing or invalid ICO header: public/favicon.ico')

  if (errors.length > 0) {
    for (const error of errors)
      console.error(`ERROR: ${error}`)
    process.exit(1)
  }

  const sourceNote = iconsSvgDir ? ` + cross-checked against ${iconsSvgDir}` : ''
  console.log(`Brand icons verified (sky-blue palette, ${RASTER_TARGETS.length} PNGs, favicon.ico${sourceNote}).`)
}

const args = process.argv.slice(2)
const exportMode = args.includes('--export')
const sourceIndex = args.indexOf('--source')
const sourceArg = sourceIndex >= 0 ? args[sourceIndex + 1] : undefined
if (sourceIndex >= 0 && (!sourceArg || sourceArg.startsWith('--'))) {
  console.error('Usage: node scripts/sync-brand-icons.mjs [--check|--export] [--source <path-to-YunLeFun/icons>]')
  process.exit(2)
}

if (exportMode)
  runExport()
else
  runCheck(sourceArg)
