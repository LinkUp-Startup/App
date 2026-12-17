// Error reports, traces and logs for the website (#300), in the Sentry project linkup-web.
// A DSN is public (it only allows sending events), so it lives in the code. Only production builds send anything:
// `npm run dev` and tests stay off.
export const sentryOptions = {
  dsn: 'https://db507472989e0872eb4c41f9f4b63c01@o4512606703648768.ingest.de.sentry.io/4512606709219408',
  enabled: process.env.NODE_ENV === 'production',
  environment: process.env.NODE_ENV,
  // 10% of requests traced in production. `enabled` keeps development quiet.
  tracesSampleRate: 0.1,
  enableLogs: true,
  // No personal data: no user, cookies, headers (IP addresses), query strings or bodies.
  dataCollection: {
    userInfo: false,
    cookies: false,
    httpHeaders: false,
    httpBodies: [],
    urlQueryParams: false,
  },
};
