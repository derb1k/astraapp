import { useEffect, useMemo, useState } from 'react';
import { foodLabel, searchFoods } from '../data/foods';
import { useStore } from '../lib/store';
import { diaryFoods, libraryFoods, matchFoods, findSavedCode } from '../lib/food-library';
import { alternateBrand, rankFoods } from '../../server/src/shared/food-search';
import { useLocale } from '../lib/locale';
import { lookupFoods } from '../lib/api';
import { validBarcode } from '../../server/src/shared/barcode';
import { recipeFood, validRecipe } from '../../server/src/shared/records';
import type { FoodItem, Recipe, Ingredient } from '../lib/types';
import { Icon } from './Icon';
import { Dish } from './Meals';
import { PersonalFood } from './PersonalFood';
import { useFoodDraft } from './FoodExit';
import { Scanner } from './Scanner';

function useSearch(query: string) {
  const [active, setActive] = useState('');
  const [ref, setRef] = useState<FoodItem[]>([]);
  const [extra, setExtra] = useState<FoodItem[]>([]);
  const [status, setStatus] = useState('');
  const q = query.trim();
  const code = /^[\d\s-]+$/.test(q) ? q.replace(/\D/g, '') : '';
  useEffect(() => {
    setActive(q);
    setRef([]);
    setExtra([]);
    setStatus('');
    if (code && !validBarcode(code)) {
      setStatus('invalid');
      return;
    }
    if (q.length < 2 || import.meta.env.MODE === 'standalone') return;
    const ctrl = new AbortController();
    const { signal } = ctrl;
    setStatus('loading');
    const timeout = setTimeout(
      () => {
        if (!code)
          void lookupFoods('search', q, signal)
            .then((r) => {
              if (!signal.aborted) setRef(r.items);
            })
            .catch(() => {});
        void lookupFoods(code ? 'code' : 'off', code || q, signal)
          .then((r) => {
            if (signal.aborted) return;
            setExtra(r.items);
            setStatus(r.reason ?? '');
          })
          .catch(() => {
            if (!signal.aborted) setStatus('unavailable');
          });
      },
      code ? 50 : 650,
    );
    return () => {
      clearTimeout(timeout);
      ctrl.abort();
    };
  }, [q, code]);
  const items = new Map<string, FoodItem>();
  if (active !== q) return { items: code ? [] : searchFoods(q), status: 'loading' };
  if (code) return { items: extra, status };
  for (const f of [...searchFoods(q), ...ref, ...extra]) items.set(f.id, f);
  return { items: [...items.values()], status };
}

type CatalogProps = {
  addWater?: () => void;
  pick: (food: FoodItem | 'manual') => void;
  q: string;
  setQ: (value: string) => void;
};
export function Catalog({ pick, q, setQ, addWater }: CatalogProps) {
  const { t } = useLocale();
  const [tab, setTab] = useState(0);
  const [edit, setEdit] = useState<Recipe | 'new' | null>(null);
  if (edit)
    return (
      <RecipeEditor
        original={edit === 'new' ? undefined : edit}
        close={() => {
          setQ('');
          setTab(2);
          setEdit(null);
        }}
      />
    );
  return (
    <>
      <Search
        addWater={addWater}
        initialTab={tab}
        q={q}
        setQ={setQ}
        select={pick}
        edit={setEdit}
        manual={() => pick('manual')}
      />
      <p className="credits">
        Food nutrition data from{' '}
        <a href="https://tempolife.app" target="_blank" rel="noreferrer">
          TempoLife
        </a>
        ,{' '}
        <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">
          CC BY 4.0
        </a>{' '}
        · USDA SR Legacy ·{' '}
        <a href="https://world.openfoodfacts.org/data" target="_blank" rel="noreferrer">
          Open Food Facts (ODbL)
        </a>
        .{' '}
        {t(
          'Часть названий переведена. Сверяй значения с упаковкой.',
          'Some names translated. Check values against the label.',
        )}
      </p>
    </>
  );
}

