import { apiRequest } from '@/api/client';
import type { ExchangeRates, User } from '@/types/api';

/** Today's rates per euro (#316). Public, and always answers: only EUR when the server has no rates yet. */
export function getExchangeRates(signal?: AbortSignal) {
  return apiRequest<ExchangeRates>('/api/exchange-rates', { signal });
}

/**
 * The currency to show prices in (#317). Premium only, except EUR: 403 with code "premium_required" for a free
 * account, 400 for a currency the server can't convert to. Returns the updated account.
 */
export function setCurrency(accessToken: string, currency: string, signal?: AbortSignal) {
  return apiRequest<User>('/api/users/me/currency', {
    method: 'PUT',
    headers: { Authorization: `Bearer ${accessToken}` },
    body: { currency },
    signal,
  });
}
