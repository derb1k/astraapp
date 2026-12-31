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
  await page.addInitScript(id => {
    localStorage.setItem('fp:v1:dev_id', id);
    if(id!=='108') localStorage.setItem('fp:v1:skip-profile:dev-'+id,'1');
  }, String(id));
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
    assert.equal(await page.locator('.preview-macros b').first().textContent(), manual ? '310' : '184');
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
  assert.deepEqual([kcal, protein, fat, carbs], [184,6.8,1.2,39.8]);
  await Promise.all([add(page,'Обед',true),response(page,'sync')]);
  await open(page);
  const macros = await page.locator('.macros').textContent();
  await page.locator('.chip').filter({hasText:'Завтрак'}).click();
  assert.equal(await page.locator('.ring-kcal').textContent(), '494');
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
  await c.locator('.ring-kcal', { hasText: '494' }).waitFor();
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
  assert.equal(await b.locator('.ring-kcal').textContent(), '184');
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
  await page.locator('.search').fill('овсяная каша');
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
  assert.deepEqual(state.meals[0],{...meal,grams:150,kcal:159,protein:5.7,fat:3.9,carbs:24.6});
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
  assert.match(await page.locator('.meal-row').textContent(),/Buckwheat groats/);
  for(const [width,height] of [[320,568],[375,667],[390,844],[768,980],[1366,920]]){
    await page.setViewportSize({width,height});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
    const cta=await page.locator('.nutrition .primary').boundingBox();
    const nav=await page.locator('nav').boundingBox();
    assert.ok(cta.y+cta.height<=(width<761?nav.y:height));
  }
  await page.getByText('Add food').click();
  await page.locator('.search').fill('buckwheat');
  await page.locator('dialog .meal-name',{hasText:'Buckwheat groats, roasted, cooked'}).waitFor();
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
  assert.equal(await b.locator('.ring-kcal').textContent(),'138');
  await a.locator('.meal-row').click();
  await a.locator('.remove').click();
  await Promise.all([a.locator('.danger').click(),response(a,'sync')]);
  await b.unroute('**/api/state');
  const [,saved]=await Promise.all([b.getByText('Повторить').click(),response(b,'sync')]);
  assert.deepEqual((await saved.json()).state.meals,[]);
  assert.equal(await b.locator('.ring-kcal').textContent(),'0');
});

test('onboarding, a previous weight and two types of drink survive sync', async (t) => {
  const p = await device(t, 108);
  await open(p);
  const dialog = p.locator('dialog');
  await dialog.getByLabel('Пол').selectOption('m');
  await dialog.getByLabel('Возраст').fill('30');
  await dialog.getByLabel('Вес, кг').fill('70');
  await dialog.getByLabel('Рост, см').fill('180');
  await dialog.getByLabel('Активность').selectOption('1.2');
  assert.match(await dialog.locator('.norm').textContent(), /2016/);
  await Promise.all([dialog.locator('.primary').click(), response(p, 'sync')]);
  await p.locator('.water-add').click();
  await p.locator('.hydration h2 + button').click();
  await dialog.getByText('Другой напиток').click();
  await dialog.getByLabel('Название напитка').fill('Добрый Кола без сахара');
  await dialog.getByLabel('Объём').fill('1500');
  await Promise.all([dialog.locator('.primary').click(), response(p, 'sync')]);
  await p.getByText('Статистика', { exact: true }).click();
  await p.locator('.weight .link').click();
  await dialog.locator('input[type=date]').fill('2025-01-02');
  await dialog.getByLabel('Вес, кг').fill('71.5');
  const [, saved] = await Promise.all([dialog.locator('.primary').click(), response(p, 'sync')]);
  const { state } = await saved.json();
  assert.equal(state.profile.weight, 70);
  assert.equal(state.records.weights.length, 2);
  assert.equal(state.records.drinks.length, 2);
  assert.equal(state.meals.length, 0);
  assert.equal(await p.locator('.weight-chart circle').count(), 2);
  const b = await device(t, 108);
  await open(b);
  await b.locator('.hydration .average', { hasText: '1750' }).waitFor();
  assert.match(await b.locator('.hydration small').first().textContent(), /250 мл/);
  assert.equal(await b.locator('dialog').count(), 0);
  await b.locator('header .tools button:last-child').click();
  await b.getByLabel('Вес, кг').fill('72.3');
  const [, changed] = await Promise.all([b.getByLabel('Вес, кг').blur(), response(b, 'sync')]);
  const next = (await changed.json()).state;
  assert.equal(next.profile.weight, 72.3);
  assert.deepEqual(
    next.records.weights.map((w) => w.kg),
    [71.5, 70, 72.3],
  );
});

