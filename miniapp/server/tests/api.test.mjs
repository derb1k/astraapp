import Fastify from 'fastify';
import { registerOFF, mapProduct } from '../dist/openfoodfacts.js';
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { randomInt } from 'node:crypto';
import { database, url } from './service.mjs';

async function request(path, body, token) {
  return fetch(url + '/api/' + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', ...(token && { authorization: 'Bearer ' + token }) },
    body: body ? JSON.stringify(body) : undefined,
  });
}

async function login(id = randomInt(100000000, 900000000)) {
  const res = await request('auth', { initData: 'dev:' + id + ':Tester' });
  assert.equal(res.status, 200);
  return (await res.json()).token;
}

const profile = { gender: 'm', age: 30, weight: 75, height: 170, activity: 1.2, goal: 'maintain', customGoal: null };
const pet = { name: 'Cat', species: 'cat', xp: 0, mood: 70 };
const empty = { baseRevision: null, profile, pet, meals: [] };
const meal = { id: 'm', name: 'Rice', grams: 100, kcal: 100, protein: 3, fat: 1, carbs: 20,
  date: '2026-03-01', time: '13:00', mealType: 'lunch' };

test('health reports expected storage and protected state requires a session', async () => {
  assert.equal((await (await request('health')).json()).storage, database ? 'postgres' : 'memory');
  assert.equal((await request('state')).status, 401);
});

test('one writer wins each revision, including insert and a null profile', async () => {
  const id = randomInt(100000000, 900000000);
  const a = await login(id), b = await login(id);
  const save = (token, baseRevision) => request('sync', {
    meals: [meal], profile: null, pet: null, savedAt: '2099-01-01', baseRevision,
  }, token);
  assert.equal((await save(a, undefined)).status, 428);
  for (const rev of [null, 1]) {
    const results = await Promise.all([save(a, rev), save(b, rev)]);
    assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
  }
  const { state } = await (await request('state', null, b)).json();
  assert.equal(state.revision, 2);
  assert.deepEqual(state.meals, [meal]);
  assert.equal((await (await request('state', null, await login())).json()).state, null);
});

test('server recomputes XP and badges, enforces locks and daily petting limit', async () => {
  const token = await login();
  const send = (patch, baseRevision = null, meals = [meal]) =>
    request('sync', { ...empty, baseRevision, meals, pet: { ...pet, ...patch } }, token);
  const forged = { xp: 200, petsCount: 200, achievements: ['m30'] };
  const day = new Date().toISOString().slice(0, 10);
  assert.equal((await send({ ...forged, species: 'dog' })).status, 400);
  assert.equal((await send({ petting: { [day]: 6 } })).status, 400);
  for (const rev of [null, 1]) {
    const response = await send({ ...forged, petting: { [day]: 5 } }, rev);
    assert.equal(response.status, 200);
    const { state } = await response.json();
    assert.equal(state.pet.xp, 15);
    assert.deepEqual(state.pet.achievements, ['first']);
  }
  const tenDays = Array.from({ length: 10 }, (_, i) => ({...meal, id: String(i), date: '2026-03-' + (10+i)}));
  assert.equal((await send({ species: 'dog' }, 2, tenDays)).status, 200);
  assert.equal((await send({ species: 'guinea' }, 3, tenDays)).status, 400);
});

test('reject invalid profile, duplicate entries and invalid calendar day', async () => {
  const token = await login();
  for (const change of [{profile: {...profile, weight: 0}}, {meals: [meal, meal]}, {meals: [{...meal, date: '2026-02-31'}]}]) {
    assert.equal((await request('sync', { ...empty, ...change }, token)).status, 400);
  }
});

test('sync persists personal records, rejects invalid data, and supports old clients', async () => {
  const token = await login();
  const food = {
    id: 'a',
    name: 'Apple',
    category: 'custom',
    defaultPortion: 150,
    emoji: '🍎',
    kcal: 52,
    protein: 0.3,
    fat: 0.2,
    carbs: 14,
  };
  const recipe = { id: 'recipe-1', name: 'Baked apple', yieldGrams: 80, ingredients: [{ food, grams: 100 }] };
  const drink = { id: 'd', date: meal.date, name: 'water', ml: 250, water: true };
  const weight = { id: 'w', date: meal.date, kg: 75, at: 1 };
  const records = { favorites: [food], recipes: [recipe], drinks: [drink], weights: [weight] };
  for (const patch of [
    { drinks: [drink, drink] },
    { drinks: [{ ...drink, ml: 0 }] },
    { weights: [{ ...weight, date: '2026-02-31' }] },
    { weights: [{ ...weight, kg: -1 }] },
    { favorites: [{ ...food, protein: null }] },
    { recipes: [{ ...recipe, yieldGrams: 0 }] },
    { recipes: [{ ...recipe, ingredients: [{ food: { ...food, unit: 'ml' }, grams: 100 }] }] },
  ])
    assert.equal((await request('sync', { ...empty, records: { ...records, ...patch } }, token)).status, 400);
  assert.equal((await request('sync', { ...empty, records }, token)).status, 200);
  assert.equal((await request('sync', { ...empty, baseRevision: 1, meals: [meal] }, token)).status, 200);
  const { state } = await (await request('state', null, token)).json();
  assert.deepEqual(state.records, records);
  assert.deepEqual(state.meals, [meal]);
  assert.equal(state.pet.xp, 10);
});

