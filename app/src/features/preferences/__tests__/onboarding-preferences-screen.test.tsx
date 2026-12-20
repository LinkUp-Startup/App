import AsyncStorage from '@react-native-async-storage/async-storage';
import { fireEvent, render, screen } from '@testing-library/react-native';

import DefaultPreferencesScreen from '@/app/default-preferences';
import WelcomePreferencesScreen from '@/app/welcome-preferences';
import { emptyDefaults } from '@/features/preferences/defaults-form';
import { loadGuestPreferences, saveGuestPreferences } from '@/storage/guest-preferences';
import type { User, UserPreferences } from '@/types/api';

// The last step of the onboarding (#370), on its own: the layout's part is in welcome-launch.test.tsx.
const mockAuth = { status: 'ready', user: null as User | null, accessToken: null as string | null };
jest.mock('@/features/auth/auth-context', () => ({ useAuth: () => mockAuth }));
const mockFinish = jest.fn();
jest.mock('@/features/welcome/welcome-context', () => ({
  useWelcome: () => ({ seen: false, finish: mockFinish }),
}));

const mockFetch = jest.fn();
const originalFetch = globalThis.fetch;
const reply = (values: unknown, status = 200) => ({
  ok: status < 400,
  status,
  json: async () => values,
  text: async () => JSON.stringify(values),
});
const saved: UserPreferences = {
  budgetPerPerson: 20,
  groupSize: 4,
  maxDistanceKm: null,
  activities: ['drinks'],
  transport: [],
};

function signIn() {
  mockAuth.user = {
    id: 'a',
    email: 'a@example.com',
    displayName: 'a',
    isPremium: false,
    premiumUntil: null,
    currency: 'EUR',
    changeTokensLeft: 1,
  };
  mockAuth.accessToken = 'token-a';
}
const step = () => screen.findByRole('header', { name: 'Your usual night' });
const button = (name: string) => screen.getByRole('button', { name });
const budget = () => screen.getByLabelText('Default budget per person in euros');

beforeEach(() => {
  mockAuth.status = 'ready';
  mockAuth.user = null;
  mockAuth.accessToken = null;
  mockFetch.mockReset();
  globalThis.fetch = mockFetch;
});
afterEach(() => {
  globalThis.fetch = originalFetch;
  jest.clearAllMocks();
  jest.restoreAllMocks();
});

describe('the default preferences in the onboarding', () => {
  it('waits for the saved session before reading any preferences', async () => {
    mockAuth.status = 'loading';
    const read = jest.spyOn(AsyncStorage, 'getItem');
    await render(<WelcomePreferencesScreen />);

    expect(screen.getByText('Loading preferences…')).toBeOnTheScreen();
    expect(read).not.toHaveBeenCalled();
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('is worded for a first launch, and can be continued straight away', async () => {
    await render(<WelcomePreferencesScreen />);

    expect(await step()).toBeOnTheScreen();
    expect(screen.getByText(/You can change it any time in Account/)).toBeOnTheScreen();
    expect(screen.queryByRole('header', { name: 'Default preferences' })).not.toBeOnTheScreen();
    expect(button('Save and continue')).toBeEnabled();
    expect(button('Skip for now')).toBeEnabled();
  });

  it("doesn't nag about unsaved changes, as both buttons leave the step", async () => {
    await render(<WelcomePreferencesScreen />);
    await step();

    await fireEvent.changeText(budget(), '20');

    expect(screen.queryByText(/Unsaved changes/)).not.toBeOnTheScreen();
  });

  it('starts from defaults already on the phone, and keeps them when carrying on', async () => {
    await saveGuestPreferences(saved);
    const write = jest.mocked(AsyncStorage.setItem);
    await render(<WelcomePreferencesScreen />);
    await step();
    expect(budget()).toHaveDisplayValue('20');
    write.mockClear();

    await fireEvent.press(button('Save and continue'));

    expect(mockFinish).toHaveBeenCalledTimes(1);
    expect(write).not.toHaveBeenCalled();
    expect(await loadGuestPreferences()).toEqual(saved);
  });

  it('saves once, and carries on once, when tapped twice', async () => {
    await render(<WelcomePreferencesScreen />);
    await step();
    await fireEvent.changeText(budget(), '20');
    const write = jest.mocked(AsyncStorage.setItem);
    write.mockClear();

    await fireEvent.press(button('Save and continue'));
    await fireEvent.press(screen.getByRole('button', { name: /Save/ }));

    expect(mockFinish).toHaveBeenCalledTimes(1);
    expect(write).toHaveBeenCalledTimes(1);
    expect((await loadGuestPreferences()).budgetPerPerson).toBe(20);
  });

  it('can be skipped when the preferences cannot be read, so nobody is stuck', async () => {
    jest.spyOn(AsyncStorage, 'getItem').mockRejectedValueOnce(new Error('unavailable'));
    await render(<WelcomePreferencesScreen />);

    expect(await screen.findByText(/Could not access preferences on this phone/)).toBeOnTheScreen();
    expect(button('Retry loading preferences')).toBeOnTheScreen();
    await fireEvent.press(button('Skip for now'));

    expect(mockFinish).toHaveBeenCalledTimes(1);
  });

  describe('signed in', () => {
    it("loads and saves the account's preferences, not the phone's, then carries on", async () => {
      signIn();
      mockFetch.mockResolvedValueOnce(reply(emptyDefaults())).mockResolvedValueOnce(reply(saved));
      await render(<WelcomePreferencesScreen />);
      await step();
      expect(mockFetch).toHaveBeenCalledWith(
        'http://api.test/api/users/me/preferences',
        expect.objectContaining({
          headers: expect.objectContaining({ Authorization: 'Bearer token-a' }),
        }),
      );

      await fireEvent.changeText(budget(), '20');
      await fireEvent.press(button('Save and continue'));

      expect(mockFinish).toHaveBeenCalledTimes(1);
      const [, request] = mockFetch.mock.calls[1];
      expect(request.method).toBe('PUT');
      expect(JSON.parse(request.body).budgetPerPerson).toBe(20);
      expect(await loadGuestPreferences()).toEqual(emptyDefaults());
    });

    it('stays when the session has run out, and can still be skipped', async () => {
      signIn();
      mockFetch
        .mockResolvedValueOnce(reply(emptyDefaults()))
        .mockResolvedValueOnce(reply({ title: 'Unauthorized' }, 401));
      await render(<WelcomePreferencesScreen />);
      await step();
      await fireEvent.changeText(budget(), '20');

      await fireEvent.press(button('Save and continue'));

      expect(await screen.findByText(/Your session is no longer valid/)).toBeOnTheScreen();
      expect(mockFinish).not.toHaveBeenCalled();
      await fireEvent.press(button('Skip for now'));
      expect(mockFinish).toHaveBeenCalledTimes(1);
    });
  });

  it('leaves the Default preferences screen in Account as it was', async () => {
    await render(<DefaultPreferencesScreen />);

    expect(await screen.findByRole('header', { name: 'Default preferences' })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Skip for now' })).not.toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Save and continue' })).not.toBeOnTheScreen();
    expect(button('Save preferences')).toBeDisabled();
    expect(mockFinish).not.toHaveBeenCalled();
  });
});
