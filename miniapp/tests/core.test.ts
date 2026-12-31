import {average,dailySeries,normOn} from '../src/lib/summary';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { convertValues, portionSource } from '../src/lib/nutrition';
import { diaryFoods, findSavedCode, matchFoods } from '../src/lib/food-library';
import { alternateBrand } from '../server/src/shared/food-search';
import { searchFoods } from '../src/data/foods';
import { applyPetting, isSpeciesUnlocked, levelFromXp, withProgress } from '../server/src/shared/progress';
import { defaults, materialize, type Journal } from '../src/lib/sync-types';
import { syncJournal } from '../src/lib/sync';
import { pull, push } from '../src/lib/api';
import { dailyNorm, macroNorm, type MealEntry } from '../src/lib/types';

vi.mock('../src/lib/api', () => ({ pull: vi.fn(), push: vi.fn(), setStatus: vi.fn() }));
// Historical portion used by existing clients before the reference catalog update.
const food = {...searchFoods('Гречневая каша')[0],kcal:110,protein:4.2,fat:1.1,carbs:21.3};
const meal: MealEntry = {
  ...food, id: 'm', foodId: food.id, date: '2026-03-01', time: '10:00', grams: 100, mealType: 'breakfast',
};

describe('portion units', () => {
  it.each([[50,55],[100,110],[150,165],[200,220],[300,330]])('%i g', (g, kcal) => {
    expect(convertValues(food, g, '100', 'portion').kcal).toBe(kcal);
    expect(convertValues({...food, kcal}, g, 'portion', 'portion').kcal).toBe(kcal);
  });
  it('keeps the original precision of a small serving when resizing a saved recipe',()=>{
    const per100={kcal:112.3,protein:2.45,fat:1.04,carbs:23.2};
    const small={...meal,foodId:'recipe-1',per100,grams:1,...convertValues(per100,1,'100','portion')};
    expect(convertValues(portionSource(small),200,'100','portion')).toEqual({kcal:225,protein:4.9,fat:2.1,carbs:46.4});
  });
  it('rounds macros once', () => {
    expect(convertValues(food, 200, '100', 'portion')).toEqual({ kcal: 220, protein: 8.4, fat: 2.2, carbs: 42.6 });
    expect(convertValues(food, 300, 'portion', 'portion').kcal).toBe(110);
  });
});

describe('pet progress', () => {
  it('credits unique meal types, revokes XP on deletion and preserves badges', () => {
    const day = (['breakfast','lunch','dinner','snack'] as const).map(mealType => ({...meal, mealType}));
    const full = withProgress(defaults.pet, [...day, meal]);
    expect(full.xp).toBe(40);
    expect(full.achievements).toContain('full');
    expect(withProgress(full, [meal, meal])).toMatchObject({ xp: 10, achievements: full.achievements });
  });
  it('recognises a streak across month boundaries and ignores duplicate days', () => {
    const meals = Array.from({length: 7}, (_,i) => ({
      ...meal, date: new Date(Date.UTC(2024, 1, 26 + i)).toISOString().slice(0,10),
    }));
    expect(withProgress(defaults.pet, meals).achievements).toContain('s7');
    expect(withProgress(defaults.pet, [...meals.slice(1), meals[1]]).achievements).not.toContain('s7');
  });
  it('does not count retried pets twice', () => {
    const p = applyPetting(defaults.pet, meal.date, 3);
    expect(applyPetting(p, meal.date, 3).petsCount).toBe(3);
    expect(withProgress(applyPetting(p, meal.date, 5), [meal]).xp).toBe(15);
  });
  it('checks both level thresholds', () => {
    for (const [species, threshold] of [['dog',100],['guinea',200]] as const) {
      expect(isSpeciesUnlocked(species, levelFromXp(threshold-1).level)).toBe(false);
      expect(isSpeciesUnlocked(species, levelFromXp(threshold).level)).toBe(true);
    }
  });
});

