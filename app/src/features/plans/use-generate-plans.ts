import { useCallback, useEffect, useRef, useState } from 'react';

import { describeApiError } from '@/api/errors';
import { generatePlans, type PlanTweak } from '@/api/plans';
import type { NightPreferences, Plan } from '@/types/api';

export type GeneratePlansState =
  | { status: 'loading' }
  | {
      status: 'success';
      plans: Plan[];
      /** The tweak found nothing better; these are the plans the person already had. */
      nothingBetter?: boolean | null;
      /** The plans beat the ones before at what was asked for, but the other measure is clearly worse. */
      tradeOff?: boolean | null;
    }
  | { status: 'error'; message: string };

/** The results screen shows the generating animation (#413) at least this long, so it doesn't just flash by. */
export const MinGeneratingMs = 5_000;

/**
 * Requests plans for the preferences when mounted; `retry` sends the request again, and `regenerate` asks for new
 * plans with a tweak: less walking, cheaper or something different, leaving out the venues already shown (#361).
 * `retry` repeats the last request, tweak included. The account's token goes along
 * so a premium user's advanced filters are accepted (#305). A new token alone (signing in, a refresh) doesn't ask
 * the AI again. Plans that come back sooner than `minimumMs` after the request are held back until then; an error
 * shows straight away.
 */
export function useGeneratePlans(
  preferences: NightPreferences,
  accessToken?: string | null,
  minimumMs = 0,
) {
  const [state, setState] = useState<GeneratePlansState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [tweak, setTweak] = useState<PlanTweak | undefined>();
  const token = useRef(accessToken);
  // The plans the person has on screen: when a tweak finds nothing better, they keep these.
  const shown = useRef<Plan[]>([]);
  // Declared before the request effect, so it runs first and the request sends the current token.
  useEffect(() => {
    token.current = accessToken;
  }, [accessToken]);

  useEffect(() => {
    const controller = new AbortController();
    const startedAt = Date.now();
    let held: ReturnType<typeof setTimeout> | undefined;
    generatePlans(preferences, controller.signal, token.current, tweak)
      .then((response) => {
        const wait = startedAt + minimumMs - Date.now();
        // Nothing better than the plans on screen: the API sends its best anyway, but those are no better than
        // what the person has, so they keep what they had (#361).
        const keep = response.nothingBetter === true && shown.current.length > 0;
        const plans = keep ? shown.current : response.plans;
        shown.current = plans;
        const success = {
          status: 'success',
          plans,
          nothingBetter: keep || undefined,
          tradeOff: response.tradeOff,
        } as const;
        if (wait <= 0) setState(success);
        else held = setTimeout(() => setState(success), wait);
      })
      .catch((error: unknown) => {
        // Leaving the screen aborts the request; that isn't an error to show.
        if (!controller.signal.aborted) {
          setState({ status: 'error', message: describeApiError(error) });
        }
      });
    return () => {
      controller.abort();
      clearTimeout(held);
    };
  }, [preferences, attempt, tweak, minimumMs]);

  const retry = useCallback(() => {
    setState({ status: 'loading' });
    setAttempt((n) => n + 1);
  }, []);

  const regenerate = useCallback((next: PlanTweak) => {
    setState({ status: 'loading' });
    setTweak(next);
  }, []);

  return { state, retry, regenerate };
}
