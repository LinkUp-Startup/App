import * as Sentry from '@sentry/react-native';

/**
 * Errors, traces and logs (#300), in the Sentry project linkup-app. Only on when EXPO_PUBLIC_SENTRY_DSN is set,
 * which the APK build does (eas.json); local development and tests send nothing.
 * No personal data: no IP address, user or request bodies.
 */
export function initSentry(dsn = process.env.EXPO_PUBLIC_SENTRY_DSN) {
  if (!dsn) return false;
  Sentry.init({
    dsn,
    environment: __DEV__ ? 'development' : 'production',
    sendDefaultPii: false,
    enableLogs: true,
    // Every trace while developing, 10% in release builds.
    tracesSampleRate: __DEV__ ? 1.0 : 0.1,
    beforeSend: (event) => {
      delete event.user;
      if (event.request) delete event.request.data;
      return event;
    },
  });
  return true;
}

export const wrapRoot = Sentry.wrap;
