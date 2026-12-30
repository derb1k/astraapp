import { useState, useEffect, useRef, type ReactNode } from 'react';
import { useLocale } from '../lib/locale';
import { useStore } from '../lib/store';
import { todayISO, type Measurement } from '../lib/types';
import { Icon } from './Icon';

export function Sheet({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const { t } = useLocale();
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog ref={ref} aria-label={title} onCancel={close}>
      <div className="line">
        <h2>{title}</h2>
        <button className="circle" aria-label={t('Закрыть', 'Close')} onClick={close}>
          <Icon name="close" />
        </button>
      </div>
      {children}
    </dialog>
  );
}

export function Drinks({ date }: { date: string }) {
  const { records, record } = useStore();
  const { t, dateLabel, number } = useLocale();
  const [show, setShow] = useState(false);
  const [water, setWater] = useState(true);
  const [name, setName] = useState('');
  const [ml, setMl] = useState('250');
  const [error, setError] = useState(false);
  const items = records.drinks.filter((d) => d.date === date);
  const total = items.reduce((sum, d) => sum + d.ml, 0);
  const plain = items.filter((d) => d.water).reduce((sum, d) => sum + d.ml, 0);
  const mlLabel = t('мл', 'ml');
  const title = t('Напитки', 'Drinks');
  const failure = t('Не удалось сохранить. Проверь место на устройстве.', 'Could not save. Check device storage.');
  const add = (water: boolean, amount: number) => {
    const ok = record({
      collection: 'drinks',
      value: { id: crypto.randomUUID(), date, name: water ? 'water' : name.trim(), ml: amount, water },
    });
    setError(!ok);
    if (ok) {
      setShow(false);
      setMl('250');
      setName('');
      setWater(true);
    }
  };
  return (
    <section className="card hydration">
      <div className="line">
        <h2>{title}</h2>
        <button className="link" onClick={() => setShow(true)}>
          {t('Добавить', 'Add')} <Icon name="plus" size={17} />
        </button>
      </div>
      <div className="line">
        <div>
          <div className="average" aria-live="polite">
            {number(total)} {mlLabel}
          </div>
          <small>
            {t('Из них вода', 'Plain water')} · {number(plain)} {mlLabel}
          </small>
        </div>
        <button className="water-add" onClick={() => add(true, 250)}>
          + 250 {mlLabel} {t('воды', 'water')}
        </button>
      </div>
      {error && !show && <p role="alert">{failure}</p>}
      {items.length > 0 && (
        <button className="link" onClick={() => setShow(true)}>
          {t('Записи за день', 'Daily entries')} · {items.length} <Icon name="right" size={15} />
        </button>
      )}
      {show && (
        <Sheet title={title} close={() => setShow(false)}>
          <small>
            {dateLabel(new Date(date + 'T12:00:00'))} · {total} {mlLabel}
          </small>
          <div className="choices">
            {[t('Вода', 'Water'), t('Другой напиток', 'Other drink')].map((s, i) => (
              <button
                key={i}
                className="chip"
                aria-pressed={water === (i === 0)}
                onClick={() => setWater(i === 0)}
              >
                {s}
              </button>
            ))}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              add(water, Number(ml));
            }}
          >
            {!water && (
              <label className="field">
                {t('Название напитка', 'Drink name')}
                <input
                  maxLength={100}
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={t('Например, Добрый Кола без сахара', 'For example, diet cola')}
                />
              </label>
            )}
            <label className="field">
              {t('Объём, мл', 'Volume, ml')}
              <input
                required
                type="number"
                min={1}
                max={10000}
                inputMode="numeric"
                value={ml}
                onChange={(e) => setMl(e.target.value)}
              />
            </label>
            <div className="chips">
              {[200, 250, 500, 1500].map((v) => (
                <button
                  type="button"
                  className="chip"
                  key={v}
                  aria-pressed={+ml === v}
                  onClick={() => setMl(String(v))}
                >
                  {v}
                </button>
              ))}
            </div>
            <p>
              {t(
                'Все напитки входят в общий объём. Для учёта калорий добавь напиток в дневник питания отдельно.',
                'All drinks count toward total fluid. Log drinks separately in the food diary for calories.',
              )}
            </p>
            {error && <p role="alert">{failure}</p>}
            <button className="primary" disabled={!water && !name.trim()}>
              {t('Записать напиток', 'Log drink')}
            </button>
          </form>
          {items.map((d) => (
            <div className="item" key={d.id}>
              <span>{d.water ? t('Вода', 'Water') : d.name}</span>
              <strong>
                {d.ml} {mlLabel}
              </strong>
              <button
                className="circle"
                aria-label={t('Удалить напиток', 'Delete drink')}
                onClick={() => {
                  if (window.confirm(t('Удалить напиток?', 'Delete drink?')))
                    setError(!record({ collection: 'drinks', value: d.id }));
                }}
              >
                <Icon name="close" size={16} />
              </button>
            </div>
          ))}
        </Sheet>
      )}
    </section>
  );
}

