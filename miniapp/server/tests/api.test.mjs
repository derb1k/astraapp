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
