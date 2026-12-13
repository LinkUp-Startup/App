import { useAuth } from '@/features/auth/auth-context';
import { NightMapView } from '@/features/tonight/night-map-view';
import { useWalkingRoute } from '@/features/tonight/use-walking-route';
import type { PlanItem } from '@/types/api';

/** The map of the night with the real walking paths between the stops where they are known (#353). */
export function NightMap({
  stops,
  activeIndex,
}: {
  stops: readonly PlanItem[];
  activeIndex: number | undefined;
}) {
  const { accessToken } = useAuth();
  const paths = useWalkingRoute(stops, accessToken);
  return <NightMapView stops={stops} activeIndex={activeIndex} paths={paths} />;
}
