import { apiRequest } from '@/api/client';
import type { PlanRatingsResponse, StopRatingInput } from '@/types/api';

/** The likes and dislikes for the stops of a saved plan (#338). Every call needs the account's access token. */
function authorization(accessToken: string) {
  return { Authorization: `Bearer ${accessToken}` };
}

/** The ratings given to the plan's stops; stops that weren't rated are not listed. 404 when the plan isn't saved. */
export function getPlanRatings(accessToken: string, planId: string, signal?: AbortSignal) {
  return apiRequest<PlanRatingsResponse>(`/api/saved-plans/${encodeURIComponent(planId)}/ratings`, {
    headers: authorization(accessToken),
    signal,
  });
}

/**
 * Rates the listed stops (position starts at 0); rating a stop again changes it, and stops that aren't listed keep
 * theirs. Returns all of the plan's ratings.
 */
export function ratePlanStops(
  accessToken: string,
  planId: string,
  ratings: StopRatingInput[],
  signal?: AbortSignal,
) {
  return apiRequest<PlanRatingsResponse>(`/api/saved-plans/${encodeURIComponent(planId)}/ratings`, {
    method: 'PUT',
    headers: authorization(accessToken),
    body: { ratings },
    signal,
  });
}
