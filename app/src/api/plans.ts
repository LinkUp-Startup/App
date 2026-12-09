import { apiRequest } from '@/api/client';
import type {
  GeneratePlansResponse,
  NightPreferences,
  SwapOptionsRequest,
  SwapOptionsResponse,
} from '@/types/api';

/** Plan generation calls an AI model on the server, so allow more time than other requests. */
export const GeneratePlansTimeoutMs = 60_000;

/** Works without an account; advanced filters need a premium account's token (#304), or the API answers 401/403. */
export function generatePlans(
  preferences: NightPreferences,
  signal?: AbortSignal,
  accessToken?: string | null,
) {
  return apiRequest<GeneratePlansResponse>('/api/plans/generate', {
    method: 'POST',
    body: { preferences },
    ...(accessToken && { headers: { Authorization: `Bearer ${accessToken}` } }),
    signal,
    timeoutMs: GeneratePlansTimeoutMs,
  });
}

/** Other places for one stop of a plan (#229), each as the whole plan with that stop replaced. */
export function swapOptions(request: SwapOptionsRequest, signal?: AbortSignal) {
  return apiRequest<SwapOptionsResponse>('/api/plans/swap-options', {
    method: 'POST',
    body: request,
    signal,
  });
}
