import { openingWeek, priceLevelLabel, venueFacts } from '@/features/venues/venue-info';
import type { VenueDetails } from '@/types/api';

import { pubLegend } from './fixtures/venues';

// Wednesday 16 December 2026
const wednesday = new Date(2026, 11, 16, 21, 0);

describe('openingWeek', () => {
  it('lists Monday to Sunday, marks today, and keeps late slots on the day they open', () => {
    const week = openingWeek(
      [
        { day: 'friday', opens: '18:00:00', closes: '03:00:00' },
        { day: 'wednesday', opens: '13:00:00', closes: '16:00:00' },
        { day: 'wednesday', opens: '20:00:00', closes: '23:30:00' },
      ],
      wednesday,
    );

    expect(week.map((row) => row.name)).toEqual([
      'Monday',
      'Tuesday',
      'Wednesday',
      'Thursday',
      'Friday',
      'Saturday',
      'Sunday',
    ]);
    expect(week[2]).toEqual({
      day: 'wednesday',
      name: 'Wednesday',
      hours: '13:00–16:00, 20:00–23:30',
      today: true,
    });
    expect(week[4].hours).toBe('18:00–03:00');
    expect(week[0].hours).toBe('Closed');
    expect(week.filter((row) => row.today)).toHaveLength(1);
  });
});

describe('priceLevelLabel', () => {
  it.each([
    [1, '€'],
    [3, '€€€'],
    [4, '€€€€'],
  ])('shows level %i as %s', (level, label) => {
    expect(priceLevelLabel(level)).toBe(label);
  });

  it('shows nothing for an unknown level', () => {
    expect(priceLevelLabel(null)).toBeUndefined();
  });
});

describe('venueFacts', () => {
  it('lists what is known and leaves unknown details out', () => {
    expect(venueFacts(pubLegend)).toEqual([
      'Indoor',
      'Vegetarian options',
      'Wheelchair accessible',
    ]);
  });

  it('says when a place is not wheelchair accessible, but not when a diet is missing', () => {
    const venue: VenueDetails = {
      ...pubLegend,
      setting: 'indoorAndOutdoor',
      vegetarianOptions: false,
      veganOptions: true,
      glutenFreeOptions: true,
      wheelchairAccessible: false,
    };
    expect(venueFacts(venue)).toEqual([
      'Indoor and outdoor',
      'Vegan options',
      'Gluten-free options',
      'Not wheelchair accessible',
    ]);
  });

  it('is empty when nothing is known', () => {
    const venue: VenueDetails = {
      ...pubLegend,
      setting: null,
      vegetarianOptions: null,
      veganOptions: null,
      glutenFreeOptions: null,
      wheelchairAccessible: null,
    };
    expect(venueFacts(venue)).toEqual([]);
  });
});
