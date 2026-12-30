import { useStore } from '../lib/store';
import { SPECIES, levelFromXp, levelTitle, isSpeciesUnlocked } from '../lib/petlogic';
import type { PetSpecies } from '../lib/types';
import PetSprite from '../components/PetSprite';
import { useLocale } from '../lib/locale';
import { haptic } from '../lib/telegram';

export default function Pets() {
  const { t } = useLocale();
  const { pet, setPet } = useStore();
  const lvl = levelFromXp(pet.xp);

  return (
    <div className="layout">
      <div className="card">
        <div className="section-title-left">{t('Твой питомец', 'Your pet')}</div>
        <div className="active-pet">
          <PetSprite species={pet.species} size={120} />
          <div>
            <div className="pet-name">{pet.name}</div>
            <div className="pet-sub">
              {t('Уровень', 'Level')} {lvl.level} ·{' '}
              {t(
                levelTitle(lvl.level),
                ['Baby', 'Junior', 'Adult', 'Champion', 'Legend'][Math.min(4, lvl.level - 1)],
              )}{' '}
              · {pet.xp} XP
            </div>
            <div className="track">
              <i style={{ width: `${lvl.progress}%` }} />
            </div>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="section-title-left">{t('Коллекция питомцев', 'Pet collection')}</div>
        <div className="pets-grid">
          {SPECIES.map((s, i) => {
            const unlocked = isSpeciesUnlocked(s.id, lvl.level);
            const active = pet.species === s.id;
            return (
              <button
                key={s.id}
                className={`pet-cell${active ? ' active' : ''}${unlocked ? '' : ' locked'}`}
                onClick={() => {
                  if (!unlocked) {
                    haptic('error');
                    return;
                  }
                  haptic('light');
                  setPet({ ...pet, species: s.id as PetSpecies });
                }}
              >
                <span className="pet-cell-emoji">{unlocked ? s.emoji : '🔒'}</span>
                <span className="pet-cell-label">{t(s.label, ['Kitten', 'Puppy', 'Guinea pig'][i])}</span>
                <span className="pet-cell-hint">
                  {unlocked
                    ? active
                      ? t('Активен', 'Active')
                      : t('Выбрать', 'Choose')
                    : t(s.unlockHint, 'Level ' + (i + 1))}
                </span>
              </button>
            );
          })}
        </div>
        <div className="small-text muted" style={{ marginTop: 10 }}>
          {t(
            'Прогресс общий. Новые питомцы открываются с ростом уровня.',
            'All pets share your progress. Level up to unlock more pets.',
          )}
        </div>
      </div>
    </div>
  );
}
