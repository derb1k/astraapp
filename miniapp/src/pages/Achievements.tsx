import { useStore } from '../lib/store';
import { ACHIEVEMENTS, levelFromXp } from '../lib/petlogic';
import { useLocale } from '../lib/locale';

export default function Achievements({ onBack }: { onBack: () => void }) {
  const { pet, meals } = useStore();
  const { t } = useLocale();
  const owned = new Set(pet.achievements);
  const lvl = levelFromXp(pet.xp);
  return (
    <div className="layout">
      <section className="card">
        <h2>
          {t('Уровень', 'Level')} {lvl.level} · {pet.xp} XP
        </h2>
        <p>
          {t('До следующего уровня', 'To next level')} · {lvl.needed - lvl.intoLevel} XP
        </p>
        <div className="track">
          <i style={{ width: lvl.progress + '%' }} />
        </div>
        <p>
          {t(
            'Первая запись дня приносит 10 XP, каждый новый тип приёма пищи ещё 5 XP. За все четыре типа даём бонус 15 XP. Можно погладить питомца до пяти раз в день и получить по 1 XP.',
            'Earn 10 XP for the first entry, 5 for each new meal type and a bonus of 15 for logging all four. Pet your companion up to five times a day for 1 XP each.',
          )}
        </p>
        <button className="link" onClick={onBack}>
          ← {t('Статистика', 'Stats')}
        </button>
      </section>
      <section className="card">
        <h2>
          {t('Открыто', 'Unlocked')} · {owned.size} / {ACHIEVEMENTS.length}
        </h2>
        {ACHIEVEMENTS.map((a) => (
          <div key={a.id} className="item">
            <span className="food-icon">{owned.has(a.id) ? a.emoji : '🔒'}</span>
            <span>
              {t(a.title, a.enTitle)}
              <small>{t(a.desc, a.enDesc)}</small>
            </span>
          </div>
        ))}
        <small>
          {t('Всего записей', 'Total entries')} · {meals.length}
        </small>
      </section>
    </div>
  );
}
