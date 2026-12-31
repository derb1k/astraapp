import { CopyMeals } from '../components/CopyMeals';
import { normOn } from '../lib/summary';
import { Drinks } from '../components/Tracking';
import { useMemo, useState } from 'react';
import { useStore } from '../lib/store';
import { dailyNorm, todayISO } from '../lib/types';
import { useLocale } from '../lib/locale';
import { Meals } from '../components/Meals';
import { Icon } from '../components/Icon';
import type { AddTarget } from './Add';

export default function Diary({ today, open }: { today: string; open: (target: AddTarget) => void }) {
  const { meals, profile, records } = useStore();
  const { t, dateLabel, kcal } = useLocale();
  const [selected, setSelected] = useState(today);
  const day = new Date(selected + 'T12:00:00');
  const month = day.getMonth(),
    year = day.getFullYear();
  const first = new Date(year, month, 1);
  const start = (first.getDay() + 6) % 7;
  const count = new Date(year, month + 1, 0).getDate();
  const jump = (n: number) => setSelected(todayISO(new Date(year, month + n, 1)));
  const entries = meals.filter((m) => m.date === selected);
  const goalFor = (key: string) =>
    dailyNorm(profile) === undefined
      ? undefined
      : (normOn(key, records) ?? (key >= today ? dailyNorm(profile) : undefined));
  const norm = goalFor(selected);
  const byDay = useMemo(() => {
    const map = new Map<string, number>();
    for (const m of meals) map.set(m.date, (map.get(m.date) ?? 0) + m.kcal);
    return map;
  }, [meals]);
  return (
    <div className="layout diary">
      <section className="card">
        <div className="line">
          <button
            className="circle prev"
            aria-label={t('Предыдущий месяц', 'Previous month')}
            onClick={() => jump(-1)}
          >
            <Icon name="right" />
          </button>
          <h2>{dateLabel(first, { month: 'long', year: 'numeric' })}</h2>
          <button className="circle" aria-label={t('Следующий месяц', 'Next month')} onClick={() => jump(1)}>
            <Icon name="right" />
          </button>
        </div>
        <div className="calendar">
          {Array.from({ length: 7 }, (_, i) => (
            <small key={i}>{dateLabel(new Date(2024, 0, i + 1), { weekday: 'short' })}</small>
          ))}
          {Array.from({ length: count }, (_, i) => {
            const key = todayISO(new Date(year, month, i + 1));
            const value = byDay.get(key);
            return (
              <button
                key={key}
                aria-label={key}
                aria-current={key === today ? 'date' : undefined}
                aria-pressed={key === selected}
                onClick={() => setSelected(key)}
                style={i === 0 ? { gridColumnStart: start + 1 } : undefined}
                className={value === undefined ? '' : value > (goalFor(key) ?? Infinity) ? 'above' : 'logged'}
              >
                {i + 1}
                {value !== undefined && <small>{Math.round(value)}</small>}
              </button>
            );
          })}
        </div>
        <div className="line legend">
          <small>
            {t('Цель', 'Goal')} · {norm === undefined ? '—' : norm + ' ' + kcal}
          </small>
          <button className="link" onClick={() => setSelected(today)}>
            {t('Сегодня', 'Today')}
          </button>
        </div>
      </section>
      <section className="card">
        <h2>
          {dateLabel(day)} · {Math.round(byDay.get(selected) ?? 0)} {kcal}
        </h2>
        <button className="primary" onClick={() => open({ date: selected })}>
          <Icon name="plus" />
          {t('Добавить еду', 'Add food')}
        </button>
        <CopyMeals key={selected} date={selected} />
        <Meals entries={entries} open={open} />
      </section>
      <Drinks key={selected} date={selected} />
    </div>
  );
}
