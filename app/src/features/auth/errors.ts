import { translate, getI18n } from '@/i18n';
import { ApiError, NetworkError } from '@/api/client';
import { parseValidationErrors } from '@/api/errors';

export type AuthMode = 'login' | 'register';

/** A message for the user explaining why logging in or registering failed. */
export function describeAuthError(error: unknown, mode: AuthMode): string {
  if (error instanceof NetworkError) {
    return translate('errors.network');
  }

  if (error instanceof ApiError) {
    // One message for both "no such account" and "wrong password": the server doesn't say which.
    if (error.status === 401 && mode === 'login') return translate('auth.wrong');
    if (error.status === 409) {
      return translate('auth.exists');
    }
    if (error.status === 400) {
      const details = parseValidationErrors(error.message);
      return details.length > 0 && getI18n().locale === 'en'
        ? translate('auth.details', { value: details.join(' ') })
        : translate('auth.invalid');
    }
    if (error.status >= 500) {
      return translate('errors.server');
    }
  }

  return translate('errors.unexpected');
}
