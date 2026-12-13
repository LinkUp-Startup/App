import { walkingDirectionsUrl } from '@/features/plans/format';

describe('walkingDirectionsUrl', () => {
  it('opens Apple Maps in walking mode on an iPhone', () => {
    expect(walkingDirectionsUrl(41.6176, 0.62, 'ios')).toBe('maps://?daddr=41.6176,0.62&dirflg=w');
  });

  it.each(['android', 'web'])('opens Google Maps walking directions on %s', (platform) => {
    expect(walkingDirectionsUrl(41.6176, 0.62, platform)).toBe(
      'https://www.google.com/maps/dir/?api=1&destination=41.6176,0.62&travelmode=walking',
    );
  });

  it('keeps negative coordinates as they are', () => {
    expect(walkingDirectionsUrl(-33.86, -70.5, 'android')).toContain('destination=-33.86,-70.5');
  });
});
