import * as Sentry from '@sentry/nextjs';

import { sentryOptions } from './lib/sentry';

// Also forwards the browser's events (tunnel), so they pass the site's Content Security Policy and ad blockers.
Sentry.init({ ...sentryOptions, integrations: [Sentry.serveTunnelIntegration()] });
