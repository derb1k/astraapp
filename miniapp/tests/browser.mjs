import { test, before, after } from 'node:test';
import { strict as assert } from 'node:assert';
import { chromium } from 'playwright';
import { url } from '../server/tests/service.mjs';

let browser;
before(async () => {
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
});
after(async () => { await browser?.close(); });

async function device(t, id) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  t.after(async () => { await page.close(); assert.deepEqual(errors, []); });
  await page.addInitScript(id => localStorage.setItem('fp:v1:dev_id', id), String(id));
  await page.route('https://telegram.org/**', route => route.abort());
  await page.route('**/api/foods/off**', route => route.fulfill({ json: { items: [] } }));
  return page;
}

const response = (page, endpoint, code = 200) =>
  page.waitForResponse(r => r.url().endsWith('/api/' + endpoint) && r.status() === code);

async function open(page) {
  await Promise.all([response(page, 'state'), page.goto(url)]);
  await page.locator('.ring-kcal').waitFor();
}

async function add(page, type, manual = false) {
  await page.getByText('Добавить еду').click();
  if (manual) {
    await page.getByText('Ввести блюдо вручную').click();
    await page.getByPlaceholder(/овсянка/).fill('Обед');
  } else {
    await page.locator('.search').fill('Гречневая каша');
    await page.locator('.meal-name').first().click();
  }
  await page.locator('input[inputmode=numeric]').fill('200');
  await page.locator('select').selectOption('portion');
  if (manual) await page.locator('.grid4 input').first().fill('310');
  for (const mode of ['100', 'portion']) {
    await page.locator('select').selectOption(mode);
    assert.equal(await page.locator('.preview-macros b').first().textContent(), manual ? '310' : '220');
  }
  await page.locator('.chip').filter({ hasText: type }).click();
  await page.getByText('Записать в дневник').click();
  await page.locator('.ring-kcal').waitFor();
}

test('catalog, manual entry, daily totals after filtering, XP and reload', async t => {
  const page = await device(t, 101);
  await open(page);
  const [, saved] = await Promise.all([add(page,'Завтрак'),response(page,'sync')]);
  const { state } = await saved.json();
  assert.equal(state.pet.xp, 10);
  const { kcal, protein, fat, carbs } = state.meals[0];
  assert.deepEqual([kcal, protein, fat, carbs], [220,8.4,2.2,42.6]);
  await Promise.all([add(page,'Обед',true),response(page,'sync')]);
  await open(page);
  const macros = await page.locator('.macros').textContent();
  await page.locator('.chip').filter({hasText:'Завтрак'}).click();
  assert.equal(await page.locator('.ring-kcal').textContent(), '530');
  assert.equal(await page.locator('.macros').textContent(), macros);
  assert.equal(await page.locator('.meal-row').count(), 1);
});

test('two devices rebase a conflicting write, new device reads without writing', async t => {
  const a = await device(t, 102), b = await device(t, 102);
  await open(a);
  await open(b);
  let release;
  const wait = new Promise(resolve => { release = resolve; });
  await a.route('**/api/sync', async r => { await wait; await r.continue(); }, {times: 1});
  await Promise.all([add(a, 'Завтрак'), a.waitForRequest('**/api/sync')]);
  await Promise.all([add(b, 'Обед', true), response(b, 'sync')]);
  const done = Promise.all([response(a, 'sync', 409), response(a, 'sync')]);
  release();
  const [, second] = await done;
  assert.equal((await second.json()).state.meals.length, 2);
  const c = await device(t, 102);
  let writes = 0;
  c.on('request', r => { if (r.url().endsWith('/api/sync')) writes++; });
  await open(c);
  await c.locator('.ring-kcal', { hasText: '530' }).waitFor();
  await c.waitForTimeout(800);
  assert.equal(writes, 0);
});

test('failed reads block writes, queued changes survive reload and merge on retry', async t => {
  const a = await device(t, 103), b = await device(t, 103);
  await open(a);
  await Promise.all([add(a,'Обед',true),response(a,'sync')]);
  let writes = 0;
  b.on('request', r => { if (r.url().endsWith('/api/sync')) writes++; });
  await b.route('**/api/state', r => r.fulfill({ status:503, json:{} }));
  await b.goto(url);
  await add(b,'Завтрак');
  await b.getByText('Повторить').waitFor();
  await b.reload();
  await b.getByText('Повторить').waitFor();
  assert.equal(await b.locator('.ring-kcal').textContent(), '220');
  assert.equal(writes,0);
  await b.unroute('**/api/state');
  const [, saved] = await Promise.all([b.getByText('Повторить').click(),response(b,'sync')]);
  assert.equal((await saved.json()).state.meals.length,2);
});

test('unscoped legacy meals require consent and the original remains intact', async t => {
  const page = await device(t, 104);
  const raw = JSON.stringify([{id:'old',name:'Каша',date:'2025-01-01',time:'09:00',grams:100,
    kcal:120,protein:3,fat:1,carbs:24,mealType:'breakfast'}]);
  await page.addInitScript(raw => localStorage.setItem('fp_meals',raw),raw);
  await open(page);
  await page.getByText('Профиль').click();
  const button = page.getByText('Перенести старый дневник');
  page.once('dialog',d=>d.dismiss());
  await button.click();
  assert.equal(await page.evaluate(()=>localStorage.fp_meals),raw);
  page.once('dialog',d=>d.accept());
  const [, saved] = await Promise.all([button.click(),response(page,'sync')]);
  assert.equal((await saved.json()).state.meals[0].id,'old');
  assert.equal(await page.evaluate(()=>localStorage.fp_meals),raw);
});
