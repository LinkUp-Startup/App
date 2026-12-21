import { translate, useI18n } from '@/i18n';
import { useRef, useState, type ReactNode } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';

import { Card } from '@/components/card';
import { Icon } from '@/components/icon';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import {
  activityName,
  formatDistance,
  formatTimeRange,
  planDurationHours,
  spokenRange,
} from '@/features/plans/format';
import { useMoney } from '@/features/currency/money-context';
import { SponsoredLabel, venueLabel } from '@/features/plans/sponsored-label';
import { WeatherLine } from '@/features/plans/weather-line';
import { VenuePhoto } from '@/features/venues/venue-photo';
import { VenueSheet } from '@/features/venues/venue-sheet';
import { useTheme } from '@/hooks/use-theme';
import type { Plan, PlanItem } from '@/types/api';

type PlanCardProps = {
  plan: Plan;
  /** Actions under the stops, e.g. a save button. */
  footer?: ReactNode;
  /** Shows a "Swap" button on every stop (#229). */
  onSwapStop?: (index: number) => void;
};

/**
 * A plan with its stops in order: times, venue, price and the distance from the previous stop.
 * Tapping a stop opens its venue details (#372).
 */
export function PlanCard({ plan, footer, onSwapStop }: PlanCardProps) {
  const theme = useTheme();
  const [openStop, setOpenStop] = useState<number | null>(null);
  // Swap from the venue sheet: on iOS one sheet can't open while another is still sliding away, so the swap sheet
  // opens once the venue sheet is gone (onDismiss, iOS only). Android has no such limit.
  const pendingSwap = useRef<number | null>(null);
  const runPendingSwap = () => {
    const index = pendingSwap.current;
    pendingSwap.current = null;
    if (index !== null) onSwapStop?.(index);
  };
  const swapFromSheet = () => {
    pendingSwap.current = openStop;
    setOpenStop(null);
    if (Platform.OS !== 'ios') runPendingSwap();
  };

  return (
    <Card style={styles.card}>
      {/* A coral edge across the top, like the tickets on the website. */}
      <View style={[styles.accent, { backgroundColor: theme.tint }]} />
      <View style={styles.header}>
        <ThemedText type="subtitle" accessibilityRole="header">
          {plan.title}
        </ThemedText>
        <WeatherLine plan={plan} />
        {plan.summary ? (
          <ThemedText type="small" themeColor="textSecondary">
            {plan.summary}
          </ThemedText>
        ) : null}
      </View>

      <SummaryStrip plan={plan} />

      <Totals plan={plan} />

      <View>
        {plan.items.map((item, index) => (
          <Stop
            key={`${item.venue.id}-${item.startTime}`}
            item={item}
            number={index + 1}
            last={index === plan.items.length - 1}
            onSwap={onSwapStop && (() => onSwapStop(index))}
            onOpen={() => setOpenStop(index)}
          />
        ))}
      </View>

      {footer}

      <VenueSheet
        stop={openStop === null ? null : (plan.items[openStop] ?? null)}
        onSwap={onSwapStop && swapFromSheet}
        onClose={() => setOpenStop(null)}
        onDismiss={runPendingSwap}
      />
    </Card>
  );
}

/** How long the night is, how many stops, how far in total: one strip with a dot between each. */
export function SummaryStrip({ plan }: { plan: Plan }) {
  const theme = useTheme();
  const i18n = useI18n();
  const hours = planDurationHours(plan);
  const stops = i18n.t('summary.stops', { count: plan.items.length });
  const distance = formatDistance(plan.totalDistanceKm, i18n.locale);
  const hoursText =
    hours === undefined
      ? undefined
      : i18n.t('summary.hours', { count: hours, value: hours.toLocaleString(i18n.locale) });
  const dot = (
    <ThemedText type="label" themeColor="textSecondary">
      •
    </ThemedText>
  );

  return (
    // One element for a reader: "6 h, 3 stops, 2.1 km total", not three stops with a "bullet" between them.
    <View
      accessible
      accessibilityLabel={[hoursText, stops, i18n.t('summary.totalDistance', { distance })]
        .filter((part) => part)
        .join(', ')}
      style={[styles.strip, { backgroundColor: theme.inputFill }]}>
      {hours !== undefined && (
        <>
          <View style={styles.stat}>
            <Icon name="time-outline" size={16} color="accent" />
            <ThemedText type="label">
              {i18n.t('summary.hours', { count: hours, value: hours.toLocaleString(i18n.locale) })}
            </ThemedText>
          </View>
          {dot}
        </>
      )}
      <View style={styles.stat}>
        <Icon name="location-outline" size={16} color="tint" />
        <ThemedText type="label">{stops}</ThemedText>
      </View>
      {dot}
      <View style={styles.stat}>
        <Icon name="walk" size={16} color="highlight" />
        <ThemedText type="label">{i18n.t('summary.totalDistance', { distance })}</ThemedText>
      </View>
    </View>
  );
}

