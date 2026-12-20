import { useEffect } from 'react';
import { AppState } from 'react-native';

import { announceGroupRatings } from '@/features/groups/group-rating-alerts';

/**
 * Checks for new ratings of the group nights the account owns when the app starts with an account and each time it
 * comes back to the front (#417).
 */
export function useGroupRatingAlerts(accessToken: string | null) {
  useEffect(() => {
    if (!accessToken) return;
    let controller: AbortController | undefined;
    const check = () => {
      // One check at a time: a check that is still running is enough
      if (controller && !controller.signal.aborted) return;
      const current = new AbortController();
      controller = current;
      announceGroupRatings(accessToken, new Date(), current.signal)
        .catch((caught) => {
          if (!current.signal.aborted) console.warn('Could not check for group ratings', caught);
        })
        .finally(() => {
          if (controller === current) controller = undefined;
        });
    };
    check();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') check();
    });
    return () => {
      subscription.remove();
      controller?.abort();
    };
  }, [accessToken]);
}
