import { translate, getI18n, useI18n } from '@/i18n';
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { CheckboxList } from '@/components/form/checkbox-list';
import { ChipGroup } from '@/components/form/chip-group';
import { Stepper } from '@/components/form/stepper';
import { TextField } from '@/components/form/text-field';
import { TimeField } from '@/components/form/time-field';
import { Icon } from '@/components/icon';
import { Screen } from '@/components/screen';
import { SectionHeader } from '@/components/section-header';
import { ThemedText } from '@/components/themed-text';
import { MinTapTarget, Radius, Spacing } from '@/constants/theme';
import {
  optionLabels,
  ActivityLabels,
  Limits,
  resolveEndTime,
  TransportLabels,
} from '@/features/preferences/form';
import { useAuth } from '@/features/auth/auth-context';
import { AdvancedFiltersField } from '@/features/preferences/advanced-filters-field';
import { StartLocationField } from '@/features/preferences/start-location-field';
import { toggle, usePreferencesForm } from '@/features/preferences/use-preferences-form';
import { usePlanPrefill } from '@/features/preferences/use-plan-prefill';
import { useAnnounce } from '@/hooks/use-announce';
import { useTheme } from '@/hooks/use-theme';
import type { NightPreferences, Transport } from '@/types/api';

// Walking and bike first, as in the design; the object's key order is the order on screen.
const TransportOptions: Record<Transport, string> = {
  walking: TransportLabels.walking,
  bike: TransportLabels.bike,
  publicTransport: TransportLabels.publicTransport,
  taxi: TransportLabels.taxi,
  car: TransportLabels.car,
};

const TransportIcons = {
  walking: 'walk',
  bike: 'bicycle',
  publicTransport: 'bus',
  taxi: 'car-sport',
  car: 'car',
} as const;

type PlanFormProps = {
  accessToken: string | null;
  title: string;
  intro: string;
  submitLabel: string;
  /** Called with the request once the form is valid. */
  onSubmit: (preferences: NightPreferences) => void;
  /** A group's member count: shown instead of the group size stepper, and always sent as the group size. */
  groupSize?: number;
  /** Shown above the form, e.g. a card asking about last night. */
  banner?: ReactNode;
  /** Shown under the submit button. */
  children?: ReactNode;
};

/** "7 hours total", from the chosen start to the end (which may be after midnight). */
function totalHours(start: Date, end: Date) {
  const hours = (resolveEndTime(start, end).getTime() - start.getTime()) / (60 * 60 * 1000);
  const rounded = Math.round(hours * 10) / 10;
  return translate('planner.duration', {
    hours: rounded.toLocaleString(getI18n().locale),
    count: rounded,
  });
}

/** "Lleida · Tonight": the city with an amber pin, and a cyan dot for tonight. */
function LocationPill() {
  const i18n = useI18n();
  const theme = useTheme();

  return (
    <View
      accessible
      accessibilityLabel={`Lleida, ${i18n.t('navigation.tonight')}`}
      style={[styles.locationPill, { backgroundColor: theme.inputFill }]}>
      <Icon name="location" size={16} color="highlight" />
      <ThemedText type="label">Lleida</ThemedText>
      <View style={[styles.dot, { backgroundColor: theme.accent }]} />
      <ThemedText type="label" style={{ color: theme.accent }}>
        {i18n.t('navigation.tonight')}
      </ThemedText>
    </View>
  );
}

function FieldError({ message }: { message?: string }) {
  useAnnounce(message);
  return message ? (
    <ThemedText type="small" themeColor="danger" accessibilityLiveRegion="polite">
      {message}
    </ThemedText>
  ) : null;
}

function people(n: number) {
  return translate('common.people', { count: n });
}

