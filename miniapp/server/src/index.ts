import { validRecords } from './shared/records.js';
import { searchReference } from './data/foods.js';
/**
 * FoodiePet API (Этап 7). Fastify + Storage (Postgres в проде / Memory в dev).
 * Эндпоинты: POST /api/auth, GET /api/state, POST /api/sync, GET /api/foods/search.
 */
import { applyPetting, DAILY_PETS, withProgress } from './shared/progress.js';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import { readFileSync } from 'node:fs';
import { validateInitData, newSessionToken, hashToken } from './auth.js';
import { MemoryDb, PostgresDb, type Storage } from './storage.js';
import { registerOFF } from './openfoodfacts.js';
import type { SyncPayload, MealEntry, UserProfile, PetState } from './shared/types.js';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// Получаем абсолютный путь к текущей папке (в Docker это будет /app/miniapp/server/dist)
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const PORT = Number(process.env.PORT ?? 8787);
const BOT_TOKEN = process.env.BOT_TOKEN ?? '';
const DEV_MODE = process.env.DEV_MODE === '1'; // отключает проверку подписи initData
const DATABASE_URL = process.env.DATABASE_URL ?? '';

async function createStorage(): Promise<Storage> {
  if (DATABASE_URL) {
    const { default: postgres } = await import('postgres');
    const sql = postgres(DATABASE_URL, { max: 5 });
    const db = new PostgresDb(sql);
    await sql.unsafe(PostgresDb.SCHEMA);
    console.log('[storage] PostgreSQL готов');
    return db;
  }
  console.log('[storage] MemoryDb (dev-режим, без PostgreSQL)');
  return new MemoryDb('./.data/db.json');
}

/* ---------- валидация присылаемого состояния ---------- */

const MEAL_TYPES = ['breakfast', 'lunch', 'dinner', 'snack'];
const SPECIES = ['cat', 'dog', 'guinea'];

function bad(msg: string): Error {
  return Object.assign(new Error(msg), { statusCode: 400 });
}

function validateState(body: unknown): SyncPayload {
  const b = body as Partial<SyncPayload>;
  if (!b || typeof b !== 'object') throw bad('тело должно быть объектом');

  if (!Array.isArray(b.meals) || b.meals.length > 5000) throw bad('meals: массив до 5000 записей');
  if (new Set(b.meals.map((m) => m?.id)).size !== b.meals.length) throw bad('duplicate meal id');
  for (const m of b.meals as MealEntry[]) {
    if (!m || typeof m.id !== 'string' || typeof m.name !== 'string') throw bad('meal: неверная структура');
    if (
      typeof m.time !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(m.date) ||
      !Number.isFinite(Date.parse(m.date)) ||
      new Date(m.date).toISOString().slice(0, 10) !== m.date
    )
      throw bad('meal.date: формат YYYY-MM-DD');
    if (m.beverage !== undefined && (typeof m.beverage !== 'boolean' || m.unit !== 'ml'))
      throw bad('meal.beverage');
    if (m.unit !== undefined && m.unit !== 'ml' && m.unit !== 'g') throw bad('meal.unit');
    if (m.source !== undefined && typeof m.source !== 'string') throw bad('meal.source');
    if (!MEAL_TYPES.includes(m.mealType)) throw bad('meal.mealType недопустим');
    for (const k of ['grams', 'kcal', 'protein', 'fat', 'carbs'] as const) {
      if (
        k !== 'grams' &&
        m.per100 !== undefined &&
        (!m.per100 || !Number.isFinite(m.per100[k]) || m.per100[k] < 0)
      )
        throw bad('meal.per100');
      const v = m[k];
      if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 100000)
        throw bad(`meal.${k}: число 0..100000`);
    }
  }

  if (b.records !== undefined && !validRecords(b.records)) throw bad('invalid records');
  if (b.waterGoal != null && (!Number.isInteger(b.waterGoal) || b.waterGoal < 1 || b.waterGoal > 10000))
    throw bad('water goal');
  const p = b.profile as UserProfile;
  const pet = b.pet as PetState;
  if (p != null || pet != null) validatePet(pet);
  if (b.profile === null || b.profile === undefined) {
    // Meals, hydration, weight logs and a pet do not require a completed profile.
    return {
      records: b.records,
      meals: b.meals,
      profile: null,
      pet: pet ?? null,
      waterGoal: b.waterGoal,
      savedAt: String(b.savedAt ?? new Date().toISOString()),
    };
  }
  if (
    p.previousWeight !== undefined &&
    (!Number.isFinite(p.previousWeight) || p.previousWeight < 25 || p.previousWeight > 350)
  )
    throw bad('invalid previous weight');
  if (p.waterGoal != null && (!Number.isInteger(p.waterGoal) || p.waterGoal < 1 || p.waterGoal > 10000))
    throw bad('water goal');
  for (const kg of [p.targetWeight, p.startingWeight])
    if (kg != null && (!Number.isFinite(kg) || kg < 25 || kg > 350)) throw bad('weight goal');
  if (p.confirmedByUser !== undefined && typeof p.confirmedByUser !== 'boolean')
    throw bad('invalid confirmation');
  if (p.setupComplete !== undefined && typeof p.setupComplete !== 'boolean') throw bad('invalid profile');
  if (![p.age, p.weight, p.height, p.activity].every(Number.isFinite)) throw bad('profile numbers');
  if (!['m', 'f'].includes(p.gender)) throw bad('profile.gender');
  if (!Number.isInteger(p.age) || !(p.age >= 10 && p.age <= 100)) throw bad('profile.age 10..100');
  if (!(p.weight >= 25 && p.weight <= 350)) throw bad('profile.weight');
  if (!(p.height >= 100 && p.height <= 250)) throw bad('profile.height');
  if (!(p.activity >= 1 && p.activity <= 2.5)) throw bad('profile.activity');
  if (!['lose', 'maintain', 'gain'].includes(p.goal)) throw bad('profile.goal');
  if (
    p.customGoal !== null &&
    !(typeof p.customGoal === 'number' && p.customGoal >= 500 && p.customGoal <= 6000)
  )
    throw bad('profile.customGoal');

  if (
    p.age < 18 &&
    (p.goal !== 'maintain' || p.customGoal != null || p.targetWeight != null || p.startingWeight != null)
  )
    throw bad('goals require an adult profile');
  return {
    records: b.records,
    meals: b.meals,
    profile: p,
    pet,
    savedAt: String(b.savedAt ?? new Date().toISOString()),
  };
}

