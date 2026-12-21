import { useI18n } from '@/i18n';
import { Linking, Platform, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { formatTime } from '@/components/form/format-time';
import { Spacing } from '@/constants/theme';
import { SponsoredLabel, venueLabel } from '@/features/plans/sponsored-label';
import { WeatherLine } from '@/features/plans/weather-line';
import { activityName, formatDistance, walkingDirectionsUrl } from '@/features/plans/format';
import {
  formatCountdown,
  nightMoment,
  type NightMoment,
  type Stop,
} from '@/features/tonight/night';
import { NightMap } from '@/features/tonight/night-map';
import { NightProgress } from '@/features/tonight/night-progress';
import { ReminderSwitch } from '@/features/tonight/reminder-switch';
import { VenuePhoto } from '@/features/venues/venue-photo';
import type { SavedPlan } from '@/storage/saved-plans';

/**
 * Tonight mode (#228): where you should be now, what's next and how long until then. Shown on its own screen and, on the day of a
 * plan, on the main screen (#407).
 */
export function TonightView({ plan, now }: { plan: SavedPlan; now: Date }) {
  const moment = nightMoment(plan, now);
  return (
    <>
      <ThemedText type="subtitle" accessibilityRole="header">
        {plan.title}
      </ThemedText>
      <WeatherLine plan={plan} />
      <MomentCard moment={moment} />
      <NightProgress plan={plan} moment={moment} now={now} />
      {moment.phase !== 'over' && (
        <NightMap
          stops={plan.items}
          activeIndex={activeStopIndex(moment)}
          headingIndex={headingIndex(moment)}
          nextIndex={nextAfterCurrent(moment)}
        />
      )}
      <ReminderSwitch plan={plan} now={now} />
      {moment.phase !== 'over' && <StopList stops={plan.items} moment={moment} />}
    </>
  );
}

/** The stop to point out on the map: the one the person is at, or the one they head to. */
function activeStopIndex(moment: NightMoment) {
  if (moment.phase === 'at') return moment.current.index;
  return 'next' in moment ? moment.next.index : undefined;
}

/** The stop the person is on the way to: before the night, or between two stops. None while at a stop. */
function headingIndex(moment: NightMoment) {
  return moment.phase === 'before' || moment.phase === 'between' ? moment.next.index : undefined;
}

/** The stop that comes after the one the person is at, if they are at one. */
function nextAfterCurrent(moment: NightMoment) {
  return moment.phase === 'at' ? moment.next?.index : undefined;
}

function MomentCard({ moment }: { moment: NightMoment }) {
  const i18n = useI18n();
  if (moment.phase === 'over')
    return (
      <ThemedView type="backgroundElement" style={styles.card}>
        <ThemedText type="title" style={styles.big} accessibilityRole="header">
          {i18n.t('tonight.done')}
        </ThemedText>
        <ThemedText themeColor="textSecondary">{i18n.t('tonight.safe')}</ThemedText>
      </ThemedView>
    );

  if (moment.phase === 'at')
    return (
      <>
        <ThemedView type="backgroundElement" style={styles.card}>
          <ThemedText type="small" themeColor="textSecondary">
            {i18n.t('tonight.current')}
          </ThemedText>
          <StopTitle stop={moment.current} />
          {/* Not a live region: the time left changes every minute, and a reader would speak it every time. */}
          <ThemedText>
            {i18n.t('tonight.until', {
              time: formatTime(new Date(moment.current.item.endTime)),
              remaining: formatCountdown(moment.endsInMs),
            })}
          </ThemedText>
          {!moment.next && <Directions stop={moment.current} />}
        </ThemedView>
        {moment.next && (
          <ThemedView type="backgroundElement" style={styles.card}>
            <ThemedText type="small" themeColor="textSecondary">
              {i18n.t('common.next')}
            </ThemedText>
            <StopTitle stop={moment.next} />
            <ThemedText>
              {i18n.t('tonight.at', {
                time: formatTime(new Date(moment.next.item.startTime)),
                distance:
                  moment.next.item.distanceKm > 0
                    ? i18n.t('tonight.away', {
                        distance: formatDistance(moment.next.item.distanceKm),
                      })
                    : '',
              })}
            </ThemedText>
            <Directions stop={moment.next} />
          </ThemedView>
        )}
      </>
    );

  return (
    <ThemedView type="backgroundElement" style={styles.card}>
      <ThemedText type="small" themeColor="textSecondary">
        {moment.phase === 'before' ? i18n.t('tonight.first') : i18n.t('tonight.next')}
      </ThemedText>
      <StopTitle stop={moment.next} />
      <ThemedText type="title" style={styles.big}>
        {i18n.t('tonight.in', { value: formatCountdown(moment.startsInMs) })}
      </ThemedText>
      <ThemedText themeColor="textSecondary">
        {i18n.t('tonight.start', { value: formatTime(new Date(moment.next.item.startTime)) })}
      </ThemedText>
      <Directions stop={moment.next} />
    </ThemedView>
  );
}

function StopTitle({ stop }: { stop: Stop }) {
  const { venue } = stop.item;
  return (
    <View style={styles.stopTitle}>
      <VenuePhoto venueId={venue.id} name={venue.name} category={venue.category} size="banner" />
      <ThemedText type="subtitle" accessibilityRole="header">
        {venue.name}
      </ThemedText>
      <SponsoredLabel venue={venue} />
      <ThemedText type="small" themeColor="textSecondary">
        {activityName(venue.category)} · {venue.address}
      </ThemedText>
    </View>
  );
}

function Directions({ stop }: { stop: Stop }) {
  const i18n = useI18n();
  const { venue } = stop.item;
  return (
    <Button
      title={i18n.t('tonight.walk')}
      icon="walk"
      accessibilityLabel={i18n.t('tonight.walkTo', { value: venue.name })}
      onPress={() =>
        void Linking.openURL(walkingDirectionsUrl(venue.latitude, venue.longitude, Platform.OS))
      }
    />
  );
}

/** Every stop of the night, marked done, now or next. */
function StopList({ stops, moment }: { stops: SavedPlan['items']; moment: NightMoment }) {
  const i18n = useI18n();
  const currentIndex = moment.phase === 'at' ? moment.current.index : -1;
  const nextIndex =
    moment.phase === 'at' ? (moment.next?.index ?? -1) : 'next' in moment ? moment.next.index : -1;
  const firstNotDone = currentIndex >= 0 ? currentIndex : nextIndex;

  return (
    <View style={styles.list} testID="stop-list" accessibilityRole="list">
      {stops.map((item, index) => {
        const label =
          index === currentIndex
            ? i18n.t('tonight.now')
            : index === nextIndex
              ? i18n.t('common.next')
              : index < firstNotDone
                ? i18n.t('common.done')
                : i18n.t('tonight.later');
        return (
          // One stop for the reader: "20:00, Bar X, next", not the time, the name and the word on their own.
          <View
            key={`${item.venue.id}-${item.startTime}`}
            style={styles.listRow}
            accessible
            accessibilityLabel={`${formatTime(new Date(item.startTime))}, ${venueLabel(item.venue)}, ${label.toLowerCase()}`}>
            <ThemedText type="smallBold" style={styles.listTime}>
              {formatTime(new Date(item.startTime))}
            </ThemedText>
            <ThemedText
              type="small"
              style={styles.listName}
              themeColor={index < firstNotDone ? 'textSecondary' : undefined}>
              {venueLabel(item.venue)}
            </ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {label}
            </ThemedText>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 16, gap: Spacing.two, padding: Spacing.four },
  // The display style's line is shorter than its letters, which cuts off the tops of the big capitals on iPhone.
  big: { lineHeight: 58, paddingTop: Spacing.one },
  stopTitle: { gap: Spacing.one },
  list: { gap: Spacing.two },
  listRow: { flexDirection: 'row', alignItems: 'baseline', gap: Spacing.three },
  // A minimum, not a width: with a larger system font the time needs more room than 48.
  listTime: { minWidth: 48, flexShrink: 0 },
  listName: { flex: 1 },
});
