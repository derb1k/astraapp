import { useState, useSyncExternalStore } from 'react';
import { getSyncStatus, onSyncStatus } from '../lib/api';
import { useLocale } from '../lib/locale';
import { storageKey } from '../lib/storage';
import { useStore } from '../lib/store';
import { dailyNorm, type UserProfile } from '../lib/types';
import { Sheet } from './Tracking';

const key = storageKey('skip-profile');
export function Onboarding() {
  const { t, kcal } = useLocale();
  const { hasProfile, setup, loadSample } = useStore();
  const status = useSyncExternalStore(onSyncStatus, getSyncStatus);
  const [skip, setSkip] = useState(() => {
    try {
      return !!localStorage.getItem(key);
    } catch {
      return false;
    }
  });
  const [error, setError] = useState(false);
  const [values, set] = useState({ weight: '', height: '', age: '', gender: '', activity: '', goal: 'maintain' });
  if (hasProfile || skip || (status !== 'synced' && status !== 'temporary')) return null;
  const close = () => {
    setSkip(true);
    try {
      localStorage.setItem(key, '1');
    } catch {
      /* optional */
    }
  };
  const p: UserProfile = {
    weight: Number(values.weight),
    height: Number(values.height),
    age: Number(values.age),
    gender: values.gender as UserProfile['gender'],
    activity: Number(values.activity),
    goal: values.goal as UserProfile['goal'],
    customGoal: null,
  };
  const fields = [
    ['age', t('Возраст', 'Age'), 10, 100],
    ['height', t('Рост, см', 'Height, cm'), 100, 250],
    ['weight', t('Вес, кг', 'Weight, kg'), 25, 350],
  ] as const;
  const ready = p.gender && p.activity && fields.every(([k, , min, max]) => p[k] >= min && p[k] <= max);
  const select = (key: 'gender' | 'goal' | 'activity', label: string, options: string[][]) => (
    <label className="field">
      {label}
      <select required value={values[key]} onChange={(e) => set({ ...values, [key]: e.target.value })}>
        <option value="" disabled>
          {t('Выбери', 'Select')}
        </option>
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <Sheet title={t('Добро пожаловать!', 'Welcome!')} close={close}>
      {status === 'temporary' && (
        <small>
          {t(
            'Хранилище недоступно. Записи останутся только до перезагрузки.',
            'Storage unavailable. Entries will last only until reload.',
          )}
        </small>
      )}
      <p>
        {t(
          'Настроим дневник и рассчитаем примерную цель на день.',
          'Let’s set up your diary and estimate a daily goal.',
        )}
      </p>
      {import.meta.env.MODE === 'standalone' && (
        <button
          className="secondary more-food"
          onClick={() => {
            if (!loadSample()) setError(true);
          }}
        >
          {t('Открыть пример за 14 дней', 'Explore a 14-day example')}
        </button>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (ready && !setup(p)) setError(true);
        }}
      >
        <div className="field-row">
          {select('gender', t('Пол', 'Sex'), [
            ['m', t('Мужской', 'Male')],
            ['f', t('Женский', 'Female')],
          ])}
          {fields.map(([k, label, min, max]) => (
            <label key={k} className="field">
              {label}
              <input
                type="number"
                inputMode={k === 'weight' ? 'decimal' : 'numeric'}
                required
                min={min}
                max={max}
                step={k === 'weight' ? 0.1 : 1}
                value={values[k]}
                onChange={(e) => set({ ...values, [k]: e.target.value })}
              />
            </label>
          ))}
        </div>
        {select('activity', t('Активность', 'Activity'), [
          ['1.2', t('Минимальная', 'Sedentary')],
          ['1.375', t('Лёгкая', 'Light')],
          ['1.55', t('Средняя', 'Moderate')],
          ['1.725', t('Высокая', 'High')],
          ['1.9', t('Физический труд', 'Physical work')],
        ])}
        {select('goal', t('Цель', 'Goal'), [
          ['maintain', t('Поддерживать вес', 'Maintain weight')],
          ['lose', t('Снизить вес', 'Lose weight')],
          ['gain', t('Набрать вес', 'Gain weight')],
        ])}
        <div className="norm" aria-live="polite">
          <small>{t('Оценка по формуле Миффлина — Сан Жеора', 'Mifflin–St Jeor estimate')}</small>
          <div className="average">
            {ready ? dailyNorm(p) : '—'} {kcal}
          </div>
        </div>
        {error && <p role="alert">{t('Не удалось сохранить профиль.', 'Could not save your profile.')}</p>}
        <button className="primary" disabled={!ready}>
          {t('Начать вести дневник', 'Start my diary')}
        </button>
        <button className="secondary" type="button" onClick={close}>
          {t('Настроить позже', 'Set up later')}
        </button>
      </form>
    </Sheet>
  );
}
