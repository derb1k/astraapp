import { useState } from 'react';
import { useStore, hasLegacyMeals, importLegacyMeals } from '../lib/store';
import { dailyNorm } from '../lib/types';
import type { PetState, UserProfile } from '../lib/types';
import { PET_SPECIES } from '../lib/pet';
import { isSpeciesUnlocked, levelFromXp, SPECIES } from '../lib/petlogic';

import { userName } from '../lib/telegram';
import type { ThemeSettings } from '../lib/theme';
import { useLocale, type Language } from '../lib/locale';

interface Props {
  theme: ThemeSettings;
  setTheme: (patch: Partial<ThemeSettings>) => void;
  onLanguage: (language: Language) => void;
}
export default function Profile({ theme, setTheme, onLanguage }: Props) {
  const { profile, setProfile, pet, setPet } = useStore();
  const { t, lang, kcal } = useLocale();
  const norm = dailyNorm(profile);
  const [custom, setCustom] = useState(false);
  const [goal, setGoal] = useState('');
  const activities = [
    [1.2, t('Минимальная', 'Sedentary')],
    [1.375, t('Лёгкая (1–3 тренировки)', 'Light (1–3 workouts)')],
    [1.55, t('Средняя (3–5 тренировок)', 'Moderate (3–5 workouts)')],
    [1.725, t('Высокая (6–7 тренировок)', 'High (6–7 workouts)')],
    [1.9, t('Физический труд', 'Physical work')],
  ] as const;
  const upd = (patch: Partial<UserProfile>) => setProfile({ ...profile, ...patch });
  const updPet = (patch: Partial<PetState>) => setPet({ ...pet, ...patch });

  // Числовое поле, которое можно полностью стереть (пустая строка), а не «залипать» на 0.
  // P1-аудит: невалидные/пустые значения НЕ пишем в профиль и не отправляем на сервер —
  // корректную величину применяем сразу, при потере фокуса ограничиваем диапазон.
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const RANGE: Record<'age' | 'weight' | 'height', [number, number]> = {
    age: [10, 100],
    weight: [25, 350],
    height: [100, 250],
  };
  const numField = (key: 'age' | 'weight' | 'height', val: number) => {
    const draft = drafts[key];
    return {
      value: draft !== undefined ? draft : String(val || ''),
      onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
        const raw = e.target.value;
        if (raw !== '' && Number.isNaN(Number(raw))) return; // мусор не пропускаем
        setDrafts((d) => ({ ...d, [key]: raw }));
        const [lo, hi] = RANGE[key];
        if (key !== 'weight' && raw !== '' && Number(raw) >= lo && Number(raw) <= hi) upd({ [key]: Number(raw) });
      },
      onBlur: () => {
        const raw = drafts[key];
        setDrafts((d) => {
          const next = { ...d };
          delete next[key];
          return next;
        });
        if (raw !== undefined && raw !== '' && Number.isFinite(Number(raw))) {
          const [lo, hi] = RANGE[key];
          if (key === 'weight' && (Number(raw) < lo || Number(raw) > hi)) return;
          upd({ [key]: Math.min(hi, Math.max(lo, Number(raw))) });
        }
      },
    };
  };

  return (
    <div className="layout profile">
      <section className="card">
        <h2>{userName() === 'Гость' ? t('Мои параметры', 'My details') : userName()}</h2>
        <div className="field-row">
          <label className="field">
            {t('Пол', 'Sex')}
            <select value={profile.gender} onChange={(e) => upd({ gender: e.target.value as 'm' | 'f' })}>
              <option value="m">{t('Мужской', 'Male')}</option>
              <option value="f">{t('Женский', 'Female')}</option>
            </select>
          </label>
          <label className="field">
            {t('Возраст', 'Age')}
            <input type="number" inputMode="numeric" {...numField('age', profile.age)} />
          </label>
          <label className="field">
            {t('Вес, кг', 'Weight, kg')}
            <input type="number" inputMode="decimal" step="0.1" {...numField('weight', profile.weight)} />
          </label>
          <label className="field">
            {t('Рост, см', 'Height, cm')}
            <input type="number" inputMode="numeric" {...numField('height', profile.height)} />
          </label>
        </div>
        <label className="field">
          {t('Активность', 'Activity')}
          <select value={profile.activity} onChange={(e) => upd({ activity: Number(e.target.value) })}>
            {activities.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <div className="choices">
          {(
            [
              ['lose', t('Похудеть', 'Lose')],
              ['maintain', t('Поддержать', 'Maintain')],
              ['gain', t('Набрать', 'Gain')],
            ] as const
          ).map(([v, l]) => (
            <button key={v} className="chip" aria-pressed={profile.goal === v} onClick={() => upd({ goal: v })}>
              {l}
            </button>
          ))}
        </div>
        <div className="norm">
          <small>
            {profile.customGoal
              ? t('Своя цель', 'Personal goal')
              : t('Расчётная цель на день', 'Estimated daily goal')}
          </small>
          <div className="average">
            {norm} {kcal}
          </div>
          {custom ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                upd({ customGoal: Number(goal) });
                setCustom(false);
              }}
            >
              <label className="field">
                {t('Цель, ккал', 'Goal, kcal')}
                <input
                  type="number"
                  inputMode="numeric"
                  min={500}
                  max={6000}
                  required
                  value={goal}
                  onChange={(e) => setGoal(e.target.value)}
                />
              </label>
              <div className="line">
                <button className="link" type="submit">
                  {t('Сохранить', 'Save')}
                </button>
                <button type="button" onClick={() => setCustom(false)}>
                  {t('Отмена', 'Cancel')}
                </button>
              </div>
            </form>
          ) : (
            <div className="line">
              <button
                className="link"
                onClick={() => {
                  setGoal(String(norm));
                  setCustom(true);
                }}
              >
                {t('Задать вручную', 'Set manually')}
              </button>
              {profile.customGoal && (
                <button className="link" onClick={() => upd({ customGoal: null })}>
                  {t('Авторасчёт', 'Use estimate')}
                </button>
              )}
            </div>
          )}
        </div>
      </section>
      <div className="stack">
        <section className="card">
          <h2>{t('Оформление', 'Appearance')}</h2>
          <div className="choices">
            {(
              [
                ['light', t('Светлая', 'Light')],
                ['dark', t('Тёмная', 'Dark')],
                ['custom', t('Своя', 'Custom')],
              ] as const
            ).map(([v, l]) => (
              <button
                key={v}
                className="chip"
                aria-pressed={theme.mode === v}
                onClick={() => setTheme({ mode: v })}
              >
                {l}
              </button>
            ))}
          </div>
          {theme.mode === 'custom' && (
            <div className="field-row">
              {(['primary', 'background', 'surface'] as const).map((k, i) => (
                <label className="field" key={k}>
                  {[t('Кнопки', 'Buttons'), t('Фон', 'Background'), t('Карточки', 'Cards')][i]}
                  <input type="color" value={theme[k]} onChange={(e) => setTheme({ [k]: e.target.value })} />
                </label>
              ))}
            </div>
          )}
          <label className="field">
            {t('Язык', 'Language')}
            <select value={lang} onChange={(e) => onLanguage(e.target.value as Language)}>
              <option value="ru">Русский</option>
              <option value="en">English</option>
            </select>
          </label>
        </section>
        <section className="card">
          <h2>{t('Питомец', 'Pet')}</h2>
          <div className="chips">
            {SPECIES.map((s, i) => {
              const unlocked = isSpeciesUnlocked(s.id, levelFromXp(pet.xp).level);
              return (
                <button
                  key={s.id}
                  className="chip"
                  aria-pressed={pet.species === s.id}
                  disabled={!unlocked}
                  onClick={() => updPet({ species: s.id })}
                >
                  {unlocked ? s.emoji : '🔒'} {t(PET_SPECIES[s.id].label, ['Kitten', 'Puppy', 'Guinea pig'][i])}
                </button>
              );
            })}
          </div>
          <label className="field">
            {t('Имя питомца', 'Pet name')}
            <input value={pet.name} maxLength={20} onChange={(e) => updPet({ name: e.target.value })} />
          </label>
        </section>
        {hasLegacyMeals() && (
          <button className="primary" onClick={() => importLegacyMeals(lang)}>
            {t('Перенести старый дневник', 'Import previous diary')}
          </button>
        )}
      </div>
    </div>
  );
}
