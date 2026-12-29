#!/bin/sh
# Run in the finished image, with no network or production credentials.
set -eu
node dist/index.js &
pid=$!
trap 'kill "$pid" 2>/dev/null || true' EXIT
node --input-type=module <<'JS'
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
const get = path => fetch('http://127.0.0.1:8787' + path);
for (let i = 0; i < 40; i++) {
  if (await get('/api/health').then(r => r.ok).catch(() => false)) break;
  await wait(250);
}
assert.equal((await (await get('/api/health')).json()).ok, true);
const html = await (await get('/')).text();
const asset = html.match(/src="\.?(\/assets\/[^"]+\.js)"/)?.[1];
assert.ok(asset);
assert.match((await get(asset)).headers.get('content-type'), /javascript/);
const { items } = await (await get('/api/foods/search?q=' + encodeURIComponent('греч'))).json();
assert.ok(items.some(food => food.id === 'buckwheat'));
console.log('Container OK:', asset, items[0].name);
JS
