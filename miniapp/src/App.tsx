import { createPortal } from 'react-dom';
import { Onboarding } from './components/Onboarding';
import { useEffect, useSyncExternalStore, useState } from 'react';
import Home from './pages/Home';
import Add, { type AddTarget } from './pages/Add';
import Diary from './pages/Diary';
import Pets from './pages/Pets';
import Stats from './pages/Stats';
import Achievements from './pages/Achievements';
import Profile from './pages/Profile';
import { Icon } from './components/Icon';
import { useTheme } from './lib/theme';
import { getSyncStatus, onSyncStatus } from './lib/api';
import { retryPush, UNDO_EVENT } from './lib/store';
import { todayISO } from './lib/types';
import { LanguageContext, languageKey, loadLanguage, useLocale, type Language } from './lib/locale';

const tabs = ['home', 'diary', 'pets', 'stats'] as const;
type Tab = (typeof tabs)[number] | 'profile' | 'achievements';

export default function App() {
  const [language, setLanguage] = useState(loadLanguage);
  useEffect(() => {
    document.documentElement.lang = language;
    document.title = language === 'ru' ? 'FoodiePet — дневник питания' : 'FoodiePet — Food diary';
    try {
      localStorage.setItem(languageKey, language);
    } catch {
      /* optional preference */
    }
  }, [language]);
  return (
    <LanguageContext.Provider value={language}>
      <Shell onLanguage={setLanguage} />
    </LanguageContext.Provider>
  );
}

