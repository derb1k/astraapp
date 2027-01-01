import { useEffect, useRef, useState } from 'react';
import { foodById, foodLabel } from '../data/foods';
import { portionSource, convertValues, type FoodValues, type NutritionMode } from '../lib/nutrition';
import { todayISO, type FoodItem, type MealType, type MealEntry } from '../lib/types';
import { useStore, type DraftMeal } from '../lib/store';
import { haptic } from '../lib/telegram';
import { FoodNavigation, useFoodDraft, useFoodExit } from '../components/FoodExit';
import { DrinkPreview } from '../components/DrinkPreview';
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
  const { t, dateLabel, mealLabel } = useLocale();
  const dialog = useRef<HTMLDialogElement>(null);
  const { addBatch, record } = useStore();
  const [batch, setBatch] = useState<DraftMeal[]>([]);
  const [error, setError] = useState(false);
  const exit = useFoodExit(batch.length > 0, onClose);
  const finish = (items: DraftMeal[]) => {
    const xp = addBatch(items);
    if (xp === null) {
      setError(true);
      return false;
    }
    onClose(
      t('Записано', 'Logged') +
        ' · ' +
        items.reduce((sum, i) => sum + i.entry.kcal, 0) +
        ' ' +
        t('ккал', 'kcal') +
        (xp ? ' · +' + xp + ' XP' : ''),
    );
    return true;
  };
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
    <FoodNavigation.Provider value={exit.nav}>
      <dialog
        ref={dialog}
        onCancel={(e) => {
          e.preventDefault();
          exit.goBack();
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            exit.goBack();
          }
        }}
        aria-labelledby="modal-title"
      >
        <div className="line">
          <h2 id="modal-title">{title}</h2>
          <button className="circle" aria-label={t('Закрыть', 'Close')} onClick={exit.close}>
            <Icon name="close" />
          </button>
        </div>
        {target.date !== todayISO() && (
          <p>
            {dateLabel(new Date(target.date + 'T12:00:00'), {
              day: 'numeric',
              month: 'long',
              year: 'numeric',
            })}
          </p>
        )}
        {batch.length > 0 && (
          <div className="basket">
            <b>
              {t('Выбрано', 'Selected')} · {batch.length}
            </b>
            {batch.map(({ entry }, i) => (
              <div className="actions" key={i}>
                <span>
                  {mealLabel(entry.mealType)} · {entry.name} · {entry.grams}{' '}
                  {entry.unit === 'ml' ? t('мл', 'ml') : t('г', 'g')}
                </span>
                <button
                  type="button"
                  aria-label={t('Убрать продукт', 'Remove food')}
                  onClick={() => setBatch(batch.filter((_, j) => j !== i))}
                >
                  <Icon name="close" />
                </button>
              </div>
            ))}
            {choosing && !exit.changed && (
              <button className="primary" onClick={() => finish(batch)}>
                {t('Записать всё', 'Log all')} · {batch.reduce((a, i) => a + i.entry.kcal, 0)}{' '}
                {t('ккал', 'kcal')}
              </button>
            )}
          </div>
        )}
        {error && <p role="alert">{t('Не удалось записать продукты', 'Could not save foods')}</p>}
        {choosing ? (
          <Catalog
            q={q}
            setQ={setQ}
            pick={setPicked}
            addWater={
              batch.length
                ? undefined
                : () => {
                    const value = {
                      id: crypto.randomUUID(),
                      date: target.date,
                      name: 'water',
                      ml: 250,
                      water: true,
                    };
                    if (record({ collection: 'drinks', value }))
                      onClose(t('Записано 250 мл воды', 'Logged 250 ml of water'));
                    else setError(true);
                  }
            }
          />
        ) : (
          <Portion
            batch={batch}
            submitItem={(item, more) => {
              if (!more) return finish([...batch, item]);
              setBatch([...batch, item]);
              setQ('');
              setPicked(null);
              return true;
            }}
            target={batch.length ? { ...target, type: batch[batch.length - 1].entry.mealType } : target}
            onClose={onClose}
            food={picked === 'manual' ? null : picked}
            back={() => setPicked(null)}
          />
        )}
      </dialog>
      {exit.prompt}
    </FoodNavigation.Provider>
  );
}

