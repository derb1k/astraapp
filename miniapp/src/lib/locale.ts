import { createContext, useContext } from 'react';
import { MEAL_TYPES, type MealType } from './types';

export type Language = 'ru' | 'en';
export const LanguageContext = createContext<Language>('ru');
export const languageKey = 'fp_language';

export function loadLanguage(): Language {
  try {
    const saved = localStorage.getItem(languageKey);
    if (saved === 'ru' || saved === 'en') return saved;
  } catch {
    /* The in-memory selection still works. */
  }
  const telegram = window.Telegram?.WebApp?.initDataUnsafe?.user?.language_code;
  return telegram?.startsWith('en') ? 'en' : 'ru';
}
const types = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snack: 'Snack' };
export const mealTypes = Object.keys(MEAL_TYPES) as MealType[];

const ruText = (ru: string, _en: string) => ru;
const enText = (_ru: string, en: string) => en;
export function useLocale() {
  const lang = useContext(LanguageContext);
  const t = lang === 'en' ? enText : ruText;
  const dayCount = (count: number) => {
    const form = new Intl.PluralRules(lang).select(count);
    const ru = form === 'one' ? 'день' : form === 'few' ? 'дня' : 'дней';
    return count + ' ' + t(ru, count === 1 ? 'day' : 'days');
  };
  return {
    lang,
    t,
    dayCount,
    unit: t('г', 'g'),
    kcal: t('ккал', 'kcal'),
    mealLabel: (type: MealType) => t(MEAL_TYPES[type].label, types[type]),
    dateLabel: (date: Date, options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long' }) =>
      date.toLocaleDateString(lang, options),
    macroLabels: { protein: t('Белки', 'Protein'), fat: t('Жиры', 'Fat'), carbs: t('Углеводы', 'Carbs') },
    number: (n: number) => n.toLocaleString(lang, { maximumFractionDigits: 1, useGrouping: false }),
  };
}
