import type { PetState } from './types';

export { isSpeciesUnlocked, levelFromXp } from '../../server/src/shared/progress';

export const ACHIEVEMENTS = [
  { id: 'first', enTitle: 'First steps', enDesc: 'Log your first meal', emoji: '🐣', title: 'Первые шаги', desc: 'Первая запись еды' },
  { id: 'd3', enTitle: 'Getting started', enDesc: 'Log meals on 3 days', emoji: '🌱', title: 'Начало пути', desc: '3 дня ведения дневника' },
  { id: 's7', enTitle: 'Consistency', enDesc: 'Log meals 7 days in a row', emoji: '🔥', title: 'Постоянство', desc: '7 дней подряд без пропусков' },
  { id: 'm30', enTitle: 'A month of care', enDesc: 'Log meals on 30 days', emoji: '🏅', title: 'Месяц заботы', desc: '30 дней активности' },
  { id: 'petter', enTitle: 'A caring friend', enDesc: 'Pet your companion 10 times', emoji: '🤲', title: 'Заботливый хозяин', desc: 'Погладь питомца 10 раз' },
  { id: 'full', enTitle: 'Full diary', enDesc: 'Log all 4 meal types in one day', emoji: '📋', title: 'Полный дневник', desc: 'Все 4 приёма пищи за день' },
];

export const LEVEL_TITLES = ['Малыш', 'Юниор', 'Взрослый', 'Чемпион', 'Легенда'];
export function levelTitle(level: number): string {
  return LEVEL_TITLES[Math.min(level - 1, LEVEL_TITLES.length - 1)];
}

/**
 * Настроение 0..100 (сытость в терминах ТЗ): зависит от регулярности и умеренности,
 * а не от объёма съеденного. Голод = нет записей; скучает = нет записей давно.
 */
export function computeMood(consumedKcal: number, norm: number, entriesToday: number): number {
  if (entriesToday === 0) return 25; // грустит, голоден
  const ratio = norm > 0 ? consumedKcal / norm : 0;
  // идеал: 0.85–1.1 нормы -> 100; мягкие штрафы в обе стороны, без культа дефицита
  if (ratio <= 0.001) return 60; // записал, но почти ничего — «на перекусе»
  if (ratio >= 0.5 && ratio <= 1.15) return 100;
  if (ratio < 0.5) return Math.round(60 + ratio * 80); // 0.5→100? no: 60+40=100 at 0.5
  return Math.max(55, Math.round(100 - (ratio - 1.15) * 60)); // переедание — лёгкая грусть
}

export function moodLabel(mood: number): string {
  if (mood >= 90) return 'Отличное';
  if (mood >= 70) return 'Хорошее';
  if (mood >= 45) return 'Нейтральное';
  if (mood >= 30) return 'Скучает';
  return 'Грустит';
}

export function moodPhrase(mood: number, name: string): string {
  if (mood >= 90) return 'Рад тебя видеть! 😻';
  if (mood >= 70) return `${name} мурлычет от довольства`;
  if (mood >= 45) return 'Немного скучал, но ты вернулся!';
  if (mood >= 30) return 'Похоже, дневник пуст… давай запишем обед?';
  return 'Я проголодался! Добавь первый приём пищи 🍽️';
}

export interface SpeciesInfo {
  id: PetState['species'];
  label: string;
  emoji: string;
  unlockedByDefault: boolean;
  unlockHint: string;
  sprite?: boolean; // есть спрайт-анимация
}

export const SPECIES: SpeciesInfo[] = [
  { id: 'cat', label: 'Котик Персик', emoji: '🐱', unlockedByDefault: true, unlockHint: '', sprite: true },
  { id: 'dog', label: 'Собачка', emoji: '🐶', unlockedByDefault: false, unlockHint: 'Откроется на уровне 2' },
  { id: 'guinea', label: 'Морская свинка', emoji: '🐹', unlockedByDefault: false, unlockHint: 'Откроется на уровне 3' },
];