/** The group total in purple and the price per person in cyan, side by side in a dark inset box. */
function Totals({ plan }: { plan: Plan }) {
  const i18n = useI18n();
  const theme = useTheme();
  const { format } = useMoney();

  return (
    <View style={[styles.totals, { backgroundColor: theme.background }]}>
      {/* Each is one text, so a screen reader reads it as a sentence; the amount is emphasised inside it. */}
      <ThemedText type="micro" themeColor="textSecondary" style={styles.total}>
        {i18n.t('summary.total')}
        <ThemedText type="heading" style={{ color: theme.tint }}>
          {plan.estimatedTotalCost == null
            ? i18n.t('summary.unavailable')
            : format(plan.estimatedTotalCost)}
        </ThemedText>
      </ThemedText>
      <ThemedText type="micro" themeColor="textSecondary" style={styles.perPerson}>
        {i18n.t('summary.perPerson')}
        <ThemedText type="smallBold" style={{ color: theme.accent }}>
          {plan.estimatedCostPerPerson == null
            ? i18n.t('common.unknownPrice')
            : format(plan.estimatedCostPerPerson)}
        </ThemedText>
      </ThemedText>
    </View>
  );
}

type StopProps = {
  item: PlanItem;
  number: number;
  last: boolean;
  /** Swaps this stop for another venue (#229). */
  onSwap?: () => void;
  /** Opens the venue details (#372). */
  onOpen: () => void;
};

function Stop({ item, number, last, onSwap, onOpen }: StopProps) {
  const i18n = useI18n();
  const theme = useTheme();
  const { format } = useMoney();
  const time = formatTimeRange(item.startTime, item.endTime);
  const price =
    item.estimatedCostPerPerson == null
      ? i18n.t('common.priceUnknown')
      : i18n.t('saved.estimate', { value: format(item.estimatedCostPerPerson) });
  const leg = legLabel(item, number);

  return (
    <View style={styles.stop}>
      {/* The details are one group for a screen reader; the Swap button is its own control beside them. */}
      <Pressable
        style={({ pressed }) => [styles.stopDetails, { opacity: pressed ? 0.7 : 1 }]}
        accessibilityRole="button"
        accessibilityHint={i18n.t('summary.detailsHint')}
        onPress={onOpen}
        // The label replaces the text inside, so it has to hold all of it: the address and the walk too.
        accessibilityLabel={[
          i18n.t('summary.stop', {
            number: number,
            venue: venueLabel(item.venue),
            activity: activityName(item.venue.category),
            time: spokenRange(time, i18n),
            price: price,
          }),
          item.venue.address,
          leg,
        ]
          .filter((part) => part)
          .join(', ')}>
        <View style={styles.spine} importantForAccessibility="no-hide-descendants">
          <View
            style={[styles.number, { backgroundColor: theme.inputFill, borderColor: theme.tint }]}>
            <ThemedText type="label" style={{ color: theme.tint }}>
              {number}
            </ThemedText>
          </View>
          {/* Route spine down to the next stop. */}
          {!last && <View style={[styles.line, { backgroundColor: theme.border }]} />}
        </View>
        <View style={[styles.stopText, !last && styles.stopGap]}>
          <View style={styles.stopTitle}>
            <ThemedText type="smallBold" style={styles.venue}>
              {item.venue.name}
            </ThemedText>
            {/* The time range in the cyan of a live waypoint. */}
            <ThemedText type="label" style={{ color: theme.accent }}>
              {time.replace('-', ' – ')}
            </ThemedText>
          </View>
          <SponsoredLabel venue={item.venue} />
          <ThemedText type="small" themeColor="textSecondary">
            {activityName(item.venue.category)} · {item.venue.address}
          </ThemedText>
          <ThemedText type="small">{price}</ThemedText>
          {/* Shows the stop opens its venue (#372); the whole stop is the button. */}
          <View style={styles.details} importantForAccessibility="no-hide-descendants">
            <ThemedText type="label" themeColor="tint" style={styles.wrapText}>
              {i18n.t('summary.details')}
            </ThemedText>
            <Icon name="chevron-forward" size={14} color="tint" />
          </View>
          {leg !== '' && (
            <View style={[styles.leg, { backgroundColor: theme.inputFill }]}>
              <Icon name="walk" size={14} color="textSecondary" />
              <ThemedText type="caption" themeColor="textSecondary" style={styles.wrapText}>
                {leg}
              </ThemedText>
            </View>
          )}
        </View>
        {/* The label above already names the venue, so the picture is left out for a screen reader (#412). */}
        <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
          <VenuePhoto
            venueId={item.venue.id}
            name={item.venue.name}
            category={item.venue.category}
            size="thumbnail"
          />
        </View>
      </Pressable>
      {onSwap && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={i18n.t('summary.swapNamed', { value: item.venue.name })}
          // The pill is about 24px tall: more room above and below makes the touch area 48px.
          hitSlop={{ top: 12, bottom: 12, left: 8, right: 8 }}
          onPress={onSwap}
          style={({ pressed }) => [
            styles.swap,
            { backgroundColor: theme.inputFill, opacity: pressed ? 0.7 : 1 },
          ]}>
          <Icon name="swap-horizontal" size={14} color="tint" />
          <ThemedText type="label" themeColor="tint" style={styles.wrapText}>
            {i18n.t('summary.swap')}
          </ThemedText>
        </Pressable>
      )}
    </View>
  );
}