test('catalog resolves Russian aliases and full USDA results beyond the local list', async () => {
  const search = async (q) => (await (await request('foods/search?q=' + encodeURIComponent(q))).json()).items;
  const buckwheat = await search('гречка');
  assert.ok(buckwheat.some((f) => f.id === 'buckwheat' && f.kcal === 92 && f.protein === 3.4));
  assert.ok(buckwheat.some((f) => f.name.includes('сухая') && f.kcal === 346));
  assert.ok((await search('киноа')).some((f) => f.englishName === 'Quinoa, cooked' && f.kcal === 120));
});

test('barcode service validates GTIN, uses production host, caches and never fills in missing nutrition', async (t) => {
  const app = Fastify();
  t.after(() => app.close());
  const code = '4006381333931';
  const zero = {
    code,
    product_name: 'Zero',
    nutrition_data_per: '100ml',
    nutriments: {
      'energy-kcal_100g': 0,
      proteins_100g: 0,
      fat_100g: '0',
      carbohydrates_100g: 0,
    },
  };
  const incomplete = { ...zero, nutriments: { ...zero.nutriments, fat_100g: null } };
  const calls = [];
  registerOFF(app, async (url) => {
    calls.push(url);
    if (url.searchParams.get('search_terms') === 'fail') throw new Error('test network failure');
    if (url.pathname.includes('96385074')) return Response.json({ product: zero });
    if (url.pathname.includes('5012345678900'))
      return Response.json({ product: { ...incomplete, code: '5012345678900' } });
    return Response.json({ product: zero, products: [zero, incomplete] });
  });
  const get = (query) => app.inject({ method: 'GET', url: '/api/foods/off?' + query });
  assert.equal((await get('code=4006381333932')).statusCode, 400);
  assert.equal(calls.length, 0);
  for (let i = 0; i < 2; i++) {
    const { items } = (await get('code=' + code)).json();
    assert.equal(items[0].kcal, 0);
    assert.equal(items[0].unit, 'ml');
  }
  assert.equal(calls.length, 1);
  assert.equal(calls[0].origin, 'https://world.openfoodfacts.org');
  assert.equal(calls[0].pathname, '/api/v2/product/' + code + '.json');
  assert.equal((await get('code=96385074')).json().reason, 'missing');
  assert.equal((await get('code=5012345678900')).json().reason, 'incomplete');
  assert.equal((await get('q=zero')).json().items.length, 1);
  assert.equal((await get('q=fail')).statusCode, 502);
  assert.equal(
    mapProduct({
      ...zero,
      nutriments: { ...zero.nutriments, 'energy-kcal_100g': null, energy_100g: 418.4 },
    }).kcal.toFixed(1),
    '100.0',
  );
});

test('validates new fields and keeps them when an older diary syncs', async () => {
  const token = await login();
  const legacy = { weights: [], drinks: [], recipes: [], favorites: [] };
  const personal = {
    id: 'custom-7',
    name: 'Test',
    category: 'custom',
    barcode: '4006381333931',
    defaultPortion: 100,
    emoji: '🍞',
    kcal: 100,
    fat: 2,
    protein: 3,
    carbs: 17,
  };
  const body = { id: 'b', date: '2026-04-04', part: 'waist', cm: 85 };
  const records = { ...legacy, products: [personal], body: [body], goals: [{ id: '2026-04-04', kcal: 2100 }] };
  for (const patch of [
    { profile: { ...profile, waterGoal: -1 } },
    { profile: { ...profile, targetWeight: 0 } },
    { records: { ...records, products: [{ ...personal, barcode: '123' }] } },
    { records: { ...records, body: [{ ...body, part: 'nose' }] } },
    { records: { ...records, goals: [{ id: '2026-02-30', kcal: 1800 }] } },
    { meals: [{ ...meal, beverage: true, unit: 'g' }] },
  ])
    assert.equal((await request('sync', { ...empty, ...patch }, token)).status, 400);
  assert.equal(
    (
      await request(
        'sync',
        { ...empty, records, profile: { ...profile, waterGoal: 2000, targetWeight: 70 } },
        token,
      )
    ).status,
    200,
  );
  const previous = await request('sync', { ...empty, baseRevision: 1, records: legacy }, token);
  const { state } = await previous.json();
  assert.deepEqual(state.records, records);
  assert.equal(state.profile.waterGoal, 2000);
  assert.equal(state.profile.targetWeight, 70);
});

