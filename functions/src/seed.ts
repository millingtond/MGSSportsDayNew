/**
 * Season set-up callables (admin-only, run with the Functions service account, so a teacher can
 * set up a season from the admin app with no service-account key):
 *   seedSeason      — initialise (or, with force, reset) a season from the canonical seed data
 *   startSeason     — roll forward to the NEXT season: carry the records over, archive the old one
 *   publishSchedule — (re)publish just the timetable
 */

import { onCall, HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import { computeStandings, rollRecords } from '@mgs/scoring';
import { seasonYear } from '@mgs/config-types';
import type { DisplayControl, Form, RecordDoc, SeasonConfig } from '@mgs/config-types';
import {
  SEASON_ID,
  YEAR_GROUPS,
  EVENTS,
  RECORDS,
  buildForms,
  buildContests,
  buildSeasonConfig,
  buildSchedule,
  eventDateFor,
  hasRoster,
  rosterFor,
} from '@mgs/season-data';
import { db, REGION, requireAdmin, actorName, writeAudit, assertSeasonWritable } from './shared';

/** VALIDATE rather than coerce — a malformed id must NEVER silently collapse to the live season. */
function parseSeasonId(raw: unknown, fallback: string): string {
  if (raw === undefined || raw === null) return fallback;
  if (typeof raw !== 'string' || !/^[a-zA-Z0-9_-]{1,40}$/.test(raw)) {
    throw new HttpsError('invalid-argument', 'Invalid seasonId — letters, numbers, dash and underscore only.');
  }
  return raw;
}

/** A record with this year's marks cleared, stamped with the season's year. */
function clearCurrent(r: RecordDoc, seasonId: string): RecordDoc {
  return { ...r, currentScore: null, currentForm: null, currentYear: Number(seasonYear(seasonId)) || r.currentYear, doScore: 0 };
}

async function recordsOf(seasonId: string): Promise<RecordDoc[]> {
  const snap = await db.collection(`seasons/${seasonId}/records`).get();
  return snap.docs.map((d) => d.data() as RecordDoc);
}

/**
 * The standing records a (re)seeded season starts from:
 *  - a season made by startSeason keeps its OWN rolled-forward standing records on a reset;
 *  - a rehearsal season copies the live season's standing records (so a 2027 dry run shows the
 *    2027 records, not the 2026 ones baked into the seed data);
 *  - otherwise (the first season, or the live one with no history) the seed data's RECORDS.
 * This year's marks are always cleared.
 */
async function baseRecords(seasonId: string, prev: Partial<SeasonConfig> | undefined): Promise<RecordDoc[]> {
  if (prev?.previousSeasonId) {
    const own = await recordsOf(seasonId);
    if (own.length) return own.map((r) => clearCurrent(r, seasonId));
  }
  if (seasonId !== SEASON_ID) {
    const live = await recordsOf(SEASON_ID);
    if (live.length) return live.map((r) => clearCurrent(r, seasonId));
  }
  return RECORDS.map((r) => clearCurrent(r, seasonId));
}

/**
 * Wipe and (re)write everything a season needs: config, roster, contests, records, standings,
 * display control, timetable — and that season's own submissions. Shared by seedSeason and
 * startSeason.
 */
async function writeSeason(
  seasonId: string,
  records: RecordDoc[],
  uid: string,
  extra: Pick<SeasonConfig, 'previousSeasonId' | 'startedAt'>,
): Promise<{ forms: Form[]; contests: number }> {
  const seasonRef = db.doc(`seasons/${seasonId}`);

  // Clear existing season data first so a re-seed with an updated roster leaves no
  // stragglers (form/contest IDs change when the codes change).
  await Promise.all([
    db.recursiveDelete(seasonRef.collection('forms')),
    db.recursiveDelete(seasonRef.collection('events')),
    db.recursiveDelete(seasonRef.collection('yearGroups')),
    db.recursiveDelete(seasonRef.collection('contests')),
    db.recursiveDelete(seasonRef.collection('records')),
  ]);
  // Submissions share one collection across seasons: clear ONLY this season's, so resetting
  // 2027 can never touch 2026's (archived) submissions, and a rehearsal never touches the live one.
  const subs = await db.collection('submissions').where('seasonId', '==', seasonId).get();
  await Promise.all(subs.docs.map((d) => d.ref.delete()));

  const forms = buildForms(seasonId);
  const contests = buildContests();
  const config: SeasonConfig = { ...buildSeasonConfig(seasonId), ...extra };
  // Firestore rejects `undefined` field values.
  for (const k of ['previousSeasonId', 'startedAt'] as const) if (config[k] === undefined) delete config[k];

  let batch = db.batch();
  let ops = 0;
  const set = async (
    ref: FirebaseFirestore.DocumentReference,
    value: FirebaseFirestore.DocumentData,
  ): Promise<void> => {
    batch.set(ref, value);
    if (++ops >= 400) {
      await batch.commit();
      batch = db.batch();
      ops = 0;
    }
  };

  await set(seasonRef, config);
  for (const yg of YEAR_GROUPS) await set(seasonRef.collection('yearGroups').doc(yg.id), yg);
  for (const f of forms) await set(seasonRef.collection('forms').doc(f.id), f);
  for (const ev of EVENTS) await set(seasonRef.collection('events').doc(ev.id), ev);
  for (const c of contests) await set(seasonRef.collection('contests').doc(c.id), c);
  for (const r of records) await set(seasonRef.collection('records').doc(r.id), r);

  const standings = computeStandings({ contests, records, forms, config });
  standings.computedAt = Date.now();
  await set(db.doc(`standings/${seasonId}`), standings);

  const control: DisplayControl = {
    seasonId,
    mode: 'live',
    message: null,
    revealScope: null,
    updatedAt: Date.now(),
    updatedBy: uid,
  };
  await set(db.doc(`control/${seasonId}`), control);

  // The day's running order (timetable). World-readable; admins edit the offset on the day.
  await set(db.doc(`schedule/${seasonId}`), { seasonId, offsetMin: 0, eventDate: eventDateFor(seasonId), slots: buildSchedule() });

  await batch.commit();
  return { forms, contests: contests.length };
}

export const seedSeason = onCall({ region: REGION }, async (req: CallableRequest) => {
  const uid = requireAdmin(req);
  const name = actorName(req);
  const force = (req.data as { force?: boolean })?.force === true;
  // Defaults to the live season; a dry-run/rehearsal passes its own id.
  const seasonId = parseSeasonId((req.data as { seasonId?: unknown })?.seasonId, SEASON_ID);
  const seasonRef = db.doc(`seasons/${seasonId}`);
  // A past season is history: never reset it.
  await assertSeasonWritable(seasonId);

  const existing = await seasonRef.collection('contests').limit(1).get();
  if (!existing.empty && !force) {
    throw new HttpsError('already-exists', 'The season is already set up. Re-seed with force to reset it.');
  }

  const prev = (await seasonRef.get()).data() as Partial<SeasonConfig> | undefined;
  const records = await baseRecords(seasonId, prev);
  const { forms, contests } = await writeSeason(seasonId, records, uid, {
    previousSeasonId: prev?.previousSeasonId,
    startedAt: prev?.startedAt,
  });

  // A LIVE reset also clears the audit log, AFTER the reseed succeeds so a mid-run failure leaves
  // it intact (retryable). Done before the writeAudit below, so the fresh audit keeps just this
  // reset entry. A season made by startSeason clears only its own entries (since it started), so
  // the previous seasons' history survives.
  // Station ACCESS CODES ARE KEPT: the runbook resets after the rehearsal, by which point the QR
  // cards are printed — wiping the codes would leave every marshal with a dead card on the day.
  // Test codes are removed individually on the Access codes page (deleteCode also revokes any
  // phones minted from them, which a bulk delete here never did).
  if (force && seasonId === SEASON_ID) {
    if (prev?.startedAt) {
      const old = await db.collection('audit').where('ts', '>=', prev.startedAt).get();
      await Promise.all(old.docs.map((d) => d.ref.delete()));
    } else {
      await db.recursiveDelete(db.collection('audit'));
    }
  }

  await writeAudit(
    'config-change',
    `seasons/${seasonId}`,
    null,
    { seeded: true, force },
    uid,
    name,
    force ? 'season reset from seed' : 'season initialised from seed',
  );

  return { ok: true, forms: forms.length, events: EVENTS.length, contests, records: records.length };
});

/**
 * Roll forward to the next season. Creates `toSeasonId` from its roster in the season data,
 * carries last season's records over (a broken record becomes the standing record), and
 * archives `fromSeasonId` so its results can never change again. Its standings stay public for
 * the Hall of Fame. Going live is then a one-line code change (SEASON_ID) and a deploy.
 */
export const startSeason = onCall({ region: REGION }, async (req: CallableRequest) => {
  const uid = requireAdmin(req);
  const name = actorName(req);
  const data = (req.data ?? {}) as { fromSeasonId?: unknown; toSeasonId?: unknown; force?: unknown };
  const fromSeasonId = parseSeasonId(data.fromSeasonId, SEASON_ID);
  const toSeasonId = parseSeasonId(data.toSeasonId, '');
  const force = data.force === true;
  if (!toSeasonId) throw new HttpsError('invalid-argument', 'Which season are you starting? (toSeasonId)');
  if (toSeasonId === fromSeasonId) throw new HttpsError('invalid-argument', 'The new season must differ from the old one.');
  if (!hasRoster(toSeasonId)) {
    throw new HttpsError(
      'failed-precondition',
      `There is no ${seasonYear(toSeasonId)} roster in the season data yet. Add its form codes (tools/seed/src/data.ts), deploy the functions, then try again.`,
    );
  }
  await assertSeasonWritable(toSeasonId);

  const fromRef = db.doc(`seasons/${fromSeasonId}`);
  const fromSnap = await fromRef.get();
  const fromRecords = await recordsOf(fromSeasonId);
  if (!fromSnap.exists || !fromRecords.length) {
    throw new HttpsError('not-found', `Season ${fromSeasonId} has no records to carry forward.`);
  }
  const toRef = db.doc(`seasons/${toSeasonId}`);
  const existing = await toRef.collection('contests').limit(1).get();
  if (!existing.empty && !force) {
    throw new HttpsError('already-exists', `Season ${toSeasonId} already exists. Start it again with force to rebuild it.`);
  }

  // Holders are written as the form's display label ('9AAG/PH'), like the historical records.
  const fromForms = await db.collection(`seasons/${fromSeasonId}/forms`).get();
  const labelOf = new Map(fromForms.docs.map((d) => [d.id, (d.data() as Form).label]));
  const nextYear = Number(seasonYear(toSeasonId));
  const rolled = rollRecords(fromRecords, { holderLabel: (id) => labelOf.get(id), nextYear });
  const carried = rolled.filter((r, i) => r.standingScore !== fromRecords[i]!.standingScore).length;

  const startedAt = Date.now();
  const { forms, contests } = await writeSeason(toSeasonId, rolled, uid, { previousSeasonId: fromSeasonId, startedAt });
  await fromRef.update({ status: 'archived', archivedAt: startedAt });

  await writeAudit(
    'config-change',
    `seasons/${toSeasonId}`,
    null,
    { startedFrom: fromSeasonId, recordsCarried: carried, archived: fromSeasonId },
    uid,
    name,
    `season ${toSeasonId} started from ${fromSeasonId}; ${fromSeasonId} archived`,
  );

  return {
    ok: true,
    fromSeasonId,
    toSeasonId,
    forms: forms.length,
    contests,
    records: rolled.length,
    recordsCarried: carried,
    provisional: rosterFor(toSeasonId).provisional ?? null,
  };
});

// Publish (or refresh) just the timetable for a season — WITHOUT a full reseed, so the schedule
// can appear (or be corrected) without wiping results, access codes or the audit log. Preserves
// the current "running behind" offset if one is already set.
export const publishSchedule = onCall({ region: REGION }, async (req: CallableRequest) => {
  const uid = requireAdmin(req);
  const name = actorName(req);
  const seasonId = parseSeasonId((req.data as { seasonId?: unknown })?.seasonId, SEASON_ID);
  const ref = db.doc(`schedule/${seasonId}`);
  const existing = await ref.get();
  // Preserve any admin-set offset / event date; default the date to Sports Day on first publish.
  const offsetMin = (existing.data()?.offsetMin as number) ?? 0;
  const eventDate = (existing.data()?.eventDate as string) ?? eventDateFor(seasonId);
  const slots = buildSchedule();
  await ref.set({ seasonId, offsetMin, eventDate, slots });
  await writeAudit('config-change', `schedule/${seasonId}`, null, { slots: slots.length }, uid, name, 'timetable published');
  return { ok: true, slots: slots.length };
});