/** The night preferences form, prefilled with the saved defaults. Used for solo plans and group plans. */
export function PlanForm({
  accessToken,
  title,
  intro,
  submitLabel,
  onSubmit,
  groupSize,
  banner,
  children,
}: PlanFormProps) {
  const i18n = useI18n();
  const { form, errors, setField, submit, applyDefaults, hasDraft } = usePreferencesForm();
  const { loading, message } = usePlanPrefill(accessToken, applyDefaults, hasDraft);
  const theme = useTheme();
  const hasErrors = Object.keys(errors).length > 0;
  useAnnounce(hasErrors ? i18n.t('planner.fix') : undefined);
  // The optional notes start folded away, unless there is something in them or something wrong with them.
  const [notesOpen, setNotesOpen] = useState(form.notes !== '');
  const showNotes = notesOpen || !!errors.notes || form.notes !== '';

  const { user } = useAuth();
  const isPremium = user?.isPremium === true;

  // A group's size is its member count, whatever the form or the saved defaults say. Filters are only sent for
  // premium accounts, in case premium ran out while some were on.
  const onPress = () =>
    submit(({ filters, ...preferences }) =>
      onSubmit({
        ...preferences,
        ...(groupSize !== undefined && { groupSize }),
        ...(isPremium && filters && { filters }),
      }),
    );

  return (
    <Screen gap={Spacing.four}>
      {banner}
      <View style={styles.header}>
        <LocationPill />
        <ThemedText type="subtitle" accessibilityRole="header">
          {title}
        </ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {intro}
        </ThemedText>
        <ThemedText type="caption" themeColor="textSecondary">
          {i18n.t('planner.hint')}
        </ThemedText>
      </View>
      {loading && (
        <ThemedText type="small" accessibilityLiveRegion="polite">
          {i18n.t('planner.loading')}
        </ThemedText>
      )}
      {message !== '' && (
        <ThemedText type="small" themeColor="textSecondary" accessibilityLiveRegion="polite">
          {message}
        </ThemedText>
      )}

      <View style={styles.section}>
        <SectionHeader
          title={i18n.t('planner.activities')}
          icon="ticket-outline"
          right={i18n.t('planner.choose')}
        />
        <ChipGroup
          options={optionLabels(ActivityLabels, i18n)}
          selected={form.activities}
          onToggle={(activity) => setField('activities', toggle(form.activities, activity))}
          invalid={!!errors.activities}
        />
        <FieldError message={errors.activities} />
      </View>

      <View style={styles.cardRow}>
        <Card style={styles.cardColumn}>
          <SectionHeader
            title={i18n.t('defaults.budget')}
            icon="wallet-outline"
            iconColor="highlight"
            size="small"
          />
          <TextField
            accessibilityLabel={i18n.t('planner.budget')}
            prefix="€"
            value={form.budget}
            onChangeText={(budget) => setField('budget', budget)}
            keyboardType="decimal-pad"
            placeholder="30"
            invalid={!!errors.budget}
          />
          <FieldError message={errors.budget} />
        </Card>
        <Card style={styles.cardColumn}>
          <SectionHeader
            title={i18n.t('defaults.groupSize')}
            icon="people-outline"
            iconColor="accent"
            size="small"
          />
          {groupSize === undefined ? (
            <>
              <Stepper
                label={i18n.t('defaults.groupSize')}
                size="large"
                value={form.groupSize}
                onChange={(size) => setField('groupSize', size)}
                min={Limits.groupSize.min}
                max={Limits.groupSize.max}
                format={people}
              />
              <FieldError message={errors.groupSize} />
            </>
          ) : (
            <>
              <ThemedText type="value">{people(groupSize)}</ThemedText>
              <ThemedText type="caption" themeColor="textSecondary">
                {i18n.t('planner.group')}
              </ThemedText>
            </>
          )}
        </Card>
      </View>

      <Card>
        <SectionHeader
          title={i18n.t('planner.window')}
          icon="time-outline"
          iconColor="highlight"
          right={totalHours(form.startTime, form.endTime)}
        />
        <View style={styles.row}>
          <View style={styles.column}>
            <TimeField
              caption={i18n.t('planner.from')}
              icon="wine-outline"
              iconColor="tint"
              label={i18n.t('planner.startTime')}
              value={form.startTime}
              onChange={(startTime) => setField('startTime', startTime)}
            />
          </View>
          <View style={styles.column}>
            <TimeField
              caption={i18n.t('planner.until')}
              icon="partly-sunny-outline"
              iconColor="accent"
              label={i18n.t('planner.endTime')}
              value={form.endTime}
              onChange={(endTime) => setField('endTime', endTime)}
              invalid={!!errors.endTime}
            />
          </View>
        </View>
        <FieldError message={errors.endTime} />
      </Card>

      <Card style={styles.roomy}>
        <SectionHeader
          title={i18n.t('planner.radius')}
          icon="locate-outline"
          iconColor="accent"
          right={
            <Stepper
              label={i18n.t('defaults.distance')}
              size="compact"
              value={form.maxDistanceKm}
              onChange={(km) => setField('maxDistanceKm', km)}
              min={Limits.maxDistanceKm.min}
              max={Limits.maxDistanceKm.max}
              step={Limits.maxDistanceKm.step}
              format={(km) => `${km.toLocaleString(i18n.locale)} km`}
            />
          }
        />
        <FieldError message={errors.maxDistanceKm} />
        <StartLocationField
          value={form.startLocation}
          onChange={(point) => setField('startLocation', point)}
          radiusKm={form.maxDistanceKm}
        />
      </Card>

      <Card>
        <SectionHeader
          title={i18n.t('planner.transport')}
          icon="bus-outline"
          right={i18n.t('planner.select')}
        />
        <CheckboxList
          grid
          options={optionLabels(TransportOptions, i18n)}
          icons={TransportIcons}
          selected={form.transport}
          onToggle={(transport) => setField('transport', toggle(form.transport, transport))}
          invalid={!!errors.transport}
        />
        <FieldError message={errors.transport} />
      </Card>

      <AdvancedFiltersField
        value={form.filters}
        onChange={(filters) => setField('filters', filters)}
        isPremium={isPremium}
        signedIn={!!user}
      />

      <Card>
        <Pressable
          accessibilityRole="button"
          // The words on the button, so a reader says it as it is written, and that the field is optional.
          accessibilityLabel={`${i18n.t('planner.vibeLabel')}, ${i18n.t('planner.optional').toLowerCase()}`}
          accessibilityState={{ expanded: showNotes }}
          onPress={() => setNotesOpen(!showNotes)}
          style={styles.collapsible}>
          <View style={styles.collapsibleTitle}>
            <Icon name="chatbubble-ellipses-outline" size={18} color="tint" />
            <ThemedText type="smallBold" style={styles.collapsibleText}>
              {i18n.t('planner.vibe')}
            </ThemedText>
            <View style={[styles.optional, { backgroundColor: theme.inputFill }]}>
              <ThemedText type="micro" themeColor="textSecondary">
                {i18n.t('planner.optional')}
              </ThemedText>
            </View>
          </View>
          <Icon name={showNotes ? 'chevron-up' : 'chevron-down'} size={20} color="textSecondary" />
        </Pressable>
        {showNotes && (
          <>
            <ThemedText type="caption" themeColor="textSecondary">
              {/* Free text goes to the AI as a hint; the advanced filters above are the strict ones (#305). */}
              {i18n.t('planner.notesHint', { value: Limits.notesMaxLength })}
            </ThemedText>
            <TextField
              accessibilityLabel={i18n.t('planner.notes')}
              value={form.notes}
              onChangeText={(notes) => setField('notes', notes)}
              placeholder={i18n.t('planner.example')}
              multiline
              maxLength={Limits.notesMaxLength + 50}
              invalid={!!errors.notes}
            />
            <FieldError message={errors.notes} />
          </>
        )}
      </Card>

      {hasErrors && (
        <ThemedText type="small" themeColor="danger" accessibilityLiveRegion="polite">
          {i18n.t('planner.fix')}
        </ThemedText>
      )}
      <Button
        title={submitLabel}
        size="large"
        icon="sparkles"
        trailingIcon="arrow-forward"
        onPress={onPress}
      />
      {children}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: {
    gap: Spacing.two,
  },
  locationPill: {
    alignItems: 'center',
    alignSelf: 'flex-start',
    borderRadius: Radius.full,
    flexDirection: 'row',
    gap: Spacing.one,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one,
  },
  dot: {
    borderRadius: Radius.full,
    height: 6,
    width: 6,
  },
  section: {
    gap: Spacing.two,
  },
  row: { flexWrap: 'wrap', flexDirection: 'row', gap: Spacing.three },
  // The radius card has more room between its parts than the other cards.
  roomy: {
    gap: Spacing.three,
  },
  // Budget and group size sit side by side, and only stack on a very narrow screen.
  cardRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.three,
  },
  optional: {
    borderRadius: Radius.sm,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  cardColumn: {
    flexBasis: 150,
    flexGrow: 1,
  },
  column: {
    flexBasis: 120,
    flexGrow: 1,
  },
  collapsible: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: Spacing.two,
    justifyContent: 'space-between',
    minHeight: MinTapTarget,
  },
  collapsibleTitle: {
    alignItems: 'center',
    flex: 1,
    flexDirection: 'row',
    gap: Spacing.one,
  },
  collapsibleText: {
    flexShrink: 1,
  },
});
