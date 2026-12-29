import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const { chromium } = createRequire(new URL('../miniapp/package.json', import.meta.url))('playwright')
const html = execFileSync(process.execPath, [fileURLToPath(new URL('export.mjs', import.meta.url))])

test('FoodiePet prototype works with only its bundled assets', async (t) => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
  t.after(() => browser.close())
  const p = await browser.newPage()
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.setDefaultTimeout(4000)
  const url = 'http://localhost/prototype'
  await p.route('**/*', (route) => {
    if (route.request().url() === url) return route.fulfill({ contentType: 'text/html', body: html })
    errors.push(route.request().url())
    return route.abort()
  })
  await p.goto(url)
  await p.evaluate(() => document.fonts.ready)
  const click = (selector) => p.locator(selector).click()
  const action = (name) => click('[data-action="' + name + '"]')
  const go = (n) => click('nav [data-go="' + n + '"]')
  const value = (selector) => p.locator(selector).innerText()
  const checkWidth = async () =>
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), p.viewportSize().width)
  for (const [width, height] of [
    [1366, 930],
    [768, 980],
    [390, 844],
    [375, 667],
    [320, 568],
  ]) {
    await p.setViewportSize({ width, height })
    await checkWidth()
    const cta = await p.locator('.primary').boundingBox()
    const nav = await p.locator('nav').boundingBox()
    assert.ok(cta.y + cta.height <= (width <= 760 ? nav.y : height), 'Unobstructed button at ' + width)
  }
  await click('header [data-action="settings"]')
  await action('offline')
  await action('empty')
  assert.equal(await value('.ring strong'), '0')
  await action('add')
  await p.fill('input[type=search]', 'овсян')
  await click('[data-food="0"]')
  assert.equal(await value('#energy'), '220 ккал')
  await click('[data-step="25"]')
  assert.equal(await value('#energy'), '242 ккал')
  await p.fill('#grams', '0')
  await click('form .primary')
  assert.ok(await p.isVisible('dialog'))
  await p.fill('#grams', '250')
  await click('form .primary')
  assert.match(await value('#toast'), /10 XP/)
  await p.reload()
  assert.equal(await value('.ring strong'), '220')
  assert.equal(await p.locator('.item .pending').count(), 1)
  await click('header [data-action="settings"]')
  await action('offline')
  await action('close')
  assert.equal(await p.locator('.pending').count(), 0)
  assert.equal(await p.locator('[data-entry]').count(), 1)
  await go(1)
  await click('[data-entry="0"]')
  await p.fill('#grams', '100')
  await click('form .primary')
  assert.equal(await value('.ring strong'), '88')
  await click('[data-entry="0"]')
  await action('delete')
  await click('#confirm')
  assert.equal(await value('.ring strong'), '0')
  await click('header [data-action="settings"]')
  await action('language')
  await action('restore')
  await action('theme')
  await go(2)
  await checkWidth()
  await click('button.primary[data-pet="2"]')
  assert.equal(await value('.petname'), 'Toffee')
  await click('.pat')
  assert.match(await value('#toast'), /Toffee/)
  await p.reload()
  assert.equal(await value('h1'), 'Today')
  assert.equal(await value('.petname'), 'Toffee')
  assert.ok(await p.locator('html.dark').count())
  await go(3)
  await checkWidth()
  assert.equal(await p.locator('.chart i').count(), 7)
  assert.deepEqual(errors, [])
})
