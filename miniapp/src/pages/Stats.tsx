import { useState } from 'react';
import { Weight } from '../components/Tracking';
import { BodyLog } from '../components/BodyLog';
import { useStore } from '../lib/store';
import { dailyNorm } from '../lib/types';
import { dailySeries, average, normOn, shiftDay, type Metric } from '../lib/summary';
import { useLocale } from '../lib/locale';
import { Icon } from '../components/Icon';

const asDate = (date: string) => new Date(date + 'T12:00:00');
function useMetrics() {
  const { t, kcal, macroLabels, unit } = useLocale();
  const labels = {
    kcal: t('Калории', 'Calories'),
    ...macroLabels,
    fluid: t('Жидкость', 'Fluids'),
    water: t('Вода', 'Water'),
  };
  const units = (metric: Metric) =>
    metric === 'kcal' ? kcal : metric === 'fluid' || metric === 'water' ? t('мл', 'ml') : unit;
  return { labels, units, keys: Object.keys(labels) as Metric[] };
}

export default function Stats({ today, onAchievements }: { today: string; onAchievements: () => void }) {
  const { meals, profile, records } = useStore();
  const { t, dateLabel, number, dayCount, kcal } = useLocale();
  const { labels, units, keys } = useMetrics();
  const [days, setDays] = useState(7);
  const [metric, setMetric] = useState<Metric>('kcal');
  const [selected, setSelected] = useState(today);
  const series = dailySeries(today, days, meals, records);
  const current = series.find((d) => d.key === selected) ?? series[series.length - 1];
  const liquid = metric === 'water' || metric === 'fluid';
  const logged = series.filter((d) => (liquid ? d.drank : d.logged)).length;
  const target = (key: string) =>
    metric === 'kcal' && dailyNorm(profile) !== undefined
      ? (normOn(key, records) ?? (key === today ? dailyNorm(profile) : undefined))
      : metric === 'water'
        ? profile.waterGoal
        : undefined;
  const max = Math.max(1, ...series.map((d) => Math.max(d[metric], target(d.key) ?? 0))) * 1.08;
  const format = (v: number | null) =>
    v === null ? '—' : number(metric === 'kcal' ? Math.round(v) : v) + ' ' + units(metric);
  const value = (d: typeof current) => format((liquid ? d.drank : d.logged) ? d[metric] : null);
  return (
    <div className="layout stats">
      <div className="stack">
        <section className="card trends">
          <div className="line">
            <h2>{t('По дням', 'Daily trends')}</h2>
            <strong>{labels[metric]}</strong>
          </div>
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
          <div className="chips metric">
            {keys.map((k) => (
              <button key={k} className="chip" aria-pressed={metric === k} onClick={() => setMetric(k)}>
                {labels[k]}
              </button>
            ))}
          </div>
          <div className="average">{format(average(series, metric))}</div>
          <small>
            {t('В среднем за день', 'Daily average')} · {t('Дней с записями', 'Days logged')} {logged} /{' '}
            {days}
          </small>
          <div className={'chart ' + (liquid ? 'aqua' : '')}>
            {series.map((d, i) => (
              <button
                key={d.key}
                aria-label={dateLabel(asDate(d.key)) + ' · ' + value(d)}
                aria-pressed={current.key === d.key}
                onClick={() => setSelected(d.key)}
              >
                {target(d.key) != null && (
                  <span className="goal-line" style={{ bottom: ((target(d.key) ?? 0) / max) * 100 + '%' }} />
                )}
                <i
                  style={{
                    height: (d[metric] / max) * 100 + '%',
                    ...(!d[metric] ? { background: 'var(--track)' } : {}),
                  }}
                />
                <small>
                  {i % (days === 7 ? 1 : days === 14 ? 2 : 5) === 0 ? asDate(d.key).getDate() : ''}
                </small>
              </button>
            ))}
          </div>
          <div className="line legend">
            <b aria-live="polite">
              {dateLabel(asDate(current.key))} · {value(current)}
            </b>
            {target(current.key) != null && (
              <small>
                {t('Цель', 'Goal')} · {format(target(current.key) ?? null)}
              </small>
            )}
          </div>
          {metric === 'kcal' && dailyNorm(profile) !== undefined && (
            <details>
              <summary>{t('История целей', 'Goal history')}</summary>
              <p>{t('Последняя цель за каждый день изменения.', 'Last goal on each day it changed.')}</p>
              {!records.goals.length && (
                <small>{t('Здесь появятся изменения нормы.', 'Future changes will appear here.')}</small>
              )}
              {[...records.goals].reverse().map((g) => (
                <div key={g.id} className="actions">
                  <span>{dateLabel(asDate(g.id), { day: 'numeric', month: 'short', year: 'numeric' })}</span>
                  <b>
                    {number(g.kcal)} {kcal}
                  </b>
                </div>
              ))}
            </details>
          )}
        </section>
        <Report today={today} />
      </div>
      <div className="stack">
        <Weight today={today} />
        <BodyLog today={today} />
        <button className="card link" onClick={onAchievements}>
          {t('Достижения и уровни', 'Achievements and levels')}
          <Icon name="arrow" />
        </button>
      </div>
    </div>
  );
}

