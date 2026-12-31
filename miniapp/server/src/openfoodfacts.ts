import type { FastifyInstance } from 'fastify';
import type { FoodItem } from './shared/types.js';
import { sameBarcode, validBarcode } from './shared/barcode.js';

interface Product {
  product_name_ru?: string;
  product_name?: string;
  code?: string;
  brands?: string;
  nutrition_data_per?: string;
  countries_tags?: string[];
  nutriments?: Record<string, unknown>;
}
function num(v: unknown) {
  if (typeof v === 'string' && /^\d+(?:[.,]\d+)?$/.test(v.trim())) v = Number(v.replace(',', '.'));
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;
}
function pickEmoji(name: string): string {
  const n = name.toLowerCase();
  const table: Array<[RegExp, string]> = [
    [/молоко|молочн|milk/, '🥛'],
    [/сыр|cheese/, '🧀'],
    [/масло|butter/, '🧈'],
    [/хлеб|булк|батон|bread|toast|лаваш/, '🍞'],
    [/колбас|сосис|сардель|sausage|ветчин|ham|бекон|bacon/, '🌭'],
    [/куриц|кури|chicken|индейк|turkey|петух/, '🍗'],
    [/говяд|beef|стейк|steak|мяс|meat|свинин|pork/, '🥩'],
    [/рыб|fish|лосос|salmon|тунец|tuna|сельд|скумбр|форель|trout/, '🐟'],
    [/морепрод|кревет|shrimp|кальмар|краб/, '🦐'],
    [/яйц|egg/, '🥚'],
    [/творог|cottage/, '🧀'],
    [/йогурт|yogurt|кефир|ryazhenka/, '🍶'],
    [/каш|овсян|греч|рис|rice|oatmeal|pasta|макарон|лапш|noodle|булгур|кускус/, '🍚'],
    [/картоф|potato|фрит|chips/, '🥔'],
    [/помидор|томат|tomato/, '🍅'],
    [/огурц|cucumber/, '🥒'],
    [/морков|carrot/, '🥕'],
    [/салат|lettuce|зелен|greens/, '🥗'],
    [/гриб|mushroom|шампиньон/, '🍄'],
    [/банан|banana/, '🍌'],
    [/яблок|apple/, '🍎'],
    [/апельсин|orange/, '🍊'],
    [/лимон|lemon/, '🍋'],
    [/виноград|grape|изюм/, '🍇'],
    [/клубник|земляник|strawberry/, '🍓'],
    [/арбуз|melon/, '🍉'],
    [/шоколад|chocolate|какао|cocoa|snickers|twix|mars|баунти|bounty|киндер|m&m/, '🍫'],
    [/конфет|candy|сладост|sweet|карамель/, '🍬'],
    [/печень|cookie|бисквит|wafer|вафл|cracker/, '🍪'],
    [/торт|cake|пирожн|pastry/, '🍰'],
    [/морожен|ice cream/, '🍨'],
    [/орех|nut|арахис|миндал|keдров|фисташ|almond|peanut/, '🥜'],
    [/сок|juice/, '🧃'],
    [/вода|water/, '💧'],
    [/чай|tea/, '🍵'],
    [/кофе|coffee/, '☕'],
    [/пив|beer/, '🍺'],
    [/волка|водка|wine|вино|шампан|ликер|алкогол/, '🍷'],
    [/соус|sauce|кетчуп|майонез|mustard|горчиц/, '🥫'],
    [/суп|soup|борщ/, '🍲'],
    [/пицц|pizza/, '🍕'],
    [/бургер|burger|сендвич|sandwich|шаурм|донер|hot dog/, '🍔'],
    [/суши|ролл|sushi|roll/, '🍣'],
    [/бургер|kotlet|котлет|тефтел|наггетс|cutlet/, '🥩'],
    [/сахар|sugar|мед|honey|джем|jam/, '🍯'],
    [/мука|flour|крупа|groats/, '🌾'],
  ];
  for (const [re, e] of table) if (re.test(n)) return e;
  return '🛒';
}

export function mapProduct(p: Product): FoodItem | null {
  const name = [p?.product_name_ru, p?.product_name].find((s) => typeof s === 'string' && s.trim())?.trim();
  if (!name || typeof p.code !== 'string' || !validBarcode(p.code)) return null;
  const n = p.nutriments ?? {};
  const kj = num(n['energy-kj_100g'] ?? n.energy_100g);
  const kcal = num(n['energy-kcal_100g']) ?? (kj === null ? null : kj / 4.184);
  const protein = num(n.proteins_100g),
    fat = num(n.fat_100g),
    carbs = num(n.carbohydrates_100g);
  if (
    kcal === null ||
    protein === null ||
    fat === null ||
    carbs === null ||
    kcal > 950 ||
    protein + fat + carbs > 103
  )
    return null;
  const brand = typeof p.brands === 'string' ? p.brands.trim().slice(0, 55) : '';
  return {
    id: 'off-' + p.code,
    name: (name + (brand ? ' · ' + brand : '')).slice(0, 180),
    emoji: pickEmoji(name),
    category: 'Open Food Facts',
    defaultPortion: 100,
    unit: p.nutrition_data_per === '100ml' ? 'ml' : 'g',
    kcal,
    protein,
    fat,
    carbs,
  };
}

