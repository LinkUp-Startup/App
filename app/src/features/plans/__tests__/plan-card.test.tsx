import { render, screen, within } from '@testing-library/react-native';
import { Text } from 'react-native';

import {
  formatDistance,
  formatEuros,
  formatNightDate,
  formatTimeRange,
} from '@/features/plans/format';
import { PlanCard } from '@/features/plans/plan-card';

import { tapasPlan } from './fixtures/plans';

describe('PlanCard', () => {
  it('updates the visible forecast with the selected plan, including stale data', async () => {
    const clear = 'Forecast at planning · 16°C · Partly cloudy';
    const stale = 'Forecast (may be outdated) · Rain expected';
    const view = await render(<PlanCard plan={{ ...tapasPlan, weatherSummary: clear }} />);
    expect(screen.getByText(clear)).toBeVisible();
    expect(screen.getByText(tapasPlan.title)).toBeVisible();
    await view.rerender(<PlanCard plan={{ ...tapasPlan, id: 'later', weatherSummary: stale }} />);
    expect(screen.queryByText(clear)).toBeNull();
    expect(screen.getByText(stale)).toBeVisible();
  });

  it.each([undefined, null, '  ', { code: 0 }])(
    'handles missing or invalid weather %p',
    async (value) => {
      const plan = JSON.parse(JSON.stringify({ ...tapasPlan, weatherSummary: value }));
      await render(<PlanCard plan={plan} />);
      expect(screen.getByText('Weather forecast unavailable')).toBeVisible();
      expect(screen.queryByText(/°C/)).toBeNull();
    },
  );

  it('keeps the disclosure on its venue when switching plans or refreshing a stop', async () => {
    const [first, last] = tapasPlan.items;
    const promoted = { ...last, venue: { ...last.venue, isPromoted: true } };
    const view = await render(<PlanCard plan={{ ...tapasPlan, items: [first, promoted] }} />);
    const stop = screen.getByLabelText(/^Stop 2: Pub Legend \(Sponsored\), Drinks/);
    expect(within(stop).getByText('Sponsored')).toBeVisible();
    expect(within(stop).getByText('Pub Legend')).toBeOnTheScreen();
    expect(within(stop).getByText('Estimated €5.50 per person')).toBeOnTheScreen();
    expect(screen.getAllByText('Sponsored')).toHaveLength(1);

    await view.rerender(<PlanCard plan={{ ...tapasPlan, items: [promoted] }} />);
    expect(screen.getByLabelText(/^Stop 1: Pub Legend \(Sponsored\)/)).toBeOnTheScreen();
    expect(screen.getByText('Sponsored')).toBeVisible();

    const ordinary = { ...last, venue: { ...last.venue, isPromoted: false } };
    await view.rerender(<PlanCard plan={{ ...tapasPlan, items: [ordinary] }} />);
    expect(screen.queryByText('Sponsored')).toBeNull();
    expect(screen.queryByLabelText(/Sponsored/)).toBeNull();
  });

  it('does not infer sponsorship from missing or malformed flags', async () => {
    const legacy = JSON.parse(JSON.stringify(tapasPlan));
    legacy.items[0].venue.isPromoted = 'true';
    await render(<PlanCard plan={legacy} />);
    expect(screen.queryByText('Sponsored')).toBeNull();
    expect(screen.queryByLabelText(/Sponsored/)).toBeNull();
  });

  it.each([
    [12.5, 12.5], // One participant.
    [42, 168], // Four participants: use the API total, not another multiplication.
    [0, 0],
  ])('shows backend per-person %s and group total %s with cents', async (perPerson, total) => {
    await render(
      <PlanCard
        plan={{ ...tapasPlan, estimatedCostPerPerson: perPerson, estimatedTotalCost: total }}
      />,
    );
    expect(
      screen.getByText(`Estimated total for the group: €${total.toFixed(2)}`),
    ).toBeOnTheScreen();
    expect(screen.getByText(`Estimated per person: €${perPerson.toFixed(2)}`)).toBeOnTheScreen();
    expect(screen.getByText('2 stops')).toBeOnTheScreen();
    expect(screen.getByText('910 m total')).toBeOnTheScreen();
  });

  it('shows a single free stop and a free total', async () => {
    await render(
      <PlanCard
        plan={{
          ...tapasPlan,
          items: [{ ...tapasPlan.items[0], estimatedCostPerPerson: 0 }],
          estimatedCostPerPerson: 0,
          estimatedTotalCost: 0,
        }}
      />,
    );
    expect(screen.getByText('Estimated €0.00 per person')).toBeOnTheScreen();
    expect(screen.getByText('1 stop')).toBeOnTheScreen();
    expect(screen.getByText('Estimated per person: €0.00')).toBeOnTheScreen();
    expect(screen.getByText('Estimated total for the group: €0.00')).toBeOnTheScreen();
  });

  it('updates the prices when a different plan is shown', async () => {
    const view = await render(<PlanCard plan={tapasPlan} />);
    expect(screen.getByText('Estimated total for the group: €102.00')).toBeOnTheScreen();
    await view.rerender(
      <PlanCard
        plan={{
          ...tapasPlan,
          title: 'Another night',
          estimatedTotalCost: 49.99,
          items: [{ ...tapasPlan.items[0], estimatedCostPerPerson: 12.49 }],
        }}
      />,
    );
    expect(screen.getByText('Estimated total for the group: €49.99')).toBeOnTheScreen();
    expect(screen.getByText('Estimated €12.49 per person')).toBeOnTheScreen();
    expect(screen.queryByText('Estimated total for the group: €102.00')).toBeNull();
    expect(screen.getByRole('header', { name: 'Another night' })).toBeOnTheScreen();
  });

  it('handles legacy responses without pricing fields without inventing a total', async () => {
    const legacy = JSON.parse(JSON.stringify(tapasPlan));
    delete legacy.estimatedCostPerPerson;
    delete legacy.estimatedTotalCost;
    delete legacy.items[0].estimatedCostPerPerson;
    await render(<PlanCard plan={legacy} />);
    expect(screen.getByText('Estimated total for the group: price unavailable')).toBeOnTheScreen();
    expect(screen.getByText('Estimated per person: price unknown')).toBeOnTheScreen();
    expect(screen.getByText('Price unknown')).toBeOnTheScreen();
    expect(screen.getByText('Estimated €5.50 per person')).toBeOnTheScreen();
    expect(screen.getByText('910 m from the previous stop')).toBeOnTheScreen();
  });

  it('shows the plan with its stops in order', async () => {
    await render(<PlanCard plan={tapasPlan} footer={<Text>Footer</Text>} />);

    expect(screen.getByRole('header', { name: 'Tapas and drinks' })).toBeOnTheScreen();
    expect(screen.getByText('Dinner in the old town, then a cocktail bar.')).toBeOnTheScreen();
    expect(screen.getByText('3.3 hours')).toBeOnTheScreen();
    expect(screen.getByText('2 stops')).toBeOnTheScreen();
    expect(screen.getByText('910 m total')).toBeOnTheScreen();
    expect(screen.getByText('Estimated per person: €25.50')).toBeOnTheScreen();

    const stops = screen.getAllByLabelText(/^Stop \d/);
    expect(stops.map((stop) => stop.props.accessibilityLabel)).toEqual([
      // The label replaces the text inside the stop, so it holds the address and the walk as well.
      'Stop 1: Teresa Carles, Dinner, 20:30 to 22:00, Estimated €20.00 per person, Carrer Major 1, Lleida',
      'Stop 2: Pub Legend, Drinks, 22:15 to 23:45, Estimated €5.50 per person, Carrer del Pub 2, Lleida, 910 m from the previous stop',
    ]);
    expect(screen.getByText('Dinner · Carrer Major 1, Lleida')).toBeOnTheScreen();
    expect(screen.getByText('20:30 – 22:00')).toBeOnTheScreen();
    expect(screen.getByText('22:15 – 23:45')).toBeOnTheScreen();
    expect(screen.getByText('Estimated €20.00 per person')).toBeOnTheScreen();
    expect(screen.getByText('Estimated €5.50 per person')).toBeOnTheScreen();
    expect(screen.getByText('910 m from the previous stop')).toBeOnTheScreen();
    expect(screen.getByText('Footer')).toBeOnTheScreen();
  });

  it('says when a price is unknown instead of showing €0', async () => {
    const [dinner, drinks] = tapasPlan.items;
    await render(
      <PlanCard
        plan={{
          ...tapasPlan,
          items: [dinner, { ...drinks, estimatedCostPerPerson: null }],
          estimatedCostPerPerson: null,
          estimatedTotalCost: null,
        }}
      />,
    );

    expect(screen.getByText('Estimated per person: price unknown')).toBeOnTheScreen();
    expect(screen.getByText('Estimated total for the group: price unavailable')).toBeOnTheScreen();
    expect(screen.getByText('Estimated €20.00 per person')).toBeOnTheScreen();
    expect(screen.getByText('Price unknown')).toBeOnTheScreen();
    expect(screen.getByText('910 m from the previous stop')).toBeOnTheScreen();
  });

  it('shows how far the first stop is from the start', async () => {
    const [dinner, drinks] = tapasPlan.items;
    await render(
      <PlanCard plan={{ ...tapasPlan, items: [{ ...dinner, distanceKm: 1.2 }, drinks] }} />,
    );

    expect(screen.getByText('Estimated €20.00 per person')).toBeOnTheScreen();
    expect(screen.getByText('1.2 km from your start')).toBeOnTheScreen();
  });

  it('leaves out an empty summary', async () => {
    await render(<PlanCard plan={{ ...tapasPlan, summary: '', items: [] }} />);

    expect(screen.getByText('0 stops')).toBeOnTheScreen();
    expect(screen.getByText('Estimated per person: €25.50')).toBeOnTheScreen();
    // No stops, so there is no duration to show.
    expect(screen.queryByText(/hours?$/)).toBeNull();
    expect(screen.queryByText('Dinner in the old town, then a cocktail bar.')).toBeNull();
  });
});

describe('plan formatting', () => {
  it('formats times, prices, distances and dates', () => {
    expect(formatTimeRange('2026-10-30T19:30:00Z', '2026-10-30T23:05:00Z')).toBe('20:30-00:05');
    expect(formatEuros(25.5)).toBe('€25.50');
    expect(formatEuros(null)).toBe('price unknown');
    expect(formatDistance(0.4)).toBe('400 m');
    expect(formatDistance(1.25)).toBe('1.3 km');
    expect(formatNightDate('2026-10-30T19:30:00Z')).toBe('Fri 30 Oct');
  });
});
