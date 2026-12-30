import { useEffect, useRef, useState } from 'react';
import { foodById, foodLabel } from '../data/foods';
import { portionSource, convertValues, type FoodValues, type NutritionMode } from '../lib/nutrition';
import { todayISO, type FoodItem, type MealType, type MealEntry } from '../lib/types';
import { useStore } from '../lib/store';
import { haptic } from '../lib/telegram';
import { Catalog } from '../components/Catalog';
import { mealTypes, useLocale } from '../lib/locale';
import { Icon } from '../components/Icon';
import { Dish } from '../components/Meals';

export interface AddTarget {
  date: string;
  type?: MealType;
  entry?: MealEntry;
}
interface Props {
  target: AddTarget;
  onClose: (message?: string) => void;
}
function guessMealType(): MealType {
  const hour = new Date().getHours();
  return hour < 11 ? 'breakfast' : hour < 16 ? 'lunch' : hour < 22 ? 'dinner' : 'snack';
}

export default function Add({ target, onClose }: Props) {
  const { t, dateLabel } = useLocale();
  const dialog = useRef<HTMLDialogElement>(null);
  const [picked, setPicked] = useState<FoodItem | 'manual' | null>(null);
  const editing = !!target.entry;
  const choosing = !picked && !editing;
  const title = editing
    ? t('Изменить запись', 'Edit entry')
    : choosing
      ? t('Добавить еду', 'Add food')
      : picked === 'manual'
        ? t('Своё блюдо', 'Custom food')
        : t('Порция', 'Portion');
  const [q, setQ] = useState('');
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  useEffect(() => {
    dialog.current?.scrollTo(0, 0);
  }, [choosing]);
  return (
    <dialog
      ref={dialog}
      onCancel={() => onClose()}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          onClose();
        }
      }}
      aria-labelledby="modal-title"
    >
      <div className="line">
        <h2 id="modal-title">{title}</h2>
        <button className="circle" aria-label={t('Закрыть', 'Close')} onClick={() => onClose()}>
          <Icon name="close" />
        </button>
      </div>
      {target.date !== todayISO() && (
        <p>{dateLabel(new Date(target.date + 'T12:00:00'), { day: 'numeric', month: 'long', year: 'numeric' })}</p>
      )}
      {choosing ? (
        <Catalog q={q} setQ={setQ} pick={setPicked} />
      ) : (
        <Portion
          target={target}
          onClose={onClose}
          food={picked === 'manual' ? null : picked}
          back={() => setPicked(null)}
        />
      )}
    </dialog>
  );
}

