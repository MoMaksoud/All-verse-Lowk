import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { deleteApp, initializeApp } from 'firebase/app';
import {
  collection, connectFirestoreEmulator, deleteDoc, doc, getDoc, getDocs,
  getFirestore, onSnapshot, orderBy, query, setDoc, terminate, updateDoc, where,
} from 'firebase/firestore';
import { deleteApp as deleteAdminApp, initializeApp as initializeAdminApp } from 'firebase-admin/app';
import { getFirestore as getAdminFirestore } from 'firebase-admin/firestore';

const projectId = 'demo-allverse-sandbox';
const emulatorEnabled = process.env.FIRESTORE_EMULATOR_HOST === '127.0.0.1:8085' &&
  process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID === projectId;

describe.runIf(emulatorEnabled)('DEV-8 order and shipment rules', () => {
  const orderId = randomUUID();
  const paths = ['orders', orderId] as const;
  const order = {
    buyerId: 'buyer-' + orderId,
    sellerIds: ['seller-' + orderId],
    createdAt: new Date(),
    status: 'paid',
    total: 10,
    items: [{ sellerId: 'seller-' + orderId }],
    paymentIntentId: 'pi_fixture',
    payoutTransferIds: [],
  };
  const shipment = { trackingNumber: 'fixture', status: 'label_created', buyerId: 'outsider-' + orderId };
  const clients: ReturnType<typeof initializeApp>[] = [];
  const client = (role: string, uid?: string) => {
    const app = initializeApp({ projectId, apiKey: 'demo' }, role + '-' + orderId);
    clients.push(app);
    const db = getFirestore(app);
    connectFirestoreEmulator(db, '127.0.0.1', 8085, uid ? { mockUserToken: { sub: uid } } : {});
    return db;
  };
  let buyer: ReturnType<typeof client>;
  let seller: ReturnType<typeof client>;
  let outsider: ReturnType<typeof client>;
  let anonymous: ReturnType<typeof client>;
  let admin: ReturnType<typeof initializeAdminApp>;

  beforeAll(async () => {
    admin = initializeAdminApp({ projectId }, 'order-rules-' + orderId);
    const ref = getAdminFirestore(admin).collection('orders').doc(orderId);
    await ref.set({ ...order, status: 'pending' });
    await ref.update({ status: order.status });
    await ref.collection('shipping').doc('primary').set(shipment);

    buyer = client('buyer', order.buyerId);
    seller = client('seller', order.sellerIds[0]);
    outsider = client('outsider', shipment.buyerId);
    anonymous = client('anonymous');
  });

  afterAll(async () => {
    await Promise.all(clients.map(async app => {
      await terminate(getFirestore(app));
      await deleteApp(app);
    }));
    if (admin) {
      const ref = getAdminFirestore(admin).collection('orders').doc(orderId);
      await ref.collection('shipping').doc('primary').delete();
      await ref.delete();
      await deleteAdminApp(admin);
    }
  });

  it('preserves the buyer and seller realtime order queries and shipment reads', async () => {
    const orders = [
      query(collection(buyer, 'orders'), where('buyerId', '==', order.buyerId), orderBy('createdAt', 'desc')),
      query(collection(seller, 'orders'), where('sellerIds', 'array-contains', order.sellerIds[0]), orderBy('createdAt', 'desc')),
    ];
    for (const ordersQuery of orders) {
      await expect(new Promise<string[]>((resolve, reject) => {
        const unsubscribe = onSnapshot(ordersQuery, snapshot => {
          unsubscribe();
          resolve(snapshot.docs.map(record => record.id));
        }, error => {
          unsubscribe();
          reject(error);
        });
      })).resolves.toContain(orderId);
    }
    for (const db of [buyer, seller]) {
      await expect(getDoc(doc(db, ...paths))).resolves.toMatchObject({ id: orderId });
      const shipments = await getDocs(collection(db, ...paths, 'shipping'));
      expect(shipments.docs.map(record => record.data().trackingNumber)).toEqual(['fixture']);
    }
  });

  it('denies unrelated and anonymous reads, even when the shipment names the outsider', async () => {
    for (const db of [outsider, anonymous]) {
      await expect(getDoc(doc(db, ...paths))).rejects.toMatchObject({ code: 'permission-denied' });
      await expect(getDoc(doc(db, ...paths, 'shipping', 'primary'))).rejects.toMatchObject({ code: 'permission-denied' });
      await expect(getDocs(collection(db, ...paths, 'shipping'))).rejects.toMatchObject({ code: 'permission-denied' });
    }
    await expect(getDocs(collection(buyer, 'orders'))).rejects.toMatchObject({ code: 'permission-denied' });
  });

  it('denies buyer and seller order and shipment writes', async () => {
    for (const [db, uid] of [[buyer, order.buyerId], [seller, order.sellerIds[0]]] as const) {
      const ref = doc(db, ...paths);
      const shipmentRef = doc(db, ...paths, 'shipping', 'primary');
      await expect(setDoc(doc(db, 'orders', 'new-' + orderId), { ...order, buyerId: uid }))
        .rejects.toMatchObject({ code: 'permission-denied' });
      for (const fields of [
        { total: 0 }, { items: [] }, { sellerIds: [] }, { paymentIntentId: 'changed' },
        { payoutTransferIds: ['changed'] }, { status: 'shipped' }, { shipping: { status: 'shipped' } },
      ]) {
        await expect(updateDoc(ref, fields)).rejects.toMatchObject({ code: 'permission-denied' });
      }
      await expect(deleteDoc(ref)).rejects.toMatchObject({ code: 'permission-denied' });
      await expect(setDoc(doc(db, ...paths, 'shipping', 'new'), shipment)).rejects.toMatchObject({ code: 'permission-denied' });
      await expect(updateDoc(shipmentRef, { status: 'shipped' })).rejects.toMatchObject({ code: 'permission-denied' });
      await expect(deleteDoc(shipmentRef)).rejects.toMatchObject({ code: 'permission-denied' });
    }
  }, 15000);
});
