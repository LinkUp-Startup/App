import { render, screen, userEvent } from '@testing-library/react-native';
import { router } from 'expo-router';
import { useEffect } from 'react';

import AccountScreen from '@/app/(tabs)/account';
import { AuthProvider, useAuth } from '@/features/auth/auth-context';

jest.mock('expo-router', () => ({
  router: { back: jest.fn(), replace: jest.fn(), push: jest.fn() },
}));

/** Signs Ann in as soon as it mounts, standing in for a completed login. */
function SignedInAsAnn({
  isPremium = false,
  currency = 'EUR',
}: {
  isPremium?: boolean;
  currency?: string;
}) {
  const { signIn } = useAuth();
  useEffect(() => {
    signIn({
      accessToken: 'token-1',
      expiresAt: new Date(Date.now() + 60 * 60_000).toISOString(), // always in the future
      user: {
        id: 'u1',
        email: 'ann@example.com',
        displayName: 'Ann',
        isPremium,
        premiumUntil: isPremium ? new Date(Date.now() + 30 * 86_400_000).toISOString() : null,
        currency,
        changeTokensLeft: isPremium ? 15 : 1,
      },
    });
  }, [signIn, isPremium, currency]);
  return null;
}

afterEach(() => jest.mocked(router.push).mockReset());

describe('AccountScreen', () => {
  it.each([false, true])(
    'opens default preferences for guest/signed-in users (%s)',
    async (signedIn) => {
      await render(
        <AuthProvider>
          {signedIn && <SignedInAsAnn />}
          <AccountScreen />
        </AuthProvider>,
      );
      await userEvent.setup().press(screen.getByRole('button', { name: /^Default preferences/ }));
      expect(router.push).toHaveBeenCalledWith('/default-preferences');
    },
  );
  it.each([false, true])(
    'opens a shared link, between default preferences and dark mode (signed in: %s)',
    async (signedIn) => {
      await render(
        <AuthProvider>
          {signedIn && <SignedInAsAnn />}
          <AccountScreen />
        </AuthProvider>,
      );
      const link = await screen.findByRole('button', { name: /^Open a shared link/ });
      if (signedIn) await screen.findByRole('button', { name: /^Groups/ });

      const order = screen
        .getAllByLabelText(/^(Default preferences|Groups|Open a shared link|Dark mode)/)
        // The rows are named with their description after a comma: compare the titles.
        .map((el) => String(el.props.accessibilityLabel).split(', ')[0]);
      expect(order).toEqual([
        'Default preferences',
        ...(signedIn ? ['Groups'] : []),
        'Open a shared link',
        'Dark mode',
      ]);

      await userEvent.setup().press(link);
      expect(router.push).toHaveBeenCalledWith('/shared-plan');
    },
  );
  it('tells a guest that everything works without an account', async () => {
    await render(
      <AuthProvider>
        <AccountScreen />
      </AuthProvider>,
    );

    expect(screen.getByText(/everything works without an account/i)).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Log out' })).not.toBeOnTheScreen();
  });

  it('opens the login and register screens', async () => {
    const user = userEvent.setup();
    await render(
      <AuthProvider>
        <AccountScreen />
      </AuthProvider>,
    );

    await user.press(screen.getByRole('button', { name: 'Log in' }));
    await user.press(screen.getByRole('button', { name: 'Create account' }));

    expect(router.push).toHaveBeenNthCalledWith(1, '/login');
    expect(router.push).toHaveBeenNthCalledWith(2, '/register');
  });

  it('shows who is signed in instead of the login buttons', async () => {
    await render(
      <AuthProvider>
        <SignedInAsAnn />
        <AccountScreen />
      </AuthProvider>,
    );

    expect(await screen.findByText('Signed in as Ann')).toBeOnTheScreen();
    expect(screen.getByText('ann@example.com')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Log in' })).not.toBeOnTheScreen();
  });

  it('logging out goes back to the guest view', async () => {
    const user = userEvent.setup();
    await render(
      <AuthProvider>
        <SignedInAsAnn />
        <AccountScreen />
      </AuthProvider>,
    );

    await user.press(await screen.findByRole('button', { name: 'Log out' }));

    expect(screen.getByText(/everything works without an account/i)).toBeOnTheScreen();
    expect(screen.queryByText('Signed in as Ann')).not.toBeOnTheScreen();
  });

  it('opens the friends screen when signed in', async () => {
    const user = userEvent.setup();
    await render(
      <AuthProvider>
        <SignedInAsAnn />
        <AccountScreen />
      </AuthProvider>,
    );

    await user.press(await screen.findByRole('button', { name: /^Friends/ }));

    expect(router.push).toHaveBeenCalledWith('/my-friends');
  });

  describe('currency (#318)', () => {
    it('shows a premium account the currency its prices are in, and opens the choice', async () => {
      await render(
        <AuthProvider>
          <SignedInAsAnn isPremium currency="USD" />
          <AccountScreen />
        </AuthProvider>,
      );

      expect(await screen.findByText('Prices in US dollar (USD)')).toBeOnTheScreen();
      await userEvent.setup().press(screen.getByRole('button', { name: /^Currency/ }));
      expect(router.push).toHaveBeenCalledWith('/currency');
    });

    it('marks it premium for a free account, whatever currency is stored', async () => {
      await render(
        <AuthProvider>
          <SignedInAsAnn currency="USD" />
          <AccountScreen />
        </AuthProvider>,
      );

      expect(await screen.findByText('Prices in your own currency · Premium')).toBeOnTheScreen();
      expect(screen.queryByText(/US dollar/)).not.toBeOnTheScreen();
    });

    it('is not shown to a guest', async () => {
      await render(
        <AuthProvider>
          <AccountScreen />
        </AuthProvider>,
      );

      expect(screen.queryByRole('button', { name: /^Currency/ })).not.toBeOnTheScreen();
    });
  });
});
