import { decodePolyline } from '@/features/tonight/polyline';

describe('decodePolyline', () => {
  it('decodes the example of the format', () => {
    // From Google's description of the encoded polyline algorithm
    expect(decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@')).toEqual([
      { latitude: 38.5, longitude: -120.2 },
      { latitude: 40.7, longitude: -120.95 },
      { latitude: 43.252, longitude: -126.453 },
    ]);
  });

  it('decodes a single point', () => {
    expect(decodePolyline('_p~iF~ps|U')).toEqual([{ latitude: 38.5, longitude: -120.2 }]);
  });

  it('gives no points for no text', () => {
    expect(decodePolyline('')).toEqual([]);
  });

  it('gives no points for text that stops in the middle of a point', () => {
    expect(decodePolyline('_p~iF~ps|U_ulL')).toEqual([]);
    expect(decodePolyline('_p~iF~ps|')).toEqual([]);
  });

  it('gives no points for text that is not a polyline', () => {
    expect(decodePolyline('not a polyline!')).toEqual([]);
    expect(decodePolyline('{"routes":[]}')).toEqual([]);
  });
});
