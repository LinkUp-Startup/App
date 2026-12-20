import { translate, getI18n, useI18n } from '@/i18n';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, StyleSheet, View } from 'react-native';

import { swapOptions } from '@/api/plans';
import { describeApiError } from '@/api/errors';
import { Button } from '@/components/button';
import { Screen } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { SponsoredLabel, venueLabel } from '@/features/plans/sponsored-label';
import { activityName, formatEuros, formatTimeRange, spokenRange } from '@/features/plans/format';
import { useMoney } from '@/features/currency/money-context';
import { useTheme } from '@/hooks/use-theme';
import type { GeoPoint, Plan } from '@/types/api';

/** What the results screen still knows about the night; a saved plan doesn't keep it. */
export type SwapContext = {
  budgetPerPerson?: number;
  groupSize?: number;
  startLocation?: GeoPoint;
};

type Props = {
  plan: Plan;
  /** The stop to replace; null keeps the sheet closed. */
  stopIndex: number | null;
  context?: SwapContext;
  onChoose: (plan: Plan) => void;
  onClose: () => void;
};

type State =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; options: Plan[] };

/**
 * Swap a stop (#229): other places for one stop, each shown with what it does to the whole plan.
 * Give it a `key` per stop, so opening it for another stop starts from "loading" again.
 */
export function SwapStopSheet({ plan, stopIndex, context, onChoose, onClose }: Props) {
  const i18n = useI18n();
  const [state, setState] = useState<State>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (stopIndex === null) return;
    const controller = new AbortController();
    const {
      id,
      title,
      summary,
      items,
      estimatedCostPerPerson,
      estimatedTotalCost,
      totalDistanceKm,
    } = plan;
    swapOptions(
      {
        plan: {
          id,
          title,
          summary,
          items,
          estimatedCostPerPerson,
          estimatedTotalCost,
          totalDistanceKm,
        },
        stopIndex,
        ...context,
      },
      controller.signal,
    )
      .then(({ options }) => setState({ status: 'ready', options }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        console.warn('Could not load swap options', error);
        setState({ status: 'error', message: describeApiError(error) });
      });
    return () => controller.abort();
  }, [plan, stopIndex, context, attempt]);

  const stop = stopIndex === null ? undefined : plan.items[stopIndex];

  return (
    <Modal
      visible={stopIndex !== null}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}>
      <Screen>
        {stop && stopIndex !== null && (
          <>
            <ThemedText type="subtitle" accessibilityRole="header">
              {i18n.t('summary.swapNamed', { value: venueLabel(stop.venue) })}
            </ThemedText>
            <ThemedText themeColor="textSecondary">
              {i18n.t('swap.alternatives', {
                activity: activityName(stop.venue.category).toLowerCase(),
                time: formatTimeRange(stop.startTime, stop.endTime),
              })}
            </ThemedText>
            <Options
              state={state}
              stopIndex={stopIndex}
              plan={plan}
              onChoose={onChoose}
              onRetry={() => {
                setState({ status: 'loading' });
                setAttempt((value) => value + 1);
              }}
            />
          </>
        )}
        <Button title={i18n.t('swap.keep')} variant="secondary" onPress={onClose} />
      </Screen>
    </Modal>
  );
}

function Options({
  state,
  stopIndex,
  plan,
  onChoose,
  onRetry,
}: {
  state: State;
  stopIndex: number;
  plan: Plan;
  onChoose: (plan: Plan) => void;
  onRetry: () => void;
}) {
  const i18n = useI18n();
  const theme = useTheme();
  const { format } = useMoney();
  if (state.status === 'loading')
    return (
      <View style={styles.center} accessibilityLiveRegion="polite">
        <ActivityIndicator color={theme.tint} />
        <ThemedText type="small" themeColor="textSecondary">
          {i18n.t('swap.loading')}
        </ThemedText>
      </View>
    );
  if (state.status === 'error')
    return (
      <View style={styles.list} accessibilityLiveRegion="polite">
        <ThemedText themeColor="danger">{state.message}</ThemedText>
        <Button title={i18n.t('common.retry')} onPress={onRetry} />
      </View>
    );
  if (state.options.length === 0)
    return (
      <ThemedText themeColor="textSecondary" accessibilityLiveRegion="polite">
        {i18n.t('swap.none')}
      </ThemedText>
    );

  return (
    <View style={styles.list}>
      {state.options.map((option) => {
        const item = option.items[stopIndex];
        return (
          <Pressable
            key={item.venue.id}
            accessibilityRole="button"
            // What the options differ in is the point of choosing, so it is all in the name, not only the venue.
            accessibilityLabel={[
              i18n.t('swap.to', { value: venueLabel(item.venue) }),
              spokenRange(formatTimeRange(item.startTime, item.endTime), i18n),
              item.venue.address,
              item.estimatedCostPerPerson == null
                ? i18n.t('common.priceUnknown')
                : i18n.t('saved.estimate', { value: format(item.estimatedCostPerPerson) }),
              planChange(plan, option, format),
            ].join(', ')}
            onPress={() => onChoose(option)}
            style={({ pressed }) => [
              styles.option,
              { backgroundColor: theme.backgroundElement, opacity: pressed ? 0.7 : 1 },
            ]}>
            <ThemedText type="smallBold">{item.venue.name}</ThemedText>
            <SponsoredLabel venue={item.venue} />
            <ThemedText type="small" themeColor="textSecondary">
              {formatTimeRange(item.startTime, item.endTime)} · {item.venue.address}
            </ThemedText>
            <ThemedText type="small">
              {item.estimatedCostPerPerson == null
                ? i18n.t('common.priceUnknown')
                : i18n.t('saved.estimate', { value: format(item.estimatedCostPerPerson) })}
            </ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {planChange(plan, option, format)}
            </ThemedText>
          </Pressable>
        );
      })}
    </View>
  );
}

/**
 * "Plan: €2.50 less per person, 0.3 km more in total": what choosing this option changes. Prices go through
 * `format`, so they show in the user's currency (#317).
 */
export function planChange(
  before: Plan,
  after: Plan,
  format: (euros: number) => string = formatEuros,
): string {
  const parts: string[] = [];
  if (before.estimatedCostPerPerson != null && after.estimatedCostPerPerson != null) {
    const cost = after.estimatedCostPerPerson - before.estimatedCostPerPerson;
    parts.push(
      Math.abs(cost) < 0.005
        ? translate('swap.price')
        : translate('swap.perPerson', {
            amount: format(Math.abs(cost)),
            difference: cost < 0 ? translate('swap.less') : translate('swap.more'),
          }),
    );
  }
  const km = after.totalDistanceKm - before.totalDistanceKm;
  parts.push(
    Math.abs(km) < 0.05
      ? translate('swap.distance')
      : translate('swap.total', {
          distance: Math.abs(km).toLocaleString(getI18n().locale, {
            minimumFractionDigits: 1,
            maximumFractionDigits: 1,
          }),
          difference: km < 0 ? translate('swap.less') : translate('swap.more'),
        }),
  );
  return translate('swap.plan', { value: parts.join(', ') });
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', gap: Spacing.two, paddingVertical: Spacing.four },
  list: { gap: Spacing.two },
  option: { borderRadius: 12, gap: Spacing.half, padding: Spacing.three },
});