function validatePet(pet: PetState) {
  if (!pet || !SPECIES.includes(pet.species)) throw bad('pet.species');
  if (typeof pet.name !== 'string' || pet.name.length > 40) throw bad('pet.name');
  if (!(typeof pet.xp === 'number' && pet.xp >= 0 && pet.xp <= 1_000_000)) throw bad('pet.xp');
  if (!(typeof pet.mood === 'number' && pet.mood >= 0 && pet.mood <= 100)) throw bad('pet.mood');

  if (
    pet.achievements !== undefined &&
    (!Array.isArray(pet.achievements) || !pet.achievements.every((id) => typeof id === 'string'))
  )
    throw bad('pet.achievements');
}

/* ---------- сервер ---------- */

const app = Fastify({ logger: false, bodyLimit: 4 * 1024 * 1024 });
await app.register(cors, { origin: true });

const storage = await createStorage();

app.get('/api/health', async () => ({
  ok: true,
  storage: DATABASE_URL ? 'postgres' : 'memory',
  ts: Date.now(),
}));

app.post<{ Body: { initData?: string } }>('/api/auth', async (req, reply) => {
  const raw = req.body?.initData ?? '';
  let tgUser = null;
  if (DEV_MODE && raw.startsWith('dev:')) {
    const [, idStr, name] = raw.split(':');
    tgUser = { id: Number(idStr), username: name || null, firstName: name || 'Dev' };
  } else if (BOT_TOKEN) {
    tgUser = validateInitData(raw, BOT_TOKEN);
  }
  if (!tgUser || !Number.isSafeInteger(tgUser.id) || tgUser.id <= 0)
    return reply.code(401).send({ error: 'invalid init data' });

  const user = await storage.upsertUser(tgUser.id, tgUser.username, tgUser.firstName);
  const token = newSessionToken();
  await storage.createSession(hashToken(token), user.id);
  const state = await storage.getState(user.id);
  return {
    token,
    user: { id: user.id, tgId: tgUser.id, tgUsername: user.username, firstName: user.firstName },
    state,
  };
});

async function authed(req: { headers: Record<string, string | string[] | undefined> }): Promise<string> {
  const raw = req.headers.authorization;
  const h = Array.isArray(raw) ? (raw[0] ?? '') : (raw ?? '');
  const token = typeof h === 'string' && h.startsWith('Bearer ') ? h.slice(7) : '';
  if (!token) throw Object.assign(new Error('no token'), { statusCode: 401 });
  const userId = await storage.getSessionUserId(hashToken(token));
  if (!userId) throw Object.assign(new Error('bad token'), { statusCode: 401 });
  return userId;
}

// Only the server can carry over historical petting credit. Never trust a client XP total.
function validateProgress(state: SyncPayload, current: SyncPayload | null) {
  if (!state.pet) {
    if (current?.pet) throw bad('missing existing pet');
    return;
  }
  const input = state.pet;
  let pet: PetState = {
    name: input.name,
    species: input.species,
    xp: 0,
    mood: input.mood,
    achievements: current?.pet?.achievements ?? [],
    petsCount: current?.pet?.petsCount ?? 0,
    petting: current?.pet?.petting ?? {},
  };
  if (
    input.petting !== undefined &&
    (!input.petting || typeof input.petting !== 'object' || Array.isArray(input.petting))
  )
    throw bad('pet.petting');
  const now = Date.now();
  for (const [day, count] of Object.entries(input.petting ?? {})) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isInteger(count) || count < 0 || count > DAILY_PETS)
      throw bad('pet.petting');
    const date = Date.parse(day);
    if (!Number.isFinite(date) || new Date(date).toISOString().slice(0, 10) !== day)
      throw bad('pet.petting date');
    // Allow local calendar days in all time zones and delayed offline delivery.
    if (date > now + 14 * 3600000 || date < now - 8 * 86400000) continue;
    pet = applyPetting(pet, day, count);
  }
  state.pet = withProgress(pet, state.meals);
  if (state.pet.species !== input.species) throw bad('pet species locked');
}