function Portion({
  target,
  onClose,
  food,
  back,
  submitItem,
  batch,
}: Props & {
  submitItem: (item: DraftMeal, more: boolean) => boolean;
  batch: DraftMeal[];
  food: FoodItem | null;
  back: () => void;
}) {
  const { lang, t, unit: gram, kcal, mealLabel, macroLabels, number } = useLocale();
  const { removeMeal, updateMeal, meals } = useStore();
  const { entry, date } = target;
  const count = batch.length;
  const original = entry ?? food;
  const ml = original?.unit === 'ml';
  const [beverage, setBeverage] = useState(entry ? !!entry.beverage : (food?.beverage ?? true));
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
  const [measureOpen, setMeasureOpen] = useState(false);
  const [favorite, setFavorite] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const [base, setBase] = useState<FoodValues>(() =>
    entry ? portionSource(entry, foodById.get(id)) : (food ?? { kcal: 0, protein: 0, fat: 0, carbs: 0 }),
  );
  // Zero on a label is a value. A blank manual field has no value yet.
  const [missing, setMissing] = useState<Set<keyof FoodValues>>(
    () => new Set(original ? [] : ['kcal', 'protein', 'fat', 'carbs']),
  );
  const [showMissing, setShowMissing] = useState(false);
  const [draft, setDraft] = useState<{ key: keyof FoodValues; value: string } | null>(null);
  const initial = useRef({ name, grams, mealType, beverage, base });
  const changed =
    name !== initial.current.name ||
    grams !== initial.current.grams ||
    mealType !== initial.current.mealType ||
    beverage !== initial.current.beverage ||
    base !== initial.current.base ||
    measureOpen ||
    favorite;
  const cancel = useFoodDraft(
    changed,
    entry ? undefined : back,
    confirmDelete ? () => setConfirmDelete(false) : undefined,
  );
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
  const failed = t(
    'Запись не сохранена. Проверь доступ к хранилищу.',
    'Not saved. Check storage permissions.',
  );
  const submit = (more = false) => {
    if (measureOpen)
      return setError(
        t(
          'Примени меру или нажми на неё ещё раз, чтобы вернуться к обычной порции.',
          'Apply the measure or tap it again to return to the original portion.',
        ),
      );
    if (!name.trim() || !validWeight)
      return setError(t('Укажи название и вес порции.', 'Enter a name and a valid portion weight.'));
    if (missing.size) {
      setShowMissing(true);
      setError('');
      return;
    }
    if (
      (Object.keys(labels) as (keyof FoodValues)[]).some((k) => !Number.isFinite(base[k]) || base[k] < 0) ||
      Object.values(totals).some((n) => !Number.isFinite(n) || n < 0 || n > 100000)
    )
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
      beverage: ml ? beverage : undefined,
      name: name.trim(),
      emoji: original?.emoji ?? '🍽️',
      grams: weight,
      ...totals,
      mealType,
      date,
      time:
        entry?.time ??
        String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0'),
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
                beverage: values.beverage,
                name: values.name,
                unit: values.unit,
                emoji: values.emoji,
                defaultPortion: weight,
                ...per100,
              },
            }
          : undefined;
      if (custom) {
        values.foodId = custom.value.id;
        values.source = custom.value.category;
      }
      if (!submitItem({ entry: values, extra: custom ? [custom] : [] }, more)) return setError(failed);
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
          {original?.name?.includes('(США)') && source?.includes('USDA') && (
            <small>
              {t(
                'Данные для США. Состав местного продукта может отличаться.',
                'US reference. The product in your region may differ.',
              )}
            </small>
          )}
          {id.startsWith('off-') && (
            <small>
              {t('Сверь КБЖУ и единицы с этикеткой.', 'Check nutrition and units against the label.')}
            </small>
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
      {ml && (
        <label className="save-favorite">
          <input type="checkbox" checked={beverage} onChange={(e) => setBeverage(e.target.checked)} />
          {t('Учитывать в напитках', 'Count as a drink')}
        </label>
      )}
      {ml && validWeight && (
        <DrinkPreview change={(beverage ? weight : 0) - (entry?.beverage ? entry.grams : 0)} />
      )}
      <Measures
        ml={ml}
        unit={unit}
        open={(value) => {
          setMeasureOpen(value);
          setError('');
        }}
        apply={(value) => setGrams(String(value))}
      />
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
                value={draft?.key === key ? draft.value : missing.has(key) ? '' : inputs[key]}
                placeholder="—"
                aria-invalid={showMissing && missing.has(key)}
                onChange={(e) => {
                  const value = e.target.value;
                  setDraft({ key, value });
                  setMissing((previous) => {
                    const next = new Set(previous);
                    if (value === '') next.add(key);
                    else next.delete(key);
                    return next;
                  });
                  editValue(key, Number(value));
                }}
                onBlur={() => setDraft(null)}
              />
              {showMissing && missing.has(key) && <small>{t('Заполни', 'Required')}</small>}
            </label>
          ))}
        </div>
      </details>
      {showMissing && missing.size > 0 && (
        <p role="alert">
          {t(
            'Заполни все четыре значения КБЖУ. Если на этикетке ноль, введи 0.',
            'Enter all four nutrition values. If the label shows zero, enter 0.',
          )}
        </p>
      )}
      <div className="breakdown preview-macros">
        {(Object.keys(labels) as (keyof FoodValues)[]).map((key) => (
          <small key={key}>
            {key === 'kcal' ? kcal : labels[key]}
            <b>
              {validWeight && !missing.has(key) ? number(totals[key]) : '—'}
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
      {count > 0 && validWeight && !missing.size && (
        <div className="batch-preview" aria-live="polite">
          {[...new Set([...batch.map((i) => i.entry.mealType), mealType])].map(mealLabel).join(' + ')}
          {' · '}
          {t('Продуктов', 'Items')} {count + 1}
          {' · '}
          {number(batch.reduce((sum, i) => sum + i.entry.kcal, totals.kcal))} {kcal}
        </div>
      )}
      <button type="submit" className="primary">
        <Icon name="check" />
        {entry
          ? t('Сохранить', 'Save')
          : count
            ? t('Записать всё', 'Log all') + ' · ' + (count + 1)
            : t('Записать в дневник', 'Add to diary')}
      </button>
      {!entry && (
        <button type="button" className="secondary more-food" onClick={() => submit(true)}>
          + {t('Ещё продукт', 'Add another food')}
        </button>
      )}
      {entry ? (
        <button type="button" className="secondary remove" onClick={() => setConfirmDelete(true)}>
          {t('Удалить запись', 'Delete entry')}
        </button>
      ) : (
        <button type="button" className="secondary" onClick={cancel}>
          {t('Назад к поиску', 'Back to search')}
        </button>
      )}
    </form>
  );
}

function Measures({
  ml,
  unit,
  apply,
  open,
}: {
  open: (active: boolean) => void;
  ml: boolean;
  unit: string;
  apply: (value: number) => void;
}) {
  const { t, number } = useLocale();
  const [mode, setMode] = useState(-1);
  const [count, setCount] = useState('1');
  const [size, setSize] = useState('');
  const total = Math.round(Number(count) * Number(size) * 100) / 100;
  return (
    <>
      <div className="chips measure">
        {[t('Штуки', 'Pieces'), t('Ст. ложки', 'Tbsp'), t('Стаканы', 'Glasses')].map((s, i) => (
          <button
            type="button"
            key={s}
            className="chip"
            aria-pressed={mode === i}
            onClick={() => {
              open(mode !== i);
              setMode(mode === i ? -1 : i);
              setSize(ml && i ? String(i === 1 ? 15 : 250) : '');
            }}
          >
            {s}
          </button>
        ))}
      </div>
      {mode >= 0 && (
        <div className="basket">
          <div className="field-row">
            <label className="field">
              {t('Количество', 'Count')}
              <input
                type="number"
                step="any"
                inputMode="decimal"
                value={count}
                onChange={(e) => setCount(e.target.value)}
              />
            </label>
            <label className="field">
              {t('Одна мера, ', 'Per unit, ') + unit}
              <input
                type="number"
                step="any"
                inputMode="decimal"
                value={size}
                onChange={(e) => setSize(e.target.value)}
              />
            </label>
          </div>
          <small>
            {t('Укажи размер одной меры для этого продукта.', 'Enter the size of one unit of this food.')}
          </small>
          <button
            type="button"
            className="link"
            disabled={!(+size > 0 && +count > 0 && total > 0 && total <= 100000)}
            onClick={() => {
              apply(total);
              open(false);
              setMode(-1);
            }}
          >
            {t('Применить', 'Apply')} · {number(total)} {unit}
          </button>
        </div>
      )}
    </>
  );
}
