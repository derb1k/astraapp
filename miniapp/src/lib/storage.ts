/**
 * Разделение локального хранилища по пользователю Telegram (P0-аудит).
 * На одном устройстве в браузере может сменить аккаунт — данные не должны
 * перетекать между пользователями. Ключи вида: fp:v1:<bucket>:<uid>.
 */

const PREFIX = 'fp:v1';
const uid = resolveUserId();
export function currentUid() {
  return uid;
}

/**
 * Определить пользователя: сначала Telegram initDataUnsafe,
 * затем dev-id (локальная разработка), иначе anon.
 */
export function resolveUserId(): string {
  if (import.meta.env.MODE === 'standalone') return 'standalone';
  try {
    const tg = window.Telegram?.WebApp;
    const tid = tg?.initDataUnsafe?.user?.id;
    if (Number.isSafeInteger(tid) && tid > 0 && tg?.initData) return String(tid);
    if (location.hostname === 'localhost' || location.hostname === '127.0.0.1') {
      let devId = localStorage.getItem(`${PREFIX}:dev_id`);
      if (!devId) {
        devId = String(Math.floor(100000 + Math.random() * 899999));
        localStorage.setItem(`${PREFIX}:dev_id`, devId);
      }
      return `dev-${devId}`;
    }
  } catch {
    /* вне Telegram */
  }
  return 'anon';
}

export function storageKey(bucket: string): string {
  return `${PREFIX}:${bucket}:${currentUid()}`;
}
