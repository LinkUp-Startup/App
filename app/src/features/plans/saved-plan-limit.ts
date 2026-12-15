import { ApiError } from '@/api/client';

/**
 * A free account keeps up to this many saved plans; premium has no limit (#308). Mirrors
 * SavedPlanService.FreePlanLimit on the server, which is what enforces it.
 */
export const FreeSavedPlanLimit = 20;

/** Shown when a plan couldn't go to a full free account. It stays on the phone and is added once there's room. */
export const SavedPlanLimitMessage =
  `Saved on this phone only: free accounts keep up to ${FreeSavedPlanLimit} plans. ` +
  'Delete one in My plans, or go premium, and it will be added to your account.';

/** The server's answer when a free account's saved plans are full. */
export function isSavedPlanLimit(error: unknown): boolean {
  if (!(error instanceof ApiError) || error.status !== 409) return false;
  try {
    return (JSON.parse(error.message) as { code?: unknown } | null)?.code === 'saved_plan_limit';
  } catch {
    return false;
  }
}
