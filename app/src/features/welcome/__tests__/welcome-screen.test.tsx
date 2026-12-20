import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { AccessibilityInfo, Dimensions, Platform } from 'react-native';

import WelcomeScreen, { WelcomePages } from '@/app/welcome';

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
afterEach(() => jest.clearAllMocks());

async function open() {
  await render(<WelcomeScreen />);
}

const title = (index: number) => screen.queryByRole('header', { name: WelcomePages[index].title });

describe('WelcomeScreen', () => {
  it('starts on the first of three pages, with only that page read out', async () => {
    await open();

    expect(WelcomePages).toHaveLength(3);
    expect(title(0)).toBeOnTheScreen();
    expect(screen.getByText(WelcomePages[0].text)).toBeOnTheScreen();
    // The other pages are there to swipe to, but hidden from screen readers
    expect(title(1)).not.toBeOnTheScreen();
    expect(title(2)).not.toBeOnTheScreen();
    expect(screen.getByLabelText('Page 1 of 3')).toBeOnTheScreen();
  });

  it('goes through the pages with Next, and ends with Get started instead of Skip', async () => {
    await open();

    await fireEvent.press(screen.getByRole('button', { name: 'Next' }));
    expect(title(1)).toBeOnTheScreen();
    expect(title(0)).not.toBeOnTheScreen();
    expect(screen.getByLabelText('Page 2 of 3')).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Next' }));
    expect(title(2)).toBeOnTheScreen();
    expect(screen.getByLabelText('Page 3 of 3')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Next' })).not.toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Skip introduction' })).not.toBeOnTheScreen();

    // On to the default preferences, the onboarding's last step (#370)
    await fireEvent.press(screen.getByRole('button', { name: 'Get started' }));
    expect(router.push).toHaveBeenCalledWith('/welcome-preferences');
  });

  it('follows a swipe to another page', async () => {
    await open();
    const { width } = Dimensions.get('window');

    await fireEvent(screen.getByTestId('welcome-pages'), 'momentumScrollEnd', {
      nativeEvent: { contentOffset: { x: width * 2, y: 0 } },
    });

    expect(title(2)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Get started' })).toBeOnTheScreen();
  });

  it('says the title of the new page out loud, since the pages change without a screen change', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    const speak = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    speak.mockClear();
    await open();

    await fireEvent.press(screen.getByRole('button', { name: 'Next' }));

    expect(speak).toHaveBeenCalledWith(WelcomePages[1].title);
    jest.restoreAllMocks();
  });

  it('skips the pages to the default preferences', async () => {
    await open();

    await fireEvent.press(screen.getByRole('button', { name: 'Skip introduction' }));

    expect(router.push).toHaveBeenCalledWith('/welcome-preferences');
  });
});
