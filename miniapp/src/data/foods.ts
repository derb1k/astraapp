import { foodMatcher, searchText } from '../../server/src/shared/food-search';
import type { FoodItem } from '../lib/types';
import catalog from '../../server/src/data/foods.json';

export const FOODS: FoodItem[] = catalog;
export const foodById = new Map(FOODS.map((f) => [f.id, f]));
export function foodLabel(id: string, name: string, lang: string) {
  const f = foodById.get(id);
  return lang === 'en' && f?.name === name ? (f.englishName ?? name) : name;
}
export function searchFoods(query: string) {
  const match = foodMatcher(query);
  if (import.meta.env.MODE === 'standalone' && query.trim().length > 1) {
    const full = (window as Window & { sampleFoods?: FoodItem[] }).sampleFoods ?? FOODS;
    return full.filter((f) => match(searchText(f))).slice(0, 40);
  }
  return FOODS.filter((f) => match(searchText(f)));
}
