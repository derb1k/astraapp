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

export function canSetGoals(p: UserProfile) {
  return p.setupComplete === true && Number.isInteger(p.age) && p.age >= 18 && p.age <= 100;
}

/** Mifflin–St Jeor estimate or an explicit adult target. */
export function dailyNorm(p: UserProfile): number | undefined {
  if (!canSetGoals(p)) return undefined;
  if (p.customGoal && p.customGoal >= 500 && p.customGoal <= 6000) return p.customGoal;
  const base =
    p.gender === 'm'
      ? 10 * p.weight + 6.25 * p.height - 5 * p.age + 5
      : 10 * p.weight + 6.25 * p.height - 5 * p.age - 161;
  const tdee = base * p.activity;
  const result = Math.round(tdee * (p.goal === 'lose' ? 0.85 : p.goal === 'gain' ? 1.1 : 1));
  return result > 0 ? result : undefined;
}

/** Ориентировочное БЖУ нормы: белок 1.4 г/кг, жиры 30% энергии, остаток — углеводы */
export function macroNorm(p: UserProfile) {
  const target = dailyNorm(p);
  if (!target) return undefined;
  const protein = Math.round(p.weight * 1.4);
  const fat = Math.round((target * 0.3) / 9);
  const carbs = Math.max(0, Math.round((target - protein * 4 - fat * 9) / 4));
  return { protein, fat, carbs };
}

export function todayISO(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export type { Drink, Measurement, Recipe, Ingredient, RecordsData } from '../../server/src/shared/types';