function Portion({ target, onClose, food, back }: Props & { food: FoodItem | null; back: () => void }) {
  const { lang, t, unit: gram, kcal, mealLabel, macroLabels, number } = useLocale();
  const { addMeal, removeMeal, updateMeal, meals } = useStore();
  const { entry, date } = target;
  const original = entry ?? food;
  const ml = original?.unit === 'ml';
  const unit = ml ? t('мл', 'ml') : gram;
  const source = entry?.source ?? food?.category;
  const id = entry?.foodId ?? food?.id ?? 'custom';
  const [name, setName] = useState(original?.name ?? '');
  const [manual, setManual] = useState(!original || id === 'custom');
  const [grams, setGrams] = useState(String(entry?.grams ?? food?.defaultPortion ?? 100));
  const [mealType, setMealType] = useState(entry?.mealType ?? target.type ?? guessMealType);
  const [mode, setMode] = useState<NutritionMode>('100');
  const [units, setUnits] = useState<NutritionMode>('100');
  const [error, setError] = useState('');
  const [favorite, setFavorite] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const [base, setBase] = useState<FoodValues>(() =>
    entry ? portionSource(entry, foodById.get(id)) : (food ?? { kcal: 0, protein: 0, fat: 0, carbs: 0 }),
  );
  const [draft, setDraft] = useState<{ key: keyof FoodValues; value: string } | null>(null);
  const weight = Number(grams);
  const validWeight = Number.isFinite(weight) && weight > 0 && weight <= 100000;
  const totals = convertValues(base, weight, units, 'portion');
  const inputs = convertValues(base, weight, units, mode);
  const labels = { kcal: t('Калории', 'Calories'), ...macroLabels };
  const editValue = (key: keyof FoodValues, value: number) => {
    setBase({ ...(units === mode ? base : inputs), [key]: value });
    if (!manual) setName(foodLabel(id, name, lang));
    setManual(true);
    setUnits(mode);
  };
  const failed = t('Запись не сохранена. Проверь доступ к хранилищу.', 'Not saved. Check storage permissions.');
  const submit = () => {
    if (!name.trim() || !validWeight)
      return setError(t('Укажи название и вес порции.', 'Enter a name and a valid portion weight.'));
    if (Object.values(totals).some((n) => !Number.isFinite(n) || n < 0 || n > 100000))
      return setError(t('Проверь значения КБЖУ.', 'Check the nutrition values.'));
    const now = new Date();
    const scale = units === '100' ? 1 : 100 / weight;
    const per100 = {
      kcal: base.kcal * scale,
      protein: base.protein * scale,
      fat: base.fat * scale,
      carbs: base.carbs * scale,
    };
    const values = {
      per100,
      foodId: manual ? 'custom' : id,
      source: manual ? undefined : source,
      unit: original?.unit,
      name: name.trim(),
      emoji: original?.emoji ?? '🍽️',
      grams: weight,
      ...totals,
      mealType,
      date,
      time:
        entry?.time ?? String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0'),
    };
    if (entry) {
      if (!updateMeal({ ...values, id: entry.id })) return setError(failed);
      onClose(t('Изменения сохранены', 'Changes saved'));
    } else {
      const custom =
        manual && favorite
          ? {
              collection: 'favorites' as const,
              value: {
                id: 'custom-' + crypto.randomUUID(),
                category: 'custom',
                name: values.name,
                unit: values.unit,
                emoji: values.emoji,
                defaultPortion: weight,
                ...per100,
              },
            }
          : undefined;
      const xp = addMeal(values, custom);
      if (xp === null) return setError(failed);
      onClose(t('Записано', 'Logged') + ' · ' + totals.kcal + ' ' + kcal + (xp ? ' · +' + xp + ' XP' : ''));
    }
    haptic('success');
  };
  if (entry && !meals.some((m) => m.id === entry.id))
    return <p role="alert">{t('Эту запись уже удалили.', 'This entry has already been deleted.')}</p>;
  if (entry && confirmDelete)
    return (
      <>
        <h3>{t('Удалить запись?', 'Delete entry?')}</h3>
        <p>
          {foodLabel(id, entry.name, lang)} · {entry.grams} {unit}
        </p>
        <button
          className="primary danger"
          onClick={() => {
            if (removeMeal(entry.id)) onClose(t('Запись удалена', 'Entry deleted'));
            else setError(failed);
          }}
        >
          {t('Удалить', 'Delete')}
        </button>
        <button className="secondary" onClick={() => setConfirmDelete(false)}>
          {t('Отмена', 'Cancel')}
        </button>
        {error && <p role="alert">{error}</p>}
      </>
    );
  const presets = Array.from(new Set([50, 100, entry?.grams ?? food?.defaultPortion ?? 150, 200, 300])).sort(
    (a, b) => a - b,
  );
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      noValidate
    >
      {manual ? (
        <label className="field">
          {t('Название блюда', 'Food name')}
          <input
            maxLength={300}
            placeholder={t('Например, овсянка с молоком', 'For example, oatmeal with milk')}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
      ) : (
        <div className="detail">
          <Dish id={id} emoji={original?.emoji ?? '🍽️'} />
          <h2>{foodLabel(id, name, lang)}</h2>
          {source && (
            <small>
              {source === 'recipe'
                ? t('Свой рецепт', 'Recipe')
                : source === 'custom'
                  ? t('Свой продукт', 'Custom food')
                  : source}
              {id.startsWith('off-') ? ' · ' + id.slice(4) : ''}
            </small>
          )}
          {id.startsWith('off-') && (
            <small>{t('Сверь КБЖУ и единицы с этикеткой.', 'Check nutrition and units against the label.')}</small>
          )}
        </div>
      )}
      <div className="choices">
        {mealTypes.map((k) => (
          <button
            key={k}
            type="button"
            className="chip"
            aria-pressed={mealType === k}
            onClick={() => setMealType(k)}
          >
            {mealLabel(k)}
          </button>
        ))}
      </div>
      <div className="quantity">
        <button
          type="button"
          className="circle glass"
          aria-label={'−25 ' + unit}
          onClick={() => setGrams(String(Math.max(1, weight - 25)))}
        >
          <Icon name="minus" />
        </button>
        <label>
          <input
            id="grams"
            aria-label={t('Порция, ', 'Portion, ') + unit}
            type="number"
            inputMode="numeric"
            min={1}
            max={100000}
            value={grams}
            onChange={(e) => setGrams(e.target.value)}
          />{' '}
          {unit}
        </label>
        <button
          type="button"
          className="circle glass"
          aria-label={'+25 ' + unit}
          onClick={() => setGrams(String(Math.min(100000, weight + 25)))}
        >
          <Icon name="plus" />
        </button>
      </div>
      <input
        className="slider"
        type="range"
        min={1}
        max={Math.max(500, weight, ...presets)}
        value={weight}
        aria-label={t('Вес порции', 'Portion weight')}
        onChange={(e) => setGrams(e.target.value)}
      />
      <div className="chips presets">
        {presets.map((v) => (
          <button
            type="button"
            className="chip"
            key={v}
            aria-pressed={weight === v}
            onClick={() => setGrams(String(v))}
          >
            {v} {unit}
          </button>
        ))}
      </div>
      <details open={manual}>
        <summary>{t('Изменить КБЖУ', 'Edit nutrition')}</summary>
        <label className="field">
          {t('Значения', 'Values')}
          <select value={mode} onChange={(e) => setMode(e.target.value as NutritionMode)}>
            <option value="100">{t('На 100 ', 'Per 100 ') + unit}</option>
            <option value="portion">{t('На всю порцию', 'Per portion')}</option>
          </select>
        </label>
        <div className="grid4">
          {(Object.keys(labels) as (keyof FoodValues)[]).map((key) => (
            <label key={key} className="field">
              {labels[key]}
              <input
                type="number"
                inputMode="decimal"
                min={0}
                step="any"
                value={draft?.key === key ? draft.value : inputs[key] || ''}
                placeholder="0"
                onChange={(e) => {
                  setDraft({ key, value: e.target.value });
                  editValue(key, Number(e.target.value));
                }}
                onBlur={() => setDraft(null)}
              />
            </label>
          ))}
        </div>
      </details>
      <div className="breakdown preview-macros">
        {(Object.keys(labels) as (keyof FoodValues)[]).map((key) => (
          <small key={key}>
            {key === 'kcal' ? kcal : labels[key]}
            <b>
              {validWeight ? number(totals[key]) : '—'}
              {key !== 'kcal' && ' ' + gram}
            </b>
          </small>
        ))}
      </div>
      {error && <p role="alert">{error}</p>}
      {manual && !entry && (
        <label className="save-favorite">
          <input type="checkbox" checked={favorite} onChange={(e) => setFavorite(e.target.checked)} />
          {t('Сохранить в избранное', 'Save to favorites')}
        </label>
      )}
      <button type="submit" className="primary">
        <Icon name="check" />
        {entry ? t('Сохранить', 'Save') : t('Записать в дневник', 'Add to diary')}
      </button>
      {entry ? (
        <button type="button" className="secondary remove" onClick={() => setConfirmDelete(true)}>
          {t('Удалить запись', 'Delete entry')}
        </button>
      ) : (
        <button type="button" className="secondary" onClick={back}>
          {t('Назад к поиску', 'Back to search')}
        </button>
      )}
    </form>
  );
}
