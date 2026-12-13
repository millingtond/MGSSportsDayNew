/**
 * Firestore security-rules tests (firestore.rules), run against the Firestore emulator with
 * @firebase/rules-unit-testing. Each "user" is a mocked ID token, so the claims are exactly
 * what claimAccessCode / bootstrapFirstAdmin stamp in production:
 *   prefect -> { role: 'prefect', codeId, areaCode, eventScope }
 *   admin   -> { admin: true }
 *
 * Run (from the repo root): pnpm test:emulator
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  where,
  type Firestore,
} from 'firebase/firestore';

// Its own demo- project, so it never shares data with the commit-gate tests (or production).
const PROJECT_ID = 'demo-mgs-rules';
const RULES = readFileSync(fileURLToPath(new URL('../../../firestore.rules', import.meta.url)), 'utf8');

let env: RulesTestEnvironment;

// ---- the cast ---------------------------------------------------------------------------

const STATION_100M = { codeId: 'code-100m', areaCode: '100m-Finish', eventScope: ['100m'] };
const STATION_SHOT = { codeId: 'code-shot', areaCode: 'Shot', eventScope: ['shot'] };

const prefectDb = (uid: string, station = STATION_100M): Firestore =>
  env.authenticatedContext(uid, { role: 'prefect', ...station }).firestore() as unknown as Firestore;
const adminDb = (): Firestore =>
  env.authenticatedContext('admin-1', { admin: true, email: 'tent@mgs.test' }).firestore() as unknown as Firestore;
/** Signed in (e.g. anonymous, before claiming a code, or after the code was revoked) but no role. */
const noRoleDb = (): Firestore => env.authenticatedContext('anon-1', {}).firestore() as unknown as Firestore;
const publicDb = (): Firestore => env.unauthenticatedContext().firestore() as unknown as Firestore;

// ---- a valid submission, exactly as the entry app writes it ------------------------------

interface SubOpts {
  uid: string;
  station?: typeof STATION_100M;
  seasonId?: string;
  deviceId?: string;
  year?: string;
  event?: string;
  string?: string;
}
function submission(o: SubOpts): { id: string; data: Record<string, unknown> } {
  const station = o.station ?? STATION_100M;
  const seasonId = o.seasonId ?? '2026';
  const deviceId = o.deviceId ?? `dev-${o.uid}`;
  const year = o.year ?? 'Y9';
  const event = o.event ?? station.eventScope[0]!;
  const str = o.string ?? 'A';
  const contestId = `${year}__${event}__${str}`;
  return {
    id: `${seasonId}__${deviceId}__${contestId}`,
    data: {
      seasonId,
      contestId,
      year,
      event,
      string: str,
      placements: [
        { formId: 'Y9-AAA', position: 1 },
        { formId: 'Y9-BBB', position: 2 },
      ],
      status: 'pending',
      attribution: {
        submittedByUid: o.uid,
        prefectName: 'Test Prefect',
        areaCode: station.areaCode,
        codeId: station.codeId,
        deviceId,
      },
      clientCreatedAt: 1_750_000_000_000,
      clientSubmissionId: 'attempt-1',
      syncedAt: null,
    },
  };
}

/** Write fixtures as the Admin SDK / Cloud Functions would (rules bypassed). */
async function seed(fn: (db: Firestore) => Promise<void>): Promise<void> {
  await env.withSecurityRulesDisabled(async (ctx) => fn(ctx.firestore() as unknown as Firestore));
}

beforeAll(async () => {
  env = await initializeTestEnvironment({ projectId: PROJECT_ID, firestore: { rules: RULES } });
});
afterAll(async () => {
  await env?.cleanup();
});
beforeEach(async () => {
  await env.clearFirestore();
  // Both stations' codes exist and are switched on, as after the admin creates them.
  await seed(async (db) => {
    await setDoc(doc(db, 'accessCodes', STATION_100M.codeId), { codeHash: 'h100', areaCode: STATION_100M.areaCode, active: true });
    await setDoc(doc(db, 'accessCodes', STATION_SHOT.codeId), { codeHash: 'hshot', areaCode: STATION_SHOT.areaCode, active: true });
  });
});

