import { useEffect, useState } from 'react';

import { getDeviceLocation } from '@/features/preferences/location';
import type { GeoPoint } from '@/types/api';

/**
 * Where the person is, for the map in Tonight mode: the start of the way to the next stop. Asks for the phone's
 * location (and for permission, the first time), and asks again when `refreshOn` changes, e.g. when the next stop
 * is another one. Undefined until known, and when the person says no or the phone can't tell: the map then simply
 * joins the stops.
 */
export function useMyPosition(refreshOn: unknown): GeoPoint | undefined {
  const [position, setPosition] = useState<GeoPoint>();

  useEffect(() => {
    let current = true;
    // getDeviceLocation never rejects: failures come back as an error result, which here means "no position".
    void getDeviceLocation().then((result) => {
      if (current && 'point' in result) setPosition(result.point);
    });
    return () => {
      current = false;
    };
  }, [refreshOn]);

  return position;
}
