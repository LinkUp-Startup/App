import { render, screen, userEvent } from '@testing-library/react-native';
import { Linking } from 'react-native';

import { NetworkError } from '@/api/client';
import { getVenue } from '@/api/venues';
import { tapasPlan } from '@/features/plans/__tests__/fixtures/plans';
import { VenueSheet } from '@/features/venues/venue-sheet';

import { pubLegend } from './fixtures/venues';

jest.mock('@/api/venues', () => ({ getVenue: jest.fn() }));

// Wednesday 16 December 2026, evening
const now = new Date(2026, 11, 16, 21, 0);
const stop = tapasPlan.items[1]; // Pub Legend

afterEach(() => jest.clearAllMocks());

async function open(props: Partial<Parameters<typeof VenueSheet>[0]> = {}) {
  const onClose = jest.fn();
  await render(<VenueSheet stop={stop} onClose={onClose} now={now} {...props} />);
  return { onClose };
}

describe('VenueSheet', () => {
  it('shows the photo of the venue at the top, described by its name', async () => {
    jest.mocked(getVenue).mockResolvedValue(pubLegend);
    await open();

    expect(screen.getByTestId('venue-photo-banner')).toBeOnTheScreen();
    expect(screen.getByLabelText('Photo of Pub Legend').props.source).toEqual([
      { uri: 'http://api.test/api/venues/6/photo' },
    ]);
  });

  it('shows the hours with today marked, the price, the map and what is known about the place', async () => {
    jest.mocked(getVenue).mockResolvedValue(pubLegend);
    await open();

    expect(screen.getByRole('header', { name: 'Pub Legend' })).toBeOnTheScreen();
    expect(await screen.findByLabelText('Wednesday, today: 18:00 to 03:00')).toBeOnTheScreen();
    expect(screen.getByLabelText('Tuesday: Closed')).toBeOnTheScreen();
    expect(screen.getByLabelText('Price level 1 of 4')).toBeOnTheScreen();
    expect(screen.getByText('Free entrance')).toBeOnTheScreen();
    expect(screen.getByText(pubLegend.address)).toBeOnTheScreen();
    expect(screen.getByTestId('venue-map')).toBeOnTheScreen();
    expect(screen.getByText('Vegetarian options')).toBeOnTheScreen();
    expect(screen.getByText('Wheelchair accessible')).toBeOnTheScreen();
    // Unknown details are never shown as a "no".
    expect(screen.queryByText(/vegan/i)).not.toBeOnTheScreen();
    expect(getVenue).toHaveBeenCalledWith('6', expect.any(AbortSignal));
  });

  it('shows the entrance fee of a paid place and unknown opening hours', async () => {
    jest.mocked(getVenue).mockResolvedValue({
      ...pubLegend,
      entranceType: 'paid',
      entranceFee: 12,
      openingHours: [],
      priceLevel: null,
    });
    await open();

    expect(await screen.findByText('Opening hours unknown.')).toBeOnTheScreen();
    expect(screen.getByText('Entrance €12.00')).toBeOnTheScreen();
    expect(screen.queryByLabelText(/Price level/)).not.toBeOnTheScreen();
  });

  it('opens directions in Maps', async () => {
    jest.mocked(getVenue).mockResolvedValue(pubLegend);
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    const user = userEvent.setup();
    await open();

    await user.press(await screen.findByRole('button', { name: 'Directions to Pub Legend' }));

    expect(openURL).toHaveBeenCalledWith(expect.stringContaining('41.61,0.6'));
  });

  it('offers to try again when the place could not be loaded', async () => {
    jest
      .mocked(getVenue)
      .mockRejectedValueOnce(new NetworkError('offline'))
      .mockResolvedValueOnce(pubLegend);
    const user = userEvent.setup();
    await open();

    await user.press(await screen.findByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('Vegetarian options')).toBeOnTheScreen();
    expect(getVenue).toHaveBeenCalledTimes(2);
  });

  it('swaps the stop and closes', async () => {
    jest.mocked(getVenue).mockResolvedValue(pubLegend);
    const onSwap = jest.fn();
    const user = userEvent.setup();
    const { onClose } = await open({ onSwap });

    await user.press(screen.getByRole('button', { name: 'Swap this stop' }));
    expect(onSwap).toHaveBeenCalledTimes(1);

    await user.press(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('has no Swap button where a plan cannot be changed', async () => {
    jest.mocked(getVenue).mockResolvedValue(pubLegend);
    await open();
    expect(screen.queryByRole('button', { name: 'Swap this stop' })).not.toBeOnTheScreen();
  });
});
