// Run against a generated site or preview. Uses only a fresh guest session, no device bindings.
import assert from 'node:assert/strict'
import { parseArgs } from 'node:util'
import { chromium } from 'playwright-core'

const { values } = parseArgs({
  options: {
    url: { type: 'string', default: 'http://127.0.0.1:3000/' },
    chrome: { type: 'string' },
    mode: { type: 'string', multiple: true },
  },
})

function installBridge(mode) {
  if (mode === 'web')
    return
  const capabilities = [
    'native.navigation', 'native.bar.header', 'native.bar.segments', 'native.bar.tools',
    'native.panel', 'native.panel.row.action', 'native.panel.row.choice', 'native.panel.row.slider',
  ]
  if (mode !== 'legacy')
    capabilities.push('native.bar.placement')
  const log = window.homeProbe = { writes: [], panels: [], events: [], visible: true }
  window.ylf = {
    version: 9,
    inYunleApp: true,
    getEnv: async () => ({
      platform: 'ios', trusted: true, displayMode: 'titlebar', titleBarVisible: log.visible, capabilities,
    }),
    canIUse: async method => ['setAppPanel', 'setAppNavigation', 'hideTitleBar', 'showTitleBar'].includes(method),
    async setAppNavigation(nav) {
      log.writes.push(nav)
      // Make cleanup asynchronous to catch a race with hideTitleBar.
      if (!nav)
        await new Promise(resolve => setTimeout(resolve, 40))
      if (mode === 'decline' && nav?.bars)
        return false
      log.installed = nav
      log.events.push(nav ? 'navigation' : 'released')
      return true
    },
    async setAppPanel(panel) {
      log.panels.push(panel)
      return mode !== 'decline'
    },
    async hideTitleBar() {
      log.visible = false
      log.events.push('hidden')
    },
    async showTitleBar() {
      log.visible = true
    },
  }
}

async function check(browser, mode) {
  const page = await browser.newPage({ viewport: { width: 393, height: 705 }, isMobile: true, hasTouch: true })
  const errors = []
  page.on('pageerror', err => errors.push(err.message))
  await page.addInitScript(installBridge, mode)
  const root = page.locator('.home-experience.with-hub')
  const nav = detail => page.evaluate(data => window.dispatchEvent(new CustomEvent('ylf:navigation', { detail: data })), detail)
  const panel = detail => page.evaluate(data => window.dispatchEvent(new CustomEvent('ylf:panel', { detail: data })), detail)
  try {
    await page.goto(values.url, { waitUntil: 'domcontentloaded' })
    await root.waitFor({ timeout: 45000 })
    if (mode === 'web') {
      await page.locator('.room-tabs button').nth(1).click()
      await page.locator('.room-tabs button[aria-pressed=true]:nth-of-type(2)').waitFor()
      await page.locator('.mobile-dock button').filter({ hasText: '足迹' }).click()
      await page.locator('.drawing-strip.is-mobile-open').waitFor()
      assert.equal(await root.evaluate(el => el.classList.contains('has-native-navigation')), false)
      assert.equal(await page.evaluate(() => performance.getEntriesByType('resource').some(asset => asset.name.includes('HomeNativeControls.'))), false)
    }
    else {
      await page.locator('.has-native-navigation').waitFor()
      assert.equal(await page.locator('.mobile-dock').count(), 0)
      if (mode === 'semantic') {
        await page.locator('.has-native-header.has-native-segments.has-native-tools').waitFor()
        // The resident's model loads independently. Its completion adds the walk action even
        // if the viewport has not moved, so start counting layout traffic after that update.
        await page.waitForFunction(() => window.homeProbe.installed?.bars
          ?.find(bar => bar.kind === 'tools')?.items.some(item => item.id === 'resident' && !item.disabled))
        const writes = await page.evaluate(() => window.homeProbe.writes)
        const bars = writes.at(-1).bars
        assert.deepEqual(Object.fromEntries(bars.map(bar => [bar.kind, bar.placement])), { header: 'top', segments: 'top', tools: 'bottom' })
        assert(!JSON.stringify(bars).match(/"frame"|"perform"|entity_id/))
        assert.equal(await page.locator('.room-tabs').count(), 0)
        const before = writes.length
        await page.setViewportSize({ width: 852, height: 285 })
        await page.evaluate(() => window.dispatchEvent(new Event('scroll')))
        await page.waitForTimeout(350)
        assert.equal(await page.evaluate(() => window.homeProbe.writes.length), before, 'rotation or scroll caused a navigation write')
        await page.setViewportSize({ width: 393, height: 705 })
        await nav({ kind: 'segments', id: 'room0' })
        await page.waitForFunction(() => window.homeProbe.writes.at(-1)?.bars?.find(b => b.kind === 'segments')?.items.find(i => i.selected)?.id === 'room0')
        await nav({ kind: 'segments', id: 'overview' })
      }
      else {
        await page.locator('.room-tabs button').nth(1).click()
        await page.locator('.room-tabs button[aria-pressed=true]:nth-of-type(2)').waitFor()
        assert.equal(await page.locator('.scene-life').isVisible(), true)
        assert.equal(await page.evaluate(() => Boolean(window.homeProbe.installed?.bars)), false)
        assert.equal(await page.evaluate(() => window.homeProbe.writes.some(nav => nav?.bars)), mode === 'decline')
      }

      await nav({ kind: 'tab', id: 'footprints' })
      await page.locator('.drawing-strip.is-mobile-open').waitFor()
      assert(!await page.evaluate(() => window.homeProbe.panels.some(p => p?.id === 'footprints')))
      await nav({ kind: 'tab', id: 'lights' })
      if (mode === 'decline') {
        await page.locator('#house-hub.is-mobile-open').waitFor()
        await page.waitForFunction(() => window.homeProbe.panels.some(p => p?.id === 'lights'))
        assert.equal(await page.locator('.has-native-panel').count(), 0)
      }
      else {
        await page.locator('.has-native-panel').waitFor()
        const before = await page.evaluate(() => window.homeProbe.writes.length)
        const change = { panel: 'lights', kind: 'slider', id: 'brightness' }
        const current = await page.evaluate(() => window.homeProbe.panels.at(-1).sections[0].rows.find(i => i.id === 'brightness').value)
        const next = current === 65 ? 75 : 65
        await panel({ ...change, value: next })
        await page.waitForFunction(value => window.homeProbe.panels.at(-1)?.sections[0].rows.find(i => i.id === 'brightness')?.value === value, next)
        assert.equal(await page.evaluate(() => window.homeProbe.writes.length), before, 'local lighting rewrote navigation')
        await panel({ kind: 'dismiss', panel: 'lights' })
        await page.locator('.has-native-panel').waitFor({ state: 'detached' })
      }
      await nav({ kind: 'menu', id: 'immersive' })
      await page.waitForFunction(() => !window.homeProbe.visible)
      assert.deepEqual(await page.evaluate(() => window.homeProbe.events.slice(-2)), ['released', 'hidden'])
      await page.locator('.mobile-dock').waitFor()
    }
    assert.deepEqual(errors, [])
    console.log(mode, 'passed')
  }
  catch (error) {
    console.error(mode, await root.count(), await page.locator('.home-experience').getAttribute('class', { timeout: 500 }).catch(() => ''), errors.slice(0, 3))
    throw error
  }
  finally {
    await page.close()
  }
}

const browser = await chromium.launch({ headless: true, executablePath: values.chrome, args: ['--enable-unsafe-swiftshader'] })
try {
  for (const mode of values.mode ?? ['web', 'legacy', 'semantic', 'decline'])
    await check(browser, mode)
}
finally {
  await browser.close()
}