describe('sync', () => {
  let journal: Journal;
  const remote = { ...defaults, revision: 1, meals: [meal] };
  const run = () => syncJournal(() => journal, next => { journal = next; });
  beforeEach(() => {
    vi.resetAllMocks();
    journal = { base: null, pending: [] };
  });
  it('hydrates without reverse write', async () => {
    vi.mocked(pull).mockResolvedValue(remote);
    await run();
    expect(push).not.toHaveBeenCalled();
    expect(materialize(journal).meals).toEqual([meal]);
  });
  it('does not send an unchanged legacy snapshot over a newer profile', async () => {
    journal.legacy = {...remote, profile:{...remote.profile, age:50}};
    vi.mocked(pull).mockResolvedValue(remote);
    await run();
    expect(push).not.toHaveBeenCalled();
    expect(materialize(journal).profile.age).toBe(remote.profile.age);
  });
  it('merges scoped old meals by ID and keeps offline additions during the first pull', async () => {
    journal.legacy = {...remote, meals:[meal,{...meal,id:'old'}]};
    vi.mocked(pull).mockImplementation(async () => {
      journal.pending.push({add:{...meal,id:'new'}});
      return remote;
    });
    vi.mocked(push).mockImplementation(async state => ({...state,revision:2}));
    await run();
    expect(materialize(journal).meals.map(m => m.id)).toEqual(['m','old','new']);
  });
  it('blocks writes after pull errors, empty responses and revision rollback', async () => {
    journal = {base: remote, pending: [{remove: meal.id}]};
    vi.mocked(pull).mockRejectedValueOnce(Error('503')).mockResolvedValueOnce(null).mockResolvedValueOnce({...remote,revision:0});
    for (let i=0; i<3; i++) await expect(run()).rejects.toThrow();
    expect(push).not.toHaveBeenCalled();
    expect(journal.pending).toHaveLength(1);
    expect(journal.base).toBe(remote);
  });
  it('rebases additions, explicit deletions and profile patches on 409', async () => {
    journal.pending = [{remove: meal.id}, {add: {...meal, id:'offline'}}, {profile:{weight:80}}];
    const other = { ...remote, revision: 2, meals:[meal, {...meal,id:'phone'}], profile:{...remote.profile, age:35} };
    vi.mocked(pull).mockResolvedValueOnce(remote).mockResolvedValueOnce(other);
    vi.mocked(push).mockResolvedValueOnce(null).mockImplementationOnce(async s => ({...s,revision:3}));
    await run();
    expect(push).toHaveBeenLastCalledWith(expect.anything(), 2);
    expect(journal.base?.meals.map(m => m.id)).toEqual(['phone','offline']);
    expect(journal.base?.profile).toMatchObject({age:35, weight:80});
    expect(journal.pending).toEqual([]);
  });
  it('retains edits during a pending write and deduplicates replayed IDs', async () => {
    journal.pending = [{add:meal}];
    vi.mocked(pull).mockResolvedValue(remote);
    vi.mocked(push).mockImplementation(async state => {
      journal = {...journal,pending:[...journal.pending,{profile:{age:42}}]};
      return {...state, revision:2};
    });
    await run();
    expect(journal.pending).toEqual([{profile:{age:42}}]);
    expect(materialize(journal).meals).toHaveLength(1);
  });
  it('stops after three conflicts without dropping local changes', async () => {
    journal.pending = [{add:meal}];
    vi.mocked(pull).mockResolvedValue(null);
    vi.mocked(push).mockResolvedValue(null);
    await expect(run()).rejects.toThrow();
    expect(pull).toHaveBeenCalledTimes(3);
    expect(journal.pending).toHaveLength(1);
  });
});

describe('meal corrections', () => {
  it('scales from the catalog without amplifying rounding errors on a tiny portion', () => {
    const small = {...meal, grams:3, ...convertValues(food,3,'100','portion')};
    expect(convertValues(portionSource(small,food),200,'100','portion'))
      .toEqual({kcal:220,protein:8.4,fat:2.2,carbs:42.6});
  });
  it('preserves historical values if the catalog changes', () => {
    expect(convertValues(portionSource({...meal,kcal:135},food),200,'100','portion').kcal).toBe(270);
  });
  it('applies queued edits once, and never revives a deleted meal', () => {
    const updated = {...meal,grams:200,kcal:220};
    const journal = {base:{...defaults, meals:[meal]},pending:[{update:updated},{update:updated}]};
    expect(materialize(journal).meals).toEqual([updated]);
    expect(materialize({...journal,base:defaults}).meals).toEqual([]);
  });
});

