import { getI18n, translate } from '@/i18n';
import { ApiError } from '@/api/client';
import { describeApiError, isPremiumRequired } from '@/api/errors';

/* Mirrors GroupLimits.NameMaxLength on the server */
export const GroupNameMaxLength = 60;

/* A message for the user explaining why a groups call failed */
export function describeGroupError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 401) return translate('groups.session');
    if (error.status === 404) return translate('groups.missing');
    if (error.status === 403 || error.status === 409) {
      // Advanced filters from a free member (#304): the same explanation as for solo plans.
      if (isPremiumRequired(error.message)) return describeApiError(error);
      return problemTitle(error.message) ?? translate('groups.refresh');
    }
  }
  return describeApiError(error);
}

/* The "title" of an ASP.NET ProblemDetails body */
function problemTitle(body: string): string | undefined {
  if (getI18n().locale !== 'en') return undefined;
  try {
    const problem = JSON.parse(body) as { title?: unknown } | null;
    return typeof problem?.title === 'string' ? problem.title : undefined;
  } catch {
    return undefined;
  }
}
