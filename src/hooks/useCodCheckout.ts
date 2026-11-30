'use client';

import { useState, useCallback } from 'react';
import { postCheckout } from '@/lib/storeClient';
import type {
  BagLineInput,
  CheckoutApiResponse,
  CheckoutRequest,
  CustomerDetails,
  OrderEmailDispatchResult,
  OrderRecord
} from '@/types/commerce';

export interface SubmitCodOrderParams {
  items: BagLineInput[];
  customer: CustomerDetails;
  promoCode?: string;
  // The total shown to the customer; the server refuses (409) instead of ordering at a different total.
  expectedTotal: number;
}

export interface UseCodCheckoutResult {
  submitting: boolean;
  error: string;
  confirmedOrder: OrderRecord | null;
  emailNotification: OrderEmailDispatchResult | null;
  submitCodOrder: (params: SubmitCodOrderParams) => Promise<CheckoutApiResponse>;
  resetCheckout: () => void;
}

export function useCodCheckout(): UseCodCheckoutResult {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [confirmedOrder, setConfirmedOrder] = useState<OrderRecord | null>(null);
  const [emailNotification, setEmailNotification] = useState<OrderEmailDispatchResult | null>(null);

  const resetCheckout = useCallback(() => {
    setError('');
    setConfirmedOrder(null);
    setEmailNotification(null);
  }, []);

  const submitCodOrder = useCallback(async (params: SubmitCodOrderParams): Promise<CheckoutApiResponse> => {
    setError('');
    setSubmitting(true);
    const payload: CheckoutRequest = {
      items: params.items,
      customer: params.customer,
      paymentMethod: 'cod',
      promoCode: params.promoCode,
      expectedTotal: params.expectedTotal
    };
    const data = await postCheckout(payload);
    if (data.ok) {
      setConfirmedOrder(data.order);
      setEmailNotification(data.emailNotification);
    } else {
      setError(data.error);
    }
    setSubmitting(false);
    return data;
  }, []);

  return {
    submitting,
    error,
    confirmedOrder,
    emailNotification,
    submitCodOrder,
    resetCheckout
  };
}
