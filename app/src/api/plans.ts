import { apiRequest } from '@/api/client';
import type {
  GeneratePlansRequest,
  GeneratePlansResponse,
  NightPreferences,
  SwapOptionsRequest,
  SwapOptionsResponse,
} from '@/types/api';

/** Plan generation calls an AI model on the server, so allow more time than other requests. */
export const GeneratePlansTimeoutMs = 60_000;

/**
 * What to change when plans are made again (#361): the tweak, the venues of the plans already shown, and what those
 * plans cost and walked on average, so cheaper and less walking beat the plans on screen, not just the budget.
 * `tweaksUsed` is how many times these plans were changed already. Only a guest's count matters: the API refuses the
 * second change without an account (#362). A logged in account spends change tokens kept on the server (#449).
 */
export type PlanTweak = Pick<
  GeneratePlansRequest,
  'tweak' | 'avoidVenueIds' | 'shownCostPerPerson' | 'shownWalkingKm' | 'tweaksUsed'
>;

/**
 * Works without an account; advanced filters need a premium account's token (#304), or the API answers 401/403.
 * With a `tweak` the plans are made again with that change (less walking, cheaper, something different).
 */
export function generatePlans(
  preferences: NightPreferences,
  signal?: AbortSignal,
  accessToken?: string | null,
  tweak?: PlanTweak,
) {
  return apiRequest<GeneratePlansResponse>('/api/plans/generate', {
    method: 'POST',
    body: { preferences, ...tweak },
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