describe('personal history', () => {
  it('replays independent changes once and preserves the latest dated weight across devices', () => {
    const base = {
      ...defaults,
      records: { ...defaults.records, weights: [{ id: 'a', date: '2026-03-05', kg: 72, at: 1 }] },
    };
    const pending: Journal['pending'] = [
      { collection: 'weights', value: { id: 'b', date: '2026-02-01', kg: 75, at: 2 } },
      { collection: 'drinks', value: { id: 'c', date: meal.date, water: true, name: 'water', ml: 250 } },
      { collection: 'favorites', value: food },
    ];
    const first = materialize({ base, pending });
    expect(materialize({ base: first, pending })).toEqual(first);
    expect(first.records.weights.map((w) => w.kg)).toEqual([75, 72]);
    expect(first.profile.weight).toBe(72);
    expect(base.records.weights).toHaveLength(1);
    expect(base.records.drinks).toHaveLength(0);
    expect(first.pet.xp).toBe(0);
  });
  it('keeps an older profile value without inventing a date or charting the default weight', () => {
    const pending: Journal['pending'] = [
      { collection: 'weights', value: { id: 'b', date: meal.date, kg: 74, at: 2 } },
    ];
    const migrated = materialize({
      base: { ...defaults, records: undefined, profile: { ...defaults.profile, weight: 72 } },
      pending,
    });
    expect(migrated.profile.previousWeight).toBe(72);
    expect(migrated.records.weights).toHaveLength(1);
    expect(materialize({ base: defaults, pending }).profile.previousWeight).toBeUndefined();
  });
});

describe('calendar summaries', () => {
  it('compares only recorded days and counts each beverage once including a real zero', () => {
    const { records } = materialize({
      base: defaults,
      pending: [
        { collection: 'drinks', value: { id: 'w', date: '2024-02-29', ml: 250, water: true, name: 'water' } },
        { collection: 'drinks', value: { id: 'c', date: '2024-03-01', ml: 1500, water: false, name: 'cola' } },
      ],
    });
    const days = dailySeries(
      '2024-03-01',
      3,
      [{ ...meal, date: '2024-02-29', unit: 'ml', beverage: true, grams: 350, kcal: 0 }],
      records,
    );
    expect(days.map((d) => d.key)).toEqual(['2024-02-28', '2024-02-29', '2024-03-01']);
    expect(average(days, 'fluid')).toBe(1050);
    expect(average(days, 'water')).toBe(125);
    expect(average(days, 'kcal')).toBe(0);
    expect(average(days.slice(0, 1), 'kcal')).toBeNull();
  });
  it('keeps the last daily target across offline changes on different dates', () => {
    const { records } = materialize({
      base: defaults,
      pending: [
        { profile: { setupComplete: true, customGoal: 2100 } },
        { goalDate: '2025-12-30' },
        { profile: { customGoal: 2200 } },
        { goalDate: '2025-12-30' },
        { profile: { customGoal: 2300 } },
        { goalDate: '2026-01-01' },
      ],
    });
    expect(records.goals).toHaveLength(2);
    expect(normOn('2025-12-29', records)).toBeUndefined();
    expect(normOn('2025-12-31', records)).toBe(2200);
    expect(normOn('2026-01-03', records)).toBe(2300);
  });
});

describe('profile confirmation and legacy data', () => {
  it('requires review of auto-completed defaults without erasing old goals or measurements', () => {
    const records = {
      ...defaults.records,
      goals: [{ id: '2026-03-01', kcal: 2200 }],
      weights: [{ id: 'w', date: '2026-03-01', at: 10, kg: 78 }],
    };
    const base = {
      ...defaults,
      profile: { ...defaults.profile, setupComplete: true, customGoal: 2200 },
      records,
    };
    const view = materialize({ base, pending: [] });
    expect(view.profile.setupComplete).toBe(false);
    expect(view.profile.customGoal).toBe(2200);
    expect(view.profile.weight).toBe(78);
    expect(view.records).toEqual(records);
    expect(dailyNorm(view.profile)).toBeUndefined();
    const confirmed = materialize({
      base,
      pending: [{ profile: { setupComplete: true, confirmedByUser: true } }],
    });
    expect(dailyNorm(confirmed.profile)).toBe(2200);
    expect(dailyNorm(materialize({ base: confirmed, pending: [] }).profile)).toBe(2200);
  });

  it('never calculates macros or targets before confirmation or for a minor with old settings', () => {
    for (const profile of [
      defaults.profile,
      { ...defaults.profile, age: 17, setupComplete: true, customGoal: 2100 },
    ]) {
      expect(dailyNorm(profile)).toBeUndefined();
      expect(macroNorm(profile)).toBeUndefined();
    }
    const base = { ...defaults, profile: { ...defaults.profile, setupComplete: true, age: 31 } };
    const corrected = materialize({
      base,
      pending: [{ profile: { customGoal: 2000 } }, { goalDate: '2026-03-01' }, { profile: { age: 17 } }],
    });
    expect(corrected.records.goals).toEqual([]);
    expect(corrected.profile.customGoal).toBeNull();
  });
});

