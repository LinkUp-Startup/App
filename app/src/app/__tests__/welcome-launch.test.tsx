import AsyncStorage from '@react-native-async-storage/async-storage';
import { Text } from 'react-native';
import { router } from 'expo-router';
import { getLocales } from 'expo-localization';
import * as SplashScreen from 'expo-splash-screen';
import { act, fireEvent, renderRouter, screen } from 'expo-router/testing-library';

import RootLayout from '@/app/_layout';
import WelcomeScreen from '@/app/welcome';
import WelcomePreferencesScreen from '@/app/welcome-preferences';
import { useI18n } from '@/i18n';
import { loadGuestPreferences } from '@/storage/guest-preferences';

jest.mock('@/features/monitoring/sentry', () => ({
  initSentry: () => false,
  wrapRoot: (c: unknown) => c,
}));
jest.mock('expo-splash-screen', () => ({
  preventAutoHideAsync: jest.fn(() => Promise.resolve()),
  hideAsync: jest.fn(() => Promise.resolve()),
}));
jest.mock('@/features/plans/use-sync-saved-plans', () => ({ useSyncSavedPlans: () => {} }));
jest.mock('@/features/tonight/use-open-reminders', () => ({ useOpenReminders: () => {} }));

/** The real root layout and onboarding screens, with a stand-in for the tabs. */
const routes = {
  _layout: RootLayout,
  welcome: WelcomeScreen,
  'welcome-preferences': WelcomePreferencesScreen,
  '(tabs)/index': function TestTab() {
    const i18n = useI18n();
    return <Text accessibilityLabel={i18n.t('navigation.saved')}>The app</Text>;
  },
  'saved-plan/[id]': () => <Text>A saved plan</Text>,
};

beforeEach(async () => {
  await AsyncStorage.clear();
  // The layout names every screen of the app, but this test only provides the ones it needs.
  const warn = console.warn;
  jest
    .spyOn(console, 'warn')
    .mockImplementation((message, ...rest) =>
      String(message).includes('is extraneous') ? undefined : warn(message, ...rest),
    );
});
afterEach(() => jest.restoreAllMocks());

async function launch(initialUrl = '/') {
  const router = await renderRouter(routes, { initialUrl });
  await act(async () => {});
  return router;
}

const Seen = 'linkup.welcomeSeen.v1';
const Preferences = 'linkup.guestPreferences.v1';
const welcome = () => screen.findByText('Your night out, planned for you');
const preferencesStep = () => screen.findByRole('header', { name: 'Your usual night' });

/** From the first welcome page to the default preferences, through every page. */
async function throughTheWelcome() {
  await fireEvent.press(await screen.findByRole('button', { name: 'Next' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Next' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Get started' }));
  await preferencesStep();
}

