import { Timestamp } from 'firebase/firestore';

// ============================================================================
// USERS COLLECTION
// ============================================================================
export interface FirestoreUser {
  displayName: string;
  username?: string;
  email?: string;
  photoURL?: string;
  profilePic?: string; // Google profile picture URL stored in users collection
  phone?: string;
  role: 'buyer' | 'seller' | 'admin';
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface CreateUserInput {
  displayName: string;
  username?: string;
  email?: string;
  photoURL?: string;
  phone?: string;
  role?: 'buyer' | 'seller' | 'admin';
}

export interface UpdateUserInput {
  displayName?: string;
  username?: string;
  email?: string;
  photoURL?: string;
  profilePic?: string; // Google profile picture URL
  phone?: string;
  role?: 'buyer' | 'seller' | 'admin';
}

// ============================================================================
// LISTINGS COLLECTION
// ============================================================================
export interface FirestoreListing {
  title: string;
  description: string;
  price: number;
  currency: string;
  images: string[];
  category: string;
  condition: 'new' | 'like-new' | 'good' | 'fair' | 'poor';
  sellerId: string;
  inventory: number;
  isActive: boolean;
  shipping?: ListingShippingDimsInput;
  /** Optional product identifiers for search and exact-item matching */
  brand?: string;
  model?: string;
  gtin?: string;
  searchKeywords?: string[]; // Generated tokens for Firestore array-contains search
  sold?: boolean; // Whether the listing has been sold
  soldAt?: Timestamp; // When the listing was sold
  soldThroughAllVerse?: boolean; // true = sold via platform checkout; false/undefined = manually marked or legacy
  createdAt: Timestamp;
  updatedAt: Timestamp;
  soldCount: number;
}

export interface ListingShippingDimsInput {
  weight?: number;
  length?: number;
  width?: number;
  height?: number;
  labelScanUrl?: string;
}

export interface CreateListingInput {
  title: string;
  description: string;
  price: number;
  currency?: string;
  images: string[];
  category: string;
  condition: 'new' | 'like-new' | 'good' | 'fair' | 'poor';
  sellerId: string;
  inventory: number;
  isActive?: boolean;
  brand?: string;
  model?: string;
  gtin?: string;
  /** Used at checkout time for Shippo quotes (sell flow). */
  shipping?: ListingShippingDimsInput;
}

export interface UpdateListingInput {
  title?: string;
  description?: string;
  price?: number;
  currency?: string;
  images?: string[];
  category?: string;
  condition?: 'new' | 'like-new' | 'good' | 'fair';
  inventory?: number;
  isActive?: boolean;
  brand?: string;
  model?: string;
  gtin?: string;
  /** When seller marks as sold elsewhere: set sold true, inventory 0. Server ignores soldThroughAllVerse from client and sets false. */
  sold?: boolean;
  soldAt?: Timestamp;
}

// ============================================================================
// CARTS COLLECTION
// ============================================================================
export interface CartItem {
  listingId: string;
  sellerId: string;
  qty: number;
  priceAtAdd: number;
}

export interface FirestoreCart {
  items: CartItem[];
  updatedAt: Timestamp;
}

export interface AddToCartInput {
  listingId: string;
  sellerId: string;
  qty: number;
  priceAtAdd: number;
}

export interface UpdateCartItemInput {
  listingId: string;
  qty: number;
}

// ============================================================================
// ORDERS COLLECTION
// ============================================================================
export interface OrderItem {
  listingId: string;
  title: string;
  qty: number;
  unitPrice: number;
  sellerId: string;
}

export interface ShippingAddress {
  name: string;
  street: string;
  city: string;
  state: string;
  zip: string;
  country: string;
}

export interface OrderShippingSelection {
  carrier: string;
  serviceName: string;
  price: number;
  rateId: string;
  shipmentId: string;
}

export interface PayoutTransferRecord {
  lineKey: string;
  sellerId: string;
  listingId: string;
  transferId: string;
  amount: number;
  at: Timestamp;
}

export interface FirestoreOrder {
  stripeMode?: 'test' | 'live';
  paymentSourceChargeId?: string;
  buyerId: string;
  items: OrderItem[];
  sellerIds?: string[]; // Denormalized from items for efficient array-contains queries
  subtotal: number;
  fees: number;
  tax: number;
  total: number;
  currency: string;
  status: 'pending' | 'paid' | 'shipped' | 'delivered' | 'cancelled';
  paymentIntentId?: string; // Optional when using Stripe Checkout (session has its own payment intent)
  checkoutSessionId?: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
  shippingAddress: ShippingAddress;
  shipping?: OrderShippingSelection;
  /** Set to true after order/seller emails sent (idempotency). */
  emailSent?: boolean;
  /** When order/seller emails were sent. */
  emailSentAt?: Timestamp;
  /** When payment was completed (fulfillment idempotency). */
  paidAt?: Timestamp;
  inventoryAdjusted?: boolean;
  inventoryAdjustedAt?: Timestamp;
  payoutsProcessed?: boolean;
  payoutsProcessedAt?: Timestamp;
  /** When any Connect transfer fails, set so ops can inspect and retry out-of-band. */
  payoutStatus?: 'pending' | 'complete' | 'partial_failed' | 'pending_connect';
  payoutFailures?: Array<{ sellerId: string; error: string; listingId?: string; at: Timestamp }>;
  /** True when a payout failed but core payment + fulfillment state is safe to leave committed. */
  payoutRetryable?: boolean;
  /** Idempotency ledger for successful seller transfers per order line. */
  payoutTransferIds?: PayoutTransferRecord[];
  /** Session-level settlement guard for distinct Stripe event IDs on same Checkout Session. */
  lastStripeCheckoutSessionId?: string;
  checkoutWebhookSettledAt?: Timestamp;
  cartCleared?: boolean;
  cartClearedAt?: Timestamp;
}

export interface CreateOrderInput {
  buyerId: string;
  items: OrderItem[];
  subtotal: number;
  fees: number;
  tax: number;
  total: number;
  currency: string;
  paymentIntentId?: string; // Optional when using Stripe Checkout
  shippingAddress: ShippingAddress;
  shipping?: OrderShippingSelection;
  checkoutSessionId?: string;
}

export interface UpdateOrderInput {
  status?: 'pending' | 'paid' | 'shipped' | 'delivered' | 'cancelled';
  paymentIntentId?: string;
  checkoutSessionId?: string;
  shipping?: OrderShippingSelection;
  emailSent?: boolean;
  emailSentAt?: Timestamp;
  paidAt?: Timestamp;
  inventoryAdjusted?: boolean;
  inventoryAdjustedAt?: Timestamp;
  payoutsProcessed?: boolean;
  payoutsProcessedAt?: Timestamp;
  payoutStatus?: 'pending' | 'complete' | 'partial_failed' | 'pending_connect';
  payoutFailures?: Array<{ sellerId: string; error: string; listingId?: string; at: Timestamp }>;
  payoutRetryable?: boolean;
  payoutTransferIds?: PayoutTransferRecord[];
  lastStripeCheckoutSessionId?: string;
  checkoutWebhookSettledAt?: Timestamp;
  cartCleared?: boolean;
  cartClearedAt?: Timestamp;
}

// ============================================================================
// PAYMENTS COLLECTION
// ============================================================================
export interface FirestorePayment {
  orderId: string;
  userId: string; // Track which user made the payment
  amount: number;
  currency: string;
  stripeEventId: string;
  status: 'pending' | 'succeeded' | 'failed' | 'refunded';
  createdAt: Timestamp;
}

export interface CreatePaymentInput {
  orderId: string;
  userId: string; // Track which user made the payment
  amount: number;
  currency: string;
  stripeEventId: string;
  status: 'pending' | 'succeeded' | 'failed' | 'refunded';
}

export interface UpdatePaymentInput {
  status?: 'pending' | 'succeeded' | 'failed' | 'refunded';
}

// ============================================================================
// MESSAGES COLLECTION
// ============================================================================
export interface FirestoreMessage {
  id?: string;
  chatId: string;
  senderId: string;
  text: string;
  timestamp: Timestamp;
  readBy?: string[];
  listingId?: string; // Optional reference to a listing when message is about a specific item
}

export interface CreateMessageInput {
  chatId: string;
  senderId: string;
  text: string;
}

// ============================================================================
// CHAT COLLECTION (for organizing messages)
// ============================================================================
export interface FirestoreChat {
  id?: string;
  participants: string[];
  lastMessage?: {
    senderId: string;
    text: string;
    timestamp: Timestamp;
  };
  participantProfiles?: {
    [userId: string]: {
      displayName?: string;
      username?: string;
      photoURL?: string;
    };
  };
  unreadCount?: { [userId: string]: number };
  lastOpenedAt?: { [userId: string]: Timestamp }; // When each user last opened this chat
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface CreateConversationInput {
  participants: string[];
}

// ============================================================================
// UTILITY TYPES
// ============================================================================
export interface PaginationOptions {
  page: number;
  limit: number;
}

export interface PaginatedResult<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
  hasMore: boolean;
}

export interface SearchFilters {
  keyword?: string;
  category?: string;
  minPrice?: number;
  maxPrice?: number;
  condition?: string;
  sellerId?: string;
  isActive?: boolean;
}

export interface SortOptions {
  field: string;
  direction: 'asc' | 'desc';
}

// ============================================================================
// API RESPONSE TYPES
// ============================================================================
export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: string;
  message?: string;
}

