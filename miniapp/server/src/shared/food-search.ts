import type { FoodItem } from './types.js';

// Keep original labels and nutrition. Expand common Russian search words into
// English terms so the same queries also cover untranslated USDA entries.
const synonyms = new Map(
  Object.entries({
    гречка: 'buckwheat',
    гречневая: 'buckwheat',
    овсянка: 'oat',
    овсяная: 'oat',
    рис: 'rice',
    киноа: 'quinoa',
    макароны: 'pasta',
    спагетти: 'spaghetti',
    лапша: 'noodle',
    хлеб: 'bread',
    мука: 'flour',
    кукуруза: 'corn',
    курица: 'chicken',
    куриная: 'chicken',
    куриное: 'chicken',
    куриный: 'chicken',
    грудка: 'breast',
    филе: 'fillet',
    индейка: 'turkey',
    индейки: 'turkey',
    говядина: 'beef',
    свинина: 'pork',
    баранина: 'lamb',
    фарш: 'ground',
    рыба: 'fish',
    лосось: 'salmon',
    треска: 'cod',
    тунец: 'tuna',
    креветки: 'shrimp',
    сыр: 'cheese',
    творог: 'cottage',
    йогурт: 'yogurt',
    молоко: 'milk',
    кефир: 'kefir',
    яйцо: 'egg',
    яйца: 'egg',
    банан: 'banana',
    яблоко: 'apple',
    яблоки: 'apple',
    ананас: 'pineapple',
    манго: 'mango',
    авокадо: 'avocado',
    киви: 'kiwi',
    персик: 'peach',
    груша: 'pear',
    апельсин: 'orange',
    малина: 'raspberr',
    черника: 'blueberr',
    клубника: 'strawberr',
    огурцы: 'cucumber',
    огурец: 'cucumber',
    помидор: 'tomato',
    помидоры: 'tomato',
    томат: 'tomato',
    перец: 'pepper',
    картошка: 'potato',
    картофель: 'potato',
    морковь: 'carrot',
    морковка: 'carrot',
    лук: 'onion',
    грибы: 'mushroom',
    брокколи: 'broccoli',
    свекла: 'beet',
    шпинат: 'spinach',
    тыква: 'pumpkin',
    фасоль: 'beans',
    нут: 'chickpea',
    чечевица: 'lentil',
    кешью: 'cashew',
    миндаль: 'almond',
    арахис: 'peanut',
    мед: 'honey',
    сахар: 'sugar',
    шоколад: 'chocolate',
    кофе: 'coffee',
    чай: 'tea',
    сок: 'juice',
    вода: 'water',
    пицца: 'pizza',
    суп: 'soup',
    салат: 'salad',
    отварная: 'cooked',
    отварной: 'cooked',
    вареный: 'cooked',
    вареная: 'cooked',
    сухая: 'dry',
    сухой: 'dry',
    сырой: 'raw',
    сырая: 'raw',
  }),
);
// An explicit list keeps spelling corrections predictable. Never drop a
// number, brand, fat percentage or cooking method to manufacture a match.
const forms = new Map(
  Object.entries({
    греча: 'гречка',
    бананы: 'банан',
    бананов: 'банан',
    груши: 'груша',
    апельсины: 'апельсин',
    вареные: 'вареный',
    вареное: 'вареный',
    отварные: 'отварной',
    отварное: 'отварной',
    запеченные: 'запеченный',
    яйца: 'яйцо',
    яиц: 'яйцо',
    грутка: 'грудка',
    грудки: 'грудка',
    сырые: 'сырой',
    яблоки: 'яблоко',
    яблок: 'яблоко',
    огурцы: 'огурец',
    помидоры: 'помидор',
    картофеля: 'картофель',
    моркови: 'морковь',
    помидоров: 'помидор',
    персики: 'персик',
    овсянку: 'овсянка',
    гречку: 'гречка',
    курицы: 'курица',
  }),
);
const normalize = (value: string) =>
  value
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/(\d),(\d)/g, '$1.$2')
    .replace(/(\d)\s+%/g, '$1%')
    .replace(/[^\p{L}\d.%]+/gu, ' ')
    .trim();

export function searchText(f: FoodItem) {
  const name = normalize(f.name);
  const english = normalize(f.englishName ?? '');
  return { name, english, words: (name + ' ' + english).split(' ') };
}

export function rankFoods(query: string, index: { food: FoodItem; text: ReturnType<typeof searchText> }[]) {
  const raw = normalize(query);
  if (!raw) return query.trim() ? [] : index.map((x) => x.food);
  const terms = raw.split(' ').map((word) => {
    const form = forms.get(word) ?? word;
    const alias = synonyms.get(form);
    const variants = new Set([word, form]);
    if (alias) variants.add(alias);
    if (form === 'овсянка') variants.add('овсяная');
    if (alias === 'cooked') {
      for (const w of ['boiled', 'варен', 'отвар', 'вкрутую']) variants.add(w);
      if (raw.includes('яй')) variants.delete('cooked');
    }
    return [...variants];
  });
  const result: { food: FoodItem; score: number }[] = [];
  for (const { food, text } of index) {
    let score = 0;
    for (const variants of terms) {
      let best = Infinity;
      for (const word of variants) {
        const numeric = /^\d/.test(word);
        const pos = text.words.findIndex((w) => (numeric ? w === word : w.startsWith(word)));
        if (pos < 0) continue;
        const head = text.name.startsWith(word) || text.english.startsWith(word);
        // Water as an ingredient should not make tuna a drinking-water result.
        if (
          terms.length === 1 &&
          (raw === 'вода' || raw === 'water') &&
          !(text.name === word || text.name.startsWith(word + ' ') || text.english === word)
        )
          continue;
        best = Math.min(best, (head ? 0 : 4) + (text.words.includes(word) ? 0 : 1));
      }
      score += best;
      if (!Number.isFinite(score)) break;
    }
    if (!Number.isFinite(score)) continue;
    if (text.name === raw || text.english === raw) score = -2;
    else if (text.name.startsWith(raw + ' ') || text.english.startsWith(raw + ' ')) score = -1;
    result.push({ food, score });
  }
  return result.sort((a, b) => a.score - b.score).map((r) => r.food);
}
