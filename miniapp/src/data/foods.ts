import { rankFoods, searchText } from '../../server/src/shared/food-search';
import type { FoodItem } from '../lib/types';
import catalog from '../../server/src/data/foods.json';

export const FOODS: FoodItem[] = catalog;
export const foodById = new Map(FOODS.map((f) => [f.id, f]));
export function foodLabel(id: string, name: string, lang: string) {
  const f = foodById.get(id);
  return lang === 'en' && f?.name === name ? (f.englishName ?? name) : name;
}
const quickIndex = FOODS.map((food) => ({ food, text: searchText(food) }));
let fullIndex: typeof quickIndex | undefined;
export function searchFoods(query: string) {
  if (import.meta.env.MODE === 'standalone' && query.trim().length > 1) {
    const full = (window as Window & { sampleFoods?: FoodItem[] }).sampleFoods ?? FOODS;
    fullIndex ??= full.map((food) => ({ food, text: searchText(food) }));
    return rankFoods(query, fullIndex).slice(0, 40);
  }
  return rankFoods(query, quickIndex);
}
