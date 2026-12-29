import type { MealEntry, PetSpecies, PetState } from './types.js';

export const DAILY_PETS = 5;

function logByDay(meals: MealEntry[]) {
  const days = new Map<string, Set<string>>();
  for (const { date, mealType } of meals) {
    if (!days.has(date)) days.set(date, new Set());
    days.get(date)!.add(mealType);
  }
  return days;
}

function earnedXp(days: Map<string, Set<string>>) {
  let xp = 0;
  for (const types of days.values()) {
    xp += 10 + (types.size - 1) * 5 + (types.size === 4 ? 15 : 0);
  }
  return xp;
}

export function isSpeciesUnlocked(id: PetSpecies, level: number): boolean {
  return id === 'cat' || (id === 'dog' && level >= 2) || (id === 'guinea' && level >= 3);
}

export function levelFromXp(xp: number) {
  const level = Math.floor(xp / 100) + 1;
  const intoLevel = xp % 100;
  return { level, progress: Math.round(intoLevel), intoLevel, needed: 100 };
}

// A day's absolute count is idempotent on retry, including a lost response.
export function applyPetting(pet: PetState, day: string, count: number): PetState {
  const previous = pet.petting?.[day] ?? 0;
  if (count <= previous) return pet;
  return {
    ...pet,
    petsCount: (pet.petsCount ?? 0) + count - previous,
    petting: { ...pet.petting, [day]: count },
  };
}

export function withProgress(pet: PetState, meals: MealEntry[]): PetState {
  const days = logByDay(meals);
  const xp = earnedXp(days) + (pet.petsCount ?? 0);
  const badges = new Set(pet.achievements ?? []);
  if (days.size) badges.add('first');
  if (days.size >= 3) badges.add('d3');
  if (days.size >= 30) badges.add('m30');
  if ((pet.petsCount ?? 0) >= 10) badges.add('petter');
  let previous = -Infinity;
  let streak = 0;
  for (const date of [...days.keys()].sort()) {
    if (days.get(date)!.size === 4) badges.add('full');
    const day = Date.parse(date) / 86400000;
    streak = day === previous + 1 ? streak + 1 : 1;
    if (streak >= 7) badges.add('s7');
    previous = day;
  }
  const species = isSpeciesUnlocked(pet.species, levelFromXp(xp).level) ? pet.species : 'cat';
  return { ...pet, species, xp, achievements: [...badges] };
}
