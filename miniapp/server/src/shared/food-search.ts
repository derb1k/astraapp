import type { FoodItem } from './types.js';

// Keep original labels and nutrition. Expand common Russian search words into
// English terms so the same queries also cover untranslated USDA entries.
const synonyms = new Map(
  Object.entries({
    гречка: 'buckwheat',
    батон: 'loaf',
    изюм: 'raisins',
    изолят: 'isolate',
    чизбургер: 'cheeseburger',
    гамбургер: 'hamburger',
    воппер: 'whopper',
    фри: 'fries',
    орехи: 'nuts',
    батончик: 'bar',
    крылышки: 'wing',
    креветка: 'shrimp',
    овсяные: 'oats',
    греческий: 'greek',
    йогурты: 'yogurt',
    шоколадный: 'chocolate',
    какао: 'cocoa',
    кабачок: 'zucchini',
    баклажан: 'eggplant',
    тофу: 'tofu',
    крекер: 'cracker',
    попкорн: 'popcorn',
    паста: 'pasta',
    майонез: 'mayonnaise',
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
    картошка: 'картофель',
    картошки: 'картофель',
    сникерсы: 'сникерс',
    йогурта: 'йогурт',
    печенья: 'печенье',
    шампиньон: 'шампиньоны',
    голубики: 'голубика',
    малины: 'малина',
    клубники: 'клубника',
    творога: 'творог',
    молока: 'молоко',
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
// Spelling variants identify a label, never its recipe or nutrition.
// Do not merge unrelated chains or substitute a different regional brand.
const brandSpellings: [string, string][] = [
  ['добрый', 'dobry'],
  ['даниссимо', 'danissimo'],
  ['простоквашино', 'prostokvashino'],
  ['активиа', 'activia'],
  ['данон', 'danone'],
  ['чудо', 'chudo'],
  ['эпика', 'epica'],
  ['вкусвилл', 'vkusvill'],
  ['мираторг', 'miratorg'],
  ['макфа', 'makfa'],
  ['сникерс', 'snickers'],
  ['твикс', 'twix'],
  ['скитлс', 'skittles'],
  ['кит кат', 'kit kat'],
  ['милки вей', 'milky way'],
  ['тоблерон', 'toblerone'],
  ['ред булл', 'red bull'],
  ['бургер кинг', 'burger king'],
  ['макдоналдс', 'mcdonalds'],
  ['сабвей', 'subway'],
  ['кфс', 'kfc'],
  ['доритос', 'doritos'],
  ['орео', 'oreo'],
  ['пепси', 'pepsi'],
  ['спрайт', 'sprite'],
  ['кола', 'cola'],
  ['кока', 'coca'],
  ['вкусно и точка', 'vkusno i tochka'],
];
const spellings = new Map(brandSpellings);
function words(value: string) {
  return value
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/(\d),(\d)/g, '$1.$2')
    .replace(/(\d)\s+%/g, '$1%')
    .replace(/[’']/g, '')
    .replace(/[^\p{L}\d.%]+/gu, ' ')
    .trim()
    .replace(/(^| )(редбулл|redbull)(?= |$)/g, '$1red bull')
    .replace(/(^| )(киткат|kitkat)(?= |$)/g, '$1kit kat')
    .replace(/(^| )(добрый|dobriy|dobryi|dobryy)(?= |$)/g, '$1dobry');
}
const normalize = (value: string) => {
  let text = words(value);
  for (const [ru, en] of spellings) {
    if (text.includes(ru))
      text = (' ' + text + ' ')
        .split(' ' + ru + ' ')
        .join(' ' + en + ' ')
        .trim();
  }
  return text.replace(/(^| )(без сахара|sugar free|zero sugar|no sugar)(?= |$)/g, '$1sugarfree');
};

// Allow an explicit second search, without automatically spending another
// upstream request or dropping the requested product modifiers.
export function alternateBrand(query: string) {
  const clean = query
    .trim()
    .toLowerCase()
    .replace(/[–—-]+/g, ' ')
    .replace(/\s+/g, ' ');
  for (const [ru, en] of brandSpellings) {
    for (const [from, to] of [
      [ru, en],
      [en, ru],
    ]) {
      const phrase = ' ' + clean + ' ';
      if (phrase.includes(' ' + from + ' ')) return phrase.replace(' ' + from + ' ', ' ' + to + ' ').trim();
    }
  }
}

export function searchText(f: FoodItem) {
  // Some USDA entries prefix a drink with its parent company. That
  // company name alone doesn't make a lemonade or energy drink a cola.
  const label = (name: string) =>
    normalize(name.replace(/^Beverages, (?:the )?coca-cola(?: company)?, /i, 'Beverages, '));
  const name = label(f.name);
  const english = label(f.englishName ?? '');
  return { name, english, words: (name + ' ' + english).split(' ') };
}

export function rankFoods(query: string, index: { food: FoodItem; text: ReturnType<typeof searchText> }[]) {
  const raw = normalize(query);
  if (!raw) return query.trim() ? [] : index.map((x) => x.food);
  const terms = raw.split(' ').map((word) => {
    const form = forms.get(word) ?? word;
    const alias = synonyms.get(form);
    const variants = new Set([word, spellings.get(form) ?? form]);
    if (alias) variants.add(alias);
    if (form === 'картофель') variants.add('potato');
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
        const exact = /^\d/.test(word) || word === 'батон' || word === 'cola' || word === 'sugar';
        const pos = text.words.findIndex((w) => (exact ? w === word : w.startsWith(word)));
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
