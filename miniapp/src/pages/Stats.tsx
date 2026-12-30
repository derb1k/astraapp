import { Weight } from '../components/Tracking';
import { useState } from 'react';
import { useStore } from '../lib/store';
import { dailyNorm, todayISO } from '../lib/types';
import { useLocale } from '../lib/locale';
import { Icon } from '../components/Icon';

export default function Stats({ today, onAchievements }: { today: string; onAchievements: () => void }) {
  const { meals, profile } = useStore();
  const { t, dateLabel, kcal, unit, macroLabels, dayCount } = useLocale();
  const [days, setDays] = useState(7);
  const [selected, setSelected] = useState(today);
  const norm = dailyNorm(profile);
  const series = Array.from({ length: days }, (_, i) => {
    const date = new Date(today + 'T12:00:00');
    date.setDate(date.getDate() + 1 + i - days);
    return { date, key: todayISO(date), value: 0 };
  });
  const byDate = new Map(series.map((d) => [d.key, d]));
  const logged = new Set<string>();
  const totals = { protein: 0, fat: 0, carbs: 0 };
  let sum = 0;
  for (const m of meals) {
    const d = byDate.get(m.date);
    if (!d) continue;
    logged.add(m.date);
    d.value += m.kcal;
    sum += m.kcal;
    totals.protein += m.protein;
    totals.fat += m.fat;
    totals.carbs += m.carbs;
  }
  const max = Math.max(norm, ...series.map((d) => d.value), 1) * 1.05;
  const current = byDate.get(selected) ?? series[days - 1];
  const average = (total: number) => Math.round(total / Math.max(1, logged.size));
  return (
    <div className="layout">
      <section className="card">
        <h2>{t('Калории по дням', 'Calories by day')}</h2>
        <div className="choices">
          {[7, 14, 30].map((n) => (
            <button
              key={n}
              className="chip"
              aria-pressed={days === n}
              onClick={() => {
                setDays(n);
                setSelected(today);
              }}
            >
              {dayCount(n)}
            </button>
          ))}
        </div>
        <div className="chart">
          <div className="goal-line" style={{ bottom: (norm / max) * 100 + '%' }} />
          {series.map((d, i) => (
            <button
              key={d.key}
              aria-label={dateLabel(d.date) + ' · ' + d.value + ' ' + kcal}
              aria-pressed={current.key === d.key}
              onClick={() => setSelected(d.key)}
            >
              <i style={{ height: (d.value / max) * 100 + '%' }} />
              <small>{i % (days === 7 ? 1 : days === 14 ? 2 : 5) === 0 ? d.date.getDate() : ''}</small>
            </button>
          ))}
        </div>
        <div className="line legend">
          <b aria-live="polite">
            {dateLabel(current.date)} · {Math.round(current.value)} {kcal}
          </b>
          <small>
            {t('Цель', 'Goal')} · {norm} {kcal}
          </small>
        </div>
      </section>
      <div className="stack">
        <Weight today={today} />
        <section className="card">
          <h2>{t('В среднем за день', 'Daily average')}</h2>
          <p>
            {t('Дней с записями', 'Days logged')} · {logged.size} / {days}
          </p>
          <div className="average">
            {average(sum)} {kcal}
          </div>
          <div className="breakdown">
            {(Object.keys(totals) as (keyof typeof totals)[]).map((k) => (
              <small key={k}>
                {macroLabels[k]}
                <b>
                  {average(totals[k])} {unit}
                </b>
              </small>
            ))}
          </div>
          <small>{t('Учитываются только дни с записями.', 'Only days with entries count.')}</small>
        </section>
        <button className="card link" onClick={onAchievements}>
          {t('Достижения и уровни', 'Achievements and levels')}
          <Icon name="arrow" />
        </button>
      </div>
    </div>
  );
}