function Search({
  q,
  setQ,
  select,
  edit,
  manual,
  addWater,
  initialTab = 0,
}: {
  addWater?: () => void;
  initialTab?: number;
  q: string;
  setQ: (v: string) => void;
  select: (f: FoodItem) => void;
  edit?: (r: Recipe | 'new') => void;
  manual?: () => void;
}) {
  const { records, record, meals } = useStore();
  const { t, lang, unit, kcal, number } = useLocale();
  const [tab, setTab] = useState(initialTab);
  const [scan, setScan] = useState(false);
  const [error, setError] = useState(false);
  const code = q.replace(/[\s-]/g, '');
  const isCode = validBarcode(code);
  const history = useMemo(() => diaryFoods(meals), [meals]);
  const library = useMemo(() => libraryFoods(records, history), [records, history]);
  const savedPack = isCode ? findSavedCode(records.favorites, code) : undefined;
  const previous = isCode ? findSavedCode(history, code) : undefined;
  const products = records.products;
  const own = isCode ? findSavedCode(products, code) : undefined;
  const stored = own ?? savedPack ?? previous;
  const { items, status } = useSearch(tab === 0 && !stored ? q : '');
  const [personal, setPersonal] = useState<FoodItem | 'new' | null>(null);
  const [limit, setLimit] = useState(24);
  useEffect(() => setLimit(24), [q, tab]);
  const text = q.trim();
  const byName = personal === 'new' && tab === 0 && !!text && !isCode;
  if (personal)
    return (
      <PersonalFood
        initial={personal === 'new' ? undefined : personal}
        code={isCode ? code : ''}
        suggestedName={byName ? text : undefined}
        close={(created) => {
          setPersonal(null);
          if (byName) {
            if (created) select(created);
            return;
          }
          setQ('');
          setTab(3);
          setScan(false);
        }}
      />
    );
  const recipes = records.recipes.map(recipeFood);
  const recent = history.slice(0, 4);
  const recentIds = new Set(recent.map((f) => f.id));
  const owned = new Map<string, FoodItem>();
  if (tab === 0 && text && !isCode) {
    for (const f of rankFoods(text, library)) owned.set(f.id, f);
  }
  // A similar package with a different percentage or sugar claim should
  // not be offered as a match, even if returned by a broad external query.
  const combined = [...owned.values(), ...items.filter((f) => !owned.has(f.id))];
  const results = stored
    ? [stored]
    : !text
      ? items.filter((f) => !recentIds.has(f.id))
      : isCode
        ? items
        : matchFoods(text, combined);
  const list =
    tab === 0
      ? results
      : tab === 1
        ? records.favorites.map((f) => recipes.find((r) => r.id === f.id) ?? f)
        : tab === 3
          ? isCode
            ? own
              ? [own]
              : []
            : matchFoods(text, products)
          : recipes;
  const water = !!addWater && /^(вода|water)$/i.test(text);
  const emptySearch =
    tab === 0 && !!text && !isCode && !water && !list.length && status !== 'loading' && status !== 'invalid';
  const alternate =
    emptySearch && import.meta.env.MODE !== 'standalone' && status !== 'limited' && status !== 'unavailable'
      ? alternateBrand(text)
      : undefined;
  const statusLabel: Record<string, string> = {
    limited: t(
      'Поиск по упаковкам занят. Попробуй через минуту.',
      'Packaged food search is busy. Retry in a minute.',
    ),
    invalid: t('Проверь цифры и контрольную сумму штрихкода.', 'Check barcode digits and checksum.'),
    incomplete: t(
      'В базе нет полных КБЖУ. Введи их с упаковки.',
      'Incomplete nutrition. Enter values from the label.',
    ),
    missing: t('Штрихкод не найден.', 'Barcode not found.'),
    unavailable: t('Open Food Facts временно недоступен.', 'Open Food Facts is unavailable.'),
    loading: t('Поиск в Open Food Facts…', 'Searching Open Food Facts…'),
  };
  const changeTab = (i: number) => {
    setTab(i);
    setQ('');
    setScan(false);
  };
  const row = (f: FoodItem, fromDiary = false) => {
    const favorite = records.favorites.some((x) => x.id === f.id);
    const recipe = records.recipes.find((x) => x.id === f.id);
    const ml = f.unit === 'ml';
    return (
      <div key={f.id} className="result">
        <button type="button" className="item" disabled={!edit && ml} onClick={() => select(f)}>
          <Dish id={f.id} emoji={f.emoji} />
          <span className="meal-info">
            <b className="meal-name">{foodLabel(f.id, f.name, lang)}</b>
            <small>
              {number(f.kcal)} {kcal} / 100 {ml ? t('мл', 'ml') : unit}
            </small>
            <small>
              {fromDiary
                ? t('Последняя порция', 'Last serving') +
                  ' · ' +
                  number(f.defaultPortion) +
                  ' ' +
                  (ml ? t('мл', 'ml') : unit)
                : recipe
                  ? t('Свой рецепт', 'Recipe')
                  : f.category === 'custom'
                    ? t('Свой продукт', 'Custom food')
                    : f.category}
              {!edit && ml ? t(' · нужен вес в граммах', ' · requires grams') : ''}
            </small>
          </span>
        </button>
        {tab === 3 && (
          <button
            type="button"
            aria-label={t('Изменить продукт', 'Edit food')}
            onClick={() => setPersonal(f)}
          >
            <Icon name="edit" size={18} />
          </button>
        )}
        {recipe && edit && (
          <button type="button" aria-label={t('Изменить рецепт', 'Edit recipe')} onClick={() => edit(recipe)}>
            <Icon name="edit" size={18} />
          </button>
        )}
        <button
          type="button"
          className="favorite"
          aria-label={favorite ? t('Удалить из избранного', 'Unfavorite') : t('В избранное', 'Favorite')}
          aria-pressed={favorite}
          onClick={() => setError(!record({ collection: 'favorites', value: favorite ? f.id : f }))}
        >
          <Icon name="heart" size={19} />
        </button>
      </div>
    );
  };
  return (
    <>
      <div className="choices library">
        {[
          t('Поиск', 'Search'),
          t('Избранное', 'Favorites'),
          ...(edit ? [t('Рецепты', 'Recipes'), t('Мои', 'My foods')] : []),
        ].map((title, i) => (
          <button
            type="button"
            key={i}
            className="chip"
            aria-pressed={tab === i}
            onClick={() => changeTab(i)}
          >
            {title}
          </button>
        ))}
      </div>
      {tab === 3 && (
        <>
          <label className="searchbox">
            <Icon name="search" size={18} />
            <input
              type="search"
              value={q}
              placeholder={t('Мои продукты', 'My foods')}
              onChange={(e) => setQ(e.target.value)}
            />
          </label>
          <button className="link" onClick={() => setPersonal('new')}>
            + {t('Создать продукт', 'Create food')}
          </button>
        </>
      )}
      {tab === 0 && (
        <>
          <div className="lookup">
            <label className="searchbox">
              <Icon name="search" size={18} />
              <input
                type="search"
                maxLength={100}
                className="search"
                placeholder={t('Продукт или штрихкод', 'Food or barcode')}
                aria-label={t('Поиск', 'Search')}
                value={q}
                onChange={(e) => {
                  setQ(e.target.value);
                  setScan(false);
                }}
              />
            </label>
            <button
              type="button"
              className="barcode"
              aria-label={t('Сканировать штрихкод', 'Scan barcode')}
              onClick={() => setScan(!scan)}
            >
              <svg width="26" height="22" viewBox="0 0 26 22" stroke="currentColor">
                <path strokeWidth="2" d="M2 2v18M6 2v16M15 2v16M24 2v18" />
                <path strokeWidth="4" d="M10 2v16M19 2v16" />
              </svg>
            </button>
          </div>
          {scan && (
            <Scanner
              close={() => setScan(false)}
              found={(code) => {
                setQ(code);
                setScan(false);
              }}
            />
          )}
          {stored && !own && (
            <small>
              {savedPack
                ? t('Из избранного. Сверь значения с упаковкой.', 'From favorites. Check against the label.')
                : t('Из дневника. Сверь значения с упаковкой.', 'From the diary. Check against the label.')}
            </small>
          )}
          {edit && isCode && !own && (
            <button className="link" onClick={() => setPersonal('new')}>
              + {t('Сохранить продукт с этим кодом', 'Save food with this barcode')}
            </button>
          )}
          {water && (
            <button type="button" className="secondary" onClick={addWater}>
              {t('Записать 250 мл воды', 'Log 250 ml of water')}
            </button>
          )}
          {manual && (
            <button className="link" onClick={manual}>
              <Icon name="edit" size={18} />
              {t('Ввести блюдо вручную', 'Enter food manually')}
            </button>
          )}
          {!text && recent.length > 0 && (
            <>
              <h3>{t('Недавние', 'Recent')}</h3>
              {recent.map((f) => row(f, true))}
            </>
          )}
          <h3>{t('Каталог', 'Foods')}</h3>
          <small role="status">{statusLabel[status]}</small>
        </>
      )}
      {error && <p role="alert">{t('Не удалось изменить избранное.', 'Could not update favorites.')}</p>}
      {tab === 2 && edit && (
        <button className="link" onClick={() => edit('new')}>
          <Icon name="plus" />
          {t('Создать рецепт', 'Create recipe')}
        </button>
      )}
      {list.slice(0, limit).map((f) => row(f))}
      {list.length > limit && (
        <button type="button" className="secondary" onClick={() => setLimit(limit + 24)}>
          {t('Показать ещё', 'Show more')} · {Math.min(24, list.length - limit)}
        </button>
      )}
      {emptySearch && edit && (
        <div className="label-fallback">
          <b>{t('Не нашёлся нужный продукт?', 'Can’t find your food?')}</b>
          {alternate && (
            <button className="link" type="button" onClick={() => setQ(alternate)}>
              {t('Искать', 'Search')} «{alternate}»
            </button>
          )}
          <small>
            {t(
              'Введи КБЖУ с упаковки один раз. Продукт останется в разделе «Мои».',
              'Enter the label values once. You’ll find this food in My foods.',
            )}
          </small>
          <button type="button" className="secondary" onClick={() => setPersonal('new')}>
            {t('Добавить по этикетке', 'Add from label')}
          </button>
        </div>
      )}
      {!list.length &&
        !(emptySearch && edit) &&
        (!status || tab !== 0 || status === 'unavailable' || status === 'limited') &&
        !water && (
          <p>
            {tab === 3
              ? t('Здесь будут продукты с твоими данными.', 'Save your own label values here.')
              : tab === 1
                ? t('Нажми на сердечко рядом с продуктом.', 'Tap a heart next to a food.')
                : tab === 2
                  ? t('Сохрани ингредиенты и вес готового блюда.', 'Save ingredients and cooked weight.')
                  : t('Нет совпадений. Попробуй другое название.', 'No results. Try a different name.')}
          </p>
        )}
    </>
  );
}

