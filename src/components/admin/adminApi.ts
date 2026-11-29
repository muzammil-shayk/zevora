'use client';

import { createContext, useContext } from 'react';
import type { Product } from '@/data/catalog';
import type { OrderRecord, ReviewRecord } from '@/types/commerce';

export type UploadMode = 'blob' | 'local' | 'none';

export interface AdminSessionInfo {
  username: string;
  csrfToken: string;
  expiresAt: number;
  uploadMode: UploadMode;
}

export interface AdminReview extends ReviewRecord {
  productName: string;
}

export type ProductsResponse = { ok: true; products: Product[] };
export type ProductResponse = { ok: true; product: Product };
export type OrdersResponse = { ok: true; orders: OrderRecord[] };
export type OrderResponse = { ok: true; order: OrderRecord };
export type ReviewsResponse = { ok: true; reviews: AdminReview[] };
// PATCH answers the stored record, without productName.
export type ReviewResponse = { ok: true; review: ReviewRecord };
export type OkResponse = { ok: true };

export class AdminApiError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message);
  }
}

const NETWORK = 'Could not reach the shop. Check the internet connection and try again.';

// One fetch for every admin screen: JSON in and out, the CSRF header on changes, plain error text.
export async function adminFetch<T>(path: string, csrfToken: string, method = 'GET', body?: unknown): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (method !== 'GET') headers['x-csrf-token'] = csrfToken;
  let res: Response;
  try {
    res = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), cache: 'no-store' });
  } catch {
    throw new AdminApiError(NETWORK, 0);
  }
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    // Non-JSON answer (proxy error page): fall through to the status message.
  }
  const record = typeof data === 'object' && data !== null ? (data as { ok?: unknown; error?: unknown }) : {};
  if (!res.ok || record.ok !== true) {
    const text = typeof record.error === 'string' && record.error ? record.error : `Something went wrong (error ${res.status}). Please try again.`;
    throw new AdminApiError(res.status === 401 ? 'You were signed out. Sign in again, then repeat the last step.' : text, res.status);
  }
  return data as T;
}

export interface AdminContextValue {
  session: AdminSessionInfo;
  // Same as adminFetch, but a 401 opens the sign-in-again box (the screen and its unsaved input stay).
  call: <T>(path: string, method?: string, body?: unknown) => Promise<T>;
  signedOut: () => void;
}

export const AdminContext = createContext<AdminContextValue | null>(null);

export function useAdmin(): AdminContextValue {
  const value = useContext(AdminContext);
  if (!value) throw new Error('useAdmin outside AdminContext');
  return value;
}

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong. Please try again.';
}

export function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-PK', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}
