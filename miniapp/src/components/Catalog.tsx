import { useEffect, useState } from 'react';
import { foodById, foodLabel, searchFoods } from '../data/foods';
import { useStore } from '../lib/store';
import { rankFoods, searchText } from '../../server/src/shared/food-search';
import { useLocale } from '../lib/locale';
import { lookupFoods } from '../lib/api';
import { validBarcode } from '../../server/src/shared/barcode';
import { recipeFood, validRecipe } from '../../server/src/shared/records';
import type { FoodItem, Recipe, Ingredient } from '../lib/types';
import { Icon } from './Icon';
import { Dish } from './Meals';
import { PersonalFood } from './PersonalFood';
import { Scanner } from './Scanner';

function useSearch(query: string) {
  const [ref, setRef] = useState<FoodItem[]>([]);
  const [extra, setExtra] = useState<FoodItem[]>([]);
  const [status, setStatus] = useState('');
  const q = query.trim();
  const code = /^[\d\s-]+$/.test(q) ? q.replace(/\D/g, '') : '';
  useEffect(() => {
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
  for (const f of [...searchFoods(q), ...ref, ...extra]) items.set(f.id, f);
  const all = [...items.values()];
  if (!q || code) return { items: all, status };
  // Rank across sources. Keep brand matches returned only by the upstream index.
  const ranked = rankFoods(
    q,
    all.map((food) => ({ food, text: searchText(food) })),
  );
  const matched = new Set(ranked.map((f) => f.id));
  return { items: [...ranked, ...extra.filter((f) => !matched.has(f.id))], status };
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
  const savedPack = validBarcode(code) ? records.favorites.find((f) => f.id === 'off-' + code) : undefined;
  const mine = !!savedPack || records.products.some((f) => f.barcode === code);
  const { items, status } = useSearch(tab === 0 && !mine ? q : '');
  const [personal, setPersonal] = useState<FoodItem | 'new' | null>(null);
  const products = records.products;
  const local = products.filter(
    (f) => f.name.toLowerCase().includes(q.trim().toLowerCase()) || f.barcode === code,
  );
  // A personally entered label takes precedence. Saved OFF cards also work offline.
  if (!local.length && savedPack && tab === 0) local.push(savedPack);
  if (personal)
    return (
      <PersonalFood
        initial={personal === 'new' ? undefined : personal}
        code={validBarcode(code) ? code : ''}
        close={() => {
          setPersonal(null);
          setQ('');
          setTab(3);
          setScan(false);
        }}
      />
    );
  const recipes = records.recipes.map(recipeFood);
  const recentIds = [...new Set([...meals].reverse().map((m) => m.foodId))];
  const recent = recentIds
    .map(
      (id) =>
        foodById.get(id) ?? products.find((f) => f.id === id) ?? records.favorites.find((f) => f.id === id),
    )
    .filter((f): f is FoodItem => !!f)
    .slice(0, 4);
  const list =
    tab === 0
      ? mine
        ? local
        : q
          ? [...local, ...items]
          : items
      : tab === 1
        ? records.favorites.map((f) => recipes.find((r) => r.id === f.id) ?? f)
        : tab === 3
          ? local
          : recipes;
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
  const row = (f: FoodItem) => {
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
              {recipe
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
          {savedPack && local.includes(savedPack) && (
            <small>
              {t('Из избранного. Сверь значения с упаковкой.', 'From favorites. Check against the label.')}
            </small>
          )}
          {edit && validBarcode(code) && !local.some((f) => f.barcode === code) && (
            <button className="link" onClick={() => setPersonal('new')}>
              + {t('Сохранить продукт с этим кодом', 'Save food with this barcode')}
            </button>
          )}
          {addWater && /^(вода|water)$/i.test(q.trim()) && (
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
          {!q && recent.length > 0 && (
            <>
              <h3>{t('Недавние', 'Recent')}</h3>
              {recent.map(row)}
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
      {list.filter((f) => tab !== 0 || q || !recent.some((r) => r.id === f.id)).map(row)}
      {!list.length &&
        (!status || tab !== 0 || status === 'unavailable' || status === 'limited') &&
        !(addWater && /^(вода|water)$/i.test(q.trim())) && (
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
        <button className="link" onClick={close}>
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
