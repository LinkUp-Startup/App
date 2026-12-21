import { useI18n } from '@/i18n';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Linking, Modal, StyleSheet, View } from 'react-native';

import { describeApiError } from '@/api/errors';
import { getVenue } from '@/api/venues';
import { Button } from '@/components/button';
import { Pill } from '@/components/pill';
import { Screen } from '@/components/screen';
import { SectionHeader } from '@/components/section-header';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { useMoney } from '@/features/currency/money-context';
import { activityName, directionsUrl, formatTimeRange, spokenRange } from '@/features/plans/format';
import { SponsoredLabel } from '@/features/plans/sponsored-label';
import { VenueMap } from '@/features/venues/venue-map';
import { VenuePhoto } from '@/features/venues/venue-photo';
import { openingWeek, priceLevelLabel, venueFacts } from '@/features/venues/venue-info';
import { useTheme } from '@/hooks/use-theme';
import type { PlanItem, VenueDetails } from '@/types/api';

type Props = {
  /** The stop whose venue to show; null keeps the sheet closed. */
  stop: PlanItem | null;
  /** Shows a Swap button that swaps this stop for another place (#229). */
  onSwap?: () => void;
  onClose: () => void;
  /** iOS only: after the sheet has slid away, so another sheet can open. */
  onDismiss?: () => void;
  /** Today, for highlighting it in the opening hours. Tests pass a fixed date. */
  now?: Date;
};

type State =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; venue: VenueDetails };

/**
 * Venue details (#372): opening hours, price level, address, a map and a button to swap the stop.
 * The sheet stays mounted, so iOS can slide it away and call onDismiss; its content starts over for each stop.
 */
export function VenueSheet({ stop, onSwap, onClose, onDismiss, now }: Props) {
  const i18n = useI18n();
  // Keeps showing the last stop while the sheet slides away, instead of an empty sheet.
  const [shown, setShown] = useState(stop);
  if (stop !== null && stop !== shown) setShown(stop);

  return (
    <Modal
      testID="venue-sheet"
      visible={stop !== null}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
      onDismiss={onDismiss}>
      <Screen>
        {shown && (
          <VenueContent
            key={`${shown.venue.id}-${shown.startTime}`}
            stop={shown}
            onSwap={onSwap}
            now={now ?? new Date()}
          />
        )}
        <Button title={i18n.t('common.close')} variant="secondary" onPress={onClose} />
      </Screen>
    </Modal>
  );
}

function VenueContent({ stop, onSwap, now }: { stop: PlanItem; onSwap?: () => void; now: Date }) {
  const i18n = useI18n();
  const [state, setState] = useState<State>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const venueId = stop.venue.id;

  useEffect(() => {
    const controller = new AbortController();
    getVenue(venueId, controller.signal)
      .then((venue) => setState({ status: 'ready', venue }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        console.warn('Could not load the venue', error);
        setState({ status: 'error', message: describeApiError(error) });
      });
    return () => controller.abort();
  }, [venueId, attempt]);

  return (
    <>
      <View style={styles.header}>
        <ThemedText type="subtitle" accessibilityRole="header">
          {stop.venue.name}
        </ThemedText>
        <SponsoredLabel venue={stop.venue} />
        <ThemedText type="small" themeColor="textSecondary">
          {i18n.t('venue.plan', {
            activity: activityName(stop.venue.category),
            time: formatTimeRange(stop.startTime, stop.endTime).replace('-', ' – '),
          })}
        </ThemedText>
      </View>
      <VenuePhoto
        venueId={venueId}
        name={stop.venue.name}
        category={stop.venue.category}
        size="banner"
      />
      <Details
        state={state}
        stop={stop}
        now={now}
        onRetry={() => {
          setState({ status: 'loading' });
          setAttempt((value) => value + 1);
        }}
      />
      {onSwap && <Button title={i18n.t('venue.swap')} icon="swap-horizontal" onPress={onSwap} />}
    </>
  );
}

