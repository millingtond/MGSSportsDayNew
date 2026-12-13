/**
 * The commit gate: the Cloud Functions that are the ONLY writers of scored data.
 * Calls the real callables through `.run(request)` (the same handler Firebase invokes),
 * with the Admin SDK pointed at the Firestore emulator. Each test seeds its own season id
 * via the real seedSeason callable, so tests are isolated and never touch '2026'.
 *
 * Run (from the repo root): pnpm test:emulator
 */

import { describe, expect, it } from 'vitest';
import type { CallableRequest } from 'firebase-functions/v2/https';
import { computeStandings, pointsForPlacement } from '@mgs/scoring';
import { RETENTION_DAYS } from '@mgs/config-types';
import type { Contest, Form, RecordDoc, SeasonConfig, Standings } from '@mgs/config-types';
import * as fns from '../src/index';
import { db, recompute, recomputeHooks } from '../src/shared';

// ---- callers -----------------------------------------------------------------------------

type Auth = CallableRequest['auth'];
const ADMIN: Auth = { uid: 'admin-1', token: { admin: true, email: 'tent@mgs.test' } } as unknown as Auth;
const ADMIN_2: Auth = { uid: 'admin-2', token: { admin: true, email: 'helper@mgs.test' } } as unknown as Auth;
const PREFECT: Auth = {
  uid: 'prefect-1',
  token: { role: 'prefect', codeId: 'code-100m', areaCode: '100m-Finish', eventScope: ['100m'] },
} as unknown as Auth;
const SIGNED_IN_NO_ROLE: Auth = { uid: 'user-1', token: { email: 'someone@mgs.test' } } as unknown as Auth;
const ADMIN_CLAIM_AS_STRING: Auth = { uid: 'user-2', token: { admin: 'true' } } as unknown as Auth;

interface Callable {
  run: (req: CallableRequest) => unknown;
}
/** `auth`: who is calling (default the tent admin); pass `null` for a signed-out caller. */
const call = (fn: Callable, data: unknown, auth: Auth | null = ADMIN): Promise<any> =>
  Promise.resolve(
    fn.run({ data, auth: auth ?? undefined, rawRequest: {} as never, acceptsStreaming: false } as CallableRequest),
  );

// ---- fixtures ----------------------------------------------------------------------------

let seasonCounter = 0;
/** A fresh, fully-seeded season (real seedSeason callable), unique per test. */
async function freshSeason(): Promise<string> {
  const seasonId = `t${Date.now().toString(36)}-${++seasonCounter}`;
  await call(fns.seedSeason, { seasonId });
  return seasonId;
}

async function y9Forms(seasonId: string): Promise<Form[]> {
  const snap = await db.collection(`seasons/${seasonId}/forms`).where('year', '==', 'Y9').get();
  return snap.docs.map((d) => d.data() as Form).sort((a, b) => a.id.localeCompare(b.id));
}
const inOrder = (forms: Form[]) => forms.map((f, i) => ({ formId: f.id, position: i + 1 }));

async function standings(seasonId: string): Promise<Standings> {
  return (await db.doc(`standings/${seasonId}`).get()).data() as Standings;
}
async function contest(seasonId: string, id: string): Promise<Contest> {
  return (await db.doc(`seasons/${seasonId}/contests/${id}`).get()).data() as Contest;
}

/** Recompute from scratch with the pure engine, straight from what is stored. */
async function fromScratch(seasonId: string): Promise<Standings> {
  const s = db.doc(`seasons/${seasonId}`);
  const [cfg, forms, contests, records] = await Promise.all([
    s.get(),
    s.collection('forms').get(),
    s.collection('contests').get(),
    s.collection('records').get(),
  ]);
  return computeStandings({
    config: cfg.data() as SeasonConfig,
    forms: forms.docs.map((d) => d.data() as Form),
    contests: contests.docs.map((d) => d.data() as Contest),
    records: records.docs.map((d) => d.data() as RecordDoc),
  });
}