test('favorite, recipe yield, diary nutrition and persistence', async (t) => {
  const p = await device(t, 109);
  await open(p);
  await p.locator('.nutrition .primary').click();
  await p.locator('.search').fill('Гречневая каша');
  await p.locator('.favorite').first().click();
  await p.getByText('Избранное', { exact: true }).click();
  assert.equal(await p.locator('.result').count(), 1);
  await p.getByText('Рецепты', { exact: true }).click();
  await p.getByText('Создать рецепт').click();
  await p.getByLabel('Название рецепта').fill('Завтрак дома');
  for (const name of ['Гречневая каша', 'Овсяная каша']) {
    await p.getByText('Добавить ингредиент').click();
    await p.locator('.search').fill(name);
    await p.locator('.meal-name').first().click();
    await p.locator('.ingredient input').last().fill('100');
  }
  await p.getByLabel('Вес готового блюда').fill('150');
  assert.match(await p.locator('.recipe-result').textContent(), /132 ккал/);
  await Promise.all([p.getByText('Сохранить рецепт').click(), response(p, 'sync')]);
  await p.locator('.meal-name', { hasText: 'Завтрак дома' }).click();
  await p.locator('#grams').fill('150');
  const [, saved] = await Promise.all([p.locator('dialog .primary').click(), response(p, 'sync')]);
  const { state } = await saved.json();
  assert.equal(state.meals[0].kcal, 198);
  assert.equal(state.records.favorites.length, 1);
  assert.equal(state.records.recipes[0].ingredients.length, 2);
  await open(p);
  await p.locator('.nutrition .primary').click();
  await p.getByText('Рецепты', { exact: true }).click();
  await p.locator('.meal-name', { hasText: 'Завтрак дома' }).waitFor();
});

test('decode an EAN-13 image locally and log a zero-calorie item with complete nutrition', async (t) => {
  const p = await device(t, 110);
  const code = '4006381333931';
  await p.route('**/api/foods/off?code=' + code, (r) =>
    r.fulfill({
      json: {
        items: [
          {
            id: 'off-' + code,
            name: 'Test zero',
            category: 'Open Food Facts',
            emoji: '🥤',
            kcal: 0,
            fat: 0,
            carbs: 0,
            protein: 0,
            defaultPortion: 100,
            unit: 'ml',
          },
        ],
      },
    }),
  );
  await open(p);
  await p.locator('.nutrition .primary').click();
  await p.getByLabel('Сканировать штрихкод').click();
  const image = await p.evaluate((code) => {
    const l = [
      '0001101',
      '0011001',
      '0010011',
      '0111101',
      '0100011',
      '0110001',
      '0101111',
      '0111011',
      '0110111',
      '0001011',
    ];
    const invert = (s) => [...s].map((b) => (b === '1' ? 0 : 1)).join('');
    const left = [...code.slice(1, 7)]
      .map((d, i) => ('LGLLGG'[i] === 'L' ? l[d] : [...invert(l[d])].reverse().join('')))
      .join('');
    const bits = '101' + left + '01010' + [...code.slice(7)].map((d) => invert(l[d])).join('') + '101';
    const c = document.createElement('canvas');
    c.width = 480;
    c.height = 200;
    const ctx = c.getContext('2d');
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, 480, 200);
    ctx.fillStyle = 'black';
    [...bits].forEach((b, i) => {
      if (b === '1') ctx.fillRect(50 + 4 * i, 15, 4, 170);
    });
    window.testEAN = c;
    return c.toDataURL().split(',')[1];
  }, code);
  await p
    .locator('input[type=file]')
    .setInputFiles({ name: 'ean.png', mimeType: 'image/png', buffer: Buffer.from(image, 'base64') });
  await p.locator('.meal-name', { hasText: 'Test zero' }).click();
  assert.equal(await p.locator('#grams').getAttribute('aria-label'), 'Порция, мл');
  await p.locator('#grams').fill('1500');
  const [, saved] = await Promise.all([p.locator('dialog .primary').click(), response(p, 'sync')]);
  const { state } = await saved.json();
  assert.equal(state.meals[0].kcal, 0);
  assert.equal(state.meals[0].unit, 'ml');
  // Repeat with a real MediaStream backed by the same generated canvas.
  await p.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const c = window.testEAN;
      const stream = c.captureStream(10);
      window.testTrack = stream.getVideoTracks()[0];
      const id = setInterval(() => {
        if (window.testTrack.readyState === 'ended') return clearInterval(id);
        c.getContext('2d').fillRect(50, 15, 4, 170);
      }, 80);
      return stream;
    };
  });
  await p.locator('.nutrition .primary').click();
  await p.getByLabel('Сканировать штрихкод').click();
  await p.locator('.meal-name', { hasText: 'Test zero' }).waitFor();
  assert.equal(await p.evaluate(() => window.testTrack.readyState), 'ended');
});

