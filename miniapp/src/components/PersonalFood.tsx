import { useState } from 'react';
import { sameBarcode, validBarcode } from '../../server/src/shared/barcode';
import { validFood } from '../../server/src/shared/records';
import { useLocale } from '../lib/locale';
import { useStore } from '../lib/store';
import type { FoodItem } from '../lib/types';
import { useFoodDraft } from './FoodExit';
import { Scanner } from './Scanner';

export function PersonalFood({
  initial,
  code,
  close,
  suggestedName,
}: {
  initial?: FoodItem;
  code: string;
  suggestedName?: string;
  close: (created?: FoodItem) => void;
}) {
  const { t, macroLabels } = useLocale();
  const { record, records } = useStore();
  const [scan, setScan] = useState(false);
  const [barcode, setCode] = useState(initial?.barcode ?? code);
  const [error, setError] = useState('');
  const [ml, setMl] = useState(initial?.unit === 'ml');
  const [id] = useState(() => initial?.id ?? 'custom-' + crypto.randomUUID());
  const [edited, setEdited] = useState(false);
  const cancel = useFoodDraft(
    edited || barcode !== (initial?.barcode ?? code) || ml !== (initial?.unit === 'ml'),
    () => close(),
  );
  const labels = { kcal: t('Калории', 'Calories'), ...macroLabels };
  const fav = records.favorites.some((f) => f.id === id);
  const save = (value: FoodItem | string) => {
    if (
      record({ collection: 'products', value }, ...(fav ? [{ collection: 'favorites' as const, value }] : []))
    )
      close(!initial && typeof value !== 'string' ? value : undefined);
    else setError(t('Не удалось сохранить продукт', 'Could not save product'));
  };
  return (
    <>
      <h3>{initial ? t('Изменить продукт', 'Edit food') : t('Новый продукт', 'New food')}</h3>
      <button className="link" onClick={() => setScan(!scan)}>
        {t('Сканировать штрихкод', 'Scan barcode')}
      </button>
      {scan && (
        <Scanner
          close={() => setScan(false)}
          found={(value) => {
            setCode(value);
            setScan(false);
          }}
        />
      )}
      <form
        onChange={(e) => {
          const fields = e.currentTarget.querySelectorAll<HTMLInputElement>('input[name]');
          setEdited([...fields].some((field) => field.value !== field.defaultValue));
        }}
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          const f: FoodItem = {
            id,
            category: 'custom',
            name: String(data.get('name')).trim(),
            barcode: barcode || undefined,
            unit: ml ? 'ml' : 'g',
            emoji: ml ? '🥤' : '🍽️',
            defaultPortion: Number(data.get('portion')),
            kcal: Number(data.get('kcal')),
            protein: Number(data.get('protein')),
            fat: Number(data.get('fat')),
            carbs: Number(data.get('carbs')),
          };
          if (barcode && !validBarcode(barcode)) return setError(t('Проверь штрихкод', 'Check the barcode'));
          if (barcode && records.products.some((p) => p.id !== id && sameBarcode(p.barcode ?? '', barcode)))
            return setError(t('Этот код уже есть в библиотеке', 'Barcode already in your library'));
          if (!validFood(f) || f.protein + f.fat + f.carbs > 103 || f.kcal > 950)
            return setError(t('Проверь название и КБЖУ', 'Check the name and nutrition'));
          save(f);
        }}
      >
        <label className="field">
          {t('Название продукта', 'Food name')}
          <input name="name" required maxLength={150} defaultValue={initial?.name ?? suggestedName} />
        </label>
        <label className="field">
          {t('Штрихкод · необязательно', 'Barcode · optional')}
          <input
            inputMode="numeric"
            maxLength={14}
            value={barcode}
            onChange={(e) => setCode(e.target.value.replace(/\s/g, ''))}
          />
        </label>
        <div className="choices">
          {[t('На 100 г', 'Per 100 g'), t('На 100 мл', 'Per 100 ml')].map((s, i) => (
            <button
              type="button"
              className="chip"
              key={s}
              aria-pressed={ml === !!i}
              onClick={() => setMl(!!i)}
            >
              {s}
            </button>
          ))}
        </div>
        <p>{t('Внеси значения с этикетки, включая нули.', 'Enter label values, including zeroes.')}</p>
        <div className="grid4">
          {(Object.keys(labels) as (keyof typeof labels)[]).map((k) => (
            <label key={k} className="field">
              {labels[k]}
              <input
                required
                type="number"
                step="any"
                min={0}
                inputMode="decimal"
                name={k}
                defaultValue={initial?.[k]}
              />
            </label>
          ))}
        </div>
        <label className="field">
          {ml ? t('Обычная порция, мл', 'Usual serving, ml') : t('Обычная порция, г', 'Usual serving, g')}
          <input
            type="number"
            min={1}
            max={10000}
            required
            name="portion"
            defaultValue={initial?.defaultPortion ?? 100}
          />
        </label>
        {error && <p role="alert">{error}</p>}
        <button className="primary">{t('Сохранить продукт', 'Save food')}</button>
        <div className="actions">
          <button type="button" className="link" onClick={cancel}>
            {t('Отмена', 'Cancel')}
          </button>
          {initial && (
            <button
              type="button"
              className="remove"
              onClick={() => {
                if (
                  window.confirm(
                    t(
                      'Удалить из библиотеки? Записи в дневнике сохранятся.',
                      'Remove from library? Logged meals will stay.',
                    ),
                  )
                )
                  save(id);
              }}
            >
              {t('Удалить', 'Delete')}
            </button>
          )}
        </div>
      </form>
    </>
  );
}