/** The parts of the standings the public sees (strips timestamps / previous-position arrows). */
function table(s: Standings) {
  return {
    progress: s.progress,
    sourceHash: s.sourceHash,
    forms: Object.fromEntries(
      Object.entries(s.forms).map(([id, f]) => [
        id,
        { total: f.total, regular: f.regularPoints, bonus: f.bonusPoints, yearPos: f.yearPos, schoolPos: f.schoolPos, byEvent: f.byEvent },
      ]),
    ),
    broken: s.records.broken.map((b) => b.recordId).sort(),
  };
}

const CONTEST = 'Y9__100m__A';

// =========================================================================================
describe('only admins can commit', () => {
  const NON_ADMINS: [string, Auth | null][] = [
    ['signed out', null],
    ['a prefect', PREFECT],
    ['a signed-in user with no role', SIGNED_IN_NO_ROLE],
    ['a user whose admin claim is the string "true"', ADMIN_CLAIM_AS_STRING],
  ];

  it.each(NON_ADMINS)('%s cannot commit, and nothing changes', async (_who, auth) => {
    const seasonId = await freshSeason();
    const before = await standings(seasonId);
    const forms = await y9Forms(seasonId);

    await expect(call(fns.commitContest, { seasonId, contestId: CONTEST, placements: inOrder(forms) }, auth)).rejects.toMatchObject({
      code: auth ? 'permission-denied' : 'unauthenticated',
    });

    const c = await contest(seasonId, CONTEST);
    expect(c.status).toBe('outstanding');
    expect(c.version).toBe(0);
    expect((await db.collection(`seasons/${seasonId}/contests/${CONTEST}/versions`).get()).empty).toBe(true);
    expect(table(await standings(seasonId))).toEqual(table(before));
  });

  // Every callable that changes scored data or access must be admin-only.
  const ADMIN_ONLY: [string, Callable][] = [
    ['commitContest', fns.commitContest],
    ['voidContest', fns.voidContest],
    ['unvoidContest', fns.unvoidContest],
    ['recordEntry', fns.recordEntry],
    ['recomputeStandings', fns.recomputeStandings],
    ['requestClarification', fns.requestClarification],
    ['deleteSubmission', fns.deleteSubmission],
    ['seedSeason', fns.seedSeason],
    ['startSeason', fns.startSeason],
    ['publishSchedule', fns.publishSchedule],
    ['applyRetention', fns.applyRetention],
    ['setCodeActive', fns.setCodeActive],
    ['deleteCode', fns.deleteCode],
    ['addAdmin', fns.addAdmin],
    ['removeAdmin', fns.removeAdmin],
  ];
  it.each(ADMIN_ONLY)('%s rejects a prefect', async (_name, fn) => {
    await expect(call(fn, { seasonId: 'never-created', contestId: CONTEST }, PREFECT)).rejects.toMatchObject({
      code: 'permission-denied',
    });
  });

  it('an admin commit scores it, versions it, audits it and resolves the pending submissions', async () => {
    const seasonId = await freshSeason();
    const otherSeason = await freshSeason();
    const forms = await y9Forms(seasonId);

    // Pending prefect submissions for this contest: one in this season, one in another season.
    const sub = (sid: string) => ({ seasonId: sid, contestId: CONTEST, status: 'pending' });
    await db.doc(`submissions/${seasonId}__dev1__${CONTEST}`).set(sub(seasonId));
    await db.doc(`submissions/${otherSeason}__dev1__${CONTEST}`).set(sub(otherSeason));

    const res = await call(fns.commitContest, { seasonId, contestId: CONTEST, placements: inOrder(forms) });
    expect(res).toMatchObject({ ok: true, version: 1, action: 'commit' });

    const c = await contest(seasonId, CONTEST);
    expect(c.status).toBe('committed');
    expect(c.committedBy).toBe('admin-1');
    expect((await db.doc(`seasons/${seasonId}/contests/${CONTEST}/versions/1`).get()).exists).toBe(true);

    const s = await standings(seasonId);
    expect(s.forms[forms[0]!.id]!.regularPoints).toBe(31); // A-string winner
    expect(s.forms[forms[0]!.id]!.yearPos).toBe(1);
    expect(s.progress.committed).toBe(1);

    expect((await db.doc(`submissions/${seasonId}__dev1__${CONTEST}`).get()).get('status')).toBe('committed');
    // Dry-run isolation: another season's submission for the same contest id is untouched.
    expect((await db.doc(`submissions/${otherSeason}__dev1__${CONTEST}`).get()).get('status')).toBe('pending');

    const audit = await db.collection('audit').where('target', '==', `contests/${CONTEST}`).where('action', '==', 'commit').get();
    expect(audit.docs.some((d) => d.get('actor') === 'admin-1')).toBe(true);
  });
});

