import { render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const sentry = vi.hoisted(() => ({
  init: vi.fn(),
  captureException: vi.fn(),
  captureRequestError: vi.fn(),
  captureRouterTransitionStart: vi.fn(),
  serveTunnelIntegration: vi.fn(() => ({ name: 'ServeTunnel' })),
}));
vi.mock('@sentry/nextjs', () => sentry);
vi.mock('next/error', () => ({ default: () => <p>Something went wrong</p> }));

beforeEach(() => {
  vi.clearAllMocks();
  vi.resetModules();
});

afterEach(() => vi.unstubAllEnvs());

describe('Sentry setup', () => {
  it('sends nothing outside production and no personal data', async () => {
    const { sentryOptions } = await import('@/lib/sentry');
    expect(sentryOptions.enabled).toBe(false);
    expect(sentryOptions.dataCollection).toEqual({
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
    });
  });

  it('starts the server SDK with the tunnel for browser events', async () => {
    vi.stubEnv('NEXT_RUNTIME', 'nodejs');
    const { register, onRequestError } = await import('@/instrumentation');
    await register();
    expect(sentry.init).toHaveBeenCalledWith(
      expect.objectContaining({ integrations: [{ name: 'ServeTunnel' }] }),
    );
    expect(onRequestError).toBe(sentry.captureRequestError);
  });

  it('starts the edge SDK on the edge runtime', async () => {
    vi.stubEnv('NEXT_RUNTIME', 'edge');
    const { register } = await import('@/instrumentation');
    await register();
    expect(sentry.init).toHaveBeenCalledTimes(1);
  });

  it('sends browser events through the site', async () => {
    const client = await import('@/instrumentation-client');
    expect(sentry.init).toHaveBeenCalledWith(expect.objectContaining({ tunnel: true }));
    expect(client.onRouterTransitionStart).toBe(sentry.captureRouterTransitionStart);
  });

  it('reports render errors from the error page', async () => {
    const { default: GlobalError } = await import('@/app/global-error');
    const error = new Error('boom');
    // The error page renders its own <html>; render it into a document fragment's container.
    render(<GlobalError error={error} />, { container: document.createElement('div') });
    expect(sentry.captureException).toHaveBeenCalledWith(error);
  });
});