test('save custom nutrition per portion as a reusable favorite', async (t) => {
  const p = await device(t, 111);
  await open(p);
  await p.locator('.nutrition .primary').click();
  await p.getByText('Ввести блюдо вручную').click();
  await p.getByPlaceholder(/овсянка/).fill('Мой хлеб');
  await p.locator('#grams').fill('40');
  await p.locator('dialog select').selectOption('portion');
  for (const [i, n] of [100, 4, 2, 16].entries()) await p.locator('.grid4 input').nth(i).fill(String(n));
  await p.getByLabel('Сохранить в избранное').check();
  const [, saved] = await Promise.all([p.locator('dialog .primary').click(), response(p, 'sync')]);
  const { state } = await saved.json();
  assert.equal(state.records.favorites[0].kcal, 250);
  assert.equal(state.records.favorites[0].protein, 10);
  await p.locator('.nutrition .primary').click();
  await p.getByText('Избранное', { exact: true }).click();
  await p.locator('.meal-name', { hasText: 'Мой хлеб' }).click();
  await p.locator('#grams').fill('80');
  assert.equal(await p.locator('.preview-macros b').first().textContent(), '200');
});

test('personal barcode, household portions, batch, copy and undo survive synchronization', async (t) => {
  const p = await device(t, 112);
  await open(p);
  await p.locator('.nutrition .primary').click();
  const dlg = p.locator('dialog');
  const code = '4006381333931';
  await dlg.locator('.search').fill(code);
  await dlg.getByText('Сохранить продукт с этим кодом').click();
  await dlg.getByLabel('Название продукта').fill('Булочки');
  assert.equal(await dlg.getByLabel('Штрихкод · необязательно').inputValue(), code);
  for (const [i, n] of [250, 9, 2, 49].entries()) await dlg.locator('.grid4 input').nth(i).fill(String(n));
  await Promise.all([dlg.getByText('Сохранить продукт').click(), response(p, 'sync')]);
  await dlg.getByText('Поиск', { exact: true }).click();
  await dlg.locator('.search').fill(code);
  await dlg.locator('.meal-name', { hasText: 'Булочки' }).click();
  await dlg.getByText('Штуки', { exact: true }).click();
  await dlg.getByLabel('Одна мера').fill('40');
  await dlg.getByLabel('Количество').fill('2');
  await dlg.locator('.basket .link').click();
  await dlg.getByText('Завтрак', { exact: true }).click();
  await dlg.locator('.more-food').click();
  assert.equal(await p.locator('.meal-row').count(), 0);
  await dlg.locator('.search').fill('гречка');
  await dlg.locator('.meal-name').first().click();
  await dlg.getByText('Обед', { exact: true }).click();
  const [, saved] = await Promise.all([dlg.locator('.primary').click(), response(p, 'sync')]);
  const { state } = await saved.json();
  assert.deepEqual(
    state.meals.map((m) => m.kcal),
    [200, 184],
  );
  const b = await device(t, 112);
  await open(b);
  await b.getByText('Дневник', { exact: true }).click();
  const today = state.meals[0].date;
  const target = today.slice(0, 8) + (today.endsWith('01') ? '02' : '01');
  await b.locator('[aria-label="' + target + '"]').click();
  await b.locator('.copy-food').click();
  await b.locator('dialog input[type=date]').fill(today);
  await b.locator('dialog').getByText('Завтрак', { exact: true }).click();
  const [, copied] = await Promise.all([b.locator('dialog .primary').click(), response(b, 'sync')]);
  const next = (await copied.json()).state;
  assert.equal(next.meals.length, 3);
  assert.equal(next.meals[2].date, target);
  assert.notEqual(next.meals[2].id, next.meals[0].id);
  assert.equal(next.records.products[0].barcode, code);
  await b.locator('.meal-row').click();
  await b.locator('dialog .remove').click();
  await Promise.all([b.locator('dialog .danger').click(), response(b, 'sync')]);
  const [, restored] = await Promise.all([b.locator('#toast button').click(), response(b, 'sync')]);
  assert.deepEqual((await restored.json()).state.meals, next.meals);
});