function Shell({ onLanguage }: { onLanguage: (l: Language) => void }) {
  const [theme, setTheme] = useTheme();
  const [tab, setTab] = useState<Tab>('home');
  const [setupRequested, setSetupRequested] = useState(false);
  const [editor, setEditor] = useState<AddTarget | null>(null);
  const [toast, setToast] = useState('');
  const [undo, setUndo] = useState<null | (() => boolean)>(null);
  useEffect(() => {
    let timer = 0;
    function receive(event: Event) {
      setUndo(() => (event as CustomEvent).detail);
      clearTimeout(timer);
      timer = window.setTimeout(() => setUndo(null), 9000);
    }
    window.addEventListener(UNDO_EVENT, receive);
    return () => {
      clearTimeout(timer);
      window.removeEventListener(UNDO_EVENT, receive);
    };
  }, []);
  const [overlay, setOverlay] = useState<HTMLDialogElement | null>(null);
  useEffect(() => {
    // Modal dialogs make the surrounding page inert. Keep undo reachable after deleting a saved food.
    if (!undo) {
      setOverlay(null);
      return;
    }
    const track = () => setOverlay(document.querySelector<HTMLDialogElement>('dialog[open]'));
    track();
    const observer = new MutationObserver(track);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['open'],
    });
    return () => observer.disconnect();
  }, [undo]);
  const [today, setToday] = useState(() => todayISO());
  const { t, dateLabel } = useLocale();
  const titles = {
    home: t('Главная', 'Home'),
    diary: t('Дневник', 'Diary'),
    pets: t('Питомцы', 'Pets'),
    stats: t('Статистика', 'Stats'),
    profile: t('Профиль', 'Profile'),
    achievements: t('Достижения', 'Achievements'),
  };
  useEffect(() => {
    const tick = () => setToday(todayISO());
    const timer = setInterval(tick, 30000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);
  useEffect(() => {
    if (!toast) return;
    const timeout = setTimeout(() => setToast(''), 2700);
    return () => clearTimeout(timeout);
  }, [toast]);
  const go = (next: Tab) => {
    setTab(next);
    setToast('');
    window.scrollTo(0, 0);
  };
  return (
    <>
      <header>
        <button className="logo" onClick={() => go('home')}>
          <Icon name="paw" size={34} />
          <span>
            Foodie<span>Pet</span>
          </span>
        </button>
        <nav className="glass">
          {tabs.map((id) => (
            <button key={id} onClick={() => go(id)} aria-current={tab === id ? 'page' : undefined}>
              <Icon name={id === 'diary' ? 'book' : id === 'pets' ? 'paw' : id} />
              {titles[id]}
            </button>
          ))}
        </nav>
        <div className="tools">
          <button
            className="circle glass"
            aria-label={
              theme.mode === 'dark' ? t('Светлая тема', 'Light mode') : t('Тёмная тема', 'Dark mode')
            }
            onClick={() => setTheme({ mode: theme.mode === 'dark' ? 'light' : 'dark' })}
          >
            <Icon name={theme.mode === 'dark' ? 'sun' : 'moon'} />
          </button>
          <button
            className="circle glass"
            onClick={() => go('profile')}
            aria-current={tab === 'profile' ? 'page' : undefined}
          >
            <Icon name="profile" size={23} />
            <span className="sr">{titles.profile}</span>
          </button>
        </div>
      </header>
      <SyncBadge />
      {((tab === 'home' && !editor) || setupRequested) && (
        <Onboarding requested={setupRequested} dismiss={() => setSetupRequested(false)} />
      )}
      <main>
        <div className={'heading ' + (tab === 'home' ? 'today' : '')}>
          <h1>{tab === 'home' ? t('Сегодня', 'Today') : titles[tab]}</h1>
          {tab === 'home' && (
            <span>
              <Icon name="calendar" size={19} />
              {dateLabel(new Date(today + 'T12:00:00'))}
            </span>
          )}
        </div>
        {tab === 'home' && (
          <Home
            setup={() => setSetupRequested(true)}
            today={today}
            open={setEditor}
            onDiary={() => go('diary')}
            onPets={() => go('pets')}
            notify={setToast}
          />
        )}
        {tab === 'diary' && <Diary today={today} open={setEditor} />}
        {tab === 'stats' && <Stats today={today} onAchievements={() => go('achievements')} />}
        {tab === 'achievements' && <Achievements onBack={() => go('stats')} />}
        {tab === 'pets' && <Pets />}
        {tab === 'profile' && (
          <Profile
            setup={() => setSetupRequested(true)}
            theme={theme}
            setTheme={setTheme}
            onLanguage={onLanguage}
          />
        )}
      </main>
      {createPortal(
        <div role="status" id="toast" className={undo || toast ? 'show' : ''}>
          {undo ? (
            <>
              {t('Удалено', 'Removed')}{' '}
              <button
                onClick={() => {
                  setToast(
                    undo() ? t('Восстановлено', 'Restored') : t('Не удалось восстановить', 'Restore failed'),
                  );
                  setUndo(null);
                }}
              >
                {t('Отменить', 'Undo')}
              </button>
            </>
          ) : (
            toast
          )}
        </div>,
        overlay ?? document.body,
      )}
      {editor && (
        <Add
          target={editor}
          onClose={(msg) => {
            setEditor(null);
            if (msg) setToast(msg);
          }}
        />
      )}
    </>
  );
}

function SyncBadge() {
  const st = useSyncExternalStore(onSyncStatus, getSyncStatus);
  const { t } = useLocale();
  if (import.meta.env.MODE === 'standalone')
    return (
      <p className="preview-label">
        {st === 'temporary'
          ? t('Тестовая версия · записи исчезнут при перезагрузке', 'Demo · entries will be lost on reload')
          : t('Тестовая версия · данные только в этом браузере', 'Demo · saved only in this browser')}
      </p>
    );
  if (st === 'storage-error')
    return (
      <div className="sync" role="alert">
        {t(
          'Не удалось сохранить данные. Проверь свободное место и доступ к хранилищу. Не очищай данные приложения.',
          'Unable to save. Check free space and storage permissions. Keep your app data.',
        )}
      </div>
    );
  if (st !== 'offline' && st !== 'error') return null;
  return (
    <div role="status" className="sync">
      {st === 'offline'
        ? t('Нет связи. Записи хранятся на устройстве.', 'Offline. Entries are stored on this device.')
        : t('Не удалось синхронизировать', 'Could not sync')}
      <button onClick={() => retryPush()}>{t('Повторить', 'Retry')}</button>
    </div>
  );
}
