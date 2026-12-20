import { translate, english } from '@/i18n';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { getPlanRatings, ratePlanStops } from '@/api/ratings';
import { allRated, lastNight } from '@/features/ratings/last-night';
import { dismissRatingCard, getDismissedRatingPlans } from '@/storage/rating-dismissed';
import { getSavedPlans, type SavedPlan } from '@/storage/saved-plans';

type Ratings = Record<number, boolean>;
type Night = { plan: SavedPlan; ratings: Ratings };

export const SaveFailedMessage = english.t('feedback.failed');

/**
 * The night the home screen asks about (#339): last night's plan with the likes and dislikes given so far, and what
 * to do with them. Loaded whenever the screen is shown. Nothing to ask (no account, no recent night, every stop
 * rated, dismissed, or the ratings can't be reached) gives undefined, so the card simply isn't shown.
 */
export function useLastNight(accessToken: string | null) {
  const [night, setNight] = useState<Night>();
  const [error, setError] = useState<string>();

  const load = useCallback(async (token: string, signal: AbortSignal) => {
    const [plans, dismissed] = await Promise.all([getSavedPlans(), getDismissedRatingPlans()]);
    const plan = lastNight(plans, new Date(), new Set(dismissed));
    if (!plan) {
      if (!signal.aborted) setNight(undefined);
      return;
    }
    try {
      const { ratings } = await getPlanRatings(token, plan.id, signal);
      if (signal.aborted) return;
      const given: Ratings = Object.fromEntries(ratings.map((r) => [r.position, r.liked]));
      setError(undefined);
      // Everything is rated: nothing left to ask.
      setNight(allRated(plan, given) ? undefined : { plan, ratings: given });
    } catch (caught) {
      if (signal.aborted) return;
      // Offline, or the account doesn't have the plan any more: not worth a message on the home screen.
      console.warn('Could not load the ratings of last night', caught);
      setNight(undefined);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (!accessToken) return;
      const controller = new AbortController();
      // Not awaited on purpose: a failure is handled inside load
      void load(accessToken, controller.signal);
      return () => controller.abort();
    }, [accessToken, load]),
  );

  /** Likes (true) or dislikes (false) the stop, or changes the rating it has. */
  const rate = useCallback(
    async (position: number, liked: boolean) => {
      if (!accessToken || !night) return;
      const { plan } = night;
      const previous = night.ratings[position];
      setError(undefined);
      setNight(
        (current) => current && { ...current, ratings: { ...current.ratings, [position]: liked } },
      );
      try {
        await ratePlanStops(accessToken, plan.id, [{ position, liked }]);
      } catch (caught) {
        console.warn('Could not save the rating', caught);
        // Put the stop back as it was, unless it was rated again meanwhile.
        setNight((current) => {
          if (!current || current.ratings[position] !== liked) return current;
          const { [position]: _failed, ...rest } = current.ratings;
          return {
            ...current,
            ratings: previous === undefined ? rest : { ...rest, [position]: previous },
          };
        });
        setError(translate('feedback.failed'));
      }
    },
    [accessToken, night],
  );

  /** Hides the card for this night, also the next time the home screen is shown. */
  const dismiss = useCallback(async () => {
    if (!night) return;
    setNight(undefined);
    try {
      await dismissRatingCard(night.plan.id);
    } catch (caught) {
      // The card is gone for now; it may come back next time, which is harmless.
      console.warn('Could not remember that the card was dismissed', caught);
    }
  }, [night]);

  return { night: accessToken ? night : undefined, error, rate, dismiss };
}