describe('first launch (#369, #370)', () => {
  it('provides the phone language to the tabs on startup', async () => {
    jest.mocked(getLocales).mockReturnValueOnce([{ ...getLocales()[0], languageTag: 'ca-ES' }]);
    await AsyncStorage.setItem(Seen, 'true');
    await launch();
    expect(await screen.findByLabelText('Els meus plans')).toBeOnTheScreen();
  });

  it('opens on the welcome screens on a new install', async () => {
    await launch();

    expect(await welcome()).toBeOnTheScreen();
    expect(screen.queryByText('The app')).not.toBeOnTheScreen();
  });

  it('ends on the default preferences, and opens the app once they are saved', async () => {
    await launch();
    await throughTheWelcome();
    // Not done until this last step
    expect(await AsyncStorage.getItem(Seen)).toBeNull();

    await fireEvent.press(screen.getByRole('checkbox', { name: 'Drinks' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Save and continue' }));

    expect(await screen.findByText('The app')).toBeOnTheScreen();
    expect(await AsyncStorage.getItem(Seen)).toBe('true');
    expect((await loadGuestPreferences()).activities).toEqual(['drinks']);
  });

  it('lets you skip the default preferences, saving nothing', async () => {
    await launch();
    await throughTheWelcome();
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Drinks' }));

    await fireEvent.press(screen.getByRole('button', { name: 'Skip for now' }));

    expect(await screen.findByText('The app')).toBeOnTheScreen();
    expect(await AsyncStorage.getItem(Seen)).toBe('true');
    expect(await AsyncStorage.getItem(Preferences)).toBeNull();
  });

  it('carries on without saving when nothing was filled in', async () => {
    await launch();
    await throughTheWelcome();
    const write = jest.mocked(AsyncStorage.setItem);
    write.mockClear();

    await fireEvent.press(screen.getByRole('button', { name: 'Save and continue' }));

    expect(await screen.findByText('The app')).toBeOnTheScreen();
    expect(write.mock.calls.map(([key]) => key)).toEqual([Seen]);
  });

  it('skips the welcome pages to the default preferences, not past them', async () => {
    await launch();

    await fireEvent.press(await screen.findByRole('button', { name: 'Skip introduction' }));

    expect(await preferencesStep()).toBeOnTheScreen();
    expect(screen.queryByText('The app')).not.toBeOnTheScreen();
  });

  it('stays on the default preferences when they cannot be saved', async () => {
    await launch();
    await throughTheWelcome();
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Drinks' }));
    // Only the preferences fail to save: the welcome flag still can.
    const setItem = jest.mocked(AsyncStorage.setItem);
    const write = setItem.getMockImplementation()!;
    setItem.mockImplementation((key, ...rest) =>
      key === Preferences ? Promise.reject(new Error('full')) : write(key, ...rest),
    );
    try {
      await fireEvent.press(screen.getByRole('button', { name: 'Save and continue' }));

      expect(
        await screen.findByText(/Could not access preferences on this phone/),
      ).toBeOnTheScreen();
      expect(screen.queryByText('The app')).not.toBeOnTheScreen();
      // And can still go on without them
      await fireEvent.press(screen.getByRole('button', { name: 'Skip for now' }));
      expect(await screen.findByText('The app')).toBeOnTheScreen();
    } finally {
      setItem.mockImplementation(write);
    }
  });

  it('never shows the onboarding again once done', async () => {
    await AsyncStorage.setItem(Seen, 'true');
    await launch();

    expect(await screen.findByText('The app')).toBeOnTheScreen();
    expect(screen.queryByText('Your night out, planned for you')).not.toBeOnTheScreen();
  });

  it('opens on the welcome even from a link into the app', async () => {
    await launch('/saved-plan/p1');

    expect(await welcome()).toBeOnTheScreen();
    expect(screen.queryByText('A saved plan')).not.toBeOnTheScreen();
  });

  it('goes back from the default preferences to the welcome pages', async () => {
    await launch();
    await throughTheWelcome();

    await act(async () => router.back());

    expect(await screen.findByRole('header', { name: 'Ready when you go out' })).toBeOnTheScreen();
    expect(await AsyncStorage.getItem(Seen)).toBeNull();
  });

  it('cannot reach the welcome again once done', async () => {
    await AsyncStorage.setItem(Seen, 'true');
    await launch();
    await screen.findByText('The app');

    await act(async () => router.push('/welcome'));
    await act(async () => router.push('/welcome-preferences'));

    expect(screen.getByText('The app')).toBeOnTheScreen();
    expect(screen.queryByText('Your night out, planned for you')).not.toBeOnTheScreen();
    expect(screen.queryByRole('header', { name: 'Your usual night' })).not.toBeOnTheScreen();
  });

  it('keeps the splash screen up until it knows whether to show the welcome', async () => {
    const hide = jest.mocked(SplashScreen.hideAsync);
    hide.mockClear();
    let answer: (value: string | null) => void = () => {};
    const getItem = jest.mocked(AsyncStorage.getItem);
    const read = getItem.getMockImplementation()!;
    getItem.mockImplementation((key, ...rest) =>
      key === Seen ? new Promise((resolve) => (answer = resolve)) : read(key, ...rest),
    );
    try {
      await launch();
      expect(hide).not.toHaveBeenCalled();
      expect(screen.queryByText('Your night out, planned for you')).not.toBeOnTheScreen();
      expect(screen.queryByText('The app')).not.toBeOnTheScreen();

      await act(async () => answer(null));

      expect(await welcome()).toBeOnTheScreen();
      expect(hide).toHaveBeenCalled();
    } finally {
      getItem.mockImplementation(read);
    }
  });
});
