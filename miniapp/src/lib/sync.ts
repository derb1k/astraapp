import { pull, push, setStatus } from './api';
import { materialize, type Change, type Journal, type SyncPayload } from './sync-types';

// Earlier clients stored a full local copy with no edit log. Import missing
// meals by ID, but never let an old profile or pet overwrite an existing one.
function migrate(legacy: SyncPayload, remote: SyncPayload | null): Change[] {
  const known = new Set(remote?.meals.map((m) => m.id));
  const edits: Change[] = legacy.meals.filter((m) => !known.has(m.id)).map((add) => ({ add }));
  if (legacy.profile && !remote?.profile) edits.push({ profile: legacy.profile });
  if (legacy.pet && !remote?.pet) {
    const { name, species, petting } = legacy.pet;
    edits.push({ pet: { name, species } });
    for (const [day, count] of Object.entries(petting ?? {})) edits.push({ day, count });
  }
  return edits;
}

// read() always includes edits made while requests were in flight.
export async function syncJournal(read: () => Journal, commit: (next: Journal) => void) {
  setStatus('syncing');
  for (let attempt = 0; attempt < 3; attempt++) {
    const remote = await pull();
    const { base, legacy, pending: edits } = read();
    const pending = legacy ? [...migrate(legacy, remote), ...edits] : edits;
    // Never discard a known server snapshot on an empty or rolled-back read.
    if (base && (!remote || (remote.revision ?? 0) < (base.revision ?? 0))) {
      throw new Error('Missing or older server state');
    }
    commit({ base: remote, pending });
    if (!pending.length) break;
    const view = materialize(read());
    // Default form values are local only. Keep older, unconfirmed profiles intact
    // until the owner reviews them. A weight measurement is not a full profile.
    const hasPersonalData =
      remote?.profile ||
      view.profile.setupComplete ||
      pending.some((c) => 'profile' in c && Object.keys(c.profile).some((k) => k !== 'waterGoal'));
    const outgoing: SyncPayload = hasPersonalData
      ? { ...view, waterGoal: undefined }
      : { ...view, profile: null, waterGoal: view.profile.waterGoal };
    const saved = await push(outgoing, remote ? (remote.revision ?? 0) : null);
    if (!saved) {
      if (attempt === 2) throw new Error('Concurrent updates');
      continue;
    }
    commit({ base: saved, pending: read().pending.slice(pending.length) });
    break;
  }
  setStatus('synced');
}
