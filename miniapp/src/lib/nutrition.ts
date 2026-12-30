import type { MealEntry, FoodItem } from './types';
export type NutritionMode = '100' | 'portion';
export type FoodValues = Record<'kcal' | 'protein' | 'fat' | 'carbs', number>;

// Keep the user's original units until the next edit. Switching display
// modes must never feed rounded display values back into the calculation.
export function convertValues(
  values: FoodValues,
  grams: number,
  from: NutritionMode,
  to: NutritionMode,
): FoodValues {
  const scale = from === to || grams <= 0 ? 1 : from === '100' ? grams / 100 : 100 / grams;
  return {
    kcal: Math.round(values.kcal * scale),
    protein: Math.round(values.protein * scale * 10) / 10,
    fat: Math.round(values.fat * scale * 10) / 10,
    carbs: Math.round(values.carbs * scale * 10) / 10,
  };
}

// Use the unrounded catalog values only if they reproduce this exact entry.
// Custom and older meals have their own historical nutrition.
export function portionSource(entry: MealEntry, food?: FoodItem): FoodValues {
  if (entry.per100) return entry.per100;
  if (food && food.id === entry.foodId) {
    const expected = convertValues(food, entry.grams, '100', 'portion');
    if ((Object.keys(expected) as (keyof FoodValues)[]).every((k) => expected[k] === entry[k])) return food;
  }
  const ratio = entry.grams > 0 ? 100 / entry.grams : 1;
  return {
    kcal: entry.kcal * ratio,
    protein: entry.protein * ratio,
    fat: entry.fat * ratio,
    carbs: entry.carbs * ratio,
  };
}
