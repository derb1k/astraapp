import { validRecords, type RecordChange } from '../../server/src/shared/records';
import { useSyncExternalStore } from 'react';
import { dailyNorm, todayISO, type MealEntry, type PetState, type UserProfile } from './types';
import { isSpeciesUnlocked, levelFromXp } from './petlogic';
import { DAILY_PETS } from '../../server/src/shared/progress';
import { currentUid, resolveUserId, storageKey } from './storage';
import { setStatus } from './api';
import { materialize, type Change, type Journal } from './sync-types';
import { sampleDiary } from './sample';
import { syncJournal } from './sync';

export const FEED_EVENT = 'fp-feed';
const key = storageKey('journal');
const listeners = new Set<() => void>();
let storageError = false;
// A local HTML preview may have an opaque origin without browser storage.
// Keep that mode separate from real accounts and never overwrite an unreadable journal.
let temporaryPreview = false;

function readOld<T>(name: string, fallback: T): T {
  const raw = localStorage.getItem(name);
  return raw ? (JSON.parse(raw) ?? fallback) : fallback;
}

function loadJournal(): Journal {
  const saved = readOld<Journal | null>(key, null);
  if (saved) return saved;
  // Import only scoped records for this account. Keep the originals for recovery.
  const meals = readOld<MealEntry[]>(storageKey('meals'), []);
  const profile = readOld<UserProfile | null>(storageKey('profile'), null);
  const pet = readOld<PetState | null>(storageKey('pet'), null);
  if (!meals.length && !profile && !pet) return { base: null, pending: [] };
  const pats = readOld<{ date: string; count: number } | null>(storageKey('petted'), null);
  if (pet && pats?.date === todayISO()) pet.petting = { [pats.date]: pats.count };
  const savedAt = localStorage.getItem(storageKey('saved_at')) ?? '';
  return { base: null, pending: [], legacy: { meals, profile, pet, savedAt } };
}

function streakDays(meals: MealEntry[]) {
  const dates = new Set(meals.map((m) => m.date));
  const day = new Date();
  const iso = () =>
    [
      day.getFullYear(),
      String(day.getMonth() + 1).padStart(2, '0'),
      String(day.getDate()).padStart(2, '0'),
    ].join('-');
  if (!dates.has(iso())) day.setDate(day.getDate() - 1);
  let count = 0;
  while (dates.has(iso())) {
    count++;
    day.setDate(day.getDate() - 1);
  }
  return count;
}

let journal: Journal = { base: null, pending: [] };
let view = materialize(journal);
try {
  const saved = loadJournal();
  view = materialize(saved);
  journal = saved;
} catch {
  if (import.meta.env.MODE === 'standalone') temporaryPreview = true;
  else {
    storageError = true;
    setStatus('storage-error');
  }
}

function commit(next: Journal) {
  if (currentUid() === 'anon' || currentUid() !== resolveUserId()) {
    location.reload();
    throw new Error('Account changed');
  }
  const updated = materialize(next);
  try {
    if (!temporaryPreview) localStorage.setItem(key, JSON.stringify(next));
  } catch {
    if (import.meta.env.MODE === 'standalone') {
      temporaryPreview = true;
      setStatus('temporary');
    } else {
      storageError = true;
      setStatus('storage-error');
      throw new Error('Local storage unavailable');
    }
  }
  journal = next;
  view = updated;
  listeners.forEach((fn) => fn());
}

let timer: ReturnType<typeof setTimeout>;
let running = false;
let requested = false;
function schedule() {
  clearTimeout(timer);
  timer = setTimeout(retryPush, 450);
}

// One coordinator per app, independent of tab navigation and React StrictMode.
export async function retryPush() {
  if (storageError) return;
  if (running) {
    requested = true;
    return;
  }
  clearTimeout(timer);
  running = true;
  try {
    await syncJournal(() => journal, commit);
    if (journal.pending.length) schedule();
  } catch (error) {
    if (!storageError) setStatus(error instanceof TypeError ? 'offline' : 'error');
  } finally {
    running = false;
    if (requested) {
      requested = false;
      schedule();
    }
  }
}

export function startSync() {
  if (import.meta.env.MODE === 'standalone') {
    setStatus(temporaryPreview ? 'temporary' : 'synced');
    return;
  }
  window.addEventListener('online', retryPush);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) void retryPush();
  });
  void retryPush();
}

function edit(...changes: Change[]) {
  if (storageError) return false;
  try {
    const next = { ...journal, pending: [...journal.pending, ...changes] };
    let snapshot = materialize(next);
    if (
      changes.some((c) => 'profile' in c || ('collection' in c && c.collection === 'weights')) &&
      dailyNorm(snapshot.profile) !== undefined &&
      (!snapshot.records.goals.length || dailyNorm(view.profile) !== dailyNorm(snapshot.profile))
    ) {
      next.pending.push({ goalDate: todayISO() });
      snapshot = materialize(next);
    }
    if (
      snapshot.meals.length > 5000 ||
      !validRecords(snapshot.records) ||
      new Blob([JSON.stringify(snapshot)]).size > 3900000
    )
      return false;
    if (import.meta.env.MODE === 'standalone') {
      commit({ base: snapshot, pending: [] });
      return true;
    }
    commit(next);
  } catch {
    return false;
  }
  schedule();
  return true;
}

