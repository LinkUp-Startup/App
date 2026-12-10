import { render, screen, userEvent } from '@testing-library/react-native';
import { router } from 'expo-router';

import PreferencesScreen from '@/app/(tabs)/index';

// Advanced filters in the plan form (#305), on the real Plan tab.
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return {
    router: { push: jest.fn(), navigate: jest.fn() },
    useFocusEffect: (effect: () => void | (() => void)) => useEffect(effect, [effect]),
  };
});
// Guest by default; tests sign in as a free or premium account.
const mockAuth = { user: null as { isPremium: boolean } | null };
jest.mock('@/features/auth/auth-context', () => ({
  useAuth: () => ({ status: 'ready', user: mockAuth.user, accessToken: null }),
}));
jest.mock('@/components/api-status', () => ({ ApiStatus: () => null }));
jest.mock('expo-location', () => ({ reverseGeocodeAsync: jest.fn().mockResolvedValue([]) }));

afterEach(() => {
  jest.clearAllMocks();
  mockAuth.user = null;
});

function submittedPreferences() {
  const [href] = jest.mocked(router.push).mock.calls[0];
  return JSON.parse((href as unknown as { params: { preferences: string } }).params.preferences);
}

describe('Advanced filters in the plan form', () => {
  it('are marked premium for a free account, with a way to get premium', async () => {
    mockAuth.user = { isPremium: false };
    const user = userEvent.setup();
    await render(<PreferencesScreen />);

    expect(screen.getByText('Advanced filters')).toBeOnTheScreen();
    expect(screen.getByText('Premium')).toBeOnTheScreen();
    expect(screen.getByText(/price level, indoor or outdoor/)).toBeOnTheScreen();
    // Nothing to pick without premium.
    expect(screen.queryByRole('checkbox', { name: 'Vegan' })).not.toBeOnTheScreen();

    await user.press(screen.getByRole('button', { name: 'Go premium' }));
    expect(router.navigate).toHaveBeenCalledWith('/account');
  });

  it('ask a guest to log in first', async () => {
    const user = userEvent.setup();
    await render(<PreferencesScreen />);

    await user.press(screen.getByRole('button', { name: 'Log in to go premium' }));
    expect(router.navigate).toHaveBeenCalledWith('/login');
  });

  it('are never sent for a free account', async () => {
    mockAuth.user = { isPremium: false };
    const user = userEvent.setup();
    await render(<PreferencesScreen />);

    await user.press(screen.getByRole('checkbox', { name: 'Drinks' }));
    await user.press(screen.getByRole('button', { name: 'Generate plans' }));

    expect(submittedPreferences()).not.toHaveProperty('filters');
  });

  it('let a premium user pick filters, which are sent with the plan request', async () => {
    mockAuth.user = { isPremium: true };
    const user = userEvent.setup();
    await render(<PreferencesScreen />);

    // Folded away until opened.
    expect(screen.queryByRole('checkbox', { name: 'Vegan' })).not.toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Advanced filters' }));

    await user.press(screen.getByRole('checkbox', { name: '€€' }));
    await user.press(screen.getByRole('checkbox', { name: 'Outdoor' }));
    await user.press(screen.getByRole('checkbox', { name: 'Vegan' }));
    await user.press(screen.getByRole('checkbox', { name: 'Gluten-free' }));
    await user.press(screen.getByRole('checkbox', { name: 'Wheelchair accessible' }));
    // Picking again turns a filter off; price level and setting are one choice each.
    await user.press(screen.getByRole('checkbox', { name: 'Gluten-free' }));
    await user.press(screen.getByRole('checkbox', { name: 'Indoor' }));
    expect(screen.getByRole('checkbox', { name: 'Outdoor' })).not.toBeChecked();

    await user.press(screen.getByRole('checkbox', { name: 'Drinks' }));
    await user.press(screen.getByRole('button', { name: 'Generate plans' }));

    expect(submittedPreferences().filters).toEqual({
      maxPriceLevel: 2,
      setting: 'indoor',
      vegetarian: false,
      vegan: true,
      glutenFree: false,
      wheelchairAccessible: true,
    });
  });

  it('send nothing for a premium user who turns none on', async () => {
    mockAuth.user = { isPremium: true };
    const user = userEvent.setup();
    await render(<PreferencesScreen />);

    await user.press(screen.getByRole('checkbox', { name: 'Drinks' }));
    await user.press(screen.getByRole('button', { name: 'Generate plans' }));

    expect(submittedPreferences()).not.toHaveProperty('filters');
  });

  it('are dropped if premium runs out while some are on', async () => {
    mockAuth.user = { isPremium: true };
    const user = userEvent.setup();
    await render(<PreferencesScreen />);
    await user.press(screen.getByRole('button', { name: 'Advanced filters' }));
    await user.press(screen.getByRole('checkbox', { name: 'Vegan' }));

    mockAuth.user = { isPremium: false };
    await screen.rerender(<PreferencesScreen />);
    // Now shown as premium, and the vegan choice isn't sent.
    expect(screen.getByRole('button', { name: 'Go premium' })).toBeOnTheScreen();
    await user.press(screen.getByRole('checkbox', { name: 'Drinks' }));
    await user.press(screen.getByRole('button', { name: 'Generate plans' }));

    expect(submittedPreferences()).not.toHaveProperty('filters');
  });
});
