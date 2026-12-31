import { useLocale } from '../lib/locale';
import { Icon } from './Icon';

export default function CalorieRing({ value, max }: { value: number; max?: number }) {
  const { t, kcal } = useLocale();
  const pct = max && max > 0 ? Math.min(value / max, 1) * 100 : 0;
  return (
    <div className="ring">
      <svg viewBox="0 0 160 160" aria-hidden="true">
        <circle cx="80" cy="80" r="73" />
        {pct > 0 && (
          <circle
            cx="80"
            cy="80"
            r="73"
            pathLength="100"
            strokeDasharray={pct + ' 100'}
            transform="rotate(-90 80 80)"
          />
        )}
      </svg>
      <Icon name="fire" size={24} />
      <strong className="ring-kcal" style={{ fontSize: Math.min(22, 112 / String(value).length) + 'cqw' }}>
        {value}
      </strong>
      <small>
        {max ? t('из', 'of') + ' ' + max + ' ' : ''}
        {kcal}
      </small>
      {max !== undefined && value > max && <small>+{value - max}</small>}
    </div>
  );
}
