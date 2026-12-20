import { fireEvent, render, screen } from '@testing-library/react-native';
import { AccessibilityInfo, Platform } from 'react-native';

import { CountBadge } from '@/components/count-badge';
import { ErrorNote } from '@/components/error-note';
import { FormField } from '@/components/form/form-field';
import { Stepper } from '@/components/form/stepper';
import { TextField } from '@/components/form/text-field';
import { LinkRow } from '@/components/link-row';
import { ThemedText } from '@/components/themed-text';

let speak: jest.SpyInstance;

beforeEach(() => {
  speak = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
  speak.mockClear();
});

afterEach(() => jest.restoreAllMocks());

describe('ThemedText and larger text', () => {
  it.each(['title', 'subtitle', 'headline'] as const)(
    'stops the poster capitals of %s at 1.3 times, or a 48 px title would fill the screen',
    async (type) => {
      await render(<ThemedText type={type}>Tonight</ThemedText>);

      expect(screen.getByText('Tonight')).toHaveProp('maxFontSizeMultiplier', 1.3);
    },
  );

  it.each(['label', 'micro'] as const)(
    'stops the small %s text of badges and pills at 1.6 times',
    async (type) => {
      await render(<ThemedText type={type}>Optional</ThemedText>);

      expect(screen.getByText('Optional')).toHaveProp('maxFontSizeMultiplier', 1.6);
    },
  );

  it.each(['default', 'small', 'smallBold', 'caption', 'link'] as const)(
    'never stops the text people read, %s, from growing with the system font',
    async (type) => {
      await render(<ThemedText type={type}>Read me</ThemedText>);

      expect(screen.getByText('Read me').props.maxFontSizeMultiplier).toBeUndefined();
    },
  );

  it('lets a screen choose its own limit', async () => {
    await render(
      <ThemedText type="title" maxFontSizeMultiplier={1}>
        Fixed
      </ThemedText>,
    );

    expect(screen.getByText('Fixed')).toHaveProp('maxFontSizeMultiplier', 1);
  });
});

describe('CountBadge', () => {
  it('can say what it counts, so a reader does not hear a bare number', async () => {
    await render(<CountBadge count={3} label="3 plans" />);

    expect(screen.getByLabelText('3 plans')).toBeOnTheScreen();
  });

  it('is only the number when it has no label, as in a tab that already names its count', async () => {
    await render(<CountBadge count={3} />);

    expect(screen.getByText('3')).toBeOnTheScreen();
    expect(screen.queryByLabelText('3 plans')).toBeNull();
  });

  it('grows with its text: a minimum height, never a fixed one', async () => {
    await render(<CountBadge count={3} label="3 plans" />);

    const style = screen.getByLabelText('3 plans').props.style;
    const flat = Object.assign({}, ...[style].flat(3).filter(Boolean));
    expect(flat.height).toBeUndefined();
    expect(flat.minHeight).toBe(24);
  });
});

describe('LinkRow', () => {
  it('is named by its title and the line under it, which can hold the current value', async () => {
    await render(
      <LinkRow
        title="Currency"
        icon="cash-outline"
        description="Prices in Euro (EUR)"
        onPress={() => {}}
      />,
    );

    expect(
      screen.getByRole('button', { name: 'Currency, Prices in Euro (EUR)' }),
    ).toBeOnTheScreen();
  });

  it('is named by its title alone when it has no description', async () => {
    await render(<LinkRow title="Friends" icon="people-outline" onPress={() => {}} />);

    expect(screen.getByRole('button', { name: 'Friends' })).toBeOnTheScreen();
  });
});

describe('messages on an iPhone', () => {
  it('says an error out loud, because a live region is only spoken on Android', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');

    await render(<ErrorNote>Wrong email or password.</ErrorNote>);

    expect(speak).toHaveBeenCalledWith('Wrong email or password.');
  });

  it('leaves the same error to the live region on Android', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');

    await render(<ErrorNote>Wrong email or password.</ErrorNote>);

    expect(speak).not.toHaveBeenCalled();
  });

  it('says the error of a form field when it appears, and says nothing without one', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    const field = (error?: string) => (
      <FormField label="Email" error={error}>
        <TextField accessibilityLabel="Email" />
      </FormField>
    );
    const { rerender } = await render(field());
    expect(speak).not.toHaveBeenCalled();

    await rerender(field('Enter a valid email.'));

    expect(speak).toHaveBeenCalledWith('Enter a valid email.');
  });
});

describe('Stepper for a screen reader', () => {
  const stepper = (onChange = jest.fn()) =>
    render(<Stepper label="Group size" value={4} min={1} max={10} onChange={onChange} />);

  it('goes up and down with the increment and decrement actions', async () => {
    const onChange = jest.fn();
    await stepper(onChange);
    const adjustable = screen.getByRole('adjustable', { name: 'Group size' });

    await fireEvent(adjustable, 'accessibilityAction', {
      nativeEvent: { actionName: 'increment' },
    });
    await fireEvent(adjustable, 'accessibilityAction', {
      nativeEvent: { actionName: 'decrement' },
    });

    expect(onChange).toHaveBeenNthCalledWith(1, 5);
    expect(onChange).toHaveBeenNthCalledWith(2, 3);
  });

  it('ignores any other action: it used to count as a decrease', async () => {
    const onChange = jest.fn();
    await stepper(onChange);

    await fireEvent(screen.getByRole('adjustable', { name: 'Group size' }), 'accessibilityAction', {
      nativeEvent: { actionName: 'activate' },
    });

    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('TextField prefix', () => {
  it('hides the euro sign from both screen readers, since the field is already named in euros', async () => {
    await render(<TextField prefix="€" accessibilityLabel="Budget per person in euros" />);

    expect(screen.queryByText('€')).toBeNull();
    const sign = screen.getByText('€', { includeHiddenElements: true });
    expect(sign).toHaveProp('accessibilityElementsHidden', true);
    expect(sign).toHaveProp('importantForAccessibility', 'no');
  });
});