const fields = 'code,product_name,product_name_ru,brands,countries_tags,nutriments,nutrition_data_per';
type Result = { items: FoodItem[]; reason?: 'missing' | 'incomplete' };
export function registerOFF(app: FastifyInstance, request: typeof fetch = fetch) {
  const cache = new Map<string, { time: number; result: Result }>();
  const inflight = new Map<string, Promise<Result>>();
  const calls = { search: [] as number[], barcode: [] as number[] };
  async function lookup(q: string, barcode: boolean): Promise<Result> {
    const url = new URL(
      barcode
        ? 'https://world.openfoodfacts.org/api/v2/product/' + q + '.json'
        : 'https://world.openfoodfacts.org/cgi/search.pl',
    );
    url.searchParams.set('fields', fields);
    if (!barcode)
      for (const [k, v] of Object.entries({
        lc: 'ru',
        search_simple: '1',
        action: 'process',
        json: '1',
        page_size: '24',
        search_terms: q,
      }))
        url.searchParams.set(k, v);
    const res = await request(url, {
      headers: { 'User-Agent': 'FoodiePet/1.1 (https://github.com/derb1k/astraapp)' },
      signal: AbortSignal.timeout(7000),
    });
    if (barcode && res.status === 404) return { items: [], reason: 'missing' };
    if (res.status === 429) throw new Error('limited');
    if (!res.ok) throw Error('upstream');
    const body = (await res.json()) as { product?: Product; products?: Product[]; status?: number };
    if (barcode) {
      if (!body.product || body.status === 0) return { items: [], reason: 'missing' };
      if (!sameBarcode(body.product.code ?? '', q)) return { items: [], reason: 'missing' };
      const food = mapProduct(body.product);
      return food ? { items: [food] } : { items: [], reason: 'incomplete' };
    }
    if (!Array.isArray(body.products)) throw Error('invalid response');
    // Countries are sales tags, not proof of origin or a recipe match.
    // Prefer a complete RU listing for the same GTIN. Never combine fields
    // from two records, even if they have the same title.
    const priority = (p: Product) =>
      (Array.isArray(p?.countries_tags) && p.countries_tags.includes('en:russia') ? 2 : 0) +
      (typeof p?.product_name_ru === 'string' && p.product_name_ru.trim() ? 1 : 0);
    const packs = new Map<string, FoodItem>();
    for (const product of body.products.sort((a, b) => priority(b) - priority(a))) {
      const food = mapProduct(product);
      if (!food) continue;
      const key = product.code!.padStart(14, '0');
      if (!packs.has(key)) packs.set(key, food);
    }
    const items = [...packs.values()];
    return body.products.length && !items.length ? { items, reason: 'incomplete' } : { items };
  }
  app.get<{ Querystring: { q?: string; code?: string } }>('/api/foods/off', async (req, reply) => {
    const barcode = req.query.code !== undefined;
    const q = String(req.query.code ?? req.query.q ?? '').trim();
    if (barcode ? !validBarcode(q) : q.length < 2 || q.length > 100)
      return reply.code(400).send({ error: 'query' });
    const key = (barcode ? 'barcode:' : 'text:') + q.toLowerCase();
    const cached = cache.get(key);
    const now = Date.now();
    if (cached && now - cached.time < 600000) return cached.result;
    try {
      let pending = inflight.get(key);
      if (!pending) {
        const hits = barcode ? calls.barcode : calls.search;
        while (hits.length && now - hits[0] >= 60000) hits.shift();
        if (hits.length >= (barcode ? 90 : 10)) return reply.code(429).send({ error: 'limit' });
        hits.push(now);
        pending = lookup(q, barcode).finally(() => inflight.delete(key));
        inflight.set(key, pending);
      }
      const result = await pending;
      if (cache.size >= 400) cache.delete(cache.keys().next().value!);
      cache.set(key, { time: now, result });
      return result;
    } catch (error) {
      if (error instanceof Error && error.message === 'limited')
        return reply.code(429).send({ error: 'limit' });
      return reply.code(502).send({ error: 'upstream_unavailable' });
    }
  });
}
