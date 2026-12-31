import { validBarcode } from './barcode.js';
import { bodyParts, type BodyEntry, type GoalEntry } from './types.js';
import type { RecordsData, FoodItem, Recipe, Measurement, Drink } from './types.js';
export const emptyRecords = (): RecordsData => ({
  products: [],
  body: [],
  goals: [],
  favorites: [],
  recipes: [],
  drinks: [],
  weights: [],
});
export type RecordChange = {
  [K in keyof RecordsData]: { collection: K; value: RecordsData[K][number] | string };
}[keyof RecordsData];

export function applyRecord(data: RecordsData, change: RecordChange) {
  const { collection, value } = change;
  const items: (FoodItem | Recipe | Measurement | Drink | BodyEntry | GoalEntry)[] = data[collection];
  const index = items.findIndex((i) => i.id === (typeof value === 'string' ? value : value.id));
  if (typeof value === 'string') {
    if (index >= 0) items.splice(index, 1);
  } else if (index >= 0) items[index] = value;
  else items.push(value);
}
export function recipeFood(recipe: Recipe): FoodItem {
  const sum = (key: 'kcal' | 'fat' | 'protein' | 'carbs') =>
    recipe.ingredients.reduce((acc, i) => acc + i.grams * i.food[key], 0) / recipe.yieldGrams;
  return {
    id: recipe.id,
    name: recipe.name,
    category: 'recipe',
    emoji: '🥘',
    defaultPortion: Math.min(recipe.yieldGrams, 100),
    kcal: sum('kcal'),
    fat: sum('fat'),
    protein: sum('protein'),
    carbs: sum('carbs'),
  };
}
function text(s: unknown, max = 180) {
  return typeof s === 'string' && s.trim().length > 0 && s.length <= max;
}
const range = (n: number, max: number, min = 0) => Number.isFinite(n) && n >= min && n <= max;
const date = (s: string) =>
  typeof s === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(s) &&
  Number.isFinite(Date.parse(s)) &&
  new Date(s).toISOString().slice(0, 10) === s;
export function validFood(f: FoodItem) {
  return (
    !!f &&
    text(f.id) &&
    text(f.name, 300) &&
    text(f.emoji, 32) &&
    text(f.category) &&
    (f.barcode === undefined || (typeof f.barcode === 'string' && validBarcode(f.barcode))) &&
    (f.englishName === undefined || text(f.englishName, 300)) &&
    (f.beverage === undefined || (typeof f.beverage === 'boolean' && f.unit === 'ml')) &&
    (f.unit === undefined || f.unit === 'ml' || f.unit === 'g') &&
    range(f.defaultPortion, 100000, 0.01) &&
    range(f.kcal, 100000) &&
    [f.protein, f.fat, f.carbs].every((n) => range(n, 100000))
  );
}
export function validRecipe(r: Recipe) {
  return (
    !!r &&
    text(r.id) &&
    r.id.startsWith('recipe-') &&
    text(r.name, 100) &&
    range(r.yieldGrams, 100000, 1) &&
    Array.isArray(r.ingredients) &&
    r.ingredients.length > 0 &&
    r.ingredients.length <= 50 &&
    r.ingredients.every((i) => i && validFood(i.food) && i.food.unit !== 'ml' && range(i.grams, 100000, 0.01)) &&
    validFood(recipeFood(r))
  );
}
export function validRecords(r: RecordsData) {
  if (!r || typeof r !== 'object') return false;
  // Earlier snapshots omit the new collections.
  const { products = [], body = [], goals = [] } = r;
  const data = { ...r, products, body, goals };
  for (const k of ['body', 'goals', 'products', 'weights', 'favorites', 'drinks', 'recipes'] as const) {
    const list = data[k];
    if (
      !Array.isArray(list) ||
      list.length >
        { body: 15000, goals: 10000, products: 1000, favorites: 500, weights: 10000, drinks: 15000, recipes: 200 }[
          k
        ] ||
      list.some((i) => !i || !text(i.id)) ||
      new Set(list.map((i) => i.id)).size !== list.length
    )
      return false;
  }
  return (
    body.every((b) => date(b.date) && bodyParts.includes(b.part) && range(b.cm, 400, 0.1)) &&
    goals.every((g) => date(g.id) && Number.isInteger(g.kcal) && range(g.kcal, 20000, 1)) &&
    products.every((f) => validFood(f) && f.category === 'custom' && f.id.startsWith('custom-')) &&
    r.weights.every((w) => date(w.date) && range(w.kg, 350, 25) && Number.isSafeInteger(w.at) && w.at >= 0) &&
    r.drinks.every(
      (d) =>
        date(d.date) &&
        text(d.name, 100) &&
        typeof d.water === 'boolean' &&
        Number.isInteger(d.ml) &&
        range(d.ml, 10000, 1),
    ) &&
    r.favorites.every(validFood) &&
    r.recipes.every(validRecipe)
  );
}
