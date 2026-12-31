import { FOODS } from '../data/foods';
import { convertValues } from './nutrition';
import { shiftDay } from './summary';
import { todayISO, type MealType } from './types';
import type { Change } from './sync-types';

// Optional example in the downloadable preview only. Nothing here is posted to the API.
export function sampleDiary(): Change[] {
  const today = todayISO();
  const result: Change[] = [
    { profile: { setupComplete: true, confirmedByUser: true, weight: 73, startingWeight: 75, targetWeight: 70, waterGoal: 2000 } },
  ];
  for (let i = 13; i >= 0; i--) {
    const date = shiftDay(today, -i);
    if (i === 13 || i === 5)
      result.push({ collection: 'goals', value: { id: date, kcal: i === 13 ? 2400 : 2350 } });
    const entries: [number, MealType, number, string][] = [
      [0, 'breakfast', 220, '08:30'],
      [6, 'breakfast', 120, '08:30'],
      [2, 'lunch', 180, '13:00'],
      [3, 'lunch', 145, '13:00'],
      [7, 'dinner', 280, '18:20'],
      [5, 'snack', 160, '16:00'],
      [9, 'snack', 180, '16:05'],
    ];
    for (const [index, type, amount, time] of entries.slice(0, i === 0 ? 4 : 7)) {
      const food = FOODS[index],
        grams = amount + [10, 45, -20, 55, -10, 5, 40][i % 7] + (i > 6 ? 12 : 0);
      result.push({
        add: {
          id: crypto.randomUUID(),
          date,
          time,
          mealType: type,
          name: food.name,
          foodId: food.id,
          emoji: food.emoji,
          source: food.category,
          grams,
          ...convertValues(food, grams, '100', 'portion'),
        },
      });
    }
    result.push({
      collection: 'drinks',
      value: {
        id: crypto.randomUUID(),
        water: true,
        name: 'water',
        date,
        ml: i === 0 ? 750 : 1250 + (i % 4) * 250,
      },
    });
    result.push({
      collection: 'drinks',
      value: { id: crypto.randomUUID(), water: false, name: 'Latte', date, ml: 250 },
    });
    if (i % 2 === 0 || i === 13)
      result.push({
        collection: 'weights',
        value: {
          id: crypto.randomUUID(),
          date,
          kg: Math.round((73 + i / 7 + (i % 3) * 0.1) * 10) / 10,
          at: Date.now(),
        },
      });
    if (i === 0 || i === 8)
      result.push({
        collection: 'body',
        value: { id: crypto.randomUUID(), date, part: 'waist', cm: i ? 85 : 84 },
      });
  }
  return result;
}
