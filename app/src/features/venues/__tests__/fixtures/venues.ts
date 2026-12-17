import type { VenueDetails } from '@/types/api';

/** Pub Legend as GET /api/venues/6 returns it. */
export const pubLegend: VenueDetails = {
  id: 6,
  name: 'Pub Legend',
  category: 'bar',
  address: 'Carrer de Sant Martí 12, Lleida',
  latitude: 41.6155,
  longitude: 0.6215,
  entranceType: 'free',
  entranceFee: null,
  minSpend: 1,
  maxSpend: 10,
  priceLevel: 1,
  notes: null,
  tags: [],
  isActive: true,
  openingHours: [
    { day: 'monday', opens: '18:00:00', closes: '03:00:00' },
    { day: 'wednesday', opens: '18:00:00', closes: '03:00:00' },
  ],
  estimatedSpendPerPerson: 5.5,
  currency: 'EUR',
  setting: 'indoor',
  vegetarianOptions: true,
  veganOptions: null,
  glutenFreeOptions: null,
  wheelchairAccessible: true,
};
