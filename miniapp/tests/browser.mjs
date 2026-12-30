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
  if (!manual) await page.locator('dialog summary').click();
  await page.locator('select').selectOption('portion');
  if (manual) await page.locator('.grid4 input').first().fill('310');
  for (const mode of ['100', 'portion']) {
    await page.locator('select').selectOption(mode);
    assert.equal(await page.locator('.preview-macros b').first().textContent(), manual ? '310' : '220');
  }
  await page.locator('dialog .chip').filter({ hasText: type }).click();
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
  await page.getByRole('button',{name:'Профиль'}).click();
  const button = page.getByText('Перенести старый дневник');
  page.once('dialog',d=>d.dismiss());
  await button.click();
  assert.equal(await page.evaluate(()=>localStorage.fp_meals),raw);
  page.once('dialog',d=>d.accept());
  const [, saved] = await Promise.all([button.click(),response(page,'sync')]);
  assert.equal((await saved.json()).state.meals[0].id,'old');
  assert.equal(await page.evaluate(()=>localStorage.fp_meals),raw);
});

test('editing a past day keeps selection, time and ID and deletion is explicit', async t => {
  const page = await device(t,105);
  await open(page);
  await page.getByRole('button',{name:'Дневник',exact:true}).click();
  await page.getByLabel('Предыдущий месяц').click();
  const day=page.locator('.calendar button').nth(3);
  const date=await day.getAttribute('aria-label');
  await day.click();
  await page.locator('.diary .primary').click();
  await page.locator('.search').fill('каша на воде');
  await page.locator('.meal-name').first().click();
  const [,created]=await Promise.all([page.locator('dialog .primary').click(),response(page,'sync')]);
  const {state:{meals:[meal]}}=await created.json();
  assert.equal(meal.date,date);
  assert.equal(await day.getAttribute('aria-pressed'),'true');
  await page.locator('.meal-row').click();
  await page.locator('#grams').fill('0');
  await page.locator('dialog .primary').click();
  await page.locator('dialog [role=alert]').waitFor();
  await page.locator('#grams').fill('150');
  const [,updated]=await Promise.all([page.locator('dialog .primary').click(),response(page,'sync')]);
  const {state}=await updated.json();
  assert.equal(state.meals.length,1);
  assert.deepEqual(state.meals[0],{...meal,grams:150,kcal:132,protein:4.5,fat:2.6,carbs:22.5});
  assert.equal(state.pet.xp,10);
  await page.locator('.meal-row').click();
  await page.locator('.remove').click();
  await page.getByText('Отмена').click();
  await page.locator('.remove').click();
  const [,deleted]=await Promise.all([page.locator('.danger').click(),response(page,'sync')]);
  assert.deepEqual((await deleted.json()).state.meals,[]);
});

test('profile, locale and theme persist, catalog switches language, entries stay intact',async t=>{
  const page=await device(t,106);
  await open(page);
  await Promise.all([add(page,'Завтрак'),response(page,'sync')]);
  await page.getByRole('button',{name:'Профиль'}).click();
  await page.getByText('Задать вручную').click();
  await page.locator('.norm input').fill('2100');
  await Promise.all([page.getByText('Сохранить',{exact:true}).click(),response(page,'sync')]);
  await page.getByLabel('Язык').selectOption('en');
  await page.getByLabel('Dark mode').click();
  await open(page);
  await page.locator('html[lang=en][data-theme=dark]').waitFor();
  assert.match(await page.locator('.ring').textContent(),/2100 kcal/);
  assert.match(await page.locator('.meal-row').textContent(),/Buckwheat porridge/);
  for(const [width,height] of [[320,568],[375,667],[390,844],[768,980],[1366,920]]){
    await page.setViewportSize({width,height});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
    const cta=await page.locator('.nutrition .primary').boundingBox();
    const nav=await page.locator('nav').boundingBox();
    assert.ok(cta.y+cta.height<=(width<761?nav.y:height));
  }
  await page.getByText('Add food').click();
  await page.locator('.search').fill('buckwheat');
  await page.locator('dialog .meal-name',{hasText:'Buckwheat'}).waitFor();
  await page.keyboard.press('Escape');
  await page.getByText('Stats',{exact:true}).click();
  await page.getByText('30 days',{exact:true}).click();
  assert.equal(await page.locator('.chart button').count(),30);
});

test('an offline portion edit cannot resurrect a meal deleted elsewhere',async t=>{
  const a=await device(t,107),b=await device(t,107);
  await open(a);
  await Promise.all([add(a,'Завтрак'),response(a,'sync')]);
  await open(b);
  await b.route('**/api/state',r=>r.abort());
  await b.locator('.meal-row').click();
  await b.locator('#grams').fill('150');
  await b.locator('dialog .primary').click();
  await b.getByText('Повторить').waitFor();
  await b.reload();
  await b.getByText('Повторить').waitFor();
  assert.equal(await b.locator('.ring-kcal').textContent(),'165');
  await a.locator('.meal-row').click();
  await a.locator('.remove').click();
  await Promise.all([a.locator('.danger').click(),response(a,'sync')]);
  await b.unroute('**/api/state');
  const [,saved]=await Promise.all([b.getByText('Повторить').click(),response(b,'sync')]);
  assert.deepEqual((await saved.json()).state.meals,[]);
  assert.equal(await b.locator('.ring-kcal').textContent(),'0');
});