/** The way to this stop: from the previous stop, or from the start point for the first one (#56). */
function legLabel(item: PlanItem, number: number) {
  if (number > 1)
    return translate('summary.previous', { distance: formatDistance(item.distanceKm) });
  // Without a start point the API sends 0 for the first stop: there is no walk to show.
  return item.distanceKm > 0
    ? translate('summary.start', { distance: formatDistance(item.distanceKm) })
    : '';
}

const styles = StyleSheet.create({
  card: {
    gap: Spacing.three,
    overflow: 'hidden',
  },
  accent: {
    height: 4,
    left: 0,
    position: 'absolute',
    right: 0,
    top: 0,
  },
  header: {
    gap: Spacing.one,
    // Clear of the accent line.
    marginTop: Spacing.one,
  },
  strip: {
    alignItems: 'center',
    borderRadius: Radius.default,
    columnGap: Spacing.three,
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.two,
    rowGap: Spacing.one,
  },
  stat: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: Spacing.one,
  },
  totals: {
    alignItems: 'center',
    borderRadius: Radius.default,
    flexDirection: 'row',
    gap: Spacing.three,
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.three,
    paddingVertical: 10,
  },
  total: {
    flexShrink: 1,
  },
  perPerson: {
    flexShrink: 1,
    textAlign: 'right',
  },
  stop: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    gap: Spacing.two,
  },
  stopDetails: {
    flex: 1,
    flexDirection: 'row',
    gap: Spacing.three,
  },
  swap: {
    alignItems: 'center',
    borderRadius: Radius.full,
    flexDirection: 'row',
    gap: Spacing.one,
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.one,
  },
  spine: {
    alignItems: 'center',
    width: 28,
  },
  number: {
    alignItems: 'center',
    borderRadius: Radius.full,
    borderWidth: 2,
    height: 28,
    justifyContent: 'center',
    width: 28,
  },
  line: {
    flex: 1,
    marginVertical: Spacing.one,
    width: 2,
  },
  wrapText: { flexShrink: 1 },
  stopText: {
    flex: 1,
    gap: Spacing.half,
  },
  stopGap: {
    paddingBottom: Spacing.three,
  },
  stopTitle: {
    alignItems: 'baseline',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
    justifyContent: 'space-between',
  },
  venue: {
    flexShrink: 1,
  },
  details: {
    alignItems: 'center',
    alignSelf: 'flex-start',
    flexDirection: 'row',
    gap: Spacing.half,
    marginTop: Spacing.half,
  },
  leg: {
    maxWidth: '100%',
    alignItems: 'center',
    alignSelf: 'flex-start',
    borderRadius: Radius.full,
    flexDirection: 'row',
    gap: Spacing.one,
    marginTop: Spacing.one,
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.half,
  },
});
