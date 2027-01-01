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

async function setupAdult(page) {
  await page.getByText('Рассчитать цель', {exact:true}).click();
  const dialog = page.locator('dialog');
  await dialog.getByLabel('Пол').selectOption('m');
  await dialog.getByLabel('Возраст').fill('30');
  await dialog.getByLabel('Вес, кг').fill('75');
  await dialog.getByLabel('Рост, см').fill('180');
  await dialog.getByLabel('Активность').selectOption('1.2');
  await Promise.all([dialog.locator('.primary').click(), response(page, 'sync')]);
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
  if (manual) {
    for (const [i, n] of [310, 10, 10, 45].entries()) await page.locator('.grid4 input').nth(i).fill(String(n));
  }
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
  await setupAdult(page);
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
  // A recent meal is visible before the camera has scanned. Wait for the
  // decoded code and its exact diary match, then check stream teardown.
  await p.getByText(/Из дневника. Сверь значения/).waitFor();
  assert.equal(await p.locator('.search').inputValue(), code);
  await p.locator('.meal-name', { hasText: 'Test zero' }).waitFor();
  assert.equal(await p.evaluate(() => window.testTrack.readyState), 'ended');
  await p.locator('.meal-name', { hasText: 'Test zero' }).click();
  assert.equal(await p.locator('#grams').inputValue(), '1500');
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
  assert.equal(state.meals[0].foodId, state.records.favorites[0].id);
  await p.locator('.nutrition .primary').click();
  await p.locator('.search').fill('Мой хлеб');
  assert.equal(await p.locator('.meal-name', { hasText: 'Мой хлеб' }).count(), 1);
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
  assert.equal(await dlg.getByText('Завтрак', { exact: true }).getAttribute('aria-pressed'), 'true');
  assert.equal(await dlg.locator('.batch-preview').textContent(), 'Завтрак · Продуктов 2 · 384 ккал');
  await dlg.getByText('Обед', { exact: true }).click();
  assert.equal(await dlg.locator('.batch-preview').textContent(), 'Завтрак + Обед · Продуктов 2 · 384 ккал');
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
  assert.deepEqual(await dlg.locator('.drink-preview b').allTextContents(), ['+500 мл', '+0 мл']);
  await dlg.getByLabel('Учесть КБЖУ').check();
  for (const [i, n] of [42, 0.5, 0, 10].entries()) await dlg.locator('.grid4 input').nth(i).fill(String(n));
  const [, saved] = await Promise.all([dlg.locator('.primary').click(), response(p, 'sync')]);
  const { state } = await saved.json();
  assert.equal(state.profile, null);
  assert.equal(state.waterGoal, 1800);
  assert.equal(state.meals.length, 1);
  assert.equal(state.meals[0].kcal, 210);
  assert.equal(await hydration.locator('.average').textContent(), '750 мл');
  assert.match(await hydration.locator('.goal-setting').textContent(), /1550/);
  await p.locator('.meal-row').click();
  await dlg.locator('#grams').fill('200');
  assert.deepEqual(await dlg.locator('.drink-preview b').allTextContents(), ['−300 мл', '+0 мл']);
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
  await setupAdult(p);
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

test('skipping the form keeps meals, water, weight and the pet independent of a profile', async (t) => {
  const page = await device(t, 121);
  await page.addInitScript(() => localStorage.removeItem('fp:v1:skip-profile:dev-121'));
  await open(page);
  await page.getByText('Настроить позже').click();
  assert.doesNotMatch(await page.locator('.ring').textContent(), /2375|из/);
  const [, saved] = await Promise.all([page.locator('.water-add').click(), response(page, 'sync')]);
  const { state } = await saved.json();
  assert.equal(state.profile, null);
  assert.deepEqual(state.records.goals, []);
  await Promise.all([page.locator('.pat').click(), response(page, 'sync')]);
  await page.getByText('Статистика', { exact: true }).click();
  assert.doesNotMatch(await page.locator('.weight .average').textContent(), /75/);
  await page.locator('.weight .link').click();
  await page.getByLabel('Вес, кг').fill('69');
  const [, measurement] = await Promise.all([
    page.locator('dialog .primary').click(),
    response(page, 'sync'),
  ]);
  const next = (await measurement.json()).state;
  assert.equal(next.profile, null);
  assert.equal(next.pet.xp, 1);
  assert.equal(next.records.weights[0].kg, 69);
  assert.deepEqual(next.records.goals, []);
  const second = await device(t, 121);
  await second.addInitScript(() => localStorage.removeItem('fp:v1:skip-profile:dev-121'));
  await open(second);
  await second.getByText('Настроить позже').click();
  assert.equal(await second.locator('.hydration .average').textContent(), '250 мл');
  await second.getByRole('button', { name: 'Профиль' }).click();
  await second.getByText('Настроить профиль').click();
  assert.equal(await second.getByLabel('Возраст').inputValue(), '');
});

test('underage users have a neutral diary, including after correcting age and reopening', async (t) => {
  const p = await device(t, 122);
  await open(p);
  await p.getByText('Рассчитать цель').click();
  const dlg = p.locator('dialog');
  await dlg.getByLabel('Пол').selectOption('f');
  await dlg.getByLabel('Вес, кг').fill('30');
  await dlg.getByLabel('Рост, см').fill('130');
  await dlg.getByLabel('Активность').selectOption('1.2');
  for (const age of ['10', '17']) {
    await dlg.getByLabel('Возраст').fill(age);
    assert.equal(await dlg.getByLabel('Цель').count(), 0);
    assert.doesNotMatch(await dlg.locator('.norm').textContent(), /ккал/);
  }
  await dlg.getByLabel('Возраст').fill('18');
  await dlg.getByLabel('Вес, кг').fill('65');
  await dlg.getByLabel('Рост, см').fill('170');
  await dlg.getByLabel('Цель').selectOption('lose');
  await Promise.all([dlg.locator('.primary').click(), response(p, 'sync')]);
  await p.getByRole('button', { name: 'Профиль' }).click();
  await p.getByText('Задать вручную').click();
  await p.locator('.norm input').fill('2000');
  await Promise.all([p.getByText('Сохранить', { exact: true }).click(), response(p, 'sync')]);
  await p.getByLabel('Возраст').fill('17');
  const [, saved] = await Promise.all([p.getByLabel('Возраст').blur(), response(p, 'sync')]);
  const state = (await saved.json()).state;
  assert.equal(state.profile.customGoal, null);
  assert.equal(state.profile.goal, 'maintain');
  assert.equal(state.records.goals[0].kcal, 2000);
  assert.equal(await p.getByText('Задать вручную').count(), 0);
  await open(p);
  assert.doesNotMatch(await p.locator('.ring').textContent(), /из|2000/);
  await p.getByText('Статистика', { exact: true }).click();
  assert.equal(await p.locator('.goal-line,.weight .goal-label').count(), 0);
  assert.equal(await p.getByText('История целей').count(), 0);
});

test('blank manual nutrition is not a zero, even via add another food', async (t) => {
  const p = await device(t, 123);
  await open(p);
  await p.locator('.nutrition .primary').click();
  await p.getByText('Ввести блюдо вручную').click();
  await p.getByLabel('Название блюда').fill('Тест');
  await p.locator('dialog .primary').click();
  assert.equal(await p.locator('.grid4 [aria-invalid=true]').count(), 4);
  const fields = p.locator('.grid4 input');
  for (let i = 0; i < 4; i++) await fields.nth(i).fill('0');
  await fields.nth(1).fill('');
  await p.locator('.more-food').click();
  assert.equal(await p.locator('.grid4 [aria-invalid=true]').count(), 1);
  await fields.nth(1).fill('0');
  const [, saved] = await Promise.all([p.locator('dialog .primary').click(), response(p, 'sync')]);
  const { state } = await saved.json();
  assert.equal(state.meals.length, 1);
  assert.deepEqual(state.meals[0].per100, { kcal: 0, protein: 0, fat: 0, carbs: 0 });
  assert.equal(state.pet.xp, 10);
});

test('one writer per shared journal survives an offline tab handoff', async (t) => {
  const ctx = await browser.newContext({ locale: 'ru-RU' });
  t.after(() => ctx.close());
  ctx.setDefaultTimeout(6000);
  await ctx.addInitScript(() => {
    localStorage.setItem('fp:v1:dev_id', '124');
    localStorage.setItem('fp:v1:skip-profile:dev-124', '1');
  });
  const a = await ctx.newPage(),
    b = await ctx.newPage();
  await open(a);
  await Promise.all([a.locator('.water-add').click(), response(a, 'sync')]);
  await ctx.route('**/api/state', (r) => r.abort());
  await a.locator('.water-add').click();
  await a.locator('.sync').waitFor();
  await b.goto(url);
  await b.getByText(/уже открыт/).waitFor();
  assert.equal(await b.locator('.water-add').count(), 0);
  await a.close();
  await b.getByRole('button', { name: 'Повторить' }).click();
  await b.locator('.sync').waitFor();
  assert.equal(await b.locator('.hydration .average').textContent(), '500 мл');
  await b.locator('.water-add').click();
  await b.reload();
  await b.locator('.sync').waitFor();
  assert.equal(await b.locator('.hydration .average').textContent(), '750 мл');
  await ctx.unroute('**/api/state');
  const [, saved] = await Promise.all([b.getByText('Повторить').click(), response(b, 'sync')]);
  const { state } = await saved.json();
  assert.equal(new Set(state.records.drinks.map((d) => d.id)).size, 3);
  assert.equal(state.records.drinks.length, 3);
});

test('slow or missing Telegram cannot create an anonymous journal', async (t) => {
  const p = await browser.newPage({ locale: 'ru-RU' });
  t.after(() => p.close());
  p.setDefaultTimeout(6000);
  let release;
  const wait = new Promise((resolve) => {
    release = resolve;
  });
  let loggedIn = false;
  let reject = true;
  await p.route('**/*', async (r) => {
    const u = new URL(r.request().url());
    if (u.hostname === 'foodiepet.test') {
      if (u.pathname === '/api/auth' && reject) return r.fulfill({ status: 401, json: {} });
      if (u.pathname === '/api/auth') return r.fulfill({ json: { token: 'fixture', user: { tgId: 125 } } });
      if (u.pathname === '/api/state') return r.fulfill({ json: { state: null } });
      return r.fulfill({ response: await r.fetch({ url: url + u.pathname }) });
    }
    if (u.hostname === 'telegram.org') {
      if (!loggedIn) {
        await wait;
        return r.abort();
      }
      return r.fulfill({
        contentType: 'text/javascript',
        body: 'window.Telegram={WebApp:{ready(){},expand(){},initData:"test",initDataUnsafe:{user:{id:125}}}}',
      });
    }
    return r.abort();
  });
  await p.goto('https://foodiepet.test/', { waitUntil: 'domcontentloaded' });
  await p.getByText('Открываем дневник…').waitFor();
  release();
  await p.getByText(/Не удалось определить/).waitFor();
  assert.equal(await p.locator('.water-add').count(), 0);
  loggedIn = true;
  await p.getByText('Повторить').click();
  await p.getByText(/Вход не подтверждён/).waitFor();
  assert.equal(await p.locator('.water-add').count(), 0);
  assert.equal(await p.evaluate(() => localStorage.getItem('fp:v1:journal:125')), null);
  reject = false;
  await p.getByText('Повторить').click();
  await p.getByText('Настроить позже').waitFor();
  assert.equal(await p.evaluate(() => localStorage.getItem('fp:v1:journal:anon')), null);
  assert.ok(await p.evaluate(() => localStorage.getItem('fp:v1:journal:125')));
});

test('water search logs a drink without making a meal when external lookup is limited', async (t) => {
  const p = await device(t, 126);
  await p.route('**/api/foods/off**', (r) => r.fulfill({ status: 429, json: { error: 'limit' } }));
  await open(p);
  await p.locator('.nutrition .primary').click();
  await p.locator('.search').fill('вода');
  await p.getByText(/Поиск по упаковкам занят/).waitFor();
  assert.equal(await p.locator('.meal-name', { hasText: 'Тунец' }).count(), 0);
  const [, saved] = await Promise.all([p.getByText('Записать 250 мл воды').click(), response(p, 'sync')]);
  const { state } = await saved.json();
  assert.equal(state.meals.length, 0);
  assert.equal(state.records.drinks[0].ml, 250);
  assert.equal(state.pet.xp, 0);
});

test('saved barcode works after a reload without a second external lookup', async (t) => {
  const page = await device(t, 127);
  const code = '4006381333931';
  let calls = 0;
  await page.route('**/api/foods/off?code=' + code, (r) => {
    calls++;
    return r.fulfill({
      json: {
        items: [
          {
            id: 'off-' + code,
            name: 'Test pack',
            category: 'Open Food Facts',
            emoji: '🥛',
            defaultPortion: 100,
            unit: 'ml',
            kcal: 46,
            protein: 3,
            fat: 2,
            carbs: 4,
          },
        ],
      },
    });
  });
  await open(page);
  await page.locator('.nutrition .primary').click();
  await page.locator('.search').fill(code);
  await page.getByText('Test pack').waitFor();
  await Promise.all([page.locator('.result .favorite').click(), response(page, 'sync')]);
  await open(page);
  await page.locator('.nutrition .primary').click();
  await page.locator('.search').fill(code);
  await page.getByText(/Из избранного/).waitFor();
  await page.getByText('Test pack').click();
  await page.locator('#grams').fill('250');
  assert.equal(await page.locator('.preview-macros b').first().textContent(), '115');
  assert.equal(calls, 1);
});

test('unlisted product can be saved from a label, logged and found by name or padded code', async (t) => {
  const p = await device(t, 130);
  await open(p);
  await p.locator('.nutrition .primary').click();
  const dlg = p.locator('dialog');
  const label = 'Тестовый напиток без сахара';
  await dlg.locator('.search').fill(label);
  await dlg.getByText('Добавить по этикетке').click();
  assert.equal(await dlg.getByLabel('Название продукта').inputValue(), label);
  await dlg.getByLabel('Штрихкод · необязательно').fill('4006381333931');
  await dlg.getByText('На 100 мл', { exact: true }).click();
  for (const [i, n] of [2, 0, 0, 0.5].entries()) await dlg.locator('.grid4 input').nth(i).fill(String(n));
  await dlg.getByLabel('Обычная порция, мл').fill('300');
  await dlg.getByText('Сохранить продукт').click();
  assert.equal(await dlg.locator('#grams').inputValue(), '300');
  assert.equal(await dlg.locator('.preview-macros b').first().textContent(), '6');
  const [, saved] = await Promise.all([dlg.locator('.primary').click(), response(p, 'sync')]);
  const { state } = await saved.json();
  assert.equal(state.records.products.length, 1);
  assert.equal(state.meals[0].foodId, state.records.products[0].id);
  await open(p);
  await p.locator('.nutrition .primary').click();
  await dlg.locator('.search').fill('напиток тестовый');
  assert.deepEqual(await dlg.locator('.meal-name').allTextContents(), [label]);
  await dlg.locator('.search').fill('04006381333931');
  await dlg.locator('.meal-name', { hasText: label }).click();
  assert.equal(await dlg.locator('#grams').getAttribute('aria-label'), 'Порция, мл');
});

test('recent manual dish uses the last portion and leaves the original unchanged', async (t) => {
  const p = await device(t, 131);
  await open(p);
  await Promise.all([add(p, 'Обед', true), response(p, 'sync')]);
  await open(p);
  await p.locator('.nutrition .primary').click();
  const dlg = p.locator('dialog');
  await dlg.getByText('Последняя порция · 200 г').waitFor();
  await dlg.locator('.meal-name').first().click();
  assert.equal(await dlg.locator('#grams').inputValue(), '200');
  await dlg.locator('#grams').fill('100');
  const [, saved] = await Promise.all([dlg.locator('.primary').click(), response(p, 'sync')]);
  const { state } = await saved.json();
  assert.deepEqual(
    state.meals.map((m) => [m.name, m.grams, m.kcal]),
    [
      ['Обед', 200, 310],
      ['Обед', 100, 155],
    ],
  );
  assert.notEqual(state.meals[0].id, state.meals[1].id);
});

test('external results respect a sugar qualifier and alternate spelling requires a tap', async (t) => {
  const p = await device(t, 132);
  const calls = [];
  await p.route('**/api/foods/off**', (r) => {
    const term = new URL(r.request().url()).searchParams.get('q');
    calls.push(term);
    const card = {
      id: 'off-4006381333931',
      category: 'Open Food Facts',
      name: 'Demo Cola',
      unit: 'ml',
      defaultPortion: 100,
      emoji: '🥤',
      kcal: 40,
      carbs: 10,
      protein: 0,
      fat: 0,
    };
    return r.fulfill({
      json: {
        items:
          term === 'Demo Cola без сахара'
            ? [card, { ...card, id: 'off-5012345678900', name: 'Demo Cola Zero Sugar', carbs: 0, kcal: 0 }]
            : [],
      },
    });
  });
  await open(p);
  await p.locator('.nutrition .primary').click();
  const dlg = p.locator('dialog');
  await dlg.locator('.search').fill('Demo Cola без сахара');
  await dlg.getByText('Demo Cola Zero Sugar').waitFor();
  assert.equal(await dlg.locator('.meal-name').count(), 1);
  await dlg.locator('.search').fill('Даниссимо 5%');
  await dlg.getByText('Искать «danissimo 5%»').waitFor();
  assert.equal(calls.length, 2);
  await dlg.getByText('Искать «danissimo 5%»').click();
  await dlg.getByText('Искать «даниссимо 5%»').waitFor();
  assert.equal(calls.length, 3);
  assert.equal(calls[2], 'danissimo 5%');
});

test('a 1.5 litre drink counts once and leaves the plain water goal unchanged', async (t) => {
  const page = await device(t, 133);
  await open(page);
  const hydration = page.locator('.hydration');
  const dialog = page.locator('dialog');
  await hydration.locator('h2 + button').click();
  assert.deepEqual(await dialog.locator('.drink-preview b').allTextContents(), ['+250 мл', '+250 мл']);
  await Promise.all([dialog.locator('.primary').click(), response(page, 'sync')]);
  await hydration.locator('h2 + button').click();
  await dialog.getByText('Другой напиток').click();
  await dialog.getByLabel('Название напитка').fill('Тестовая кола без сахара');
  await dialog.getByText('1500', { exact: true }).click();
  assert.deepEqual(await dialog.locator('.drink-preview b').allTextContents(), ['+1500 мл', '+0 мл']);
  await Promise.all([dialog.locator('.primary').click(), response(page, 'sync')]);
  await open(page);
  assert.equal(await hydration.locator('.average').textContent(), '1750 мл');
  await hydration.getByText('Из них вода · 250 мл').waitFor();
  await hydration.locator('h2 + button').click();
  page.once('dialog', (d) => d.accept());
  await Promise.all([
    dialog.locator('.item', { hasText: 'Тестовая кола без сахара' }).locator('button').click(),
    response(page, 'sync'),
  ]);
  assert.equal(await hydration.locator('.average').textContent(), '250 мл');
  await hydration.getByText('Из них вода · 250 мл').waitFor();
});

test('recipe draft survives ingredient navigation, Escape and closing the editor', async (t) => {
  const p = await device(t, 134);
  await open(p);
  await p.locator('.nutrition .primary').click();
  const dlg = p.locator('dialog[aria-labelledby=modal-title]');
  const prompt = p.locator('.discard-prompt');
  await dlg.getByText('Рецепты', { exact: true }).click();
  await dlg.getByText('Создать рецепт').click();
  await dlg.getByLabel('Название рецепта').fill('Пробная каша');
  await dlg.getByText('Добавить ингредиент').click();
  await dlg.locator('.search').fill('гречка');
  await p.keyboard.press('Escape');
  assert.equal(await dlg.getByLabel('Название рецепта').inputValue(), 'Пробная каша');
  assert.equal(await prompt.count(), 0);
  await dlg.getByText('Добавить ингредиент').click();
  await dlg.locator('.search').fill('гречка');
  await dlg.locator('.meal-name').first().click();
  await dlg.getByLabel('Масса ингредиента').fill('300');
  await dlg.getByLabel('Вес готового блюда').fill('600');
  await p.keyboard.press('Escape');
  await prompt.getByText('Продолжить ввод').waitFor();
  await p.keyboard.press('Escape');
  await prompt.waitFor({ state: 'detached' });
  await dlg.getByLabel('Закрыть', { exact: true }).click();
  await prompt.getByText('Продолжить ввод').click();
  assert.equal(await dlg.getByLabel('Масса ингредиента').inputValue(), '300');
  assert.equal(await dlg.getByLabel('Вес готового блюда').inputValue(), '600');
  await Promise.all([dlg.getByText('Сохранить рецепт').click(), response(p, 'sync')]);
  await dlg.locator('.meal-name', { hasText: 'Пробная каша' }).click();
  await dlg.locator('#grams').fill('150');
  assert.equal(await dlg.locator('.preview-macros b').first().textContent(), '69');
  const [, saved] = await Promise.all([dlg.locator('.primary').click(), response(p, 'sync')]);
  const { state } = await saved.json();
  assert.equal(state.meals.length, 1);
  assert.equal(state.meals[0].kcal, 69);
  assert.equal(state.records.recipes.length, 1);
});

test('manual draft can be discarded independently of the selected batch', async (t) => {
  const p = await device(t, 135);
  await open(p);
  await p.locator('.nutrition .primary').click();
  const dlg = p.locator('dialog[aria-labelledby=modal-title]');
  const prompt = p.locator('.discard-prompt');
  await dlg.locator('.search').fill('гречка');
  await dlg.locator('.meal-name').first().click();
  await dlg.locator('.more-food').click();
  await dlg.getByText('Ввести блюдо вручную').click();
  await dlg.getByLabel('Название блюда').fill('Мой суп');
  await dlg.locator('.grid4 input').first().fill('36');
  await dlg.getByText('Назад к поиску').click();
  await prompt.getByText('Продолжить ввод').click();
  assert.equal(await dlg.getByLabel('Название блюда').inputValue(), 'Мой суп');
  assert.equal(await dlg.locator('.grid4 input').first().inputValue(), '36');
  await dlg.getByText('Назад к поиску').click();
  await prompt.locator('.remove').click();
  await dlg.locator('.search').waitFor();
  assert.equal(await dlg.locator('.basket .actions').count(), 1);
  await dlg.getByLabel('Закрыть', { exact: true }).click();
  await prompt.getByText(/Выбранные продукты/).waitFor();
  await prompt.getByText('Продолжить ввод').click();
  const [, saved] = await Promise.all([dlg.getByText('Записать всё').click(), response(p, 'sync')]);
  const { state } = await saved.json();
  assert.deepEqual(
    state.meals.map((m) => m.name),
    ['Гречневая каша'],
  );
});

test('Telegram back closes the scanner first and guards the unsaved label until discarded', async (t) => {
  const p = await device(t, 136);
  await p.addInitScript(() => {
    const callbacks = new Set();
    window.Telegram = {
      WebApp: {
        expand() {},
        BackButton: {
          isVisible: false,
          show() {
            this.isVisible = true;
          },
          hide() {
            this.isVisible = false;
          },
          onClick(fn) {
            callbacks.add(fn);
          },
          offClick(fn) {
            callbacks.delete(fn);
          },
        },
        isClosingConfirmationEnabled: false,
        enableClosingConfirmation() {
          this.isClosingConfirmationEnabled = true;
        },
        disableClosingConfirmation() {
          this.isClosingConfirmationEnabled = false;
        },
      },
    };
    window.back = () => callbacks.forEach((fn) => fn());
    window.guardState = () => [
      callbacks.size,
      Telegram.WebApp.BackButton.isVisible,
      Telegram.WebApp.isClosingConfirmationEnabled,
    ];
  });
  const back = () => p.evaluate(() => window.back());
  const guard = () => p.evaluate(() => window.guardState());
  await open(p);
  await p.locator('.nutrition .primary').click();
  const dlg = p.locator('dialog[aria-labelledby=modal-title]');
  const prompt = p.locator('.discard-prompt');
  await dlg.getByText('Мои', { exact: true }).click();
  await dlg.getByText('Создать продукт').click();
  assert.deepEqual(await guard(), [1, true, false]);
  await dlg.getByLabel('Название продукта').fill('Пробный продукт');
  await dlg.getByText('Сканировать штрихкод').click();
  assert.deepEqual(await guard(), [1, true, true]);
  await back();
  await dlg.locator('.scan').waitFor({ state: 'detached' });
  assert.equal(await prompt.count(), 0);
  await back();
  await prompt.waitFor();
  await back();
  await prompt.waitFor({ state: 'detached' });
  assert.equal(await dlg.getByLabel('Название продукта').inputValue(), 'Пробный продукт');
  await dlg.getByText('Отмена', { exact: true }).click();
  await prompt.locator('.remove').click();
  await dlg.getByText('Создать продукт').waitFor();
  assert.deepEqual(await guard(), [1, true, false]);
  await back();
  await dlg.waitFor({ state: 'detached' });
  assert.deepEqual(await guard(), [0, false, false]);
});

test('discarding an edited portion keeps the saved meal and sends no update', async (t) => {
  const p = await device(t, 137);
  await open(p);
  await Promise.all([add(p, 'Обед'), response(p, 'sync')]);
  let writes = 0;
  p.on('request', (r) => {
    if (r.url().endsWith('/api/sync')) writes++;
  });
  await p.locator('.meal-row').click();
  const dlg = p.locator('dialog[aria-labelledby=modal-title]');
  const prompt = p.locator('.discard-prompt');
  await dlg.locator('#grams').fill('350');
  await dlg.getByText('Удалить запись').click();
  await p.keyboard.press('Escape');
  assert.equal(await dlg.locator('#grams').inputValue(), '350');
  await p.keyboard.press('Escape');
  await prompt.getByText('Продолжить ввод').click();
  assert.equal(await dlg.locator('#grams').inputValue(), '350');
  await dlg.getByLabel('Закрыть', { exact: true }).click();
  await prompt.locator('.remove').click();
  await dlg.waitFor({ state: 'detached' });
  await p.locator('.meal-row').click();
  assert.equal(await dlg.locator('#grams').inputValue(), '200');
  await p.keyboard.press('Escape');
  await dlg.waitFor({ state: 'detached' });
  assert.equal(await prompt.count(), 0);
  assert.equal(writes, 0);
});