function Report({ today }: { today: string }) {
  const { meals, records } = useStore();
  const { number, dateLabel, t } = useLocale();
  const { keys, labels, units } = useMetrics();
  const [offset, setOffset] = useState(0);
  const start = shiftDay(today, (-(asDate(today).getDay() + 6) % 7) - 7 * offset);
  const end = offset === 0 ? today : shiftDay(start, 6);
  const count = offset === 0 ? ((asDate(today).getDay() + 6) % 7) + 1 : 7;
  const days = dailySeries(end, count, meals, records);
  const previous = dailySeries(shiftDay(end, -7), count, meals, records);
  const label = (key: string) => dateLabel(asDate(key), { day: 'numeric', month: 'short' });
  const range = (from: string, to: string) => (from === to ? label(from) : label(from) + ' – ' + label(to));
  return (
    <section className="card report">
      <div className="line">
        <h2>{t('Отчёт за неделю', 'Weekly report')}</h2>
        <div className="actions">
          <button
            className="circle prev"
            aria-label={t('Предыдущая неделя', 'Previous week')}
            onClick={() => setOffset(offset + 1)}
          >
            <Icon name="right" />
          </button>
          <button
            className="circle"
            aria-label={t('Следующая неделя', 'Next week')}
            onClick={() => setOffset(offset - 1)}
            disabled={!offset}
          >
            <Icon name="right" />
          </button>
        </div>
      </div>
      <div className="week-hero">
        <strong>{range(start, end)}</strong>
        <small>
          {t('Сравнение с', 'Compared with')} {range(shiftDay(start, -7), shiftDay(end, -7))}
        </small>
        <div className="dots">
          {Array.from({ length: 7 }, (_, i) => days[i] ?? { key: shiftDay(start, i), logged: false }).map(
            (d) => (
              <div className={d.key > today ? 'future' : ''} key={d.key}>
                <b>{dateLabel(asDate(d.key), { weekday: 'short' })}</b>
                <span className={d.logged ? 'marked' : ''}>{asDate(d.key).getDate()}</span>
              </div>
            ),
          )}
        </div>
        <small>
          {t('Дней с едой', 'Food days')} · {days.filter((d) => d.logged).length} / {count}　
          {t('С напитками', 'Drink days')} · {days.filter((d) => d.drank).length} / {count}
        </small>
      </div>
      <div className="report-row">
        <small>{t('В среднем', 'Average')}</small>
        <small>{t('За день', 'Per day')}</small>
        <small>{t('Разница', 'Change')}</small>
      </div>
      {keys.map((k) => {
        const now = average(days, k),
          prev = average(previous, k);
        const delta = now === null || prev === null ? null : Math.round((now - prev) * 10) / 10;
        return (
          <div className="report-row" key={k}>
            <span>{labels[k]}</span>
            <b>{now === null ? '—' : number(k === 'kcal' ? Math.round(now) : now) + ' ' + units(k)}</b>
            <span>{delta === null ? '—' : (delta > 0 ? '+' : '') + number(delta) + ' ' + units(k)}</span>
          </div>
        );
      })}
      <p>
        {t(
          'Сравниваем одинаковые дни недели. Средние считаются по дням с записями еды или напитков соответственно.',
          'Matching weekdays only. Averages use days with food or drink entries respectively.',
        )}
      </p>
    </section>
  );
}