function RecipeEditor({ original, close }: { original?: Recipe; close: () => void }) {
  const { t, lang, unit, kcal, number } = useLocale();
  const { record, records } = useStore();
  const [name, setName] = useState(original?.name ?? '');
  const [parts, setParts] = useState<Ingredient[]>(original?.ingredients ?? []);
  const [weight, setWeight] = useState(original ? String(original.yieldGrams) : '');
  const [search, setSearch] = useState(false);
  const [q, setQ] = useState('');
  const [error, setError] = useState(false);
  const [id] = useState(() => original?.id ?? 'recipe-' + crypto.randomUUID());
  const changed =
    name !== (original?.name ?? '') ||
    weight !== (original ? String(original.yieldGrams) : '') ||
    parts.length !== (original?.ingredients.length ?? 0) ||
    parts.some(({ food, grams }, i) => {
      const saved = original?.ingredients[i];
      return food.id !== saved?.food.id || grams !== saved.grams;
    });
  const cancel = useFoodDraft(changed, close, search ? () => setSearch(false) : undefined);
  const recipe = { id, name: name.trim(), yieldGrams: Number(weight), ingredients: parts };
  const result = weight && Number(weight) > 0 ? recipeFood(recipe) : null;
  const valid = validRecipe(recipe);
  const fav = records.favorites.some((f) => f.id === id);
  const save = (remove = false) => {
    if (
      remove &&
      !window.confirm(
        t('Удалить рецепт? Записи в дневнике сохранятся.', 'Delete this recipe? Logged meals will stay.'),
      )
    )
      return;
    const ok = record(
      { collection: 'recipes', value: remove ? id : recipe },
      ...(fav ? [{ collection: 'favorites' as const, value: remove ? id : result! }] : []),
    );
    if (ok) close();
    else setError(true);
  };
  if (search)
    return (
      <>
        <button className="link" onClick={() => setSearch(false)}>
          ← {t('К рецепту', 'Back to recipe')}
        </button>
        <Search
          q={q}
          setQ={setQ}
          select={(food) => {
            setParts([...parts, { food, grams: food.defaultPortion }]);
            setSearch(false);
          }}
        />
      </>
    );
  return (
    <div className="recipe">
      <h3>{t('Свой рецепт', 'My recipe')}</h3>
      <label className="field">
        {t('Название рецепта', 'Recipe name')}
        <input maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      {parts.map(({ food, grams }, i) => (
        <div className="ingredient" key={i}>
          <b>{foodLabel(food.id, food.name, lang)}</b>
          <input
            type="number"
            step="any"
            min={0.01}
            inputMode="decimal"
            aria-label={t('Масса ингредиента', 'Ingredient weight')}
            value={grams || ''}
            onChange={(e) =>
              setParts(parts.map((p, j) => (j === i ? { ...p, grams: Number(e.target.value) } : p)))
            }
          />
          {unit}
          <button
            aria-label={t('Убрать', 'Remove')}
            onClick={() => setParts(parts.filter((_, j) => i !== j))}
          >
            <Icon name="close" />
          </button>
        </div>
      ))}
      <button
        className="link"
        disabled={parts.length >= 50}
        onClick={() => {
          setQ('');
          setSearch(true);
        }}
      >
        + {t('Добавить ингредиент', 'Add ingredient')}
      </button>
      <label className="field">
        {t('Вес готового блюда, г', 'Cooked weight, g')}
        <input
          type="number"
          min={1}
          inputMode="decimal"
          value={weight}
          onChange={(e) => setWeight(e.target.value)}
        />
      </label>
      <p>{t('Взвесь блюдо после приготовления без посуды.', 'Weigh the cooked food without the dish.')}</p>
      {valid && result && (
        <p className="recipe-result">
          {t('На 100 г', 'Per 100 g')} · {number(result.kcal)} {kcal} · {t('Б', 'P')} {number(result.protein)}{' '}
          · {t('Ж', 'F')} {number(result.fat)} · {t('У', 'C')} {number(result.carbs)}
        </p>
      )}
      {error && <p role="alert">{t('Не удалось сохранить рецепт.', 'Could not save recipe.')}</p>}
      <button className="primary" disabled={!valid} onClick={() => save()}>
        {t('Сохранить рецепт', 'Save recipe')}
      </button>
      <div className="line">
        <button className="link" onClick={cancel}>
          {t('Отмена', 'Cancel')}
        </button>
        {original && (
          <button className="remove" onClick={() => save(true)}>
            {t('Удалить рецепт', 'Delete recipe')}
          </button>
        )}
      </div>
    </div>
  );
}
