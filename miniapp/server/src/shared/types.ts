/** Общие типы клиента и сервера (Этап 7). Синхронизированы с src/lib/types.ts фронта. */

export interface FoodItem {
  id: string;
  name: string;
  emoji: string;
  category: string;
  barcode?: string;
  /** Preserve an explicit opt-out when repeating a liquid from the diary. */
  beverage?: boolean;
  englishName?: string;
  unit?: 'g' | 'ml';
  /** per 100 g, or 100 ml if specified */
  kcal: number;
  protein: number;
  fat: number;
  carbs: number;
  /** типичная порция, г */
  defaultPortion: number;
}

export type MealType = 'breakfast' | 'lunch' | 'dinner' | 'snack';

export interface MealEntry {
  id: string;
  foodId: string; // 'custom' для ручных блюд
  unit?: 'g' | 'ml';
  source?: string;
  beverage?: boolean;
  per100?: Pick<FoodItem, 'kcal' | 'protein' | 'fat' | 'carbs'>;
  name: string;
  emoji: string;
  grams: number;
  kcal: number;
  protein: number;
  fat: number;
  carbs: number;
  mealType: MealType;
  date: string; // YYYY-MM-DD
  time: string; // HH:MM
}

export interface UserProfile {
  gender: 'm' | 'f';
  age: number;
  weight: number;
  height: number;
  activity: number;
  goal: 'lose' | 'maintain' | 'gain';
  customGoal: number | null;
  setupComplete?: boolean;
  // Older clients marked a lone weight entry as completed setup.
  confirmedByUser?: boolean;
  waterGoal?: number | null;
  targetWeight?: number | null;
  startingWeight?: number | null;
  previousWeight?: number;
}

export type PetSpecies = 'cat' | 'dog' | 'guinea';

export interface PetState {
  species: PetSpecies;
  name: string;
  xp: number;
  mood: number;
  petting?: Record<string, number>;
  petsCount?: number;
  achievements?: string[];
}

/** Полное состояние пользователя — ответ GET /api/state и тело POST /api/sync */
export interface SyncPayload {
  // A hydration preference can exist before a person fills out the profile.
  waterGoal?: number | null;
  records?: RecordsData;
  meals: MealEntry[];
  profile: UserProfile | null;
  pet: PetState | null;
  revision?: number;
  savedAt: string;
}

export interface AuthResponse {
  token: string;
  user: { id: string; tgId: number; tgUsername: string | null; firstName: string };
  state: SyncPayload | null;
}

export interface Ingredient {
  food: FoodItem;
  grams: number;
}
export interface Recipe {
  id: string;
  name: string;
  yieldGrams: number;
  ingredients: Ingredient[];
}
export interface Drink {
  id: string;
  date: string;
  name: string;
  ml: number;
  water: boolean;
}
export interface Measurement {
  id: string;
  date: string;
  at: number;
  kg: number;
}
export const bodyParts = ['waist', 'hips', 'chest', 'arm', 'thigh'] as const;
export type BodyPart = (typeof bodyParts)[number];
export interface BodyEntry {
  id: string;
  date: string;
  part: BodyPart;
  cm: number;
}
export interface GoalEntry {
  id: string;
  kcal: number;
}
export interface RecordsData {
  products: FoodItem[];
  body: BodyEntry[];
  goals: GoalEntry[];
  favorites: FoodItem[];
  recipes: Recipe[];
  drinks: Drink[];
  weights: Measurement[];
}
