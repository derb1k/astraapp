import { useState } from 'react';
import { mealTypes, useLocale } from '../lib/locale';
import { useStore } from '../lib/store';
import { shiftDay } from '../lib/summary';
import { Sheet } from './Tracking';
import { foodLabel } from '../data/foods';
import type { MealType } from '../lib/types';

export function CopyMeals({ date }: { date: string }) {
  const { meals, records, addBatch } = useStore();
  const { t, kcal, dateLabel, mealLabel, lang } = useLocale();
  const [show, setShow] = useState(false);
  const [source, setSource] = useState(shiftDay(date, -1));
  const [type, setType] = useState<MealType | 'all'>('all');
  const [copyDrinks, setDrinks] = useState(false);
  const [status, setStatus] = useState('');
  const items = meals.filter((m) => m.date === source && (type === 'all' || m.mealType === type));
  const drinks = records.drinks.filter((d) => d.date === source);
  const extra = type === 'all' && copyDrinks ? drinks : [];
  const label = (d: string) => dateLabel(new Date(d + 'T12:00:00'));
  return (
    <>
      <button
        className="link copy-food"
        onClick={() => {
          setShow(true);
          setStatus('');
        }}
      >
        {t('Скопировать из другого дня', 'Copy from another day')}
      </button>
      {status && !show && <small role="status">{status}</small>}
      {show && (
        <Sheet title={t('Повторить еду', 'Repeat meals')} close={() => setShow(false)}>
          <label className="field">
            {t('Из какого дня', 'From date')}
            <input type="date" value={source} onChange={(e) => setSource(e.target.value)} />
          </label>
          <div className="chips">
            {(['all', ...mealTypes] as const).map((k) => (
              <button key={k} className="chip" aria-pressed={type === k} onClick={() => setType(k)}>
                {k === 'all' ? t('Весь день', 'Whole day') : mealLabel(k)}
              </button>
            ))}
          </div>
          {items.map((m) => (
            <div className="actions" key={m.id}>
              <span>{foodLabel(m.foodId, m.name, lang)}</span>
              <b>
                {m.kcal} {kcal}
              </b>
            </div>
          ))}
          {type === 'all' && drinks.length > 0 && (
            <label className="save-favorite">
              <input type="checkbox" checked={copyDrinks} onChange={(e) => setDrinks(e.target.checked)} />
              {t('Включить напитки без КБЖУ', 'Include volume-only drinks')} · {drinks.length}
            </label>
          )}
          <p>
            {source === date
              ? t('Выбери другую дату', 'Choose another day')
              : !items.length && !extra.length
                ? t('Нет записей для копирования', 'No entries to copy')
                : t('Текущие записи сохранятся.', 'Existing entries will stay.')}
          </p>
          {status && <p role="alert">{status}</p>}
          <button
            className="primary"
            disabled={source === date || !source || (!items.length && !extra.length)}
            onClick={() => {
              const result = addBatch(
                items.map((m) => ({ entry: { ...m, date } })),
                extra.map((d) => ({ collection: 'drinks', value: { ...d, date, id: crypto.randomUUID() } })),
              );
              if (result === null) return setStatus(t('Не удалось скопировать', 'Copy failed'));
              setStatus(t('Скопировано записей', 'Entries copied') + ' · ' + (items.length + extra.length));
              setShow(false);
            }}
          >
            {t('Добавить на ', 'Add to ') + label(date)} · {items.reduce((sum, m) => sum + m.kcal, 0)} {kcal}
          </button>
        </Sheet>
      )}
    </>
  );
}
