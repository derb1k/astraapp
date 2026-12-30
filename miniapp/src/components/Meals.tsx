import { foodLabel } from '../data/foods';
import { useLocale } from '../lib/locale';
import type { MealEntry } from '../lib/types';
import type { AddTarget } from '../pages/Add';
import { Icon } from './Icon';

const pictures: Record<string, number> = {
  oatmeal: 0,
  'oatmeal-milk': 0,
  caesar: 1,
  apple: 2,
  banana: 3,
  'coffee-milk': 5,
};
export function Dish({ id, emoji }: { id: string; emoji: string }) {
  const index = pictures[id];
  return typeof index === 'number' ? (
    <span
      aria-hidden
      className="dish"
      style={{ backgroundPosition: (index % 3) * 50 + '% ' + Math.floor(index / 3) * 50 + '%' }}
    />
  ) : (
    <span aria-hidden className="food-icon">
      {emoji || '🍽️'}
    </span>
  );
}

export function Meals({ entries, open }: { entries: MealEntry[]; open: (target: AddTarget) => void }) {
  const { t, mealLabel, unit, kcal, lang, number } = useLocale();
  if (!entries.length)
    return (
      <div className="empty">
        <Icon name="book" size={30} />
        {t('Пока нет записей', 'No entries yet')}
      </div>
    );
  return (
    <>
      {[...entries]
        .sort((a, b) => a.time.localeCompare(b.time))
        .map((m) => (
          <button key={m.id} className="item meal-row" onClick={() => open({ date: m.date, entry: m })}>
            <Dish id={m.foodId} emoji={m.emoji} />
            <span className="meal-info">
              <b>{foodLabel(m.foodId, m.name, lang)}</b>
              <small>
                {m.time} · {mealLabel(m.mealType)} · {number(m.grams)} {m.unit === 'ml' ? t('мл', 'ml') : unit}
              </small>
            </span>
            <strong>
              {number(m.kcal)} <span>{kcal}</span>
            </strong>
            <Icon name="right" size={17} />
          </button>
        ))}
    </>
  );
}
