import * as Sentry from '@sentry/nextjs';

// Error reports (#300) from the server side of the site: pages, server actions and the API proxy.
// Only on when SENTRY_DSN is set (Dokploy); local runs and tests send nothing.
export async function register() {
  const dsn = process.env.SENTRY_DSN;
  if (!dsn) return;
  Sentry.init({
    dsn,
    environment: process.env.NODE_ENV,
    // No personal data: no user, cookies, headers (IP addresses), query strings or bodies.
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
    },
    tracesSampleRate: 0,
    beforeSend: (event) => {
      delete event.user;
      if (event.request) {
        delete event.request.data;
        delete event.request.cookies;
      }
      return event;
    },
  });
}

export const onRequestError = Sentry.captureRequestError;
