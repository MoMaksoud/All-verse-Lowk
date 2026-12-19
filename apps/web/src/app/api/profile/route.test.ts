import { NextRequest } from 'next/server';
import { beforeEach, expect, it, vi } from 'vitest';
import { GET, PUT } from './route';
import { getProfileDocumentAdmin, saveProfileAdmin } from '@/lib/server/adminProfiles';

vi.mock('@/lib/firebase-admin', () => ({
  verifyIdToken: async (token: string) => ({ uid: token }),
}));
vi.mock('@/lib/server/adminProfiles', () => ({
  getProfileDocumentAdmin: vi.fn(),
  saveProfileAdmin: vi.fn(),
}));

const profile = {
  userId: 'owner', username: 'seller', displayName: 'Seller', bio: 'Hello',
  profilePicture: '/profile.png', createdAt: '2026-01-01T00:00:00.000Z',
  age: 30, phoneNumber: 'fixture', shippingAddress: { zip: '10001' },
  stripeConnectAccountId: 'acct_fixture', expoPushToken: 'fixture',
  interestCategories: [], userActivity: 'both-buy-sell', itemConditionPreference: 'both',
} as const;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getProfileDocumentAdmin).mockResolvedValue({ ...profile, interestCategories: [] });
});

it('returns only the public projection for guest and authenticated ID lookups', async () => {
  for (const headers of [{}, { Authorization: 'Bearer other' }, { Authorization: 'Bearer owner' }]) {
    const res = await GET(new NextRequest('http://localhost/api/profile?userId=owner', { headers }));
    expect(res.headers.get('cache-control')).toContain('no-store');
    expect((await res.json()).data).toEqual({
      userId: 'owner', username: 'seller', displayName: 'Seller', bio: 'Hello',
      profilePicture: '/profile.png', createdAt: profile.createdAt,
    });
  }
});

it('requires authentication for the implicit owner profile', async () => {
  const url = 'http://localhost/api/profile';
  expect((await GET(new NextRequest(url))).status).toBe(400);
  const res = await GET(new NextRequest(url, { headers: { Authorization: 'Bearer owner' } }));
  expect(res.headers.get('cache-control')).toContain('no-store');
  expect((await res.json()).data).toMatchObject({ phoneNumber: 'fixture', age: 30 });
});

it('applies private edits only to the authenticated owner and strips server fields', async () => {
  const req = new NextRequest('http://localhost/api/profile', {
    method: 'PUT', headers: { Authorization: 'Bearer owner' },
    body: JSON.stringify({
      userId: 'other', phoneNumber: '', shippingAddress: { zip: '10001' },
      stripeConnectAccountId: 'ignored', expoPushToken: 'ignored',
    }),
  });
  expect((await PUT(req)).status).toBe(200);
  expect(saveProfileAdmin).toHaveBeenCalledWith('owner', { phoneNumber: '', shippingAddress: { zip: '10001' } });
});
