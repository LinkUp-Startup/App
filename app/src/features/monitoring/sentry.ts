import * as Sentry from '@sentry/react-native';

/**
 * Error reports (#300). Only on when EXPO_PUBLIC_SENTRY_DSN is set, which the production build does;
 * local development and tests send nothing. No personal data: no IP address, user or request bodies.
 */
export function initSentry(dsn = process.env.EXPO_PUBLIC_SENTRY_DSN) {
  if (!dsn) return false;
  Sentry.init({
    dsn,
    environment: __DEV__ ? 'development' : 'production',
    sendDefaultPii: false,
    tracesSampleRate: 0,
    beforeSend: (event) => {
      delete event.user;
      if (event.request) delete event.request.data;
      return event;
    },
  });
  return true;
}

export const wrapRoot = Sentry.wrap;
