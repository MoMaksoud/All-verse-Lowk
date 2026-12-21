import { NextRequest, NextResponse } from 'next/server';
import { withApi } from '@/lib/withApi';
import { getProfileDocumentAdmin, saveProfileAdmin } from '@/lib/server/adminProfiles';
import { projectPublicProfile } from '@/lib/publicProfile.mjs';
import { z } from 'zod';

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const profileHeaders = { 'Cache-Control': 'private, no-store' };

const profileInput = z.object({
  username: z.string(),
  displayName: z.string(),
  bio: z.string(),
  profilePicture: z.string(),
  phoneNumber: z.string(),
  age: z.number().int().min(13).max(120),
  gender: z.enum(['male', 'female', 'prefer-not-to-say']),
  interestCategories: z.array(z.string()),
  userActivity: z.enum(['browse-only', 'buy-only', 'sell-only', 'both-buy-sell']),
  itemConditionPreference: z.enum(['new-only', 'second-hand-only', 'both']),
  shoppingFrequency: z.enum(['daily', 'weekly', 'monthly', 'occasionally', 'rarely']),
  budget: z.object({ min: z.number().optional(), max: z.number().optional(), currency: z.string().default('USD') }),
  shippingAddress: z.object({
    street: z.string(), city: z.string(), state: z.string(), zip: z.string(), country: z.string(),
  }).partial(),
}).partial();

export const GET = withApi(async (request: NextRequest & { userId?: string }) => {
  const requestedUserId = request.nextUrl.searchParams.get('userId');
  const userId = requestedUserId ?? request.userId;
  if (!userId || !userId.trim() || userId.includes('/')) {
    return NextResponse.json({ error: 'A valid user ID is required' }, { status: 400, headers: profileHeaders });
  }

  try {
    const profile = await getProfileDocumentAdmin(userId);
    const publicProfile = profile && projectPublicProfile(userId, profile);
    // An explicit userId always selects the public representation.
    const data = profile && requestedUserId === null
      ? { ...profile, createdAt: publicProfile.createdAt,
          updatedAt: profile.updatedAt?.toDate?.()?.toISOString() ??
            (typeof profile.updatedAt === 'string' ? profile.updatedAt : undefined) }
      : publicProfile;
    return NextResponse.json({ success: true, data }, { headers: profileHeaders });
  } catch (error) {
    console.error('Error fetching profile:', error);
    return NextResponse.json({ error: 'Failed to fetch profile' }, { status: 500, headers: profileHeaders });
  }
}, { requireAuth: false });

export const PUT = withApi(async (request: NextRequest & { userId: string }) => {
  try {
    if (!request.userId) {
      return NextResponse.json(
        { error: 'User ID is required', details: 'Authentication failed' },
        { status: 401 }
      );
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json({ error: 'Invalid profile data' }, { status: 400 });
    }

    const cleanedBody: Record<string, unknown> = {};
    Object.keys(body).forEach(key => {
      const value = body[key];

      if (value === undefined || value === null) {
        return;
      }

      if (key === 'budget' && typeof value === 'object' && !Array.isArray(value)) {
        const budget: Record<string, unknown> = {};
        const b = value as Record<string, unknown>;
        if (b.min !== undefined && b.min !== null && b.min !== '') budget.min = b.min;
        if (b.max !== undefined && b.max !== null && b.max !== '') budget.max = b.max;
        if (b.currency) budget.currency = b.currency;
        if (Object.keys(budget).length > 0) {
          cleanedBody[key] = budget;
        }
      } else {
        cleanedBody[key] = value;
      }
    });

    const parsed = profileInput.safeParse(cleanedBody);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid profile fields' }, { status: 400 });
    }
    const { budget, ...updates } = parsed.data;
    const result = await saveProfileAdmin(request.userId, {
      ...updates,
      ...(budget && { budget: { ...budget, currency: budget.currency ?? 'USD' } }),
    });
    return NextResponse.json({
      success: true,
      data: result
    });

  } catch (error: unknown) {
    console.error('Error updating/creating profile:', error);
    const message = error instanceof Error ? error.message : '';

    if (message.includes('username') || message.includes('taken')) {
      return NextResponse.json(
        {
          error: 'Username unavailable',
          details: message || 'This username is already taken'
        },
        { status: 400 }
      );
    }

    return NextResponse.json(
      {
        error: 'Failed to update profile',
        details: message || 'Unknown error'
      },
      { status: 500 }
    );
  }
});
