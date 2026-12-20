import { translate, getI18n } from '@/i18n';
import { ApiError, NetworkError } from '@/api/client';
import type { CandidateAvailabilityProblem } from '@/types/api';

type ValidationProblem = {
  title?: string;
  errors?: Record<string, string[]>;
};

/** A message for the user explaining why an API call failed. */
export function describeApiError(error: unknown): string {
  if (error instanceof NetworkError) {
    return translate('errors.network');
  }

  if (error instanceof ApiError) {
    if (error.status === 403 && isChangeTokensUsedUp(error.message)) {
      return translate('errors.changeTokensUsedUp');
    }
    if ((error.status === 401 || error.status === 403) && isPremiumRequired(error.message)) {
      return translate(
        isPlanTweakLimit(error.message) ? 'errors.premiumTweak' : 'errors.premiumFilters',
      );
    }
    if (error.status === 422) {
      const message = candidateAvailabilityMessage(error.message);
      if (message) return message;
    }
    if (error.status === 400) {
      const details = parseValidationErrors(error.message);
      return details.length > 0 && getI18n().locale === 'en'
        ? translate('errors.invalidDetails', { value: details.join(' ') })
        : translate('errors.invalid');
    }
    if (error.status === 429) {
      return translate('errors.busy');
    }
    if (error.status >= 500) {
      return translate('errors.server');
    }
  }

  return translate('errors.unexpected');
}

/** The API's answer to advanced filters from an account that isn't premium (#304). */
export function isPremiumRequired(body: string): boolean {
  try {
    return (JSON.parse(body) as { code?: unknown } | null)?.code === 'premium_required';
  } catch {
    return false;
  }
}

/** A premium account that spent its change tokens for the month (#449). */
function isChangeTokensUsedUp(body: string): boolean {
  try {
    return (JSON.parse(body) as { code?: unknown } | null)?.code === 'change_tokens_used_up';
  } catch {
    return false;
  }
}

/** The premium answer for changing plans with no change token left (#449), not for the advanced filters. */
function isPlanTweakLimit(body: string): boolean {
  try {
    return (JSON.parse(body) as { feature?: unknown } | null)?.feature === 'plan_tweak';
  } catch {
    return false;
  }
}

/** Expected filtering outcomes use a structured problem, not a server-error message. */
function candidateAvailabilityMessage(body: string): string | undefined {
  try {
    const problem = JSON.parse(body) as Partial<CandidateAvailabilityProblem> | null;
    if (
      (problem?.code === 'no_candidates' || problem?.code === 'insufficient_candidates') &&
      typeof problem.detail === 'string' &&
      typeof problem.suggestion === 'string'
    ) {
      if (getI18n().locale !== 'en')
        return translate(
          problem.code === 'no_candidates' ? 'errors.noCandidates' : 'errors.insufficient',
        );
      return `${problem.detail} ${problem.suggestion}`;
    }
  } catch {
    // A malformed or unrelated response uses the existing generic error message.
  }
  return undefined;
}

/** Flattens an ASP.NET ValidationProblemDetails body into its messages. */
export function parseValidationErrors(body: string): string[] {
  try {
    const problem = JSON.parse(body) as ValidationProblem;
    return Object.values(problem.errors ?? {}).flat();
  } catch {
    return [];
  }
}