describe('packaged foods and diary recall', () => {
  it('uses the entire brand and qualifiers across alphabets', () => {
    const names = [
      'Cola · Dobry',
      'Dobry Cola Zero Sugar',
      'Cola · Другой бренд',
      'Dobry Cola без добавленного сахара',
    ];
    const foods = names.map((name, i) => ({ ...food, id: 'sample-' + i, name, englishName: undefined }));
    expect(matchFoods('Добрый Кола без сахара', foods).map((f) => f.name)).toEqual([names[1]]);
    expect(matchFoods('Даниссимо 5%', [{ ...food, name: 'Danissimo 15%' }])).toEqual([]);
    expect(matchFoods('Вкусно — и точка', [{ ...food, name: 'McDonald’s Биг Мак' }])).toEqual([]);
    expect(alternateBrand('Даниссимо 5%')).toBe('danissimo 5%');
    expect(alternateBrand('Добрый Кола без сахара')).toContain('без сахара');
  });

  it('matches local and US reference foods without treating different variants as identical', () => {
    expect(searchFoods('батон')[0].name).toBe('Белый хлеб');
    expect(searchFoods('батон').some((item) => item.name.includes('батончик'))).toBe(false);
    expect(searchFoods('изюм')[0].englishName).toBe('Raisins, dark, seedless');
    expect(searchFoods('изолят')[0].englishName).toContain('Whey protein');
    expect(searchFoods('сникерс')[0].name).toBe('Snickers батончик (США)');
    expect(searchFoods('редбулл без сахара')[0].name).toContain('без сахара');
    expect(searchFoods('бургер кинг картошка фри')[0].name).toContain('Burger King картофель фри');
    expect(searchFoods('киноа сухая')[0].name).toBe('Киноа сухая');
    expect(searchFoods('Киноа отварная')[0].kcal).toBe(120);
    expect(searchFoods('Киноа сухая')[0].kcal).not.toBe(120);
    expect(searchFoods('авокадо')[0].englishName).toBe('Avocados, raw');
  });

  it('recognises the same GTIN with different padding, without numeric coercion', () => {
    const pack = { ...food, id: 'off-04006381333931' };
    expect(findSavedCode([pack], '4006381333931')).toBe(pack);
    expect(findSavedCode([pack], '4006381333932')).toBeUndefined();
    expect(findSavedCode([{ ...food, barcode: '4006381333931' }], '04006381333931')).toMatchObject({
      barcode: '4006381333931',
    });
  });

  it('repeats exact unrounded portions and keeps distinct manual items and drink settings', () => {
    const per100 = { kcal: 123.456, protein: 7.3, fat: 1.04, carbs: 24 };
    const manual = { ...meal, foodId: 'custom', name: 'Обед', per100 };
    const cards = diaryFoods([
      manual,
      { ...manual, id: 'm2', name: 'Ужин' },
      { ...manual, id: 'm3', grams: 153 },
      { ...manual, id: 'm4', unit: 'ml', beverage: false, name: 'Соус' },
    ]);
    expect(cards.map((f) => f.name)).toEqual(['Соус', 'Обед', 'Ужин']);
    expect(cards[0]).toMatchObject({ unit: 'ml', beverage: false });
    expect(cards[1]).toMatchObject({ ...per100, defaultPortion: 153 });
    expect(new Set(cards.map((f) => f.id)).size).toBe(3);
  });
});
