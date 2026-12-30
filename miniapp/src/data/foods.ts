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
  return FOODS.filter((f) => match(searchText(f)));
}