function WeightGraph({ points }: { points: Measurement[] }) {
  const { dateLabel, number, t } = useLocale();
  const values = points.map((m) => m.kg);
  const min = Math.min(...values),
    max = Math.max(...values);
  const time = (p: Measurement) => Date.parse(p.date);
  const first = time(points[0]),
    end = time(points[points.length - 1]);
  const coords = points.map((p) => ({
    x: end === first ? 160 : 14 + (292 * (time(p) - first)) / (end - first),
    y: max === min ? 61 : 104 - (86 * (p.kg - min)) / (max - min),
  }));
  const label = (d: number) =>
    dateLabel(new Date(points[d].date + 'T12:00:00'), { day: 'numeric', month: 'short', year: 'numeric' });
  return (
    <>
      <div className="line">
        <small>
          {number(min)} – {number(max)} {t('кг', 'kg')}
        </small>
        <small>{t('Последний замер за день', 'Last reading each day')}</small>
      </div>
      <svg
        className="weight-chart"
        viewBox="0 0 320 120"
        role="img"
        aria-label={t('Динамика веса', 'Weight trend')}
      >
        <path d="M14 18H306M14 61H306M14 104H306" stroke="var(--line)" strokeDasharray="4 4" />
        <polyline
          points={coords.map((c) => c.x + ',' + c.y).join(' ')}
          fill="none"
          stroke="var(--mint)"
          strokeLinejoin="round"
          strokeWidth="3"
        />
        {coords.map((p, i) => (
          <circle cx={p.x} cy={p.y} r={coords.length < 45 ? 4 : 1.5} key={i} fill="var(--accent)">
            <title>
              {label(i)} · {values[i]}
            </title>
          </circle>
        ))}
      </svg>
      <div className="line">
        <small>{label(0)}</small>
        <small>{points.length > 1 ? label(points.length - 1) : t('Первый замер', 'First reading')}</small>
      </div>
    </>
  );
}
export function Weight({ today }: { today: string }) {
  const { t, number, dateLabel } = useLocale();
  const { records, profile, saveWeight, record } = useStore();
  const [show, setShow] = useState(false);
  const [kg, setKg] = useState('');
  const [date, setDate] = useState(today);
  const [error, setError] = useState(false);
  const list = records.weights;
  const points = Array.from(new Map(list.map((m) => [m.date, m])).values());
  const unit = t('кг', 'kg');
  return (
    <section className="card weight">
      <div className="line">
        <h2>{t('Вес', 'Weight')}</h2>
        <button
          className="link"
          onClick={() => {
            setShow(true);
            setDate(today);
          }}
        >
          <Icon name="plus" size={18} />
          {t('Новый замер', 'Log weight')}
        </button>
      </div>
      <div className="average">
        {number(profile.weight)} {unit}
      </div>
      {points.length ? (
        <WeightGraph points={points} />
      ) : (
        <p>
          {t('Добавь первый замер, чтобы отслеживать изменения.', 'Log your first reading to start the chart.')}
        </p>
      )}
      {profile.previousWeight !== undefined && (
        <p>
          {t('Из прежнего профиля, без даты', 'Previous profile, date unknown')} · {number(profile.previousWeight)}{' '}
          {unit}
        </p>
      )}
      {list.length > 0 && (
        <details>
          <summary>
            {t('Все замеры', 'All measurements')} · {list.length}
          </summary>
          {[...list].reverse().map((w) => (
            <div className="item" key={w.id}>
              <span>
                {dateLabel(new Date(w.date + 'T12:00:00'), { year: 'numeric', month: 'short', day: 'numeric' })}
              </span>
              <strong>
                {number(w.kg)} {unit}
              </strong>
              <button
                aria-label={t('Удалить замер', 'Delete measurement')}
                className="circle"
                onClick={() => {
                  if (window.confirm(t('Удалить этот замер?', 'Delete this reading?')))
                    setError(!record({ collection: 'weights', value: w.id }));
                }}
              >
                <Icon name="close" size={16} />
              </button>
            </div>
          ))}
        </details>
      )}
      {error && !show && <p role="alert">{t('Не удалось изменить запись.', 'Could not update the reading.')}</p>}
      {show && (
        <Sheet title={t('Новый замер', 'Log weight')} close={() => setShow(false)}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!saveWeight(Number(kg), date)) return setError(true);
              setShow(false);
              setError(false);
              setKg('');
            }}
          >
            <label className="field">
              {t('Дата', 'Date')}
              <input
                type="date"
                min="1900-01-01"
                max={today}
                value={date}
                required
                onChange={(e) => setDate(e.target.value)}
              />
            </label>
            <label className="field">
              {t('Вес, кг', 'Weight, kg')}
              <input
                type="number"
                inputMode="decimal"
                min={25}
                max={350}
                step={0.1}
                required
                value={kg}
                placeholder={String(profile.weight)}
                onChange={(e) => setKg(e.target.value)}
              />
            </label>
            <p>
              {t(
                'Последний по дате замер обновляет вес в профиле.',
                'The most recent dated measurement updates your profile weight.',
              )}
            </p>
            {error && <small role="alert">{t('Не удалось записать вес.', 'Could not save weight.')}</small>}
            <button className="primary">{t('Сохранить замер', 'Save reading')}</button>
          </form>
        </Sheet>
      )}
    </section>
  );
}
