import { useLocale } from '../lib/locale';

export function DrinkPreview({ change, water = false }: { change: number; water?: boolean }) {
  const { t, number } = useLocale();
  const amount = (ml: number) => (ml < 0 ? '−' : '+') + number(Math.abs(ml)) + ' ' + t('мл', 'ml');
  return (
    <div className="drink-preview" aria-live="polite" aria-atomic="true">
      <span>
        {t('Все напитки', 'All drinks')} <b>{amount(change)}</b>
      </span>
      <span>
        {t('Чистая вода', 'Plain water')} <b>{amount(water ? change : 0)}</b>
      </span>
    </div>
  );
}
