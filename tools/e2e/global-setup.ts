/**
 * Fresh emulator state for a run: the tent admin, the live season seeded by the real seedSeason
 * callable, and one station code per spec.
 */
import { ADMIN_EMAIL, ADMIN_PASSWORD, CODES, SEASON, auth, callFn, codeDocId, db, sha256, until } from './helpers';

export default async function globalSetup(): Promise<void> {
  // The Functions emulator can take a moment after the hub reports ready.
  await until(
    async () => fetch(`http://127.0.0.1:5001/`).then(() => true, () => false),
    'the Functions emulator',
    60_000,
  );

  let uid: string;
  try {
    uid = (await auth.getUserByEmail(ADMIN_EMAIL)).uid;
  } catch {
    uid = (await auth.createUser({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD })).uid;
  }
  await auth.setCustomUserClaims(uid, { admin: true });
  await db.doc(`admins/${uid}`).set({ email: ADMIN_EMAIL, addedAt: Date.now() });

  await callFn('seedSeason', { seasonId: SEASON, force: true });

  for (const key of Object.keys(CODES) as (keyof typeof CODES)[]) {
    const c = CODES[key];
    await db.doc(`accessCodes/${codeDocId(key)}`).set({
      code: c.code,
      codeHash: sha256(c.code),
      areaCode: c.areaCode,
      eventScope: [...c.eventScope],
      active: true,
      expiresAt: Date.now() + 86_400_000,
      maxMints: 0,
      mints: 0,
      mintedDevices: [],
      mintedUids: [],
    });
  }
}