// =========================================================================================
describe('the commit gate rejects bad input', () => {
  it("keeps a field event's marks on the committed result, and drops a mark that is not a number", async () => {
    const seasonId = await freshSeason();
    const [a, b, c] = await y9Forms(seasonId);
    const placements = [
      { formId: a!.id, position: 1, mark: 9.41 },
      { formId: b!.id, position: 2, mark: 'far' },
      { formId: c!.id, position: 2, mark: 8.05 },
    ];
    await call(fns.commitContest, { seasonId, contestId: 'Y9__shot__A', placements });
    const stored = (await contest(seasonId, 'Y9__shot__A')).placements;
    expect(stored).toEqual([
      { formId: a!.id, position: 1, mark: 9.41 },
      { formId: b!.id, position: 2 },
      { formId: c!.id, position: 2, mark: 8.05 },
    ]);
  });

  it('rejects a form placed twice, empty placements, bad positions and unknown contests', async () => {
    const seasonId = await freshSeason();
    const [a, b] = await y9Forms(seasonId);
    const commit = (data: object) => call(fns.commitContest, { seasonId, contestId: CONTEST, ...data });

    await expect(commit({ placements: [{ formId: a!.id, position: 1 }, { formId: a!.id, position: 2 }] })).rejects.toMatchObject({ code: 'invalid-argument' });
    await expect(commit({ placements: [] })).rejects.toMatchObject({ code: 'invalid-argument' });
    await expect(commit({ placements: [{ formId: a!.id, position: 0 }] })).rejects.toMatchObject({ code: 'invalid-argument' });
    await expect(commit({ placements: [{ formId: b!.id, position: '1' }] })).rejects.toMatchObject({ code: 'invalid-argument' });
    await expect(
      call(fns.commitContest, { seasonId, contestId: 'Y9__nope__A', placements: [{ formId: a!.id, position: 1 }] }),
    ).rejects.toMatchObject({ code: 'not-found' });

    expect((await contest(seasonId, CONTEST)).status).toBe('outstanding');
  });

  it('a correction needs a reason, and a stale editor is refused (no lost updates)', async () => {
    const seasonId = await freshSeason();
    const forms = await y9Forms(seasonId);
    await call(fns.commitContest, { seasonId, contestId: CONTEST, placements: inOrder(forms) });

    const reversed = inOrder([...forms].reverse());
    await expect(call(fns.commitContest, { seasonId, contestId: CONTEST, placements: reversed })).rejects.toMatchObject({
      code: 'invalid-argument',
    });
    // Two admins open v1; admin-2 corrects first; admin-1's save (still expecting v1) must abort.
    await call(fns.commitContest, { seasonId, contestId: CONTEST, placements: reversed, reason: 'photo finish', expectedVersion: 1 }, ADMIN_2);
    await expect(
      call(fns.commitContest, { seasonId, contestId: CONTEST, placements: inOrder(forms), reason: 'mine', expectedVersion: 1 }),
    ).rejects.toMatchObject({ code: 'aborted' });

    const c = await contest(seasonId, CONTEST);
    expect(c.version).toBe(2);
    expect(c.placements).toEqual(reversed);
  });
});

