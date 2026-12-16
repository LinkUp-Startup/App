import { useCallback, useEffect, useRef, useState } from 'react';

import { describeApiError } from '@/api/errors';
import { generatePlans } from '@/api/plans';
import type { NightPreferences, Plan } from '@/types/api';

export type GeneratePlansState =
  | { status: 'loading' }
  | { status: 'success'; plans: Plan[] }
  | { status: 'error'; message: string };

/** The results screen shows the generating animation (#413) at least this long, so it doesn't just flash by. */
export const MinGeneratingMs = 5_000;

/**
 * Requests plans for the preferences when mounted; `retry` sends the request again. The account's token goes along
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
  const token = useRef(accessToken);
  // Declared before the request effect, so it runs first and the request sends the current token.
  useEffect(() => {
    token.current = accessToken;
  }, [accessToken]);

  useEffect(() => {
    const controller = new AbortController();
    const startedAt = Date.now();
    let held: ReturnType<typeof setTimeout> | undefined;
    generatePlans(preferences, controller.signal, token.current)
      .then(({ plans }) => {
        const wait = startedAt + minimumMs - Date.now();
        if (wait <= 0) setState({ status: 'success', plans });
        else held = setTimeout(() => setState({ status: 'success', plans }), wait);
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
  }, [preferences, attempt, minimumMs]);

  const retry = useCallback(() => {
    setState({ status: 'loading' });
    setAttempt((n) => n + 1);
  }, []);

  return { state, retry };
}
