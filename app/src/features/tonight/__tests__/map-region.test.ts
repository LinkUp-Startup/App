import { regionAround } from '@/features/tonight/map-region';

describe('regionAround', () => {
  it('centres on the stops and leaves room around them', () => {
    const region = regionAround([
      { latitude: 41.6, longitude: 0.6 },
      { latitude: 41.62, longitude: 0.64 },
    ]);

    expect(region.latitude).toBeCloseTo(41.61);
    expect(region.longitude).toBeCloseTo(0.62);
    expect(region.latitudeDelta).toBeCloseTo(0.03); // 0.02 apart plus half as much again
    expect(region.longitudeDelta).toBeCloseTo(0.06);
  });

  it('does not zoom right in on a single stop', () => {
    const region = regionAround([{ latitude: 41.6, longitude: 0.6 }]);

    expect(region).toEqual({
      latitude: 41.6,
      longitude: 0.6,
      latitudeDelta: 0.006,
      longitudeDelta: 0.006,
    });
  });

  it('does not zoom right in on stops next to each other', () => {
    const region = regionAround([
      { latitude: 41.6, longitude: 0.6 },
      { latitude: 41.6005, longitude: 0.6005 },
    ]);

    expect(region.latitudeDelta).toBe(0.006);
    expect(region.longitudeDelta).toBe(0.006);
  });

  it('keeps stops in any order inside the area', () => {
    const region = regionAround([
      { latitude: 41.62, longitude: 0.64 },
      { latitude: 41.6, longitude: 0.6 },
      { latitude: 41.61, longitude: 0.7 },
    ]);

    expect(region.longitude).toBeCloseTo(0.65);
    expect(region.longitudeDelta).toBeCloseTo(0.15);
  });
});
