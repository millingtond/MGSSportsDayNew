import { initializeApp, getApps } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import { computeStandings } from '@mgs/scoring';
import { retentionExpiry } from '@mgs/config-types';
import type {
  SeasonConfig,
  Form,
  Contest,
  RecordDoc,
  Standings,
  AuditAction,
  Placement,
} from '@mgs/config-types';

if (!getApps().length) initializeApp();
export const db = getFirestore();
export const REGION = 'europe-west2';

export function requireAuth(req: CallableRequest): string {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Please sign in.');
  return req.auth.uid;
}

export function requireAdmin(req: CallableRequest): string {
  const uid = requireAuth(req);
  if (req.auth!.token.admin !== true) throw new HttpsError('permission-denied', 'Admins only.');
  return uid;
}

export function actorName(req: CallableRequest): string {
  const t = req.auth?.token as Record<string, unknown> | undefined;
  return (t?.name as string) || (t?.email as string) || req.auth?.uid || 'admin';
}

/**
 * Refuse any change to an archived (past) season: its results are history. Seasons with no
 * config doc yet (being created) are writable.
 */
export async function assertSeasonWritable(seasonId: string): Promise<void> {
  const snap = await db.doc(`seasons/${seasonId}`).get();
  if (snap.exists && snap.get('status') === 'archived') {
    throw new HttpsError('failed-precondition', `Season ${seasonId} is archived and read-only.`);
  }
}

/** Validate a placements array from the client. Rejects duplicates and bad shapes. */
export function validatePlacements(raw: unknown): Placement[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new HttpsError('invalid-argument', 'placements must be a non-empty array');
  }
  const seen = new Set<string>();
  const out: Placement[] = [];
  for (const item of raw) {
    const formId = (item as { formId?: unknown })?.formId;
    const position = (item as { position?: unknown })?.position;
    if (typeof formId !== 'string' || typeof position !== 'number' || !Number.isFinite(position) || position < 1) {
      throw new HttpsError('invalid-argument', 'each placement needs a formId and a position >= 1');
    }
    if (seen.has(formId)) throw new HttpsError('invalid-argument', `form ${formId} appears twice`);
    seen.add(formId);
    const placement: Placement = { formId, position };
    // Optional athlete name (Phase 2: individual champions) — trimmed + length-capped.
    const athleteName = (item as { athleteName?: unknown })?.athleteName;
    if (typeof athleteName === 'string' && athleteName.trim()) {
      placement.athleteName = athleteName.trim().slice(0, 60);
    }
    // Optional mark (field events entered as distances) — kept so the tent can see how it was ranked.
    const mark = (item as { mark?: unknown })?.mark;
    if (typeof mark === 'number' && Number.isFinite(mark) && mark > 0 && mark < 100000) {
      placement.mark = Math.round(mark * 1000) / 1000;
    }
    out.push(placement);
  }
  return out;
}

export async function writeAudit(
  action: AuditAction,
  target: string,
  before: unknown,
  after: unknown,
  actor: string,
  name: string,
  reason: string,
): Promise<void> {
  const ts = Date.now();
  await db.collection('audit').add({
    ts,
    actor,
    actorName: name,
    action,
    target,
    before: before ?? null,
    after: after ?? null,
    reason: reason || '',
    expireAt: expiryTimestamp(ts),
  });
}

/** The Firestore TTL deadline for a doc created at `fromMs` (see RETENTION_DAYS). */
export function expiryTimestamp(fromMs: number): Timestamp {
  return Timestamp.fromMillis(retentionExpiry(fromMs));
}

/**
 * The authoritative recompute: re-derive the WHOLE standings doc from all committed
 * contests + records + config. Idempotent — never an increment. Carries the previous
 * schoolPos so the scoreboard can draw up/down arrows.
 *
 * Runs as a transaction. Every recompute reads every contest and record and then writes the
 * standings doc, so Firestore serialises recomputes against each other and against the commits
 * that change those docs. When two laptops commit at once, whichever recompute commits last has
 * therefore seen both results: the board can no longer be left one result behind. (Retries on
 * contention are handled by runTransaction.)
 */
/** Test seam: lets the commit-gate tests hold a recompute between its reads and its write. */
export const recomputeHooks: { afterRead?: (seasonId: string) => Promise<void> } = {};

export async function recompute(seasonId: string): Promise<Standings> {
  const seasonRef = db.doc(`seasons/${seasonId}`);
  const standingsRef = db.doc(`standings/${seasonId}`);
  return db.runTransaction(async (tx) => {
    const [configSnap, formsSnap, contestsSnap, recordsSnap, prevSnap] = await Promise.all([
      tx.get(seasonRef),
      tx.get(seasonRef.collection('forms')),
      tx.get(seasonRef.collection('contests')),
      tx.get(seasonRef.collection('records')),
      tx.get(standingsRef),
    ]);
    if (!configSnap.exists) throw new HttpsError('failed-precondition', `season ${seasonId} not found`);

    const config = configSnap.data() as SeasonConfig;
    const forms = formsSnap.docs.map((d) => d.data() as Form);
    const contests = contestsSnap.docs.map((d) => d.data() as Contest);
    const records = recordsSnap.docs.map((d) => d.data() as RecordDoc);
    const prevStandings = prevSnap.exists ? (prevSnap.data() as Standings) : null;
    if (recomputeHooks.afterRead) await recomputeHooks.afterRead(seasonId);

    const standings = computeStandings({ contests, records, forms, config, prevStandings });
    standings.computedAt = Date.now();
    tx.set(standingsRef, standings);
    return standings;
  });
}
