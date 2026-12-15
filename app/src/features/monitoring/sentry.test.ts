import * as Sentry from '@sentry/react-native';

import { initSentry } from './sentry';

jest.mock('@sentry/react-native', () => ({ init: jest.fn(), wrap: jest.fn((c) => c) }));

const init = Sentry.init as jest.Mock;

beforeEach(() => jest.clearAllMocks());

it('stays off without a DSN', () => {
  expect(initSentry('')).toBe(false);
  expect(init).not.toHaveBeenCalled();
});

it('starts without personal data when a DSN is set', () => {
  expect(initSentry('https://key@example.ingest.sentry.io/1')).toBe(true);
  const options = init.mock.calls[0][0];
  expect(options.sendDefaultPii).toBe(false);

  const event = options.beforeSend({
    user: { id: '42', email: 'a@b.c' },
    request: { url: '/plans', data: '{"notes":"secret"}' },
  });
  expect(event.user).toBeUndefined();
  expect(event.request).toEqual({ url: '/plans' });
});
