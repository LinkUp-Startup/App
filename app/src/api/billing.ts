import { apiRequest } from '@/api/client';
import type { CheckoutResponse } from '@/types/api';

/** A Stripe Checkout page (test mode) for one premium period. 503 when the server has no Stripe keys. */
export function startCheckout(accessToken: string, signal?: AbortSignal) {
  return apiRequest<CheckoutResponse>('/api/billing/checkout', {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}` },
    signal,
  });
}
