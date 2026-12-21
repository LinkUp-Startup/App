import { render, screen, userEvent } from '@testing-library/react-native';
import { getLocales } from 'expo-localization';
import { router } from 'expo-router';

import {
  FreeChangeTokens,
  PremiumChangeTokens,
  TweakButtons,
  TweakLimitNote,
} from '@/features/plans/tweak-buttons';
import { LocalizationProvider } from '@/i18n';

jest.mock('expo-router', () => ({ router: { navigate: jest.fn() } }));

function device(languageTag: string) {
  jest.mocked(getLocales).mockReturnValue([{ ...getLocales()[0], languageTag }]);
}

afterEach(() => {
  jest.clearAllMocks();
  device('en-GB');
});

describe('TweakButtons', () => {
  it('shows the three changes, each described as making new plans', async () => {
    await render(<TweakButtons onTweak={jest.fn()} tokensLeft={1} />);

    expect(screen.getByRole('header', { name: 'Not quite right?' })).toBeOnTheScreen();
    for (const name of ['Less walking', 'Cheaper', 'Something different']) {
      const button = screen.getByRole('button', { name });
      expect(button.props.accessibilityHint).toBe('Makes new plans');
    }
  });

  it.each([
    ['Less walking', 'lessWalking'],
    ['Cheaper', 'cheaper'],
    ['Something different', 'different'],
  ])('asks for %s with the kind the API knows it by', async (name, kind) => {
    const onTweak = jest.fn();
    const user = userEvent.setup();
    await render(<TweakButtons onTweak={onTweak} tokensLeft={3} />);

    await user.press(screen.getByRole('button', { name }));

    expect(onTweak).toHaveBeenCalledTimes(1);
    expect(onTweak).toHaveBeenCalledWith(kind);
  });

  it('says how many changes are left, and announces it when it changes', async () => {
    const { rerender } = await render(<TweakButtons onTweak={jest.fn()} tokensLeft={15} />);
    expect(screen.getByText('Changes left: 15')).toBeOnTheScreen();
    expect(screen.getByText('Changes left: 15').props.accessibilityLiveRegion).toBe('polite');

    await rerender(<TweakButtons onTweak={jest.fn()} tokensLeft={14} />);

    expect(screen.getByText('Changes left: 14')).toBeOnTheScreen();
  });

  it.each([
    ['es-ES', 'Cambios restantes: 2'],
    ['ca-ES', 'Canvis restants: 2'],
  ])('says the count in %s', async (languageTag, text) => {
    device(languageTag);

    await render(
      <LocalizationProvider>
        <TweakButtons onTweak={jest.fn()} tokensLeft={2} />
      </LocalizationProvider>,
    );

    expect(screen.getByText(text)).toBeOnTheScreen();
  });
});

describe('TweakLimitNote', () => {
  it('mirrors the monthly tokens of the API', () => {
    expect(FreeChangeTokens).toBe(1);
    expect(PremiumChangeTokens).toBe(15);
  });

  it('offers premium, with the number of changes it gives, to a free account or a guest', async () => {
    const user = userEvent.setup();
    await render(<TweakLimitNote isPremium={false} />);

    expect(screen.getByText('Changes left: 0')).toBeOnTheScreen();
    expect(
      screen.getByText('You have no changes left. Go premium for 15 changes a month.'),
    ).toBeOnTheScreen();
    await user.press(screen.getByRole('link', { name: 'Go premium' }));
    expect(router.navigate).toHaveBeenCalledWith('/account');
  });

  it('tells a premium account its changes come back next month and does not offer premium', async () => {
    await render(<TweakLimitNote isPremium />);

    expect(screen.getByText('Changes left: 0')).toBeOnTheScreen();
    expect(
      screen.getByText('You used all your changes this month. They come back next month.'),
    ).toBeOnTheScreen();
    expect(screen.queryByRole('link', { name: 'Go premium' })).not.toBeOnTheScreen();
  });

  it('is announced to screen readers when it replaces the buttons', async () => {
    await render(<TweakLimitNote isPremium={false} />);

    expect(screen.getByText('Changes left: 0').parent?.props.accessibilityLiveRegion).toBe(
      'polite',
    );
  });
});