// =========================================================================================
describe('prefects can only submit to their own station', () => {
  it('can create a valid pending submission for an event in their station scope', async () => {
    const s = submission({ uid: 'p1' });
    await assertSucceeds(setDoc(doc(prefectDb('p1'), 'submissions', s.id), s.data));
  });

  it('cannot submit for an event outside their station scope', async () => {
    const s = submission({ uid: 'p1', event: '200m' });
    await assertFails(setDoc(doc(prefectDb('p1'), 'submissions', s.id), s.data));
  });

  it("cannot submit for another station's event even when claiming that station in the doc", async () => {
    // A 100m prefect writes a shot result stamped with the shot station's code + area.
    const s = submission({ uid: 'p1', station: STATION_SHOT });
    await assertFails(setDoc(doc(prefectDb('p1', STATION_100M), 'submissions', s.id), s.data));
  });

  it("cannot stamp another station's codeId or areaCode on an in-scope result", async () => {
    const wrongCode = submission({ uid: 'p1' });
    (wrongCode.data.attribution as Record<string, unknown>).codeId = STATION_SHOT.codeId;
    await assertFails(setDoc(doc(prefectDb('p1'), 'submissions', wrongCode.id), wrongCode.data));

    const wrongArea = submission({ uid: 'p1' });
    (wrongArea.data.attribution as Record<string, unknown>).areaCode = STATION_SHOT.areaCode;
    await assertFails(setDoc(doc(prefectDb('p1'), 'submissions', wrongArea.id), wrongArea.data));
  });

  it('cannot submit on behalf of another prefect (submittedByUid must be their own uid)', async () => {
    const s = submission({ uid: 'p2' });
    await assertFails(setDoc(doc(prefectDb('p1'), 'submissions', s.id), s.data));
  });

  it('cannot create a submission that is already committed', async () => {
    const s = submission({ uid: 'p1' });
    await assertFails(setDoc(doc(prefectDb('p1'), 'submissions', s.id), { ...s.data, status: 'committed' }));
  });

  it('cannot use a contestId that disagrees with year/event/string', async () => {
    const s = submission({ uid: 'p1' });
    await assertFails(
      setDoc(doc(prefectDb('p1'), 'submissions', s.id), { ...s.data, contestId: 'Y9__200m__A' }),
    );
  });

  it('cannot write under a doc id that points at a different contest', async () => {
    const s = submission({ uid: 'p1' });
    const forgedId = s.id.replace('Y9__100m__A', 'Y10__100m__A');
    await assertFails(setDoc(doc(prefectDb('p1'), 'submissions', forgedId), s.data));
  });

  it('cannot submit empty or oversized placements', async () => {
    const s = submission({ uid: 'p1' });
    await assertFails(setDoc(doc(prefectDb('p1'), 'submissions', s.id), { ...s.data, placements: [] }));
    const tooMany = Array.from({ length: 21 }, (_, i) => ({ formId: `F${i}`, position: i + 1 }));
    await assertFails(setDoc(doc(prefectDb('p1'), 'submissions', s.id), { ...s.data, placements: tooMany }));
  });

  it('cannot submit with a required field missing', async () => {
    const s = submission({ uid: 'p1' });
    const { clientSubmissionId: _omit, ...missing } = s.data;
    await assertFails(setDoc(doc(prefectDb('p1'), 'submissions', s.id), missing));
  });

  it('a signed-in user with no prefect claim (unclaimed or revoked code) cannot submit', async () => {
    const s = submission({ uid: 'anon-1' });
    await assertFails(setDoc(doc(noRoleDb(), 'submissions', s.id), s.data));
  });

  it('can overwrite their OWN pending or clarify submission (a correction / resubmit)', async () => {
    const s = submission({ uid: 'p1' });
    await seed((db) => setDoc(doc(db, 'submissions', s.id), { ...s.data, status: 'clarify' }));
    const fixed = { ...s.data, placements: [{ formId: 'Y9-BBB', position: 1 }] };
    await assertSucceeds(setDoc(doc(prefectDb('p1'), 'submissions', s.id), fixed));
  });

  it("cannot overwrite another prefect's submission", async () => {
    const theirs = submission({ uid: 'p2' });
    await seed((db) => setDoc(doc(db, 'submissions', theirs.id), theirs.data));
    const hijack = submission({ uid: 'p1' });
    await assertFails(setDoc(doc(prefectDb('p1'), 'submissions', theirs.id), hijack.data));
  });

  it('cannot edit a submission once the tent has committed it', async () => {
    const s = submission({ uid: 'p1' });
    await seed((db) => setDoc(doc(db, 'submissions', s.id), { ...s.data, status: 'committed' }));
    await assertFails(setDoc(doc(prefectDb('p1'), 'submissions', s.id), s.data));
  });

  it('cannot delete a submission (not even their own)', async () => {
    const s = submission({ uid: 'p1' });
    await seed((db) => setDoc(doc(db, 'submissions', s.id), s.data));
    await assertFails(deleteDoc(doc(prefectDb('p1'), 'submissions', s.id)));
  });

  it("can read their own submissions but not another prefect's", async () => {
    const mine = submission({ uid: 'p1' });
    const theirs = submission({ uid: 'p2', station: STATION_SHOT });
    await seed(async (db) => {
      await setDoc(doc(db, 'submissions', mine.id), mine.data);
      await setDoc(doc(db, 'submissions', theirs.id), theirs.data);
    });
    const db = prefectDb('p1');
    await assertSucceeds(getDoc(doc(db, 'submissions', mine.id)));
    await assertFails(getDoc(doc(db, 'submissions', theirs.id)));
    // A query is allowed only when it is constrained to their own uid.
    await assertSucceeds(
      getDocs(query(collection(db, 'submissions'), where('attribution.submittedByUid', '==', 'p1'))),
    );
    await assertFails(getDocs(collection(db, 'submissions')));
  });
});

