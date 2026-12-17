import { act, render, screen } from '@testing-library/react-native';
import { AccessibilityInfo, Animated, StyleSheet } from 'react-native';

import { GeneratingNight, StepMs, Steps } from '@/features/plans/generating-night';

/** The route is hidden from screen readers, so the queries must look at hidden elements too. */
const hidden = { includeHiddenElements: true };
const stops = () =>
  screen
    .getAllByTestId(/^generating-stop-/, hidden)
    .map((node) => String(node.props.testID).replace('generating-stop-', ''));
const opacity = (activity: string) =>
  StyleSheet.flatten(screen.getByTestId(`generating-stop-${activity}`, hidden).props.style).opacity;
const step = () => screen.getByTestId('generating-step').props.children;

/** Lets the reduce-motion check answer. */
const settle = () => act(async () => {});

let reduceMotion = false;
beforeEach(() => {
  reduceMotion = false;
  jest.useFakeTimers();
  jest
    .spyOn(AccessibilityInfo, 'isReduceMotionEnabled')
    .mockImplementation(() => Promise.resolve(reduceMotion));
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('GeneratingNight', () => {
  it('draws the activities you picked as the stops of a route', async () => {
    await render(<GeneratingNight activities={['drinks', 'cinema']} />);

    expect(stops()).toEqual(['drinks', 'cinema']);
    expect(screen.getByText('Putting your night together…')).toBeOnTheScreen();
  });

  it('draws at most three stops, as a plan has two or three', async () => {
    await render(<GeneratingNight activities={['dinner', 'drinks', 'club', 'concert']} />);

    expect(stops()).toEqual(['dinner', 'drinks', 'club']);
  });

  it('draws a dinner, drinks and club night when no activity is picked', async () => {
    await render(<GeneratingNight activities={[]} />);

    expect(stops()).toEqual(['dinner', 'drinks', 'club']);
  });

  it('keeps the drawing away from screen readers', async () => {
    await render(<GeneratingNight activities={['dinner']} />);

    expect(screen.getByTestId('generating-route', hidden)).toHaveProp(
      'accessibilityElementsHidden',
      true,
    );
    expect(screen.getByTestId('generating-route', hidden)).toHaveProp(
      'importantForAccessibility',
      'no-hide-descendants',
    );
  });

  it('says what it is working on, one step after another, starting over at the end', async () => {
    await render(<GeneratingNight activities={['dinner']} />);
    expect(step()).toBe(Steps[0]);

    await act(async () => {
      jest.advanceTimersByTime(StepMs);
    });
    expect(step()).toBe(Steps[1]);

    await act(async () => {
      jest.advanceTimersByTime(StepMs * (Steps.length - 1));
    });
    expect(step()).toBe(Steps[0]);
  });

  it('lights the stops up one after another, over and over, until it goes away', async () => {
    const stop = jest.fn();
    const loop = jest
      .spyOn(Animated, 'loop')
      .mockImplementation(() => ({ start: jest.fn(), stop, reset: jest.fn() }));
    const view = await render(<GeneratingNight activities={['dinner', 'drinks']} />);
    await settle();

    // Dim until their turn comes
    expect(opacity('dinner')).toBe(0.35);
    expect(opacity('drinks')).toBe(0.35);
    expect(loop).toHaveBeenCalledTimes(1);
    expect(jest.mocked(loop).mock.results[0].value.start).toHaveBeenCalled();

    await view.unmount();
    expect(stop).toHaveBeenCalled();
  });

  it('shows every stop lit, without moving, when reduce motion is on', async () => {
    reduceMotion = true;
    const loop = jest.spyOn(Animated, 'loop');
    await render(<GeneratingNight activities={['dinner', 'drinks']} />);
    await settle();

    expect(loop).not.toHaveBeenCalled();
    expect(opacity('dinner')).toBe(1);
    expect(opacity('drinks')).toBe(1);
  });
});
