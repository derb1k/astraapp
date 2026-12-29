import type { SyncPayload } from './sync-types';
import { currentUid } from './storage';

const API_BASE = import.meta.env.VITE_API_URL || '';
let token: string | null = null;

async function req(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('content-type', 'application/json');
  if (token) headers.set('authorization', `Bearer ${token}`);
  return fetch(API_BASE + path, { signal: AbortSignal.timeout(15000), ...init, headers });
}

/* ---------------- статус синхронизации (для UI) ---------------- */

export type SyncStatus = 'storage-error' | 'idle' | 'syncing' | 'synced' | 'offline' | 'error';

let status: SyncStatus = 'idle';
const statusListeners = new Set<(s: SyncStatus) => void>();

export function getSyncStatus(): SyncStatus {
  return status;
}

export function onSyncStatus(cb: (s: SyncStatus) => void): () => void {
  statusListeners.add(cb);
  return () => {
    statusListeners.delete(cb);
  };
}

export function setStatus(s: SyncStatus) {
  if (status === s) return;
  status = s;
  for (const cb of statusListeners) cb(s);
}


async function checked(response: Response) {
  if (response.status === 401) token = null;
  if (!response.ok) throw new Error('HTTP ' + response.status);
  return response.json();
}

function readState(value: SyncPayload): SyncPayload {
  if (!value || !Array.isArray(value.meals) || !value.savedAt) throw new Error('Invalid state');
  return value;
}

export async function pull(): Promise<SyncPayload | null> {
  if (!token) {
    const uid = currentUid();
    const initData = window.Telegram?.WebApp?.initData ||
      (uid.startsWith('dev-') ? 'dev:' + uid.slice(4) + ':DevUser' : '');
    if (!initData || uid === 'anon') throw new TypeError('Telegram unavailable');
    const auth = await checked(await req('/api/auth', {
      method: 'POST', body: JSON.stringify({ initData }),
    }));
    if (String(auth.user?.tgId) !== uid.replace(/^dev-/, '')) throw new Error('Unexpected account');
    if (!auth.token) throw new Error('Missing session');
    token = auth.token;
  }
  const { state } = await checked(await req('/api/state', { cache: 'no-store' }));
  return state === null ? null : readState(state);
}

export async function push(state: SyncPayload, baseRevision: number | null): Promise<SyncPayload | null> {
  const response = await req('/api/sync', {
    method: 'POST', body: JSON.stringify({ ...state, baseRevision }),
  });
  if (response.status === 409) return null;
  const result = await checked(response);
  const saved = readState(result.state);
  if (saved.revision !== (baseRevision ?? 0) + 1) throw new Error('Unexpected revision');
  return saved;
}

/* -------- расширенный поиск по Open Food Facts (через прокси сервера) -------- */
import type { FoodItem } from './types';

let offTimer: ReturnType<typeof setTimeout> | null = null;
let offAbort: AbortController | null = null;

export interface OffSearchResult {
  items: FoodItem[];
  /** true — сервис/сервер недоступен или превышен лимит (не путать с «не найдено») */
  failed: boolean;
}

export async function searchOpenFoodFacts(
  q: string,
  signal?: AbortSignal,
): Promise<OffSearchResult> {
  try {
    const r = await req('/api/foods/off?q=' + encodeURIComponent(q), { signal });
    if (!r.ok) return { items: [], failed: true };
    const d = (await r.json()) as { items?: FoodItem[]; error?: string };
    if (d.error) return { items: d.items ?? [], failed: true };
    return { items: d.items ?? [], failed: false };
  } catch (e) {
    if (signal?.aborted || (e instanceof DOMException && e.name === 'AbortError')) {
      return { items: [], failed: false }; // отменённый запрос — не ошибка
    }
    return { items: [], failed: true };
  }
}

export function searchOFFDebounced(
  q: string,
  cb: (items: FoodItem[], failed: boolean) => void,
): void {
  if (offTimer) clearTimeout(offTimer);
  if (offAbort) {
    offAbort.abort(); // отменяем предыдущий незавершённый запрос (в т.ч. при очистке строки)
    offAbort = null;
  }
  if (q.trim().length < 2) {
    cb([], false);
    return;
  }
  offTimer = setTimeout(() => {
    const ctrl = new AbortController();
    offAbort = ctrl;
    void searchOpenFoodFacts(q, ctrl.signal)
      .then((r) => cb(r.items, r.failed))
      .catch(() => cb([], true));
  }, 350);
}

/** Отменить активный/отложенный поиск OFF (например, при размонтировании экрана) */
export function cancelOFFSearch() {
  if (offTimer) clearTimeout(offTimer);
  if (offAbort) offAbort.abort();
  offTimer = null;
  offAbort = null;
}