// =========================================================================================
describe('a switched-off station code locks its prefects out at once', () => {
  // The prefect's ID token still says role:'prefect' (it lives up to an hour after the
  // tent revokes the code), so these use a normal prefect token on purpose.
  it('refuses a new submission once the code is deactivated', async () => {
    await seed((db) => setDoc(doc(db, 'accessCodes', STATION_100M.codeId), { codeHash: 'h100', active: false }));
    const s = submission({ uid: 'p1' });
    await assertFails(setDoc(doc(prefectDb('p1'), 'submissions', s.id), s.data));
  });

  it('refuses a correction to their own pending submission once the code is deactivated', async () => {
    const s = submission({ uid: 'p1' });
    await seed(async (db) => {
      await setDoc(doc(db, 'submissions', s.id), s.data);
      await setDoc(doc(db, 'accessCodes', STATION_100M.codeId), { codeHash: 'h100', active: false });
    });
    const fixed = { ...s.data, placements: [{ formId: 'Y9-BBB', position: 1 }] };
    await assertFails(setDoc(doc(prefectDb('p1'), 'submissions', s.id), fixed));
  });

  it('refuses a submission once the code has been deleted', async () => {
    await seed((db) => deleteDoc(doc(db, 'accessCodes', STATION_100M.codeId)));
    const s = submission({ uid: 'p1' });
    await assertFails(setDoc(doc(prefectDb('p1'), 'submissions', s.id), s.data));
  });

  it("does not affect other stations: the shot code still works when 100m is off", async () => {
    await seed((db) => setDoc(doc(db, 'accessCodes', STATION_100M.codeId), { codeHash: 'h100', active: false }));
    const s = submission({ uid: 'p2', station: STATION_SHOT });
    await assertSucceeds(setDoc(doc(prefectDb('p2', STATION_SHOT), 'submissions', s.id), s.data));
  });

  it('treats an older code doc with no `active` field as switched on', async () => {
    await seed((db) => setDoc(doc(db, 'accessCodes', STATION_100M.codeId), { codeHash: 'h100' }));
    const s = submission({ uid: 'p1' });
    await assertSucceeds(setDoc(doc(prefectDb('p1'), 'submissions', s.id), s.data));
  });

  it('a switched-back-on code works again', async () => {
    await seed((db) => setDoc(doc(db, 'accessCodes', STATION_100M.codeId), { codeHash: 'h100', active: false }));
    const s = submission({ uid: 'p1' });
    await assertFails(setDoc(doc(prefectDb('p1'), 'submissions', s.id), s.data));
    await seed((db) => setDoc(doc(db, 'accessCodes', STATION_100M.codeId), { codeHash: 'h100', active: true }));
    await assertSucceeds(setDoc(doc(prefectDb('p1'), 'submissions', s.id), s.data));
  });
});

