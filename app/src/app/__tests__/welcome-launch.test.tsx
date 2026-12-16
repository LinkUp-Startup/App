import AsyncStorage from '@react-native-async-storage/async-storage';
import { Text } from 'react-native';
import { act, fireEvent, renderRouter, screen } from 'expo-router/testing-library';

import RootLayout from '@/app/_layout';
import WelcomeScreen from '@/app/welcome';

jest.mock('@/features/monitoring/sentry', () => ({
  initSentry: () => false,
  wrapRoot: (c: unknown) => c,
}));
jest.mock('@/features/plans/use-sync-saved-plans', () => ({ useSyncSavedPlans: () => {} }));
jest.mock('@/features/tonight/use-open-reminders', () => ({ useOpenReminders: () => {} }));

/** The real root layout and welcome screen, with a stand-in for the tabs. */
const routes = {
  _layout: RootLayout,
  welcome: WelcomeScreen,
  '(tabs)/index': () => <Text>The app</Text>,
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

async function launch() {
  const router = await renderRouter(routes, { initialUrl: '/' });
  await act(async () => {});
  return router;
}

describe('first launch (#369)', () => {
  it('opens on the welcome screens on a new install', async () => {
    await launch();

    expect(await screen.findByText('Your night out, planned for you')).toBeOnTheScreen();
    expect(screen.queryByText('The app')).not.toBeOnTheScreen();
  });

  it('opens the app after Get started, and remembers it', async () => {
    await launch();
    await fireEvent.press(await screen.findByRole('button', { name: 'Next' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Next' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Get started' }));

    expect(await screen.findByText('The app')).toBeOnTheScreen();
    expect(await AsyncStorage.getItem('linkup.welcomeSeen.v1')).toBe('true');
  });

  it('opens the app after Skip too, and remembers it', async () => {
    await launch();
    await fireEvent.press(await screen.findByRole('button', { name: 'Skip' }));

    expect(await screen.findByText('The app')).toBeOnTheScreen();
    expect(await AsyncStorage.getItem('linkup.welcomeSeen.v1')).toBe('true');
  });

  it('never shows the welcome again once seen', async () => {
    await AsyncStorage.setItem('linkup.welcomeSeen.v1', 'true');
    await launch();

    expect(await screen.findByText('The app')).toBeOnTheScreen();
    expect(screen.queryByText('Your night out, planned for you')).not.toBeOnTheScreen();
  });
});
