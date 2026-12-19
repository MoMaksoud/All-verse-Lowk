import { DistanceUnitEnum, WeightUnitEnum } from 'shippo';
import { shippo } from '@/lib/shippo';
import { getListingAdmin } from '@/lib/server/adminListings';
import { getProfileDocumentAdmin } from '@/lib/server/adminProfiles';
import type { FirestoreOrder, OrderShippingSelection } from '@/lib/types/firestore';
import { calculateCheckoutTotals, DEFAULT_TAX_RATE } from '@/lib/payments/pricing';
import { getSandboxShipping } from './environment';
import {
  findMatchingShippingRate,
  normalizeShippoRates,
} from '@/lib/payments/shippingRates';

type CartItemInput = {
  listingId: string;
  qty: number;
  sellerId?: string;
  priceAtAdd?: number;
};

type ShippingAddressInput = {
  name?: string;
  street?: string;
  city?: string;
  state?: string;
  zip?: string;
  country?: string;
};

type SelectedShippingInput = {
  rateId?: string;
  carrier?: string;
  serviceName?: string;
};

type TrustedShippingRate = {
  carrier: string;
  serviceName: string;
  price: number;
  rateId: string;
  shipmentId: string;
};

type ListingShippingShape = {
  weight?: string | number;
  length?: string | number;
  width?: string | number;
  height?: string | number;
};

function asPositiveNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return value;
  }

  if (typeof value === 'string') {
    const parsed = Number.parseFloat(value);
    if (Number.isFinite(parsed) && parsed > 0) {
      return parsed;
    }
  }

  return null;
}

function normalizeZip(value: string): string {
  const digits = value.replace(/[^\d]/g, '');
  return digits.slice(0, 5);
}

function sanitizeShippingAddress(address: ShippingAddressInput) {
  return {
    name: address.name?.trim() || '',
    street: address.street?.trim() || '',
    city: address.city?.trim() || '',
    state: address.state?.trim() || '',
    zip: normalizeZip(address.zip || ''),
    country: (address.country?.trim() || 'US').toUpperCase(),
  };
}

function validateShippingAddress(address: ReturnType<typeof sanitizeShippingAddress>) {
  const missing: string[] = [];

  if (!address.name) missing.push('name');
  if (!address.street) missing.push('street');
  if (!address.city) missing.push('city');
  if (!address.state) missing.push('state');
  if (!address.zip) missing.push('zip');
  if (!address.country) missing.push('country');

  if (missing.length > 0) {
    throw new Error(`Shipping address is missing required fields: ${missing.join(', ')}`);
  }
}

export function getPackageDimensions(
  listings: Array<{ shipping?: ListingShippingShape | null }>
): { weight: number; length: number; width: number; height: number } {
  const firstListingWithShipping = listings.find((listing) => listing.shipping);
  const shipping = firstListingWithShipping?.shipping;

  return {
    weight: asPositiveNumber(shipping?.weight) ?? 2,
    length: asPositiveNumber(shipping?.length) ?? 12,
    width: asPositiveNumber(shipping?.width) ?? 8,
    height: asPositiveNumber(shipping?.height) ?? 6,
  };
}

export async function getSellerShippingZip(sellerId: string): Promise<string> {
  const profile = await getProfileDocumentAdmin(sellerId);
  const zip = profile?.shippingAddress?.zip;
  return typeof zip === 'string' && normalizeZip(zip).length === 5 ? normalizeZip(zip) : '10001';
}