// =========================================================================================
describe('only the commit gate (Cloud Functions) writes scored data', () => {
  const SCORED = [
    'seasons/2026/contests/Y9__100m__A',
    'seasons/2026/contests/Y9__100m__A/versions/1',
    'seasons/2026/records/Y9__shot',
    'standings/2026',
    'audit/a1',
    'athletes/x',
  ];

  it.each(SCORED)('a prefect cannot write %s', async (path) => {
    await assertFails(setDoc(doc(prefectDb('p1'), path), { status: 'committed', forged: true }));
  });

  it.each(SCORED)('an admin cannot write %s directly from a browser either', async (path) => {
    await assertFails(setDoc(doc(adminDb(), path), { status: 'committed', forged: true }));
  });

  it('a prefect cannot flip the board, schedule, season config or roster', async () => {
    const db = prefectDb('p1');
    await assertFails(setDoc(doc(db, 'control/2026'), { mode: 'revealed' }));
    await assertFails(setDoc(doc(db, 'schedule/2026'), { offsetMin: 99 }));
    await assertFails(setDoc(doc(db, 'seasons/2026'), { label: 'x' }));
    await assertFails(setDoc(doc(db, 'seasons/2026/forms/Y9-AAA'), { code: 'x' }));
    await assertFails(setDoc(doc(db, 'broadcast/2026'), { message: 'x' }));
    await assertFails(setDoc(doc(db, 'accessCodes/new'), { codeHash: 'x' }));
    await assertFails(setDoc(doc(db, 'admins/p1'), { email: 'x' }));
  });

  it('an admin CAN edit the config-type docs the admin app writes', async () => {
    const db = adminDb();
    await assertSucceeds(setDoc(doc(db, 'control/2026'), { mode: 'suspense' }));
    await assertSucceeds(setDoc(doc(db, 'schedule/2026'), { offsetMin: 5 }));
    await assertSucceeds(setDoc(doc(db, 'seasons/2026'), { label: 'MGS Sports Day 2026' }));
    await assertSucceeds(setDoc(doc(db, 'broadcast/2026'), { message: 'Relays delayed' }));
    await assertSucceeds(setDoc(doc(db, 'accessCodes/c1'), { codeHash: 'abc' }));
  });

  it('nobody can grant themselves admin by writing admins/{uid}', async () => {
    await assertFails(setDoc(doc(adminDb(), 'admins/someone'), { email: 'x' }));
    await assertFails(setDoc(doc(noRoleDb(), 'admins/anon-1'), { email: 'x' }));
  });
});

// =========================================================================================
describe('the public (signed out) can read the scoreboard and nothing private', () => {
  beforeEach(async () => {
    const s = submission({ uid: 'p1' });
    await seed(async (db) => {
      await setDoc(doc(db, 'standings/2026'), { seasonId: '2026', forms: {} });
      await setDoc(doc(db, 'seasons/2026'), { label: 'MGS Sports Day 2026' });
      await setDoc(doc(db, 'seasons/2026/contests/Y9__100m__A'), { status: 'committed' });
      await setDoc(doc(db, 'control/2026'), { mode: 'live' });
      await setDoc(doc(db, 'submissions', s.id), s.data);
      await setDoc(doc(db, 'audit/a1'), { action: 'commit' });
      await setDoc(doc(db, 'accessCodes/c1'), { codeHash: 'abc' });
      await setDoc(doc(db, 'admins/admin-1'), { email: 'tent@mgs.test' });
      await setDoc(doc(db, 'broadcast/2026'), { message: 'hi' });
      await setDoc(doc(db, 'secrets/x'), { a: 1 });
    });
  });

  it('can read standings', async () => {
    await assertSucceeds(getDoc(doc(publicDb(), 'standings/2026')));
  });

  it('can read the public scoreboard data the board renders (config, results, records, board mode)', async () => {
    const db = publicDb();
    for (const p of [
      'seasons/2026',
      'seasons/2026/forms/Y9-AAA',
      'seasons/2026/events/100m',
      'seasons/2026/contests/Y9__100m__A',
      'seasons/2026/records/Y9__shot',
      'control/2026',
      'schedule/2026',
    ]) {
      await assertSucceeds(getDoc(doc(db, p)));
    }
  });

  it.each([
    'submissions/2026__dev-p1__Y9__100m__A', // carries prefect names
    'audit/a1',
    'accessCodes/c1',
    'admins/admin-1',
    'broadcast/2026',
    'reviewing/2026', // which admin is working on what (staff names)
    'secrets/x', // anything not explicitly listed is denied
  ])('cannot read %s', async (path) => {
    await assertFails(getDoc(doc(publicDb(), path)));
  });

  it('cannot list the submissions queue', async () => {
    await assertFails(getDocs(collection(publicDb(), 'submissions')));
  });

  it.each([
    'standings/2026',
    'control/2026',
    'seasons/2026',
    'seasons/2026/contests/Y9__100m__A',
    'schedule/2026',
    'submissions/2026__dev-p1__Y9__100m__A',
  ])('cannot write %s', async (path) => {
    await assertFails(setDoc(doc(publicDb(), path), { forged: true }));
  });
});

describe('review presence (which tent laptop is working on which result)', () => {
  const mark = { 'Y9__100m__A': { 'admin-1': { name: 'tent@mgs.test', doing: 'amending', at: 1 } } };

  it('admins can mark themselves as working on a result, and see each other', async () => {
    await assertSucceeds(setDoc(doc(adminDb(), 'reviewing/2026'), mark));
    await assertSucceeds(getDoc(doc(adminDb(), 'reviewing/2026')));
  });

  it('prefects, signed-in users without a role and the public can neither see nor write it', async () => {
    for (const db of [prefectDb('p1'), noRoleDb(), publicDb()]) {
      await assertFails(getDoc(doc(db, 'reviewing/2026')));
      await assertFails(setDoc(doc(db, 'reviewing/2026'), mark));
    }
  });
});
