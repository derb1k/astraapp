import { todayISO, type MealEntry, type RecordsData, type Drink } from './types';

export function shiftDay(day: string, offset: number) {
  const d = new Date(day + 'T12:00:00');
  d.setDate(d.getDate() + offset);
  return todayISO(d);
}
export function normOn(day: string, records: RecordsData) {
  for (let i = records.goals.length - 1; i >= 0; i--) if (records.goals[i].id <= day) return records.goals[i].kcal;
  return undefined;
}
// A drink with nutrition has one canonical entry. Its volume follows meal edits and deletion.
export function allDrinks(meals: MealEntry[], records: RecordsData): (Drink & { linked?: boolean })[] {
  return [
    ...records.drinks,
    ...meals
      .filter((m) => m.unit === 'ml' && m.beverage)
      .map((m) => ({ linked: true, id: m.id, name: m.name, date: m.date, ml: m.grams, water: false })),
  ];
}
export function dailySeries(end: string, count: number, meals: MealEntry[], records: RecordsData) {
  const days = Array.from({ length: count }, (_, i) => ({
    key: shiftDay(end, i - count + 1),
    kcal: 0,
    protein: 0,
    fat: 0,
    carbs: 0,
    fluid: 0,
    water: 0,
    logged: false,
    drank: false,
  }));
  const byDate = new Map(days.map((d) => [d.key, d]));
  for (const m of meals) {
    const day = byDate.get(m.date);
    if (!day) continue;
    day.logged = true;
    for (const key of ['kcal', 'protein', 'fat', 'carbs'] as const) day[key] += m[key];
  }
  for (const d of allDrinks(meals, records)) {
    const day = byDate.get(d.date);
    if (!day) continue;
    day.drank = true;
    day.fluid += d.ml;
    if (d.water) day.water += d.ml;
  }
  return days;
}
export type Metric = 'kcal' | 'protein' | 'fat' | 'carbs' | 'water' | 'fluid';
export function average(days: ReturnType<typeof dailySeries>, metric: Metric) {
  const logged = days.filter((d) => (metric === 'water' || metric === 'fluid' ? d.drank : d.logged));
  return logged.length ? logged.reduce((sum, d) => sum + d[metric], 0) / logged.length : null;
}