// =========================================================================================
describe('recomputing standings after a correction', () => {
  it('moves the points to the corrected order, keeps history, and never double-counts', async () => {
    const seasonId = await freshSeason();
    const forms = await y9Forms(seasonId);
    const [first, second] = forms;
    const scoring = (await db.doc(`seasons/${seasonId}`).get()).data()!.scoring as SeasonConfig['scoring'];
    const ladderTotal = forms.reduce((sum, _f, i) => sum + pointsForPlacement(i + 1, 'A', scoring), 0);

    // Commit, plus a second contest so the correction has to leave other results alone.
    await call(fns.commitContest, { seasonId, contestId: CONTEST, placements: inOrder(forms) });
    await call(fns.commitContest, { seasonId, contestId: 'Y9__100m__B', placements: inOrder(forms) });
    const beforeCorrection = await standings(seasonId);
    expect(beforeCorrection.forms[first!.id]!.byEvent[CONTEST]).toBe(31);

    // Correction: 1st and 2nd were the other way round.
    const corrected = inOrder([second!, first!, ...forms.slice(2)]);
    const res = await call(fns.commitContest, { seasonId, contestId: CONTEST, placements: corrected, reason: 'photo finish' });
    expect(res).toMatchObject({ action: 'correct', version: 2 });

    const after = await standings(seasonId);
    const p1 = pointsForPlacement(1, 'A', scoring);
    const p2 = pointsForPlacement(2, 'A', scoring);
    expect(after.forms[second!.id]!.byEvent[CONTEST]).toBe(p1);
    expect(after.forms[first!.id]!.byEvent[CONTEST]).toBe(p2);
    // The other contest is untouched.
    expect(after.forms[first!.id]!.byEvent['Y9__100m__B']).toBe(beforeCorrection.forms[first!.id]!.byEvent['Y9__100m__B']);
    // No double counting: the corrected contest still awards exactly one ladder's worth of points.
    const awarded = forms.reduce((sum, f) => sum + (after.forms[f.id]!.byEvent[CONTEST] ?? 0), 0);
    expect(awarded).toBe(ladderTotal);
    expect(after.progress.committed).toBe(2);
    // The arrows know where the form was before.
    expect(after.forms[second!.id]!.prevSchoolPos).toBe(beforeCorrection.forms[second!.id]!.schoolPos);

    // History is kept; the audit says who corrected it and why.
    const versions = await db.collection(`seasons/${seasonId}/contests/${CONTEST}/versions`).get();
    expect(versions.docs.map((d) => d.id).sort()).toEqual(['1', '2']);
    expect((await db.doc(`seasons/${seasonId}/contests/${CONTEST}/versions/1`).get()).get('placements')).toEqual(inOrder(forms));
    const audit = await db.collection('audit').where('action', '==', 'correct').where('reason', '==', 'photo finish').get();
    expect(audit.size).toBeGreaterThanOrEqual(1);

    // The stored standings equal a from-scratch recompute of what's stored.
    expect(table(after)).toEqual(table(await fromScratch(seasonId)));
  });

  it('gives exactly the same table as if the corrected result had been committed first time', async () => {
    const corrected = await freshSeason();
    const direct = await freshSeason();
    const forms = await y9Forms(corrected);
    const wrong = inOrder(forms);
    const right = inOrder([...forms].reverse());

    // Season A: commit wrong, correct to right. Season B: commit right.
    await call(fns.commitContest, { seasonId: corrected, contestId: CONTEST, placements: wrong });
    await call(fns.commitContest, { seasonId: corrected, contestId: CONTEST, placements: right, reason: 'wrong way round' });
    await call(fns.commitContest, { seasonId: direct, contestId: CONTEST, placements: right });

    // Also a record in both, so bonus points are part of the comparison.
    for (const seasonId of [corrected, direct]) {
      await call(fns.recordEntry, { seasonId, recordId: 'Y9__shot', currentScore: 99, currentForm: right[0]!.formId });
    }

    const a = table(await standings(corrected));
    const b = table(await standings(direct));
    expect(a.forms).toEqual(b.forms);
    expect(a.progress).toEqual(b.progress);
    expect(a.broken).toEqual(b.broken);
  });

  it('void removes the points; unvoid restores the CORRECTED result, not the original', async () => {
    const seasonId = await freshSeason();
    const forms = await y9Forms(seasonId);
    const right = inOrder([...forms].reverse());
    await call(fns.commitContest, { seasonId, contestId: CONTEST, placements: inOrder(forms) });
    await call(fns.commitContest, { seasonId, contestId: CONTEST, placements: right, reason: 'fix' });
    const corrected = table(await standings(seasonId));

    await call(fns.voidContest, { seasonId, contestId: CONTEST, reason: 'false start' });
    const voided = await standings(seasonId);
    for (const f of forms) expect(voided.forms[f.id]!.byEvent[CONTEST] ?? 0).toBe(0);
    expect(voided.progress.void).toBe(1);

    await call(fns.unvoidContest, { seasonId, contestId: CONTEST });
    expect(table(await standings(seasonId)).forms).toEqual(corrected.forms);
  });

  // The race the RUNBOOK used to work around with "press Recompute anyway": two laptops commit
  // at the same moment, and the slower recompute, which never saw the other result, writes last.
  it('several laptops committing at the same moment never leave the board a result behind', async () => {
    const seasonId = await freshSeason();
    const forms = await y9Forms(seasonId);
    const live = ['Y9__100m__A', 'Y9__100m__B', 'Y9__200m__A', 'Y9__300m__C', 'Y9__800m__A', 'Y9__shot__A'];

    await Promise.all(
      live.map((contestId, i) =>
        call(fns.commitContest, { seasonId, contestId, placements: inOrder(i % 2 ? [...forms].reverse() : forms) }, i % 2 ? ADMIN_2 : ADMIN),
      ),
    );

    const stored = await standings(seasonId);
    expect(stored.progress.committed).toBe(live.length);
    expect(table(stored)).toEqual(table(await fromScratch(seasonId)));
  });

  // The same race, forced: a recompute has read every contest, then a commit (and its own
  // recompute) lands before the first recompute writes. The late writer must not win with a
  // table that is missing the new result.
  it('a recompute that read before a commit cannot overwrite the newer table', async () => {
    const seasonId = await freshSeason();
    const forms = await y9Forms(seasonId);
    let hold = true;
    let readDone!: () => void;
    const firstRead = new Promise<void>((r) => (readDone = r));
    recomputeHooks.afterRead = async (sid) => {
      if (sid !== seasonId || !hold) return;
      hold = false; // only the first attempt is held
      readDone();
      await new Promise((r) => setTimeout(r, 1500)); // the commit lands meanwhile
    };
    try {
      const slow = recompute(seasonId);
      await firstRead;
      await call(fns.commitContest, { seasonId, contestId: CONTEST, placements: inOrder(forms) });
      await slow;
    } finally {
      delete recomputeHooks.afterRead;
    }
    const stored = await standings(seasonId);
    expect(stored.progress.committed).toBe(1);
    expect(table(stored)).toEqual(table(await fromScratch(seasonId)));
  });
});

