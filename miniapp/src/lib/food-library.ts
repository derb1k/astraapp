import type { FoodItem, MealEntry, RecordsData } from './types';
import { foodById } from '../data/foods';
import { recipeFood, validFood } from '../../server/src/shared/records';
import { rankFoods, searchText } from '../../server/src/shared/food-search';
import { sameBarcode } from '../../server/src/shared/barcode';
import { portionSource } from './nutrition';

export function findSavedCode(foods: FoodItem[], code: string) {
  return foods.find((f) => sameBarcode(f.barcode ?? (f.id.startsWith('off-') ? f.id.slice(4) : ''), code));
}

// The diary stores immutable label values for a specific meal. Repeating one
// should not silently replace those values with a later recipe or label.
export function diaryFoods(meals: MealEntry[]) {
  const unique = new Map<string, FoodItem>();
  for (let i = meals.length - 1; i >= 0; i--) {
    const m = meals[i];
    if (!m.name || !(m.grams > 0) || (m.foodId != null && typeof m.foodId !== 'string')) continue;
    const manual = !m.foodId || m.foodId === 'custom' || m.foodId.startsWith('logged-');
    const key = manual ? JSON.stringify([m.name, m.unit ?? 'g', m.per100 ?? m.id]) : m.foodId;
    if (unique.has(key)) continue;
    const known = foodById.get(m.foodId);
    const values = portionSource(m, known);
    const item: FoodItem = {
      id: !m.foodId || m.foodId === 'custom' ? 'logged-' + m.id : m.foodId,
      name: m.name,
      beverage: m.beverage,
      category: m.source ?? known?.category ?? 'custom',
      englishName: known?.englishName,
      emoji: m.emoji || '🍽️',
      defaultPortion: m.grams,
      unit: m.unit,
      kcal: values.kcal,
      protein: values.protein,
      fat: values.fat,
      carbs: values.carbs,
    };
    if (validFood(item)) unique.set(key, item);
  }
  return [...unique.values()];
}

export function libraryFoods(records: RecordsData, history: FoodItem[]) {
  // Prefer current personal cards to snapshots when searching by name.
  const cards = new Map<string, FoodItem>();
  for (const f of [
    ...history,
    ...records.favorites,
    ...records.recipes.map(recipeFood),
    ...records.products,
  ]) {
    cards.set(f.id, f);
  }
  return [...cards.values()].map((food) => ({ food, text: searchText(food) }));
}

export function matchFoods(q: string, foods: FoodItem[]) {
  return rankFoods(
    q,
    foods.map((food) => ({ food, text: searchText(food) })),
  );
}
