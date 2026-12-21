import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { deleteApp, initializeApp } from 'firebase/app';
import { connectFirestoreEmulator, doc, getDoc, getFirestore, setDoc, terminate } from 'firebase/firestore';
import { deleteApp as deleteAdminApp, initializeApp as initializeAdminApp } from 'firebase-admin/app';
import { getFirestore as getAdminFirestore } from 'firebase-admin/firestore';
import { getProfileDocumentAdmin, saveProfileAdmin } from './adminProfiles';
import { projectPublicProfile } from '@/lib/publicProfile.mjs';

const projectId = 'demo-allverse-sandbox';
const emulatorHost = process.env.FIRESTORE_EMULATOR_HOST ?? '';
const enabled = /^127\.0\.0\.1:\d+$/.test(emulatorHost) &&
  process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID === projectId;

describe.runIf(enabled)('AV-F002 profile privacy rules', () => {
  const uid = randomUUID();
  const legacy = {
    username: 'legacy-' + uid, displayName: 'Legacy seller',
    age: 30, phoneNumber: 'fixture', shippingAddress: { zip: '10001' },
    stripeConnectAccountId: 'acct_fixture', expoPushToken: 'fixture',
  };
  const apps: ReturnType<typeof initializeApp>[] = [];
  let admin: ReturnType<typeof initializeAdminApp>;
  function client(role: string, sub?: string) {
    const app = initializeApp({ projectId, apiKey: 'demo' }, role + uid);
    apps.push(app);
    const db = getFirestore(app);
    connectFirestoreEmulator(db, '127.0.0.1', Number(emulatorHost.split(':')[1]), sub ? { mockUserToken: { sub } } : {});
    return db;
  }

  beforeAll(async () => {
    admin = initializeAdminApp({ projectId }, 'seed-profile-' + uid);
    await getAdminFirestore(admin).doc('profiles/' + uid).set(legacy);
  });

  afterAll(async () => {
    await Promise.all(apps.map(async app => {
      await terminate(getFirestore(app));
      await deleteApp(app);
    }));
    if (admin) {
      const db = getAdminFirestore(admin);
      await Promise.all([
        db.doc('profiles/' + uid).delete(),
        db.doc('public_profiles/' + uid).delete(),
      ]);
      await deleteAdminApp(admin);
    }
  });

  it('keeps legacy data private and publishes only approved identity fields on owner edit', async () => {
    const guest = client('guest');
    const other = client('other', 'other-' + uid);
    const owner = client('owner', uid);
    for (const db of [guest, other]) {
      await expect(getDoc(doc(db, 'profiles', uid))).rejects.toMatchObject({ code: 'permission-denied' });
    }
    expect((await getDoc(doc(owner, 'profiles', uid))).data()).toMatchObject(legacy);

    await saveProfileAdmin(uid, { phoneNumber: 'updated fixture' });
    expect(await getProfileDocumentAdmin(uid)).toMatchObject({ ...legacy, phoneNumber: 'updated fixture' });
    const expected = projectPublicProfile(uid, legacy);
    const actual = (await getDoc(doc(guest, 'public_profiles', uid))).data();
    expect(actual).toMatchObject(expected);
    expect(Object.keys(actual).sort()).toEqual(
      ['userId', 'username', 'displayName', 'bio', 'createdAt'].sort()
    );
    await expect(setDoc(doc(owner, 'public_profiles', uid), legacy)).rejects.toMatchObject({ code: 'permission-denied' });
    for (const db of [other, owner]) {
      await expect(setDoc(doc(db, 'profiles', uid), { age: 40 }, { merge: true }))
        .rejects.toMatchObject({ code: 'permission-denied' });
    }
  });
});