test('one drink with label values follows meal edits and deletion, water has its own goal', async (t) => {
  const p = await device(t, 113);
  await open(p);
  const hydration = p.locator('.hydration');
  await hydration.locator('.goal-label').click();
  await hydration.locator('[name=target]').fill('1800');
  await Promise.all([hydration.getByText('Сохранить цель').click(), response(p, 'sync')]);
  await hydration.locator('.water-add').click();
  await hydration.locator('h2 + button').click();
  const dlg = p.locator('dialog');
  await dlg.getByText('Другой напиток').click();
  await dlg.getByLabel('Название напитка').fill('Тестовый сок');
  await dlg.getByLabel('Объём').fill('500');
  await dlg.getByLabel('Учесть КБЖУ').check();
  for (const [i, n] of [42, 0.5, 0, 10].entries()) await dlg.locator('.grid4 input').nth(i).fill(String(n));
  const [, saved] = await Promise.all([dlg.locator('.primary').click(), response(p, 'sync')]);
  const { state } = await saved.json();
  assert.equal(state.profile.waterGoal, 1800);
  assert.equal(state.meals.length, 1);
  assert.equal(state.meals[0].kcal, 210);
  assert.equal(await hydration.locator('.average').textContent(), '750 мл');
  assert.match(await hydration.locator('.goal-setting').textContent(), /1550/);
  await p.locator('.meal-row').click();
  await dlg.locator('#grams').fill('200');
  await Promise.all([dlg.locator('.primary').click(), response(p, 'sync')]);
  await open(p);
  assert.equal(await hydration.locator('.average').textContent(), '450 мл');
  assert.equal(await p.locator('.ring-kcal').textContent(), '84');
  await hydration.locator('h2 + button').click();
  p.once('dialog', (d) => d.accept());
  await Promise.all([
    dlg.locator('.item', { hasText: 'Тестовый сок' }).locator('button').click(),
    response(p, 'sync'),
  ]);
  assert.equal(await hydration.locator('.average').textContent(), '250 мл');
  assert.equal(await p.locator('.ring-kcal').textContent(), '0');
});

test('weight goal, body measurements and history persist on a second device', async (t) => {
  const p = await device(t, 114);
  await open(p);
  await p.getByText('Статистика', { exact: true }).click();
  await p.locator('.weight .goal-label').click();
  await p.locator('.weight input[name=target]').fill('71');
  await Promise.all([p.getByText('Сохранить цель').click(), response(p, 'sync')]);
  await p.locator('.weight .link').click();
  await p.getByLabel('Вес, кг').fill('73');
  await Promise.all([p.locator('dialog .primary').click(), response(p, 'sync')]);
  await p.locator('.body-log .link').click();
  await p.getByLabel('Талия, см').fill('84.5');
  await p.getByLabel('Бёдра, см').fill('98');
  const [, saved] = await Promise.all([p.locator('dialog .primary').click(), response(p, 'sync')]);
  const { state } = await saved.json();
  assert.equal(state.records.body.length, 2);
  assert.equal(state.records.goals.length, 1);
  const b = await device(t, 114);
  await open(b);
  await b.getByText('Статистика', { exact: true }).click();
  assert.equal(await b.locator('.weight progress').getAttribute('value'), '0.5');
  assert.equal(await b.locator('.body-log .average').textContent(), '84,5 см');
  await b.getByRole('button', { name: 'Жидкость' }).click();
  assert.equal(await b.locator('.chart button').count(), 7);
  assert.equal(await b.locator('.report-row').count(), 7);
});