function Details({
  state,
  stop,
  now,
  onRetry,
}: {
  state: State;
  stop: PlanItem;
  now: Date;
  onRetry: () => void;
}) {
  const i18n = useI18n();
  const theme = useTheme();
  const { format } = useMoney();
  const { venue } = stop;

  if (state.status === 'loading')
    return (
      <View style={styles.center} accessibilityLiveRegion="polite">
        <ActivityIndicator color={theme.tint} />
        <ThemedText type="small" themeColor="textSecondary">
          {i18n.t('venue.loading')}
        </ThemedText>
      </View>
    );
  if (state.status === 'error')
    return (
      <View style={styles.section} accessibilityLiveRegion="polite">
        <ThemedText themeColor="danger">{state.message}</ThemedText>
        <Button title={i18n.t('common.retry')} onPress={onRetry} />
      </View>
    );

  const details = state.venue;
  const levelNumber = details.priceLevel ?? venue.priceLevel;
  const level = priceLevelLabel(levelNumber);
  const facts = venueFacts(details);

  return (
    <>
      <View style={styles.section}>
        <SectionHeader title={i18n.t('venue.where')} icon="location-outline" />
        <VenueMap name={venue.name} latitude={venue.latitude} longitude={venue.longitude} />
        <ThemedText>{details.address}</ThemedText>
        <Button
          title={i18n.t('venue.directions')}
          variant="secondary"
          icon="navigate-outline"
          accessibilityLabel={i18n.t('venue.directionsTo', { value: venue.name })}
          onPress={() => void Linking.openURL(directionsUrl(venue.latitude, venue.longitude))}
        />
      </View>

      <View style={styles.section}>
        <SectionHeader title={i18n.t('venue.hours')} icon="time-outline" />
        {details.openingHours.length === 0 ? (
          <ThemedText themeColor="textSecondary">{i18n.t('venue.unknown')}</ThemedText>
        ) : (
          <View style={[styles.hours, { backgroundColor: theme.inputFill }]}>
            {openingWeek(details.openingHours, now).map((row) => (
              <View
                key={row.day}
                style={styles.hourRow}
                accessible
                // "18:00 to 03:00": readers say a dash between times in different ways, or not at all.
                accessibilityLabel={`${row.name}${row.today ? i18n.t('venue.today') : ''}: ${spokenRange(row.hours, i18n)}`}>
                <ThemedText type={row.today ? 'smallBold' : 'small'}>
                  {row.name}
                  {row.today ? i18n.t('venue.todayLabel') : ''}
                </ThemedText>
                <ThemedText
                  type={row.today ? 'smallBold' : 'small'}
                  themeColor={
                    !details.openingHours.some((slot) => slot.day === row.day)
                      ? 'textSecondary'
                      : undefined
                  }>
                  {row.hours}
                </ThemedText>
              </View>
            ))}
          </View>
        )}
      </View>

      <View style={styles.section}>
        <SectionHeader title={i18n.t('venue.price')} icon="wallet-outline" />
        {level && (
          <ThemedText accessibilityLabel={i18n.t('venue.level', { value: levelNumber })}>
            <ThemedText type="smallBold" themeColor="tint">
              {level}
            </ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {' '}
              {i18n.t('venue.scale')}
            </ThemedText>
          </ThemedText>
        )}
        <ThemedText type="small">
          {stop.estimatedCostPerPerson == null
            ? i18n.t('common.priceUnknown')
            : i18n.t('venue.estimate', { value: format(stop.estimatedCostPerPerson) })}
        </ThemedText>
        {details.entranceType === 'free' && (
          <ThemedText type="small" themeColor="textSecondary">
            {i18n.t('venue.free')}
          </ThemedText>
        )}
        {details.entranceType !== 'free' && details.entranceFee != null && (
          <ThemedText type="small" themeColor="textSecondary">
            {i18n.t('venue.entrance', { value: format(details.entranceFee) })}
          </ThemedText>
        )}
      </View>

      {facts.length > 0 && (
        <View style={styles.section}>
          <SectionHeader title={i18n.t('venue.facts')} icon="information-circle-outline" />
          <View style={styles.facts}>
            {facts.map((fact) => (
              <Pill key={fact} label={fact} tone="accent" />
            ))}
          </View>
        </View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  header: { gap: Spacing.half },
  center: { alignItems: 'center', gap: Spacing.two, paddingVertical: Spacing.four },
  section: { gap: Spacing.two },
  hours: { borderRadius: Radius.md, gap: Spacing.one, padding: Spacing.three },
  hourRow: { flexWrap: 'wrap', flexDirection: 'row', justifyContent: 'space-between' },
  facts: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
});
