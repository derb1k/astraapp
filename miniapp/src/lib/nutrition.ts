export type NutritionMode = '100' | 'portion';
export type FoodValues = Record<'kcal' | 'protein' | 'fat' | 'carbs', number>;

// Keep the user's original units until the next edit. Switching display
// modes must never feed rounded display values back into the calculation.
export function convertValues(values: FoodValues, grams: number, from: NutritionMode, to: NutritionMode): FoodValues {
  const scale = from === to || grams <= 0 ? 1 : from === '100' ? grams / 100 : 100 / grams;
  return {
    kcal: Math.round(values.kcal * scale),
    protein: +(values.protein * scale).toFixed(1),
    fat: +(values.fat * scale).toFixed(1),
    carbs: +(values.carbs * scale).toFixed(1),
  };
}
