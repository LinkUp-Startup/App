import * as Sentry from '@sentry/nextjs';

import { sentryOptions } from './lib/sentry';

// Browser errors go through the site's own server (tunnel), so the Content Security Policy can stay "connect-src 'self'".
Sentry.init({ ...sentryOptions, tunnel: true } satisfies Sentry.BrowserOptions);

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
