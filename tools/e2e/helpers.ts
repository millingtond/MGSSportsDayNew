/**
 * Emulator helpers for the end-to-end tests. Everything here talks ONLY to the local emulators
 * of a `demo-*` project: the guard below refuses to run otherwise, so these tests can never
 * touch production.
 */
import { createHash } from 'node:crypto';
import { initializeApp, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';

export const PROJECT = process.env.GCLOUD_PROJECT || 'demo-mgs-e2e';
process.env.FIRESTORE_EMULATOR_HOST ||= '127.0.0.1:8080';
process.env.FIREBASE_AUTH_EMULATOR_HOST ||= '127.0.0.1:9099';
if (!PROJECT.startsWith('demo-')) {
  throw new Error(`E2E tests only run against a demo-* emulator project (got "${PROJECT}").`);
}

export const SEASON = '2026';
export const ADMIN_EMAIL = 'tent@mgs.e2e';
export const ADMIN_PASSWORD = 'e2e-tent-password';

/** Station codes the specs use; each spec gets its own so they can't interfere. */
export const CODES = {
  day: { code: 'E2EDAY', areaCode: '100m-Finish', eventScope: ['100m'] },
  lock: { code: 'E2ELOCK', areaCode: 'Lockout-Test', eventScope: ['100m'] },
  offline: { code: 'E2EOFF', areaCode: 'Offline-Test', eventScope: ['200m'] },
  field: { code: 'E2EFIELD', areaCode: 'Shot-Circle', eventScope: ['shot'] },
} as const;

if (!getApps().length) initializeApp({ projectId: PROJECT });
export const db = getFirestore();
export const auth = getAuth();

export const sha256 = (s: string): string => createHash('sha256').update(s).digest('hex');
export const codeDocId = (key: keyof typeof CODES): string => `e2e-${key}`;

/** An ID token for the tent admin (Auth emulator REST sign-in). */
export async function adminToken(): Promise<string> {
  const r = await fetch(
    `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=e2e`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD, returnSecureToken: true }) },
  );
  const j = (await r.json()) as { idToken?: string };
  if (!j.idToken) throw new Error(`admin sign-in failed: ${JSON.stringify(j)}`);
  return j.idToken;
}

/** Call a real callable on the Functions emulator, as the tent admin. */
export async function callFn<T = unknown>(name: string, data: unknown): Promise<T> {
  const token = await adminToken();
  const r = await fetch(`http://127.0.0.1:5001/${PROJECT}/europe-west2/${name}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ data }),
  });
  const j = (await r.json()) as { result?: T; error?: { message: string } };
  if (j.error) throw new Error(`${name}: ${j.error.message}`);
  return j.result as T;
}

/** Poll until `fn` returns a truthy value (Firestore writes from the browser land asynchronously). */
export async function until<T>(fn: () => Promise<T>, what: string, ms = 20_000): Promise<NonNullable<T>> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v as NonNullable<T>;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 400));
  }
}