// =========================================================================================
// Uses the LIVE season id on purpose: only a live ('2026') reset touches the global
// collections. Safe — the emulator guard guarantees this is a throwaway demo-* project.
describe('Reset season (seedSeason force on the live season)', () => {
  it('keeps station access codes, so printed QR cards still work, but clears results, submissions and audit', async () => {
    const LIVE = '2026';
    await call(fns.seedSeason, { seasonId: LIVE, force: true });
    const forms = await y9Forms(LIVE);
    await call(fns.commitContest, { seasonId: LIVE, contestId: CONTEST, placements: inOrder(forms) });
    await db.doc('accessCodes/station-100m').set({ codeHash: 'h', areaCode: '100m-Finish', eventScope: ['100m'], active: true });
    await db.doc(`submissions/${LIVE}__dev1__${CONTEST}`).set({ seasonId: LIVE, contestId: CONTEST, status: 'pending' });

    await call(fns.seedSeason, { seasonId: LIVE, force: true });

    const code = await db.doc('accessCodes/station-100m').get();
    expect(code.exists).toBe(true);
    expect(code.get('active')).toBe(true);
    expect((await contest(LIVE, CONTEST)).status).toBe('outstanding');
    expect((await standings(LIVE)).progress.committed).toBe(0);
    expect((await db.collection('submissions').where('seasonId', '==', LIVE).get()).empty).toBe(true);
    const audit = await db.collection('audit').get();
    expect(audit.docs.map((d) => d.get('reason'))).toEqual(['season reset from seed']);
  });
});

