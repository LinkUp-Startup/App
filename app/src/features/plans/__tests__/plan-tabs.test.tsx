import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { useState } from 'react';
import { AccessibilityInfo, StyleSheet } from 'react-native';

import { PlanTabs, SlideMs, type PlanTab } from '@/features/plans/plan-tabs';

function Tabs() {
  const [tab, setTab] = useState<PlanTab>('current');
  return <PlanTabs selected={tab} counts={{ current: 2, past: 1 }} onSelect={setTab} />;
}

const tabNamed = (name: 'Current' | 'Past') =>
  screen.getByRole('tab', { name: new RegExp(`^${name}`) });

/** Lays the tabs out as on a phone: Current from x 4, Past from x 180, each 172 wide and 48 high. */
async function layOut() {
  for (const [name, x] of [
    ['Current', 4],
    ['Past', 180],
  ] as const)
    await fireEvent(tabNamed(name), 'layout', {
      nativeEvent: { layout: { x, y: 4, width: 172, height: 48 } },
    });
}

/** Where the highlight is: 4 under Current, 180 under Past. */
function highlightX() {
  const style = StyleSheet.flatten(screen.getByTestId('tab-highlight').props.style);
  return (style.transform as { translateX: number }[])[0].translateX;
}

/** Lets the slide run on for `ms`, as the other animation tests do. */
async function wait(ms: number) {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('PlanTabs', () => {
  it('names each tab, with how many plans it holds in a badge, and marks the selected one', async () => {
    await render(<Tabs />);

    expect(screen.getByRole('tab', { name: 'Current, 2 plans' })).toBeSelected();
    expect(screen.getByRole('tab', { name: 'Past, 1 plan' })).not.toBeSelected();
    expect(within(tabNamed('Current')).getByText('Current')).toBeOnTheScreen();
    expect(within(tabNamed('Current')).getByText('2')).toBeOnTheScreen();
    expect(within(tabNamed('Past')).getByText('1')).toBeOnTheScreen();
  });

  it('slides the highlight sideways to the tab you pick', async () => {
    await render(<Tabs />);
    await layOut();
    expect(highlightX()).toBe(4);

    await fireEvent.press(tabNamed('Past'));

    // Selected straight away; the highlight is on its way right
    expect(tabNamed('Past')).toBeSelected();
    await wait(SlideMs / 2);
    expect(highlightX()).toBeGreaterThan(4);
    expect(highlightX()).toBeLessThan(180);
    await wait(SlideMs);
    expect(highlightX()).toBe(180);

    // And back left
    await fireEvent.press(tabNamed('Current'));
    await wait(SlideMs / 2);
    expect(highlightX()).toBeLessThan(180);
    expect(highlightX()).toBeGreaterThan(4);
    await wait(SlideMs);
    expect(highlightX()).toBe(4);
  });

  it('turns around smoothly when you switch back mid-slide', async () => {
    await render(<Tabs />);
    await layOut();

    await fireEvent.press(tabNamed('Past'));
    await wait(SlideMs / 2);
    const halfway = highlightX();
    await fireEvent.press(tabNamed('Current'));

    // It doesn't jump: it heads back from where it was
    expect(highlightX()).toBe(halfway);
    await wait(SlideMs * 2);
    expect(tabNamed('Current')).toBeSelected();
    expect(highlightX()).toBe(4);
  });

  it('just moves when reduce motion is on', async () => {
    jest.mocked(AccessibilityInfo.isReduceMotionEnabled).mockResolvedValue(true);
    await render(<Tabs />);
    await layOut();

    await fireEvent.press(tabNamed('Past'));

    expect(highlightX()).toBe(180);
  });

  it('fills the selected tab until the tabs are laid out', async () => {
    await render(<Tabs />);

    expect(screen.queryByTestId('tab-highlight')).not.toBeOnTheScreen();
    expect(StyleSheet.flatten(tabNamed('Current').props.style).backgroundColor).toBeDefined();
    expect(StyleSheet.flatten(tabNamed('Past').props.style).backgroundColor).toBeUndefined();
  });
});
