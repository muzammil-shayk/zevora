// Cash on Delivery is the only payment method.
export type PaymentMethod = 'cod';

export type PaymentStatus = 'pending_cod';

export type OrderStatus = 'confirmed' | 'inspecting' | 'packed' | 'shipped' | 'delivered' | 'cancelled';

export const ORDER_STATUSES: readonly OrderStatus[] = ['confirmed', 'inspecting', 'packed', 'shipped', 'delivered', 'cancelled'];

export interface BagLineInput {
  productId: string;
  size: string;
  qty: number;
}

export interface CustomerDetails {
  fullName: string;
  email: string;
  phone: string;
  address: string;
  city: string;
  landmark?: string;
  deliveryNotes?: string;
}

export interface CheckoutRequest {
  items: BagLineInput[];
  customer: CustomerDetails;
  paymentMethod?: PaymentMethod;
  promoCode?: string;
  // The total the customer saw; the server answers 409 instead of ordering when its own total differs.
  expectedTotal?: number;
}

export interface OrderItem {
  productId: string;
  name: string;
  finishShort: string;
  size: string;
  qty: number;
  unitPrice: number;
  lineTotal: number;
  image: string;
}

export interface OrderPricing {
  currency: 'PKR';
  subtotal: number;
  discount: number;
  shipping: number;
  total: number;
  promoApplied: string | null;
}

export interface PaymentReceipt {
  provider: 'zevora_cod';
  method: PaymentMethod;
  status: PaymentStatus;
  transactionId: string;
  instructions?: string;
}

export interface OrderEmailDispatchResult {
  merchantNotified: boolean;
  customerNotified: boolean;
  transport: 'smtp' | 'resend' | 'unconfigured';
  errorMessage?: string;
}

export interface OrderRecord {
  orderId: string;
  createdAt: string;
  status: OrderStatus;
  items: OrderItem[];
  pricing: OrderPricing;
  customer: CustomerDetails;
  // Gift cards were dropped (2026-11-29); only orders placed before that carry a note.
  giftNote?: string;
  payment: PaymentReceipt;
}

export interface CheckoutSuccessResponse {
  ok: true;
  order: OrderRecord;
  emailNotification: OrderEmailDispatchResult;
}

export interface ApiErrorResponse {
  ok: false;
  error: string;
}

// 409: the server total differs from the expectedTotal the customer confirmed; no order was placed.
export interface CheckoutPriceChangedResponse extends ApiErrorResponse {
  priceChanged: true;
  total: number;
}

export type CheckoutApiResponse = CheckoutSuccessResponse | CheckoutPriceChangedResponse | ApiErrorResponse;

export interface OrderLookupRequest {
  ref: string;
  phone: string;
}

export interface OrderLookupSuccessResponse {
  ok: true;
  order: OrderRecord;
}

export type OrderLookupApiResponse = OrderLookupSuccessResponse | ApiErrorResponse;

export interface ConciergeInquiryInput {
  name: string;
  contact: string;
  topic: string;
  message: string;
}

export interface ConciergeInquiryRecord extends ConciergeInquiryInput {
  inquiryId: string;
  createdAt: string;
}

export interface ConciergeSuccessResponse {
  ok: true;
  inquiryId: string;
}

export type ConciergeApiResponse = ConciergeSuccessResponse | ApiErrorResponse;

export type ReviewStatus = 'pending' | 'approved' | 'rejected';

export const REVIEW_STATUSES: readonly ReviewStatus[] = ['pending', 'approved', 'rejected'];

// The submitter's order ref and phone are only used to set verifiedBuyer; they are never stored.
export interface ReviewRecord {
  reviewId: string;
  productId: string;
  name: string;
  rating: number;
  text: string;
  createdAt: string;
  status: ReviewStatus;
  verifiedBuyer: boolean;
}

export type PublicReview = Pick<ReviewRecord, 'reviewId' | 'name' | 'rating' | 'text' | 'createdAt' | 'verifiedBuyer'>;

export interface PublicReviewsResponse {
  ok: true;
  reviews: PublicReview[];
  count: number;
  average: number | null;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}