// =========================================================================================
// Season rollover. The new season's id starts with a year the season data has a roster for
// ('2027-…'), and is unique per run so the tests stay independent.
describe('Season rollover (startSeason)', () => {
  let rollCounter = 0;
  const nextId = () => `2027-t${Date.now().toString(36)}${++rollCounter}`;
  const record = async (sid: string, id: string): Promise<RecordDoc> =>
    (await db.doc(`seasons/${sid}/records/${id}`).get()).data() as RecordDoc;

  /** An old season with one committed race and the Y9 shot record broken by its first form. */
  async function finishedSeason(): Promise<{ from: string; breaker: Form }> {
    const from = await freshSeason();
    const forms = await y9Forms(from);
    await call(fns.commitContest, { seasonId: from, contestId: CONTEST, placements: inOrder(forms) });
    const before = await record(from, 'Y9__shot');
    await call(fns.recordEntry, { seasonId: from, recordId: 'Y9__shot', currentScore: (before.standingScore ?? 0) + 1.5, currentForm: forms[0]!.id });
    return { from, breaker: forms[0]! };
  }

  it('carries broken records forward, keeps the rest, and builds the new roster', async () => {
    const { from, breaker } = await finishedSeason();
    const oldShot = await record(from, 'Y9__shot');
    const old100 = await record(from, 'Y9__100m');
    const to = nextId();

    const res = await call(fns.startSeason, { fromSeasonId: from, toSeasonId: to });
    expect(res).toMatchObject({ ok: true, toSeasonId: to, recordsCarried: 1, forms: 32, contests: 100 });
    expect(res.provisional).toEqual(expect.any(String));

    const shot = await record(to, 'Y9__shot');
    expect(shot).toMatchObject({
      standingScore: oldShot.currentScore,
      standingHolder: breaker.label,
      standingYear: oldShot.currentYear,
      currentScore: null,
      currentForm: null,
      currentYear: 2027,
      doScore: 0,
    });
    const r100 = await record(to, 'Y9__100m');
    expect(r100).toMatchObject({ standingScore: old100.standingScore, standingHolder: old100.standingHolder, standingYear: old100.standingYear });

    const cfg = (await db.doc(`seasons/${to}`).get()).data() as SeasonConfig;
    expect(cfg).toMatchObject({ id: to, status: 'active', label: 'MGS Sports Day 2027', previousSeasonId: from });
    expect(cfg.startedAt).toEqual(expect.any(Number));
    const y10 = (await db.collection(`seasons/${to}/forms`).where('year', '==', 'Y10').get()).docs.map((d) => d.id);
    expect(y10).toContain('Y10-AAGPH'); // the 2026 Y9 pairs move up
    expect((await contest(to, CONTEST)).status).toBe('outstanding');
    expect((await standings(to)).progress.committed).toBe(0);
  });

  it('archives the old season: its results stay readable but can never change', async () => {
    const { from } = await finishedSeason();
    const before = table(await standings(from));
    await call(fns.startSeason, { fromSeasonId: from, toSeasonId: nextId() });

    expect((await db.doc(`seasons/${from}`).get()).get('status')).toBe('archived');
    expect((await contest(from, CONTEST)).status).toBe('committed');
    expect(table(await standings(from))).toEqual(before);

    const forms = await y9Forms(from);
    const refused = { code: 'failed-precondition' };
    await expect(call(fns.commitContest, { seasonId: from, contestId: 'Y9__200m__A', placements: inOrder(forms) })).rejects.toMatchObject(refused);
    await expect(call(fns.voidContest, { seasonId: from, contestId: CONTEST, reason: 'x' })).rejects.toMatchObject(refused);
    await expect(call(fns.recordEntry, { seasonId: from, recordId: 'Y9__100m', currentScore: 10 })).rejects.toMatchObject(refused);
    await expect(call(fns.seedSeason, { seasonId: from, force: true })).rejects.toMatchObject(refused);
  });

  it("a reset of the new season keeps its carried-forward records and never touches the old season's submissions", async () => {
    const { from } = await finishedSeason();
    const to = nextId();
    await call(fns.startSeason, { fromSeasonId: from, toSeasonId: to });
    const carried = await record(to, 'Y9__shot');
    await db.doc(`submissions/${from}__dev1__${CONTEST}`).set({ seasonId: from, contestId: CONTEST, status: 'committed' });
    await db.doc(`submissions/${to}__dev1__${CONTEST}`).set({ seasonId: to, contestId: CONTEST, status: 'pending' });

    await call(fns.seedSeason, { seasonId: to, force: true });

    expect((await record(to, 'Y9__shot')).standingScore).toBe(carried.standingScore);
    expect((await db.doc(`seasons/${to}`).get()).get('previousSeasonId')).toBe(from);
    expect((await db.doc(`submissions/${from}__dev1__${CONTEST}`).get()).exists).toBe(true);
    expect((await db.doc(`submissions/${to}__dev1__${CONTEST}`).get()).exists).toBe(false);
  });

  it('refuses a season with no roster, an existing season without force, and non-admins', async () => {
    const { from } = await finishedSeason();
    await expect(call(fns.startSeason, { fromSeasonId: from, toSeasonId: '2099' })).rejects.toMatchObject({ code: 'failed-precondition' });
    await expect(call(fns.startSeason, { fromSeasonId: from, toSeasonId: from })).rejects.toMatchObject({ code: 'invalid-argument' });
    await expect(call(fns.startSeason, { fromSeasonId: from, toSeasonId: nextId() }, PREFECT)).rejects.toMatchObject({ code: 'permission-denied' });
    const to = nextId();
    await call(fns.startSeason, { fromSeasonId: from, toSeasonId: to });
    await expect(call(fns.startSeason, { fromSeasonId: from, toSeasonId: to })).rejects.toMatchObject({ code: 'already-exists' });
    await expect(call(fns.startSeason, { fromSeasonId: from, toSeasonId: to, force: true })).resolves.toMatchObject({ ok: true });
  });
});