const legacyOwner = 'fp_legacy_owner';
export function hasLegacyMeals() {
  return (
    import.meta.env.MODE !== 'standalone' &&
    !storageError &&
    currentUid() !== 'anon' &&
    !!localStorage.getItem('fp_meals') &&
    !localStorage.getItem(legacyOwner)
  );
}

export function importLegacyMeals(lang = 'ru') {
  const prompt =
    lang === 'en'
      ? 'Import the old diary into this account? Confirm these are your own entries.'
      : 'Перенести записи старого дневника в текущий аккаунт? Подтверди, что это твои записи.';
  if (!hasLegacyMeals() || !window.confirm(prompt)) return;
  try {
    const meals = readOld<MealEntry[]>('fp_meals', []);
    if (!Array.isArray(meals) || meals.some((m) => !m?.id || !m.date || !m.time)) throw new Error();
    if (edit(...meals.map((add) => ({ add })))) localStorage.setItem(legacyOwner, currentUid());
  } catch {
    window.alert(
      lang === 'en'
        ? 'Could not read the diary. The original data is safe.'
        : 'Не удалось прочитать старый дневник. Исходные данные сохранены.',
    );
  }
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export type DraftMeal = { entry: Omit<MealEntry, 'id'>; extra?: RecordChange[] };
export const UNDO_EVENT = 'fp-undo';
function offerUndo(restore: Change[]) {
  window.dispatchEvent(new CustomEvent(UNDO_EVENT, { detail: () => edit(...restore) }));
}

export function useStore() {
  const { meals, profile, pet, records } = useSyncExternalStore(subscribe, () => view);
  const addBatch = (items: DraftMeal[], extras: RecordChange[] = []) => {
    const before = view.pet.xp;
    const added = items.map(({ entry }) => ({ add: { ...entry, id: crypto.randomUUID() } }));
    if (!edit(...added, ...items.flatMap((i) => i.extra ?? []), ...extras)) return null;
    if (items.length)
      window.dispatchEvent(
        new CustomEvent(FEED_EVENT, { detail: { kcal: items.reduce((sum, i) => sum + i.entry.kcal, 0) } }),
      );
    return view.pet.xp - before;
  };
  const removeMeal = (id: string) => {
    const add = view.meals.find((m) => m.id === id);
    if (!add || !edit({ remove: id })) return false;
    offerUndo([{ add }]);
    return true;
  };
  const updateMeal = (update: MealEntry) => view.meals.some((m) => m.id === update.id) && edit({ update });
  const record = (...changes: RecordChange[]) => {
    const restore: RecordChange[] = [];
    for (const { collection, value } of changes) {
      if (typeof value !== 'string') continue;
      const saved = view.records[collection].find((i) => i.id === value);
      if (saved) restore.push({ collection, value: saved } as RecordChange);
    }
    if (!edit(...changes)) return false;
    if (restore.length) offerUndo(restore);
    return true;
  };
  const measure = (kg: number, date = todayISO()): RecordChange => ({
    collection: 'weights',
    value: { id: crypto.randomUUID(), kg, date, at: Date.now() },
  });
  const saveWeight = (kg: number, date: string) => edit(measure(kg, date));
  const setup = (p: UserProfile) =>
    edit({ profile: { ...p, setupComplete: true, confirmedByUser: true } }, measure(p.weight));
  const setProfile = (next: UserProfile) => {
    const patch = Object.fromEntries(
      Object.entries(next).filter(([k, v]) => profile[k as keyof UserProfile] !== v),
    );
    if (Object.keys(patch).length) {
      const changes: Change[] = [{ profile: patch }];
      if (next.weight !== profile.weight) changes.push(measure(next.weight));
      return edit(...changes);
    }
    return true;
  };
  const setPet = (next: PetState) => {
    if (!isSpeciesUnlocked(next.species, levelFromXp(view.pet.xp).level)) return;
    if (next.name !== pet.name) edit({ pet: { name: next.name } });
    if (next.species !== pet.species) edit({ pet: { species: next.species } });
  };
  const petThePet = () => {
    const day = todayISO();
    const count = (view.pet.petting?.[day] ?? 0) + 1;
    return count <= DAILY_PETS && edit({ day, count });
  };
  const kcalByDate = (date: string) => meals.reduce((sum, m) => sum + (m.date === date ? m.kcal : 0), 0);
  return {
    records,
    record,
    setup,
    saveWeight,
    hasProfile: !!profile.setupComplete,
    legacyProfile: !profile.setupComplete ? (journal.base?.profile ?? journal.legacy?.profile) : undefined,
    meals,
    profile,
    pet,
    addBatch,
    canLoadSample: import.meta.env.MODE === 'standalone' && !journal.base,
    loadSample: () => import.meta.env.MODE === 'standalone' && !journal.base && edit(...sampleDiary()),
    updateMeal,
    removeMeal,
    setProfile,
    setPet,
    petThePet,
    kcalByDate,
    streak: () => streakDays(meals),
  };
}
