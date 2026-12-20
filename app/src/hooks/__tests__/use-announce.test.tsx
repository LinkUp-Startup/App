import { renderHook } from '@testing-library/react-native';
import { AccessibilityInfo, Platform } from 'react-native';

import { announce, useAnnounce } from '@/hooks/use-announce';

function on(os: 'ios' | 'android' | 'web') {
  jest.replaceProperty(Platform, 'OS', os);
}

let speak: jest.SpyInstance;

beforeEach(() => {
  speak = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
  // React Native's own test setup already mocks this function: start every test with no calls counted.
  speak.mockClear();
});

afterEach(() => jest.restoreAllMocks());

describe('announce', () => {
  it.each(['ios', 'android'] as const)('speaks the message on %s', (os) => {
    on(os);

    announce('Request sent');

    expect(speak).toHaveBeenCalledWith('Request sent');
  });

  it('stays quiet on the web, where there is no screen reader API to call', () => {
    on('web');

    announce('Request sent');

    expect(speak).not.toHaveBeenCalled();
  });
});

describe('useAnnounce', () => {
  it('speaks a message on an iPhone, where a live region is silent', async () => {
    on('ios');

    await renderHook(() => useAnnounce('Fix the highlighted fields'));

    expect(speak).toHaveBeenCalledWith('Fix the highlighted fields');
  });

  it('leaves Android to the live region, so the message is not said twice', async () => {
    on('android');

    await renderHook(() => useAnnounce('Fix the highlighted fields'));

    expect(speak).not.toHaveBeenCalled();
  });

  it('says nothing for an empty message', async () => {
    on('ios');

    await renderHook(() => {
      useAnnounce(undefined);
      useAnnounce(null);
      useAnnounce('');
    });

    expect(speak).not.toHaveBeenCalled();
  });

  it('speaks again when the message changes, not when it stays the same', async () => {
    on('ios');
    const { rerender } = await renderHook(
      ({ message }: { message: string }) => useAnnounce(message),
      {
        initialProps: { message: 'Sending' },
      },
    );

    await rerender({ message: 'Sending' });
    expect(speak).toHaveBeenCalledTimes(1);

    await rerender({ message: 'Sent' });
    expect(speak).toHaveBeenCalledTimes(2);
    expect(speak).toHaveBeenLastCalledWith('Sent');
  });
});
