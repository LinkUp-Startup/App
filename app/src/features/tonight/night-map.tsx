import { useI18n, getI18n } from '@/i18n';
import { StyleSheet } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { useAuth } from '@/features/auth/auth-context';
import { formatDistance } from '@/features/plans/format';
import { NightMapView } from '@/features/tonight/night-map-view';
import { useMyPosition } from '@/features/tonight/use-my-position';
import { useWalkingRoute } from '@/features/tonight/use-walking-route';
import type { PlanItem } from '@/types/api';

type NightMapProps = {
  stops: readonly PlanItem[];
  activeIndex: number | undefined;
  /**
   * The stop the person is on the way to, before the night or between two stops: the route starts from where they
   * are now and goes there, then on to the stops after it.
   */
  headingIndex?: number;
  /** The stop that comes after the one the person is at: the caption tells how long the walk to it is. */
  nextIndex?: number;
};

/** "8 min walk to Pub Legend, 640 m". At least a minute: "0 min" would read as already there. */
export function walkCaption(
  leg: { distanceMeters: number; durationSeconds: number },
  venueName: string,
  i18n = getI18n(),
) {
  const minutes = Math.max(1, Math.round(leg.durationSeconds / 60));
  return i18n.t('tonight.walkTime', {
    minutes: minutes,
    destination: venueName,
    distance: formatDistance(leg.distanceMeters / 1000, i18n.locale),
  });
}

/**
 * The map of the night (#353): the stops, the way between them and, on the way to a stop, the way from where the
 * person is, along the streets where the server has them and as dashed lines where it doesn't.
 */
export function NightMap({ stops, activeIndex, headingIndex, nextIndex }: NightMapProps) {
  const { accessToken } = useAuth();
  const i18n = useI18n();
  // Read again when the stop being walked to changes, as the person has moved since.
  const position = useMyPosition(headingIndex);
  const { paths, legs, originLeg, originPath } = useWalkingRoute(
    stops,
    accessToken,
    position,
    headingIndex,
  );

  // From where the person is when known, else between the stops: leg i goes from stop i to stop i + 1, so the walk
  // to a stop is the leg before it.
  const caption =
    headingIndex !== undefined && originLeg
      ? walkCaption(originLeg, stops[headingIndex].venue.name, i18n)
      : nextIndex !== undefined && legs[nextIndex - 1]
        ? walkCaption(legs[nextIndex - 1]!, stops[nextIndex].venue.name, i18n)
        : undefined;

  return (
    <>
      <NightMapView
        stops={stops}
        activeIndex={activeIndex}
        paths={paths}
        origin={position}
        headingIndex={headingIndex}
        originPath={originPath}
      />
      {caption && (
        <ThemedText type="small" themeColor="textSecondary" style={styles.caption}>
          {caption}
        </ThemedText>
      )}
    </>
  );
}

const styles = StyleSheet.create({ caption: { marginTop: -8 } });
