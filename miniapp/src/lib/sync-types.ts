import { applyRecord, emptyRecords, type RecordChange } from '../../server/src/shared/records';
import { dailyNorm, type RecordsData } from './types';
import type { MealEntry, PetState, UserProfile } from './types';
import type { SyncPayload } from '../../server/src/shared/types';
import { applyPetting, withProgress } from '../../server/src/shared/progress';

export type { SyncPayload };
export type Change =
  | { goalDate: string }
  | RecordChange
  | { add: MealEntry }
  | { update: MealEntry }
  | { remove: string }
  | { profile: Partial<UserProfile> }
  | { pet: Partial<Pick<PetState, 'name' | 'species'>> }
  | { day: string; count: number };

export interface Journal {
  // Previous per-account format lacks a server revision. Never interpret it as a deletion.
  legacy?: SyncPayload;
  base: SyncPayload | null;
  pending: Change[];
}

type View = SyncPayload & { records: RecordsData; pet: PetState; profile: UserProfile };

export const defaults: View = {
  records: emptyRecords(),
  meals: [],
  profile: {
    gender: 'm',
    age: 28,
    weight: 75,
    height: 178,
    activity: 1.375,
    goal: 'maintain',
    customGoal: null,
  },
  pet: { species: 'cat', name: 'Персик', xp: 0, mood: 70, petsCount: 0, achievements: [] },
  savedAt: '1970-01-01T00:00:00.000Z',
};

// Replay only explicit edits. A missing meal on this device is never a deletion.
export function materialize({ base, pending, legacy }: Journal): View {
  base ??= legacy ?? null;
  const entries = new Map((base?.meals ?? []).map((m) => [m.id, m]));
  const profile = { ...defaults.profile, waterGoal: base?.waterGoal, ...base?.profile };
  // A pre-fix client marked the default profile complete after a single
  // measurement. Ask for review, retaining every field and the history.
  if (
    base?.profile?.setupComplete &&
    !profile.confirmedByUser &&
    (['gender', 'age', 'height', 'activity', 'goal'] as const).every(
      (k) => profile[k] === defaults.profile[k],
    )
  ) {
    profile.setupComplete = false;
  }
  const records = emptyRecords();
  if (base?.records) {
    for (const key of Object.keys(records) as (keyof RecordsData)[])
      Object.assign(records, { [key]: [...(base.records[key] ?? [])] });
  }
  let pet = { ...defaults.pet, ...base?.pet };

  for (const change of pending) {
    if ('goalDate' in change) {
      const latest = records.weights.reduce<(typeof records.weights)[number] | undefined>(
        (a, b) => (!a || b.date > a.date || (b.date === a.date && b.at >= a.at) ? b : a),
        undefined,
      );
      const kcal = dailyNorm({ ...profile, weight: latest?.kg ?? profile.weight });
      if (kcal !== undefined)
        applyRecord(records, {
          collection: 'goals',
          value: { id: change.goalDate, kcal },
        });
    } else if ('collection' in change) applyRecord(records, change);
    else if ('add' in change) {
      if (!entries.has(change.add.id)) entries.set(change.add.id, change.add);
    } else if ('update' in change) {
      // Replaying an offline correction must never recreate a deleted meal.
      if (entries.has(change.update.id)) entries.set(change.update.id, change.update);
    } else if ('remove' in change) entries.delete(change.remove);
    else if ('profile' in change) Object.assign(profile, change.profile);
    else if ('pet' in change) Object.assign(pet, change.pet);
    else pet = applyPetting(pet, change.day, change.count);
  }
  const meals = [...entries.values()];
  records.weights.sort((a, b) => a.date.localeCompare(b.date) || a.at - b.at);
  if (records.weights.length) {
    // Older versions only saved a profile value. The last sync date is not a measurement.
    if (
      !base?.records?.weights.length &&
      base?.profile &&
      !base.profile.setupComplete &&
      base.profile.weight !== defaults.profile.weight &&
      profile.previousWeight === undefined
    ) {
      profile.previousWeight = base.profile.weight;
    }
    profile.weight = records.weights[records.weights.length - 1].kg;
  }

  if (profile.age < 18) {
    // Drop unsent targets from an adult draft if the age was corrected before sync.
    records.goals = [...(base?.records?.goals ?? [])];
    profile.goal = 'maintain';
    profile.customGoal = null;
    profile.targetWeight = null;
    profile.startingWeight = null;
  }
  records.goals.sort((a, b) => a.id.localeCompare(b.id));
  return { ...(base ?? defaults), records, meals, profile, pet: withProgress(pet, meals) };
}
