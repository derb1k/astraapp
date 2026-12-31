import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const file = fileURLToPath(new URL('../dist/FoodiePet.html', import.meta.url));
for (const temporary of [false, true]) {
  test('offline preview with ' + (temporary ? 'blocked' : 'available') + ' storage', async (t) => {
    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
    t.after(() => browser.close());
    const page = await browser.newPage({ offline: true, viewport: { width: 375, height: 812 } });
    const failures = [];
    page.on('pageerror', (err) => failures.push(err.message));
    page.setDefaultTimeout(5000);
    // Supply just the downloaded document, without a backend, network or Telegram.
    const address = 'http://127.0.0.1:4899/';
    await page.route('**/*', (route) => {
      if (route.request().url() === address) return route.fulfill({ path: file, contentType: 'text/html' });
      failures.push(route.request().url().slice(0, 100));
      return route.abort();
    });
    if (temporary)
      await page.addInitScript(() =>
        Object.defineProperty(window, 'localStorage', {
          get() {
            throw new DOMException('Unavailable', 'SecurityError');
          },
        }),
      );
    await page.goto(address);
    await page.getByText('Открыть пример за 14 дней').click();
    await page.locator('.meal-row').first().waitFor();
    await page.locator('.water-add').click();
    assert.equal(await page.locator('.hydration .average').textContent(), '1250 мл');
    if (temporary) assert.match(await page.locator('.preview-label').textContent(), /исчезнут/);
    await page.getByText('Статистика', { exact: true }).click();
    await page.locator('.metric').getByText('Жидкость').click();
    assert.match(await page.locator('.trends .legend').textContent(), /1250 мл/);
    await page.getByText('Главная', { exact: true }).click();
    await page.locator('.nutrition .primary').click();
    await page.locator('.search').fill('киноа');
    await page.locator('.meal-name', { hasText: 'Киноа отварная' }).first().waitFor();
    await page.reload();
    if (temporary) await page.getByText('Открыть пример за 14 дней').waitFor();
    else assert.equal(await page.locator('.hydration .average').textContent(), '1250 мл');
    assert.deepEqual(failures, []);
  });
}