export async function quoteTrustedShipping(params: {
  sellerId: string;
  buyerAddress: ReturnType<typeof sanitizeShippingAddress>;
  selectedShipping?: SelectedShippingInput | null;
  listings: Array<{ shipping?: ListingShippingShape | null }>;
}): Promise<TrustedShippingRate> {
  const simulated = getSandboxShipping();
  if (simulated) return simulated;
  const packageDimensions = getPackageDimensions(params.listings);
  const fromZip = await getSellerShippingZip(params.sellerId).catch(() => {
    console.warn('[payments] Failed to load seller shipping ZIP. Falling back to default ZIP.');
    return '10001';
  });

  const shipment = await shippo.shipments.create({
    addressFrom: {
      name: 'Seller',
      zip: fromZip,
      country: 'US',
    },
    addressTo: {
      name: params.buyerAddress.name,
      street1: params.buyerAddress.street,
      city: params.buyerAddress.city,
      state: params.buyerAddress.state,
      zip: params.buyerAddress.zip,
      country: params.buyerAddress.country,
    },
    parcels: [
      {
        length: packageDimensions.length.toFixed(2),
        width: packageDimensions.width.toFixed(2),
        height: packageDimensions.height.toFixed(2),
        distanceUnit: DistanceUnitEnum.In,
        weight: packageDimensions.weight.toFixed(2),
        massUnit: WeightUnitEnum.Lb,
      },
    ],
    async: false,
  });

  const shipmentId =
    (shipment as { object_id?: string; objectId?: string }).object_id ??
    (shipment as { object_id?: string; objectId?: string }).objectId ??
    '';

  const rates = normalizeShippoRates(shipment.rates ?? []);

  if (rates.length === 0) {
    throw new Error('No shipping rates available for this cart');
  }

  const selectedRate = findMatchingShippingRate(rates, params.selectedShipping) ?? rates[0];

  if (!selectedRate || !selectedRate.id || !shipmentId) {
    throw new Error('Selected shipping option is no longer available');
  }

  return {
    carrier: selectedRate.carrier,
    serviceName: selectedRate.serviceName,
    price: selectedRate.price,
    rateId: selectedRate.id,
    shipmentId,
  };
}

export async function prepareTrustedCheckout(params: {
  cartItems: CartItemInput[];
  shippingAddress: ShippingAddressInput;
  selectedShipping?: SelectedShippingInput | null;
  taxRate?: number;
}) {
  if (!Array.isArray(params.cartItems) || params.cartItems.length === 0) {
    throw new Error('Cart items are required');
  }

  const trustedShippingAddress = sanitizeShippingAddress(params.shippingAddress);
  validateShippingAddress(trustedShippingAddress);

  let subtotal = 0;
  const orderItems: Array<{
    listingId: string;
    title: string;
    qty: number;
    unitPrice: number;
    sellerId: string;
  }> = [];
  const loadedListings: Array<{ shipping?: ListingShippingShape | null }> = [];

  for (const cartItem of params.cartItems) {
    if (!cartItem?.listingId?.trim()) {
      throw new Error('Each cart item must include a listingId');
    }

    if (!Number.isInteger(cartItem.qty) || cartItem.qty <= 0) {
      throw new Error('Each cart item must include a valid quantity');
    }

    const listing = await getListingAdmin(cartItem.listingId.trim());
    if (!listing) {
      throw new Error(`Listing ${cartItem.listingId} not found`);
    }

    // Availability check must match how the rest of the app reads a listing:
    // isActive defaults to active unless explicitly false, inventory is treated
    // as 1 unit when unset (legacy docs), and the `sold` flag is respected.
    const listingActive = (listing as { isActive?: boolean }).isActive !== false;
    const listingSold = ((listing as { sold?: boolean }).sold ?? false) === true;
    const availableQty =
      typeof listing.inventory === 'number' ? listing.inventory : 1;
    if (!listingActive || listingSold || availableQty < cartItem.qty) {
      throw new Error(`Listing ${listing.title} is not available or has insufficient inventory`);
    }

    if (cartItem.sellerId && cartItem.sellerId !== listing.sellerId) {
      throw new Error(`Seller mismatch for listing ${listing.title}`);
    }

    const itemTotal = listing.price * cartItem.qty;
    subtotal += itemTotal;
    loadedListings.push({ shipping: (listing as { shipping?: ListingShippingShape | null }).shipping });
    orderItems.push({
      listingId: cartItem.listingId.trim(),
      title: listing.title,
      qty: cartItem.qty,
      unitPrice: listing.price,
      sellerId: listing.sellerId,
    });
  }

  const primarySellerId = orderItems[0]?.sellerId;
  if (!primarySellerId) {
    throw new Error('Unable to determine seller for checkout');
  }

  // Group loaded listings by seller for per-seller shipping quotes.
  const sellerListingsMap = new Map<string, Array<{ shipping?: ListingShippingShape | null }>>();
  for (let i = 0; i < orderItems.length; i++) {
    const sid = orderItems[i].sellerId;
    if (!sellerListingsMap.has(sid)) sellerListingsMap.set(sid, []);
    sellerListingsMap.get(sid)!.push(loadedListings[i]);
  }

  const uniqueSellerIds = [...sellerListingsMap.keys()];

  // Quote shipping for each seller in parallel.
  const sellerRates = await Promise.all(
    uniqueSellerIds.map(async (sid) => {
      const rate = await quoteTrustedShipping({
        sellerId: sid,
        buyerAddress: trustedShippingAddress,
        selectedShipping: params.selectedShipping,
        listings: sellerListingsMap.get(sid)!,
      });
      return { sellerId: sid, ...rate };
    })
  );

  const totalShippingPrice = sellerRates.reduce((sum, r) => sum + r.price, 0);

  // shippingRate holds the combined total; individual rates stored in sellerShippingRates.
  const combinedShippingRate = sellerRates.length === 1
    ? sellerRates[0]
    : {
        ...sellerRates[0],
        price: totalShippingPrice,
        carrier: 'Multiple',
        serviceName: 'Multi-seller shipping',
      };

  const totals = calculateCheckoutTotals(
    subtotal,
    totalShippingPrice,
    typeof params.taxRate === 'number' ? params.taxRate : DEFAULT_TAX_RATE
  );

  return {
    ...totals,
    orderItems,
    shippingAddress: trustedShippingAddress,
    shippingRate: combinedShippingRate,
    sellerShippingRates: sellerRates.length > 1 ? sellerRates : undefined,
  };
}

