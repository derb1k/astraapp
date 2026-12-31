import './styles.css';

// Resolve the Telegram identity before importing any account-scoped modules.
const local = location.hostname === '127.0.0.1' || location.hostname === 'localhost';
const status = document.querySelector<HTMLElement>('.boot [role=status]')!;
function message(ru: string, en: string) {
  let language;
  try {
    language = localStorage.getItem('fp_language');
  } catch {
    /* optional */
  }
  return (
    language ??
    window.Telegram?.WebApp?.initDataUnsafe?.user?.language_code ??
    navigator.language
  ).startsWith('en')
    ? en
    : ru;
}

function stop(ru: string, en: string) {
  status.textContent = message(ru, en);
  status.setAttribute('role', 'alert');
  const retry = document.createElement('button');
  retry.className = 'primary';
  retry.textContent = message('Повторить', 'Retry');
  retry.onclick = () => location.reload();
  status.after(retry);
}

function loadTelegram() {
  return new Promise<void>((done) => {
    const script = document.createElement('script');
    const timer = setTimeout(done, 8000);
    script.onload = script.onerror = () => {
      clearTimeout(timer);
      done();
    };
    script.src = 'https://telegram.org/js/telegram-web-app.js';
    document.head.append(script);
  });
}

async function start() {
  if (import.meta.env.MODE === 'standalone') return (await import('./mount')).mount();
  status.textContent = message('Открываем дневник…', 'Opening your diary…');
  if (!local && !window.Telegram?.WebApp?.initData) await loadTelegram();
  window.Telegram?.WebApp?.ready?.();
  const { currentUid, resolveUserId, storageKey } = await import('./lib/storage');
  if (currentUid() === 'anon') {
    return stop(
      'Не удалось определить аккаунт. Открой FoodiePet из Telegram и повтори вход.',
      'Unable to identify your account. Open FoodiePet from Telegram and try again.',
    );
  }

  // Acquire before loading the journal, including before any background sync.
  // The browser releases the lock on document destruction, including a crash.
  if (!navigator.locks) {
    return stop(
      'Для безопасного сохранения обнови Telegram и браузер.',
      'Update Telegram and your browser to save entries safely.',
    );
  }
  await navigator.locks.request(storageKey('writer'), { ifAvailable: true }, async (lock) => {
    if (!lock)
      return stop(
        'Дневник уже открыт в другом окне. Закрой его и нажми «Повторить».',
        'The diary is open in another window. Close it and retry.',
      );
    if (!currentUid().startsWith('dev-')) {
      const { authenticate } = await import('./lib/api');
      try {
        await authenticate();
      } catch (error) {
        // Only an existing scoped journal may open through a network outage.
        // An explicit authentication rejection is never treated as offline.
        const offline =
          error instanceof TypeError || (error instanceof DOMException && error.name === 'TimeoutError');
        if (!offline || !localStorage.getItem(storageKey('journal'))) {
          return stop(
            'Вход не подтверждён. Проверь связь и открой FoodiePet заново из Telegram.',
            'Sign-in was not confirmed. Check your connection and reopen FoodiePet from Telegram.',
          );
        }
      }
    }
    window.addEventListener('pageshow', (event) => {
      if (event.persisted) location.reload();
    });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && resolveUserId() !== currentUid()) location.reload();
    });
    (await import('./mount')).mount();
    await new Promise<void>(() => {});
  });
}

void start().catch(() =>
  stop('Не удалось открыть дневник. Попробуй ещё раз.', 'Unable to open the diary. Please try again.'),
);