app.get('/api/state', async (req, reply) => {
  try {
    const userId = await authed(req);
    return { state: await storage.getState(userId) };
  } catch (e) {
    const code = (e as { statusCode?: number }).statusCode ?? 500;
    return reply.code(code).send({ error: (e as Error).message });
  }
});

app.post<{ Body: unknown }>('/api/sync', async (req, reply) => {
  let userId: string;
  try {
    userId = await authed(req);
  } catch (e) {
    return reply.code((e as { statusCode?: number }).statusCode ?? 500).send({ error: (e as Error).message });
  }
  try {
    const expected = (req.body as { baseRevision?: number | null })?.baseRevision;
    if (expected !== null && (!Number.isSafeInteger(expected) || expected === undefined || expected < 0))
      return reply.code(428).send({ error: 'baseRevision required' });
    const state = validateState(req.body);
    const current = await storage.getState(userId);
    if (expected !== (current ? (current.revision ?? 0) : null))
      return reply.code(409).send({ error: 'state changed' });
    if (current?.records) state.records = { ...current.records, ...state.records };
    if (current?.profile && state.profile) {
      for (const field of ['waterGoal', 'targetWeight', 'startingWeight'] as const) {
        if (state.profile[field] === undefined && current.profile[field] !== undefined)
          state.profile[field] = current.profile[field];
      }
    }
    if (current?.profile && !state.profile) throw bad('missing existing profile');
    if (!state.profile) {
      if (state.waterGoal === undefined) state.waterGoal = current?.waterGoal;
    } else if (state.profile.waterGoal === undefined && current?.waterGoal !== undefined) {
      state.profile.waterGoal = current.waterGoal;
    }
    if (!state.profile || state.profile.age < 18) {
      // Keep history through an age correction but never accept a new target.
      const prior = current?.records?.goals ?? [];
      const known = new Map(prior.map((goal) => [goal.id, goal.kcal]));
      const next = state.records?.goals ?? [];
      if (known.size !== next.length || next.some((goal) => known.get(goal.id) !== goal.kcal))
        throw bad('goals require an adult profile');
      if (state.profile && (state.profile.targetWeight != null || state.profile.startingWeight != null))
        throw bad('goals require an adult profile');
    }
    validateProgress(state, current);
    state.revision = (expected ?? 0) + 1;
    state.savedAt = new Date().toISOString();
    if (!(await storage.putState(userId, state, expected)))
      return reply.code(409).send({ error: 'state changed' });
    return { ok: true, state };
  } catch (e) {
    const code = (e as { statusCode?: number }).statusCode ?? 500;
    return reply.code(code).send({ error: (e as Error).message });
  }
});

app.get<{ Querystring: { q?: string; limit?: string } }>('/api/foods/search', async (req) => {
  const limit = Math.min(Number(req.query.limit ?? 30) || 30, 100);
  return { items: searchReference(String(req.query.q ?? '').slice(0, 100), Math.max(1, limit)) };
});

// расширенный поиск по Open Food Facts (миллионы магазинных товаров со штрихкодами)
registerOFF(app);

// статика собранного фронта (прод: один сервис раздаёт и API, и Mini App)
try {
  const fastifyStatic = (await import('@fastify/static')).default;

  // В Dockerfile мы копируем фронтенд в папку client-dist внутри dist
  const staticRoot = join(__dirname, 'client-dist');

  console.log('[static] 🔍 Проверяем путь к фронтенду:', staticRoot);

  try {
    // Проверяем, существует ли index.html по этому пути
    readFileSync(join(staticRoot, 'index.html'), 'utf8');
    console.log('[static] ✅ Фронтенд найден! Подключаем...');

    await app.register(fastifyStatic, {
      root: staticRoot,
      prefix: '/',
    });

    // Важно для SPA: при обновлении страницы на внутреннем роуте отдавать index.html
    app.setNotFoundHandler((request, reply) => {
      reply.type('text/html').sendFile('index.html');
    });
  } catch {
    console.log('[static] ⚠️ Файл index.html не найден в', staticRoot, '. Работаем как API.');
  }
} catch (err) {
  console.error('[static] ⛔ Ошибка при подключении @fastify/static:', err);
}

app.listen({ port: PORT, host: DEV_MODE ? '127.0.0.1' : '0.0.0.0' }).then((address) => {
  console.log(
    `FoodiePet API: ${address} (${DEV_MODE ? 'DEV' : 'prod'}${DATABASE_URL ? ', postgres' : ', memory'})`,
  );
});