/**
 * Re-run Shippo quoting for a paid order (same inputs as checkout) when a stored rate may be stale.
 */
export async function requoteShippingForPaidOrder(
  order: FirestoreOrder & { id: string }
): Promise<OrderShippingSelection> {
  const primarySellerId = order.items[0]?.sellerId;
  if (!primarySellerId) {
    throw new Error('Unable to determine seller for shipping re-quote');
  }

  const listingDocs = await Promise.all(order.items.map((i) => getListingAdmin(i.listingId)));
  const loadedListings: Array<{ shipping?: ListingShippingShape | null }> = [];
  for (let idx = 0; idx < listingDocs.length; idx++) {
    const l = listingDocs[idx];
    if (!l) {
      throw new Error(`Listing ${order.items[idx].listingId} not found`);
    }
    loadedListings.push({ shipping: (l as { shipping?: ListingShippingShape | null }).shipping });
  }

  const trusted = await quoteTrustedShipping({
    sellerId: primarySellerId,
    buyerAddress: {
      name: order.shippingAddress.name,
      street: order.shippingAddress.street,
      city: order.shippingAddress.city,
      state: order.shippingAddress.state,
      zip: order.shippingAddress.zip,
      country: order.shippingAddress.country,
    },
    selectedShipping: order.shipping
      ? {
          rateId: order.shipping.rateId,
          carrier: order.shipping.carrier,
          serviceName: order.shipping.serviceName,
        }
      : null,
    listings: loadedListings,
  });

  return {
    carrier: trusted.carrier,
    serviceName: trusted.serviceName,
    price: trusted.price,
    rateId: trusted.rateId,
    shipmentId: trusted.shipmentId,
  };
}

export function getCheckoutBaseUrl(): string {
  // Strip inline comments from env values (e.g. "https://x.com  # note in .env.local")
  // dotenv does not strip inline comments, so "VALUE # comment" is the literal value.
  const raw =
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.NEXTAUTH_URL ||
    'https://allversegpt.com';

  return raw.split(/\s/)[0].replace(/\/$/, '');
}
