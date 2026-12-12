/**
 * Safety guard, loaded before every test file. These tests seed, commit, correct and void
 * seasons with the Admin SDK, so they must NEVER reach a real project. Refuse to run unless
 * the Firestore emulator is the target and the project is a throwaway `demo-*` id (which
 * the Firebase SDKs can only ever use against emulators).
 */
const host = process.env.FIRESTORE_EMULATOR_HOST ?? '';
const project = process.env.GCLOUD_PROJECT ?? '';

if (!/^(127\.0\.0\.1|localhost|\[::1\]|::1):\d+$/.test(host)) {
  throw new Error(
    `Refusing to run: FIRESTORE_EMULATOR_HOST is "${host}". Run these via \`pnpm test:emulator\` from the repo root.`,
  );
}
if (!project.startsWith('demo-')) {
  throw new Error(`Refusing to run: GCLOUD_PROJECT is "${project}", expected a demo-* project.`);
}
// Belt and braces: never pick up a real service-account key from the environment.
delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
