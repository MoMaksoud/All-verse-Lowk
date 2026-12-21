import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { connect } from 'node:net';
import { parseArgs } from 'node:util';
import { projectPublicProfile } from '../../apps/web/src/lib/publicProfile.mjs';

const requireWeb = createRequire(new URL('../../apps/web/package.json', import.meta.url));
const { initializeApp, deleteApp } = requireWeb('firebase-admin/app');
const { getFirestore } = requireWeb('firebase-admin/firestore');
const { values } = parseArgs({ options: { project: { type: 'string' }, apply: { type: 'boolean' } } });

if (!values.project) {
  console.error('Usage: node scripts/profiles/backfill-public-profiles.mjs --project PROJECT_ID [--apply]');
  process.exit(1);
}

if (values.project === 'demo-allverse-sandbox') {
  const config = JSON.parse(readFileSync(new URL('../../firebase.sandbox.json', import.meta.url), 'utf8'));
  const { host, port } = config.emulators.firestore;
  const endpoint = process.env.FIRESTORE_EMULATOR_HOST || `${host}:${port}`;
  const localEndpoint = /^127\.0\.0\.1:(\d+)$/.exec(endpoint);
  if (!localEndpoint || Number(localEndpoint[1]) < 1 || Number(localEndpoint[1]) > 65535) {
    console.error('Set FIRESTORE_EMULATOR_HOST to a local endpoint such as 127.0.0.1:8085 for the demo project.');
    process.exit(1);
  }
  const reachable = await new Promise(resolve => {
    const socket = connect(Number(localEndpoint[1]), '127.0.0.1');
    const finish = reachable => {
      socket.destroy();
      resolve(reachable);
    };
    socket.once('connect', () => finish(true));
    socket.once('error', () => finish(false));
    socket.setTimeout(2000, () => finish(false));
  });
  if (!reachable) {
    console.error(`Firestore emulator is unavailable at ${endpoint}. Run pnpm payments:emulators in a separate terminal and retry.`);
    process.exit(1);
  }
  process.env.FIRESTORE_EMULATOR_HOST = endpoint;
}

const app = initializeApp({ projectId: values.project });
try {
  const db = getFirestore(app);
  const profiles = db.collection('profiles');
  const batch = profiles.select().orderBy('__name__').limit(200);
  let page = await batch.get();
  let count = 0;
  while (!page.empty) {
    if (values.apply) {
      for (const entry of page.docs) {
        // Reread in the transaction so a concurrent profile edit or deletion wins safely.
        await db.runTransaction(async tx => {
          const current = await tx.get(entry.ref);
          if (!current.exists) return;
          tx.set(db.collection('public_profiles').doc(entry.id), projectPublicProfile(entry.id, current.data()));
        });
      }
    }
    count += page.size;
    page = await batch.startAfter(page.docs[page.size - 1]).get();
  }
  console.log(values.apply ? `Processed ${count} private profiles.` : `Found ${count} private profiles to backfill.`);
} catch (error) {
  const code = error?.code;
  console.error(code === undefined
    ? 'Profile backfill failed. Check the Firestore connection and, for a hosted project, Application Default Credentials.'
    : `Profile backfill failed (Firestore code ${code}).`);
  process.exitCode = 1;
} finally {
  await deleteApp(app);
}