test('age and profile restrictions cover manual, calculated, weight and historical goals', async () => {
  const token = await login();
  const records = {
    weights: [],
    drinks: [],
    recipes: [],
    favorites: [],
    goals: [{ id: '2026-03-01', kcal: 1700 }],
  };
  const child = { ...profile, age: 17, setupComplete: true };
  for (const change of [
    { profile: { ...child, goal: 'lose' } },
    { profile: { ...child, customGoal: 1200 } },
    { profile: { ...child, targetWeight: 55 } },
    { profile: child, records },
    { profile: null, records },
    { profile: { ...child, age: 17.5 } },
  ])
    assert.equal((await request('sync', { ...empty, ...change }, token)).status, 400);
  const response = await request('sync', { ...empty, profile: child }, token);
  assert.equal(response.status, 200);
  const adult = { ...child, age: 18, customGoal: 2100 };
  assert.equal((await request('sync', { ...empty, baseRevision: 1, profile: adult }, token)).status, 200);
});

test('Russian reference ranking covers audit cases without changing nutrition or percentages', async () => {
  const search = async (q) => (await (await request('foods/search?q=' + encodeURIComponent(q))).json()).items;
  for (const [q, expected] of [
    ['овсянка', 'Овсяная каша'],
    ['гречка', 'Гречневая каша'],
    ['греча', 'Гречневая каша'],
    ['банан', 'Банан'],
    ['бананы', 'Банан'],
    ['куриная грудка', 'Куриная грудка'],
    ['куриная грутка', 'Куриная грудка'],
    ['яйца вареные', 'Яйцо вкрутую'],
    ['молоко 2,5%', 'Молоко 2,5%'],
    ['киноа', 'Киноа отварная'],
    ['борщ', 'Борщ'],
    ['гречка сухая', 'Гречневая крупа сухая'],
  ])
    assert.equal((await search(q))[0]?.name, expected, q);
  assert.ok(!(await search('творог 5%')).some((f) => f.name === 'Творог 4%'));
  assert.ok(!(await search('вода')).some((f) => f.name.startsWith('Тунец')));
  assert.ok(!(await search('овсянка')).some((f) => f.name.startsWith('Гречневая')));
});

test('quick catalog keeps source IDs and all nutrition values from the pinned dataset', async () => {
  const { FOODS, searchReference } = await import('../dist/data/foods.js');
  const { createRequire } = await import('node:module');
  const { foods } = createRequire(import.meta.url)('tempo-food-db');
  const quick = createRequire(import.meta.url)('../src/data/foods.json');
  assert.deepEqual(quick, FOODS);
  assert.equal(quick.length, 455);
  assert.equal(new Set(quick.map((f) => f.id)).size, quick.length);
  const all = searchReference('', 10000);
  assert.equal(all.length, 7795);
  assert.equal(new Set(all.map((f) => f.id)).size, all.length);
  for (const f of quick.slice(145)) {
    const row = foods[Number(f.id.replace('tempo1-', ''))];
    assert.equal(f.englishName, row.name);
    assert.deepEqual(
      [f.kcal, f.protein, f.fat, f.carbs],
      [row.kcal_per_100g, row.protein_g, row.fat_g, row.carbs_g],
    );
  }
  assert.deepEqual(searchReference('кока-кола без сахара', 10), []);
  assert.ok(searchReference('NOS', 10).some((item) => item.name.includes('NOS Zero')));
  assert.ok(searchReference('quinoa', 30).some((item) => item.name.includes('Pasta,')));
});

test('packaged search prefers Russian listings, ignores incomplete duplicates and retains separate barcodes', async (t) => {
  const app = Fastify();
  t.after(() => app.close());
  const record = {
    code: '4006381333931',
    product_name: 'Example',
    brands: 'Demo',
    nutriments: { 'energy-kcal_100g': 105, proteins_100g: 3, fat_100g: 5, carbohydrates_100g: 12 },
  };
  registerOFF(app, async (url) => {
    assert.equal(url.searchParams.get('search_terms'), 'тест');
    assert.match(url.searchParams.get('fields'), /countries_tags/);
    assert.equal(url.searchParams.get('lc'), 'ru');
    return Response.json({
      products: [
        record,
        { ...record, code: '5012345678900' },
        { ...record, code: '04006381333931', product_name_ru: 'Тест', countries_tags: ['en:russia'] },
        {
          ...record,
          code: '96385074',
          product_name_ru: 'Тест',
          nutriments: {},
          countries_tags: ['en:russia'],
        },
      ],
    });
  });
  const result = await app.inject({ method: 'GET', url: '/api/foods/off?q=' + encodeURIComponent('тест') });
  assert.equal(result.statusCode, 200);
  assert.deepEqual(
    result.json().items.map((i) => i.name),
    ['Тест · Demo', 'Example · Demo'],
  );
});
