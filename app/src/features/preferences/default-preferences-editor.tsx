import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { ApiError } from '@/api/client';
import { describeApiError } from '@/api/errors';
import { getUserPreferences, putUserPreferences } from '@/api/user-preferences';
import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { ErrorNote } from '@/components/error-note';
import { CheckboxList } from '@/components/form/checkbox-list';
import { ChipGroup } from '@/components/form/chip-group';
import { FormField } from '@/components/form/form-field';
import { TextField } from '@/components/form/text-field';
import { Icon } from '@/components/icon';
import { PageHeader } from '@/components/page-header';
import { Screen } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import {
  defaultsToForm,
  emptyDefaults,
  formToDefaults,
  validateDefaults,
  type DefaultsForm,
} from '@/features/preferences/defaults-form';
import { ActivityLabels, TransportLabels } from '@/features/preferences/form';
import { toggle } from '@/features/preferences/use-preferences-form';
import { loadGuestPreferences, saveGuestPreferences } from '@/storage/guest-preferences';

function failureMessage(error: unknown, account: boolean): string {
  if (!account) return 'Could not access preferences on this phone. Please try again.';
  if (error instanceof ApiError && error.status === 401)
    return 'Your session is no longer valid. Log in again from Account to access your preferences.';
  return describeApiError(error);
}

type Props = {
  accessToken: string | null;
  /**
   * As the last step of the onboarding (#370): worded for a first launch, with Skip for now, and `onDone` once saved
   * or skipped. Without it, the screen in Account.
   */
  onboarding?: { onDone: () => void };
};

