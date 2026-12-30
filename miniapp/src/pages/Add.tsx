import { useEffect, useMemo, useRef, useState } from 'react';
import { foodById, foodLabel, searchFoods } from '../data/foods';
import { portionSource, convertValues, type FoodValues, type NutritionMode } from '../lib/nutrition';
import { todayISO, type FoodItem, type MealType, type MealEntry } from '../lib/types';
import { useStore } from '../lib/store';
import { haptic } from '../lib/telegram';
import { searchOFFDebounced, cancelOFFSearch } from '../lib/api';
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

function Catalog({
  pick,
  q,
  setQ,
}: {
  pick: (f: FoodItem | 'manual') => void;
  q: string;
  setQ: (value: string) => void;
}) {
  const { t, lang, unit, kcal } = useLocale();
  const { meals } = useStore();
  const results = useMemo(() => searchFoods(q), [q]);
  // расширенная база: магазинные товары из Open Food Facts (через сервер-прокси)
  const [offItems, setOffItems] = useState<FoodItem[]>([]);
  const [offLoading, setOffLoading] = useState(false);
  const [offFailed, setOffFailed] = useState(false);

  // единый смешанный список: локальный каталог + магазинные товары (без дублей)
  const mergedResults = useMemo(() => {
    const seen = new Set(results.map((f) => f.name.toLowerCase().trim()));
    const extra = offItems.filter((f) => !seen.has(f.name.toLowerCase().trim()));
    return [...results, ...extra];
  }, [results, offItems]);

  useEffect(() => {
    let current = true;
    const search = q.trim().length >= 2;
    setOffItems([]);
    setOffFailed(false);
    setOffLoading(search);
    if (search)
      searchOFFDebounced(q, (items, failed) => {
        if (!current) return;
        setOffItems(items);
        setOffFailed(failed);
        setOffLoading(false);
      });
    return () => {
      current = false;
      cancelOFFSearch();
    };
  }, [q]);

  const recent = useMemo(() => {
    const ids = new Set(
      [...meals]
        .reverse()
        .map((m) => m.foodId)
        .filter((id) => foodById.has(id)),
    );
    return [...ids].slice(0, 5).map((id) => foodById.get(id)!);
  }, [meals]);
  const row = (f: FoodItem) => (
    <button
      key={f.id}
      className="item"
      onClick={() => {
        haptic('light');
        pick(f);
      }}
    >
      <Dish id={f.id} emoji={f.emoji} />
      <span className="meal-info">
        <b className="meal-name">{foodLabel(f.id, f.name, lang)}</b>
        <small>
          {f.kcal} {kcal} / 100 {unit}
        </small>
      </span>
      <Icon name="plus" size={20} />
    </button>
  );
  return (
    <>
      <label className="searchbox">
        <Icon name="search" />
        <input
          className="search"
          type="search"
          placeholder={t('Найти блюдо', 'Find food')}
          aria-label={t('Поиск', 'Search')}
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </label>
      <button className="link" onClick={() => pick('manual')}>
        <Icon name="edit" size={18} />
        {t('Ввести блюдо вручную', 'Enter food manually')}
      </button>
      {!q && recent.length > 0 && (
        <>
          <h3>{t('Недавние', 'Recent')}</h3>
          {recent.map(row)}
        </>
      )}
      <h3>{t('Каталог', 'Foods')}</h3>
      <small role="status">
        {offLoading
          ? t('Ищем в Open Food Facts…', 'Searching Open Food Facts…')
          : offFailed
            ? t('Внешний поиск временно недоступен.', 'External search is temporarily unavailable.')
            : offItems.length > 0
              ? t('Включая Open Food Facts', 'Includes Open Food Facts')
              : null}
      </small>
      {mergedResults.filter((f) => q || !recent.includes(f)).map(row)}
      {!mergedResults.length && !offLoading && (
        <p>
          {t(
            'Ничего не найдено. Попробуй другое название или ручной ввод.',
            'No results. Try a different name or add it manually.',
          )}
        </p>
      )}
    </>
  );
}

function Portion({ target, onClose, food, back }: Props & { food: FoodItem | null; back: () => void }) {
  const { lang, t, unit, kcal, mealLabel, macroLabels, number } = useLocale();
  const { addMeal, removeMeal, updateMeal, meals } = useStore();
  const { entry, date } = target;
  const original = entry ?? food;
  const id = entry?.foodId ?? food?.id ?? 'custom';
  const [name, setName] = useState(original?.name ?? '');
  const [manual, setManual] = useState(!original || id === 'custom');
  const [grams, setGrams] = useState(String(entry?.grams ?? food?.defaultPortion ?? 100));
  const [mealType, setMealType] = useState(entry?.mealType ?? target.type ?? guessMealType);
  const [mode, setMode] = useState<NutritionMode>('100');
  const [units, setUnits] = useState<NutritionMode>('100');
  const [error, setError] = useState('');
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
    const values = {
      foodId: manual ? 'custom' : id,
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
      const xp = addMeal(values);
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
            placeholder={t('Например, овсянка с молоком', 'For example, oatmeal with milk')}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
      ) : (
        <div className="detail">
          <Dish id={id} emoji={original?.emoji ?? '🍽️'} />
          <h2>{foodLabel(id, name, lang)}</h2>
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
            aria-label={t('Порция, г', 'Portion, g')}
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
            <option value="100">{t('На 100 г продукта', 'Per 100 g')}</option>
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
              {key !== 'kcal' && ' ' + unit}
            </b>
          </small>
        ))}
      </div>
      {error && <p role="alert">{error}</p>}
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
