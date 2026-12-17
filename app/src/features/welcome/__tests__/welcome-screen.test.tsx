import { fireEvent, render, screen } from '@testing-library/react-native';
import { Dimensions, Text } from 'react-native';

import WelcomeScreen, { WelcomePages } from '@/app/welcome';
import { useWelcome, WelcomeProvider } from '@/features/welcome/welcome-context';

/** Shows whether the welcome is done, as the layout would act on it. */
function Seen() {
  const { seen } = useWelcome();
  return <Text>{`seen: ${seen}`}</Text>;
}

async function open() {
  await render(
    <WelcomeProvider>
      <WelcomeScreen />
      <Seen />
    </WelcomeProvider>,
  );
  await screen.findByText('seen: false');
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
    expect(screen.queryByRole('button', { name: 'Skip' })).not.toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Get started' }));
    expect(await screen.findByText('seen: true')).toBeOnTheScreen();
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

  it('can be skipped from the first page', async () => {
    await open();

    await fireEvent.press(screen.getByRole('button', { name: 'Skip' }));

    expect(await screen.findByText('seen: true')).toBeOnTheScreen();
  });
});