export function DefaultPreferencesEditor({ accessToken, onboarding }: Props) {
  const [form, setForm] = useState(() => defaultsToForm(emptyDefaults()));
  const [baseline, setBaseline] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [saveError, setSaveError] = useState('');
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [retry, setRetry] = useState(0);
  const busy = useRef(false);
  const active = useRef(true);
  // The onboarding is left once: a second tap before the app has moved on does nothing.
  const left = useRef(false);
  function leave() {
    if (left.current || !onboarding) return;
    left.current = true;
    onboarding.onDone();
  }
  const controller = useRef<AbortController | null>(null);
  const errors = submitted ? validateDefaults(form) : {};
  const dirty = JSON.stringify(form) !== baseline;

  useEffect(() => {
    let cancelled = false;
    active.current = true;
    const request = new AbortController();
    controller.current = request;
    const load = accessToken
      ? getUserPreferences(accessToken, request.signal)
      : loadGuestPreferences();
    load
      .then((values) => {
        if (cancelled) return;
        const loaded = defaultsToForm(values);
        setForm(loaded);
        setBaseline(JSON.stringify(loaded));
      })
      .catch((error: unknown) => {
        if (!cancelled) setLoadError(failureMessage(error, !!accessToken));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
      active.current = false;
      request.abort();
    };
  }, [accessToken, retry]);

  function setField<K extends keyof DefaultsForm>(key: K, value: DefaultsForm[K]) {
    if (busy.current) return;
    setForm((current) => ({ ...current, [key]: value }));
    setSaved(false);
    setSaveError('');
  }

  async function save() {
    if (busy.current) return;
    setSubmitted(true);
    setSaved(false);
    setSaveError('');
    if (Object.keys(validateDefaults(form)).length) return;
    busy.current = true;
    setSaving(true);
    const values = formToDefaults(form);
    try {
      const persisted = accessToken
        ? await putUserPreferences(accessToken, values, controller.current?.signal)
        : await saveGuestPreferences(values).then(() => values);
      if (!active.current) return;
      const stored = defaultsToForm(persisted);
      setForm(stored);
      setBaseline(JSON.stringify(stored));
      setSaved(true);
      leave();
    } catch (error) {
      if (active.current) setSaveError(failureMessage(error, !!accessToken));
    } finally {
      busy.current = false;
      if (active.current) setSaving(false);
    }
  }

  if (loading)
    return (
      <Screen edges={[]}>
        <ThemedText accessibilityLiveRegion="polite">Loading preferences…</ThemedText>
      </Screen>
    );
  const skip = onboarding && (
    <Button title="Skip for now" variant="secondary" disabled={saving} onPress={leave} />
  );

  if (loadError)
    return (
      <Screen edges={[]}>
        <ThemedText themeColor="danger">{loadError}</ThemedText>
        <Button
          title="Retry loading preferences"
          onPress={() => {
            setLoading(true);
            setLoadError('');
            setRetry((value) => value + 1);
          }}
        />
        {/* Never stuck on the last step of the onboarding */}
        {skip}
      </Screen>
    );

  return (
    <Screen edges={[]} gap={Spacing.four}>
      <View style={styles.intro}>
        {onboarding ? (
          <>
            <PageHeader
              icon="options-outline"
              title="Your usual night"
              description="Tell us what you usually go for, and every new plan starts from it. You can change it any time in Account."
            />
            <ThemedText type="small" themeColor="textSecondary">
              Everything is optional: fill in what you like, or skip it for now.
            </ThemedText>
          </>
        ) : (
          <>
            <PageHeader
              icon="options-outline"
              title="Default preferences"
              description={
                accessToken
                  ? 'Saved to your account.'
                  : 'Saved only on this phone. Guest preferences are not uploaded when you sign in.'
              }
            />
            <ThemedText type="small" themeColor="textSecondary">
              All fields are optional. Leave numbers blank or deselect all options to clear a
              default.
            </ThemedText>
          </>
        )}
      </View>
      <Card pointerEvents={saving ? 'none' : 'auto'} style={styles.fields}>
        <FormField
          label="Budget / person"
          hint="EUR · Leave blank for unspecified"
          error={errors.budget}>
          <TextField
            accessibilityLabel="Default budget per person in euros"
            value={form.budget}
            onChangeText={(value) => setField('budget', value)}
            keyboardType="decimal-pad"
            editable={!saving}
            invalid={!!errors.budget}
            placeholder="Unspecified"
          />
        </FormField>
        <FormField
          label="Group size"
          hint="Number of participants · Optional"
          error={errors.groupSize}>
          <TextField
            accessibilityLabel="Default group size"
            value={form.groupSize}
            onChangeText={(value) => setField('groupSize', value)}
            keyboardType="number-pad"
            editable={!saving}
            invalid={!!errors.groupSize}
            placeholder="Unspecified"
          />
        </FormField>
        <FormField
          label="Activities"
          hint="Select any preferred activities"
          error={errors.activities}>
          <ChipGroup
            options={ActivityLabels}
            selected={form.activities}
            onToggle={(value) => setField('activities', toggle(form.activities, value))}
            invalid={!!errors.activities}
          />
        </FormField>
        <FormField
          label="Maximum distance"
          hint="Kilometres (km) · Optional"
          error={errors.maxDistanceKm}>
          <TextField
            accessibilityLabel="Default maximum distance in kilometres"
            value={form.maxDistanceKm}
            onChangeText={(value) => setField('maxDistanceKm', value)}
            keyboardType="decimal-pad"
            editable={!saving}
            invalid={!!errors.maxDistanceKm}
            placeholder="Unspecified"
          />
        </FormField>
        <FormField
          label="Transport"
          hint="Select available ways to get around"
          error={errors.transport}>
          <CheckboxList
            options={TransportLabels}
            selected={form.transport}
            onToggle={(value) => setField('transport', toggle(form.transport, value))}
            invalid={!!errors.transport}
          />
        </FormField>
      </Card>
      {dirty && !onboarding && (
        <View style={styles.status}>
          <Icon name="ellipse" size={10} color="highlight" />
          <ThemedText type="small" themeColor="textSecondary">
            Unsaved changes. Save before leaving this screen.
          </ThemedText>
        </View>
      )}
      {saveError !== '' && <ErrorNote>{saveError}</ErrorNote>}
      {saved && (
        <View style={styles.status}>
          <Icon name="checkmark-circle" size={18} color="success" />
          <ThemedText type="small" accessibilityLiveRegion="polite">
            {accessToken
              ? 'Preferences saved to your account.'
              : 'Preferences saved on this phone.'}
          </ThemedText>
        </View>
      )}
      {onboarding ? (
        <>
          <Button
            title={saving ? 'Saving preferences…' : 'Save and continue'}
            size="large"
            icon="checkmark"
            // Nothing changed is still a choice: it just carries on
            disabled={saving}
            onPress={() => (dirty ? void save() : leave())}
          />
          {skip}
        </>
      ) : (
        <Button
          title={saving ? 'Saving preferences…' : 'Save preferences'}
          size="large"
          icon="save-outline"
          disabled={saving || !dirty}
          onPress={() => void save()}
        />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  intro: {
    gap: Spacing.two,
  },
  fields: {
    gap: Spacing.three,
  },
  status: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: Spacing.two,
  },
});