// =========================================================================================
describe('data retention (Firestore TTL on submissions and the audit log)', () => {
  const YEAR_MS = RETENTION_DAYS * 24 * 60 * 60 * 1000;
  const ms = (v: unknown) => (v as { toMillis(): number }).toMillis();

  it('a commit dates the resolved submissions and its own audit entry a year on', async () => {
    const seasonId = await freshSeason();
    const forms = await y9Forms(seasonId);
    const made = Date.now() - 60_000;
    const subRef = db.doc(`submissions/${seasonId}__dev9__${CONTEST}`);
    await subRef.set({ seasonId, contestId: CONTEST, status: 'pending', clientCreatedAt: made });

    await call(fns.commitContest, { seasonId, contestId: CONTEST, placements: inOrder(forms) });

    expect(ms((await subRef.get()).get('expireAt'))).toBe(made + YEAR_MS);
    const audit = await db.collection('audit').where('target', '==', `contests/${CONTEST}`).orderBy('ts', 'desc').limit(1).get();
    const entry = audit.docs[0]!;
    expect(ms(entry.get('expireAt'))).toBe(entry.get('ts') + YEAR_MS);
  });

  it('applyRetention dates older docs once, from when they were made, and leaves dated ones alone', async () => {
    const tag = `ret-${Date.now().toString(36)}`;
    const old = Date.now() - 2 * YEAR_MS;
    const recent = Date.now() - 1000;
    await db.doc(`submissions/${tag}-old`).set({ seasonId: tag, status: 'committed', clientCreatedAt: old });
    await db.doc(`submissions/${tag}-new`).set({ seasonId: tag, status: 'pending', clientCreatedAt: recent });
    const keep = new Date(Date.now() + 5 * YEAR_MS);
    await db.doc(`submissions/${tag}-dated`).set({ seasonId: tag, status: 'pending', clientCreatedAt: recent, expireAt: keep });
    await db.doc(`audit/${tag}`).set({ ts: old, action: 'commit', target: tag });

    const first = await call(fns.applyRetention, {});
    expect(first.ok).toBe(true);
    expect(first.overdue).toBeGreaterThanOrEqual(2);

    expect(ms((await db.doc(`submissions/${tag}-old`).get()).get('expireAt'))).toBe(old + YEAR_MS);
    expect(ms((await db.doc(`submissions/${tag}-new`).get()).get('expireAt'))).toBe(recent + YEAR_MS);
    expect(ms((await db.doc(`submissions/${tag}-dated`).get()).get('expireAt'))).toBe(keep.getTime());
    expect(ms((await db.doc(`audit/${tag}`).get()).get('expireAt'))).toBe(old + YEAR_MS);

    // Idempotent: a second run finds nothing left to date.
    const second = await call(fns.applyRetention, {});
    expect(second.submissions + second.audit).toBe(0);
  });
});
