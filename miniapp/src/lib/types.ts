import type { MealType, UserProfile } from '../../server/src/shared/types';
export type {
  FoodItem,
  MealEntry,
  MealType,
  UserProfile,
  PetState,
  PetSpecies,
} from '../../server/src/shared/types';

export const MEAL_TYPES: Record<MealType, { label: string; emoji: string }> = {
  breakfast: { label: 'Завтрак', emoji: '🌅' },
  lunch: { label: 'Обед', emoji: '🍲' },
  dinner: { label: 'Ужин', emoji: '🌆' },
  snack: { label: 'Перекус', emoji: '🍪' },
};

/** Суточная норма ккал: Миффлин-Сан Жеор × активность, корректировка по цели.
 *  Если задана ручная цель (customGoal) — используется она. */
export function dailyNorm(p: UserProfile): number {
  if (p.customGoal && p.customGoal >= 500 && p.customGoal <= 6000) return p.customGoal;
  const base =
    p.gender === 'm'
      ? 10 * p.weight + 6.25 * p.height - 5 * p.age + 5
      : 10 * p.weight + 6.25 * p.height - 5 * p.age - 161;
  const tdee = base * p.activity;
  if (p.goal === 'lose') return Math.round(tdee * 0.85);
  if (p.goal === 'gain') return Math.round(tdee * 1.1);
  return Math.round(tdee);
}

/** Ориентировочное БЖУ нормы: белок 1.4 г/кг, жиры 30% энергии, остаток — углеводы */
export function macroNorm(p: UserProfile): { protein: number; fat: number; carbs: number } {
  const target = dailyNorm(p);
  const protein = Math.round(p.weight * 1.4);
  const fat = Math.round((target * 0.3) / 9);
  const carbs = Math.max(0, Math.round((target - protein * 4 - fat * 9) / 4));
  return { protein, fat, carbs };
}

export function todayISO(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export type { Drink, Measurement, Recipe, Ingredient, RecordsData } from '../../server/src/shared/types';