export interface ApiError {
  code: string;
  message: string;
  details?: any;
}

// ============================================================================
// PHOTO UPLOAD TYPES
// ============================================================================
export interface PhotoUploadResult {
  url: string;
  path: string;
  size: number;
  type: string;
}

export interface ProfilePhotoUpload {
  userId: string;
  photoUrl: string;
  photoPath: string;
  uploadedAt: Timestamp;
}

export interface ListingPhotoUpload {
  listingId: string;
  userId: string;
  photoUrls: string[];
  photoPaths: string[];
  uploadedAt: Timestamp;
}

// ============================================================================
// CHECKOUT SNAPSHOTS COLLECTION
// Stores validated cart + pricing locked at Stripe session creation time.
// Order is NOT created until after payment succeeds (in webhook transaction).
// ============================================================================
export interface CheckoutSnapshotItem {
  listingId: string;
  title: string;
  sellerId: string;
  qty: number;
  unitPrice: number;
}

export interface SellerShippingRate {
  sellerId: string;
  carrier: string;
  serviceName: string;
  price: number;
  rateId: string;
  shipmentId: string;
}

export interface CheckoutSnapshot {
  stripeMode?: 'test' | 'live';
  buyerId: string;
  sessionId: string;
  items: CheckoutSnapshotItem[];
  subtotal: number;
  tax: number;
  fees: number;
  total: number;
  shippingAddress: {
    name: string;
    street: string;
    city: string;
    state: string;
    zip: string;
    country: string;
  };
  /** Combined shipping total across all sellers. Primary rate for single-seller carts. */
  shippingRate: {
    carrier: string;
    serviceName: string;
    price: number;
    rateId: string;
    shipmentId: string;
  };
  /** Per-seller shipping quotes (populated for multi-seller carts). */
  sellerShippingRates?: SellerShippingRate[];
  currency: string;
  createdAt: Timestamp;
  expiresAt: Timestamp;
  /** pending → processed (order created) | expired (session expired) | cancelled */
  status: 'pending' | 'processed' | 'expired' | 'cancelled';
  orderId?: string;
  processedAt?: Timestamp;
}

// ============================================================================
// COLLECTION NAMES
// ============================================================================
export const COLLECTIONS = {
  USERS: 'users',
  LISTINGS: 'listings',
  CARTS: 'carts',
  ORDERS: 'orders',
  PAYMENTS: 'payments',
  MESSAGES: 'messages',
  CHATS: 'chats',
  PROFILE_PHOTOS: 'profile_photos',
  LISTING_PHOTOS: 'listing_photos',
  CHECKOUT_SNAPSHOTS: 'checkout_snapshots',
} as const;

export type CollectionName = typeof COLLECTIONS[keyof typeof COLLECTIONS];
