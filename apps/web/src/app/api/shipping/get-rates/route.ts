import { NextRequest, NextResponse } from 'next/server';
import { withApi } from '@/lib/withApi';
import { z } from 'zod';
import { getCartAdmin } from '@/lib/server/adminCarts';
import { getListingAdmin } from '@/lib/server/adminListings';
import { getPackageDimensions, getSellerShippingZip } from '@/lib/payments/checkout';
import { shippo } from '@/lib/shippo';
import { DistanceUnitEnum, WeightUnitEnum } from 'shippo';
import { normalizeShippoRates } from '@/lib/payments/shippingRates';
import { getSandboxShipping } from '@/lib/payments/environment';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const documentId = z.string().min(1).max(128).refine(id => !id.includes('/'));
const address = z.object({
  street: z.string().optional(),
  city: z.string().optional(),
  state: z.string().optional(),
  zip: z.string(),
  country: z.string().optional(),
});
const requestSchema = z.object({
  toZip: z.string().regex(/^\d{5}(-\d{4})?$/),
  toAddress: address.optional(),
  listingIds: z.array(documentId).min(1).max(50).optional(),
  weight: z.number().finite().positive().optional(),
  length: z.number().finite().positive().optional(),
  width: z.number().finite().positive().optional(),
  height: z.number().finite().positive().optional(),
  fromZip: z.string().regex(/^\d{5}(-\d{4})?$/).optional(),
  fromAddress: address.optional(),
});

interface ShippingRate {
  id?: string;
  serviceName: string;
  carrier: string;
  price: number;
  currency: string;
  deliveryDays?: number;
  deliveryDate?: string;
  deliveryDateGuaranteed?: boolean;
  // Optional fields used internally for mapping Shippo services to simplified tiers
  serviceToken?: string;
  tierKey?: 'ECONOMY' | 'STANDARD' | 'EXPRESS' | 'OVERNIGHT';
}

export const POST = withApi(async (req: NextRequest & { userId: string }) => {
  try {
    const parsed = requestSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid shipping quote request' }, { status: 400 });
    }
    const body = parsed.data;
    let { weight, length, width, height, fromZip } = body;
    const { toZip } = body;
    let fromAddress = body.fromAddress;
    let sellerId: string | undefined;
    if (body.listingIds) {
      const ids = [...new Set(body.listingIds)];
      const cart = await getCartAdmin(req.userId);
      if (!ids.every(id => cart?.items?.some(item => item.listingId === id))) {
        return NextResponse.json({ error: 'Listings must be in your cart' }, { status: 403 });
      }
      const listings = await Promise.all(ids.map(getListingAdmin));
      sellerId = listings[0]?.sellerId;
      if (!sellerId || sellerId === req.userId ||
          listings.some(listing => !listing?.isActive || listing.sellerId !== sellerId)) {
        return NextResponse.json({ error: 'Select available items from one seller' }, { status: 400 });
      }
      ({ weight, length, width, height } = getPackageDimensions(listings));
    } else if (!weight || !length || !width || !height || !fromZip) {
      return NextResponse.json({ error: 'Package dimensions and origin ZIP are required' }, { status: 400 });
    }

    const simulated = getSandboxShipping();
    if (simulated) return NextResponse.json({ success: true, shipmentId: simulated.shipmentId,
      rates: [{ id: simulated.rateId, carrier: simulated.carrier, serviceName: simulated.serviceName, price: simulated.price, currency: 'USD' }] });
    if (!process.env.SHIPPO_API_KEY?.trim()) {
      return NextResponse.json({ error: 'Shipping service is not configured' }, { status: 500 });
    }

    if (sellerId) {
      fromAddress = { zip: await getSellerShippingZip(sellerId), country: 'US' };
    }
    fromAddress ??= { zip: fromZip, country: 'US' };
    const toAddress = body.toAddress ?? { zip: toZip, country: 'US' };

    const shipment = await shippo.shipments.create({
      addressFrom: {
        name: 'Seller',
        street1: fromAddress.street ?? '',
        city: fromAddress.city ?? '',
        state: fromAddress.state ?? '',
        zip: fromAddress.zip,
        country: fromAddress.country ?? 'US',
      },
      addressTo: {
        name: 'Recipient',
        street1: toAddress.street ?? '',
        city: toAddress.city ?? '',
        state: toAddress.state ?? '',
        zip: toAddress.zip,
        country: toAddress.country ?? 'US',
      },
      parcels: [
        {
          length: length.toFixed(2),
          width: width.toFixed(2),
          height: height.toFixed(2),
          distanceUnit: DistanceUnitEnum.In,
          weight: weight.toFixed(2),
          massUnit: WeightUnitEnum.Lb,
        },
      ],
      async: false,
    });

    const shippoRates = shipment.rates ?? [];
    if (shippoRates.length === 0) {
      return NextResponse.json(
        { error: 'No shipping rates available for this address and package.' },
        { status: 422 }
      );
    }

    const rates = normalizeShippoRates(shippoRates) as ShippingRate[];

    const shipmentId = (shipment as { objectId?: string; object_id?: string }).object_id ?? (shipment as { objectId?: string }).objectId ?? '';


    return NextResponse.json({
      success: true,
      rates,
      shipmentId,
    }, { status: 200 });
  } catch (error: unknown) {

    let errorMessage = 'Failed to get shipping rates';
    let statusCode = 500;

    if (error instanceof Error) {
      const msg = error.message.toLowerCase();
      if (msg.includes('network') || msg.includes('fetch') || msg.includes('econnrefused')) {
        errorMessage = 'Unable to connect to shipping service. Please check your internet connection and try again.';
        statusCode = 503;
      } else if (msg.includes('timeout')) {
        errorMessage = 'Request to shipping service timed out. Please try again.';
        statusCode = 504;
      } else if (msg.includes('shippo_api_key') || msg.includes('api key')) {
        errorMessage = 'Shipping service is not configured. Please set SHIPPO_API_KEY.';
        statusCode = 500;
      }
    }

    return NextResponse.json(
      {
        error: errorMessage,
      },
      { status: statusCode }
    );
  }
});
