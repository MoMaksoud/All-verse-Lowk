import { NextRequest } from 'next/server';
import { expect, it, vi } from 'vitest';
import { POST } from './route';
import { shippo } from '@/lib/shippo';
import { getProfileDocumentAdmin } from '@/lib/server/adminProfiles';

vi.mock('@/lib/firebase-admin', () => ({ verifyIdToken: async () => ({ uid: 'buyer' }) }));
vi.mock('@/lib/server/adminCarts', () => ({
  getCartAdmin: async () => ({ items: [{ listingId: 'listing', sellerId: 'stale-seller' }] }),
}));
vi.mock('@/lib/server/adminListings', () => ({
  getListingAdmin: async () => ({ isActive: true, sellerId: 'seller', shipping: { weight: 3 } }),
}));
vi.mock('@/lib/server/adminProfiles', () => ({
  getProfileDocumentAdmin: vi.fn(async () => ({ shippingAddress: { zip: '90210', street: 'private fixture' } })),
}));
vi.mock('@/lib/payments/environment', () => ({ getSandboxShipping: () => null }));
vi.mock('@/lib/shippo', () => ({
  shippo: { shipments: { create: vi.fn(async () => ({
    objectId: 'shipment',
    rates: [{ objectId: 'rate', provider: 'Test', servicelevel: { name: 'Standard' }, amount: '5', currency: 'USD' }],
  })) } },
}));

function request(listingIds: string[]) {
  return new NextRequest('http://localhost/api/shipping/get-rates', {
    method: 'POST',
    headers: { Authorization: 'Bearer buyer' },
    body: JSON.stringify({ listingIds, toZip: '10001' }),
  });
}

it('uses the current listing seller and private origin ZIP without returning the address', async () => {
  vi.stubEnv('SHIPPO_API_KEY', 'fixture');
  try {
    const response = await POST(request(['listing']));
    expect(response.status).toBe(200);
    expect(getProfileDocumentAdmin).toHaveBeenCalledWith('seller');
    expect(shippo.shipments.create).toHaveBeenCalledWith(expect.objectContaining({
      addressFrom: { name: 'Seller', street1: '', city: '', state: '', zip: '90210', country: 'US' },
      parcels: [expect.objectContaining({ weight: '3.00' })],
    }));
    const payload = await response.json();
    expect(payload).toMatchObject({ shipmentId: 'shipment', rates: [expect.objectContaining({ price: 5 })] });
    expect(JSON.stringify(payload)).not.toContain('90210');
  } finally {
    vi.unstubAllEnvs();
  }
});

it('rejects listing IDs outside the authenticated cart', async () => {
  vi.clearAllMocks();
  expect((await POST(request(['not-in-cart']))).status).toBe(403);
  expect(getProfileDocumentAdmin).not.toHaveBeenCalled();
});
