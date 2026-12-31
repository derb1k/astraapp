import { Drinks } from '../components/Tracking';
import { useEffect, useState } from 'react';
import { useStore } from '../lib/store';
import { dailyNorm, macroNorm, todayISO, type MealType } from '../lib/types';
import { mealTypes, useLocale } from '../lib/locale';
import CalorieRing from '../components/CalorieRing';
import PetSprite from '../components/PetSprite';
import { Icon } from '../components/Icon';
import { Meals } from '../components/Meals';
import { ACHIEVEMENTS, levelFromXp, computeMood } from '../lib/petlogic';
import { storageKey } from '../lib/storage';
import { haptic } from '../lib/telegram';
import type { AddTarget } from './Add';

interface Props {
  setup: () => void;
  today: string;
  open: (target: AddTarget) => void;
  onDiary: () => void;
  onPets: () => void;
  notify: (message: string) => void;
}
export default function Home({ setup, today, open, onDiary, onPets, notify }: Props) {
  const { meals, profile, pet, kcalByDate, streak, petThePet } = useStore();
  const { t, mealLabel, dayCount, unit, macroLabels, dateLabel } = useLocale();
  const [filter, setFilter] = useState<MealType | 'all'>('all');
  const [petted, setPetted] = useState(0);
  const norm = dailyNorm(profile);
  const goals = macroNorm(profile);
  const consumed = Math.round(kcalByDate(today));
  const lvl = levelFromXp(pet.xp);
  const entries = meals.filter((m) => m.date === today);
  const mood = norm ? computeMood(consumed, norm, entries.length) : 70;
  const dates = new Set(meals.map((m) => m.date));
  useEffect(() => {
    const key = storageKey('shown-achievements');
    try {
      const seen: string[] = JSON.parse(localStorage.getItem(key) ?? '[]');
      localStorage.setItem(key, JSON.stringify(pet.achievements ?? []));
      const fresh = ACHIEVEMENTS.filter((a) => pet.achievements?.includes(a.id) && !seen.includes(a.id));
      if (fresh.length) {
        haptic('success');
        notify('🏆 ' + fresh.map((a) => t(a.title, a.enTitle)).join(', '));
      }
    } catch {
      /* Unavailable storage is handled by the journal. */
    }
  }, [pet.achievements, notify, t]);
  const pat = () => {
    if (petThePet()) {
      haptic('light');
      setPetted((n) => n + 1);
    } else notify(t('Лимит поглаживаний на сегодня исчерпан', 'Daily petting limit reached'));
  };
  return (
    <div className="layout">
      <section className="card companion">
        <button className="scene" onClick={pat} aria-label={t('Погладить питомца', 'Pet your companion')}>
          <span className="badge">
            <Icon name="star" size={17} />
            {t('Ур.', 'Lv.')} {lvl.level}
          </span>
          <PetSprite
            species={pet.species}
            size={130}
            petted={petted}
            mood={mood >= 70 ? 'happy' : mood >= 45 ? 'neutral' : 'sad'}
          />
        </button>
        <div className="petbar">
          <button className="petname" onClick={onPets}>
            <span>{pet.name || t('Питомец', 'Pet')}</span>
            <Icon name="right" size={17} />
          </button>
          <div className="progress">
            <div className="track">
              <i style={{ width: lvl.progress + '%' }} />
            </div>
            <small>
              {lvl.intoLevel} / {lvl.needed} XP
            </small>
          </div>
          <button className="pat" onClick={pat}>
            <Icon name="heart" size={19} />
            {t('Погладить', 'Pet')}
          </button>
        </div>
      </section>
      <section className="card nutrition">
        <div className="line">
          <h2>{t('Рацион за день', 'Daily nutrition')}</h2>
          {!profile.setupComplete && (
            <button className="link" onClick={setup}>
              {t('Рассчитать цель', 'Set goal')}
            </button>
          )}
        </div>
        <div className="metrics">
          <CalorieRing value={consumed} max={norm} />
          <div className="macros">
            {(['protein', 'fat', 'carbs'] as const).map((key) => {
              const val = Math.round(entries.reduce((sum, m) => sum + m[key], 0));
              return (
                <div key={key}>
                  <div className="line">
                    <b>{macroLabels[key]}</b>
                    <span>
                      {val} {unit}
                    </span>
                  </div>
                  {goals && (
                    <div className="track" role="img" aria-label={val + ' / ' + goals[key] + ' ' + unit}>
                      <i style={{ width: Math.min(100, (val / Math.max(1, goals[key])) * 100) + '%' }} />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
        <button
          className="primary"
          onClick={() => open({ date: today, type: filter === 'all' ? undefined : filter })}
        >
          <Icon name="plus" size={23} />
          {t('Добавить еду', 'Add food')}
        </button>
      </section>
      <section className="card meals">
        <div className="line">
          <h2>{t('Приёмы пищи', 'Meals')}</h2>
          <button className="link" onClick={onDiary}>
            {t('В дневник', 'View diary')}
            <Icon name="arrow" size={17} />
          </button>
        </div>
        {(entries.length > 0 || filter !== 'all') && (
          <div className="chips filters">
            <button className="chip" aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>
              {t('Всё', 'All')}
            </button>
            {mealTypes.map((k) => (
              <button key={k} className="chip" aria-pressed={filter === k} onClick={() => setFilter(k)}>
                {mealLabel(k)}
              </button>
            ))}
          </div>
        )}
        <Meals entries={entries.filter((m) => filter === 'all' || filter === m.mealType)} open={open} />
      </section>
      <div className="stack">
        <Drinks date={today} />
        <section className="card streak">
          <div className="line">
            <h2>{t('Моя серия', 'My streak')}</h2>
            <b>
              <Icon name="fire" />
              {dayCount(streak())}
            </b>
          </div>
          <div className="days">
            {Array.from({ length: 7 }, (_, i) => {
              const date = new Date(today + 'T12:00:00');
              date.setDate(date.getDate() + i - 6);
              const done = dates.has(todayISO(date));
              return (
                <span
                  key={i}
                  aria-label={
                    dateLabel(date) + (done ? t(' с записью', ' logged') : t(' без записи', ' empty'))
                  }
                >
                  {dateLabel(date, { weekday: 'short' })}
                  <i className={done ? 'done' : ''}>
                    {done ? <Icon name="check" size={17} /> : date.getDate()}
                  </i>
                </span>
              );
            })}
          </div>
          <p>
            {streak() >= 7
              ? t('Целая неделя записей!', 'A full week of entries!')
              : t('Для серии хватит одной записи в день.', 'One entry a day keeps your streak going.')}
          </p>
        </section>
      </div>
    </div>
  );
}
