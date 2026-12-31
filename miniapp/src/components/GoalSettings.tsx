import { useState } from 'react';
import { useStore } from '../lib/store';
import { useLocale } from '../lib/locale';
export function GoalSettings({ type, current }: { type: 'weight' | 'water'; current: number }) {
  const { profile, setProfile } = useStore();
  const { t, number } = useLocale();
  const water = type === 'water';
  const unit = water ? t('мл', 'ml') : t('кг', 'kg');
  const title = water ? t('Цель по воде', 'Water goal') : t('Целевой вес', 'Target weight');
  const goal = water ? profile.waterGoal : profile.targetWeight;
  const [show, setShow] = useState(false);
  const [error, setError] = useState(false);
  const start = profile.startingWeight ?? current;
  const progress = !goal
    ? 0
    : water
      ? current / goal
      : goal === start
        ? Number(current === goal)
        : (current - start) / (goal - start);
  const save = (value: number | null) => {
    const ok = setProfile({
      ...profile,
      ...(water
        ? { waterGoal: value }
        : { targetWeight: value, startingWeight: value === goal ? start : value ? current : null }),
    });
    setError(!ok);
    if (ok) setShow(false);
  };
  return (
    <div className="goal-setting">
      <button className="goal-label" aria-expanded={show} onClick={() => setShow(!show)}>
        <span>{title}</span>
        <b>{goal ? number(goal) + ' ' + unit : '＋ ' + t('Задать', 'Set')}</b>
      </button>
      {goal != null && (
        <>
          <progress max={1} value={Math.min(1, Math.max(0, progress))} aria-label={title} />
          <small>
            {progress >= 1
              ? t('Цель достигнута', 'Goal reached')
              : t('Осталось', 'Remaining') + ' · ' + number(Math.abs(goal - current)) + ' ' + unit}
          </small>
        </>
      )}
      {show && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save(Number(new FormData(e.currentTarget).get('target')));
          }}
        >
          <label className="field">
            {title}, {unit}
            <input
              type="number"
              required
              name="target"
              min={water ? 1 : 25}
              max={water ? 10000 : 350}
              inputMode={water ? 'numeric' : 'decimal'}
              step={water ? 1 : 0.1}
              defaultValue={goal ?? ''}
            />
          </label>
          <div className="actions">
            <button className="chip">{t('Сохранить цель', 'Save goal')}</button>
            {goal && (
              <button type="button" className="remove" onClick={() => save(null)}>
                {t('Сбросить', 'Clear')}
              </button>
            )}
          </div>
          {error && <small role="alert">{t('Не удалось сохранить', 'Could not save')}</small>}
        </form>
      )}
    </div>
  );
}
