import { useI18n } from '@/i18n';
import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { ApiError } from '@/api/client';
import { getSharedPlan } from '@/api/shared-plans';
import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { FormField } from '@/components/form/form-field';
import { TextField } from '@/components/form/text-field';
import { Icon } from '@/components/icon';
import { PageHeader } from '@/components/page-header';
import { Screen } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { useAuth } from '@/features/auth/auth-context';
import { PlanCard } from '@/features/plans/plan-card';
import { savedPlanLimitMessage } from '@/features/plans/saved-plan-limit';
import { savePlanFor } from '@/features/plans/saved-plans-sync';
import { parseShareToken } from '@/features/plans/share-link';
import { useAnnounce } from '@/hooks/use-announce';
import { useTheme } from '@/hooks/use-theme';
import { getSavedPlan } from '@/storage/saved-plans';
import type { Plan } from '@/types/api';

type Saved = 'no' | 'saving' | 'account' | 'device' | 'limit' | 'already';

/**
 * Opens a plan someone shared, from its link, and saves your own copy (#204). The copy is separate from the
 * shared plan: it stays when the owner stops sharing or deletes theirs.
 */
export default function SharedPlanScreen() {
  const i18n = useI18n();
  const { accessToken } = useAuth();
  const [link, setLink] = useState('');
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(false);
  const [plan, setPlan] = useState<Plan>();
  const [saved, setSaved] = useState<Saved>('no');

  async function paste() {
    setLink(await Clipboard.getStringAsync());
    setError(undefined);
  }

  async function open() {
    const token = parseShareToken(link);
    if (!token) {
      setError(i18n.t('shared.invalid'));
      return;
    }
    setError(undefined);
    setPlan(undefined);
    setLoading(true);
    try {
      const { plan: shared } = await getSharedPlan(token);
      setPlan(shared);
      setSaved((await getSavedPlan(shared.id)) ? 'already' : 'no');
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 404) {
        setError(i18n.t('shared.gone'));
      } else {
        console.warn('Could not open shared plan', failure);
        setError(i18n.t('shared.failed'));
      }
    } finally {
      setLoading(false);
    }
  }

  async function save(shared: Plan) {
    setSaved('saving');
    try {
      setSaved(await savePlanFor(shared, accessToken));
    } catch (failure) {
      // Without this the button stayed on a disabled "Saving…" for ever, and nothing said what went wrong.
      console.warn('Could not save the shared plan', failure);
      setSaved('no');
      setError(i18n.t('shared.saveFailed'));
    }
  }

  return (
    <Screen gap={Spacing.four}>
      <PageHeader
        icon="link-outline"
        title={i18n.t('navigation.shared')}
        description={i18n.t('shared.intro')}
      />
      <Card style={styles.form}>
        <FormField label={i18n.t('shared.link')} hint={i18n.t('shared.pasteHint')} error={error}>
          <TextField
            value={link}
            onChangeText={(text) => {
              setLink(text);
              setError(undefined);
            }}
            placeholder="https://linkup.th7bo.dev/plan/…"
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            returnKeyType="go"
            onSubmitEditing={open}
            invalid={!!error}
            accessibilityLabel={i18n.t('shared.link')}
          />
        </FormField>
        <View style={styles.row}>
          <View style={styles.grow}>
            <Button
              title={i18n.t('shared.paste')}
              icon="clipboard-outline"
              variant="secondary"
              onPress={paste}
            />
          </View>
          <View style={styles.grow}>
            <Button
              title={loading ? i18n.t('shared.opening') : i18n.t('shared.open')}
              icon="open-outline"
              disabled={loading || link.trim() === ''}
              onPress={open}
            />
          </View>
        </View>
      </Card>

      {plan && (
        <PlanCard
          plan={plan}
          footer={<SaveFooter saved={saved} onSave={() => save(plan)} planId={plan.id} />}
        />
      )}
    </Screen>
  );
}

function SaveFooter({
  saved,
  onSave,
  planId,
}: {
  saved: Saved;
  onSave: () => void;
  planId: string;
}) {
  const i18n = useI18n();
  const theme = useTheme();
  const openSaved = () => router.replace({ pathname: '/saved-plan/[id]', params: { id: planId } });
  const messages = {
    already: i18n.t('shared.already'),
    account: i18n.t('shared.account'),
    device: i18n.t('shared.phone'),
    limit: savedPlanLimitMessage(),
  };
  const message = saved === 'no' || saved === 'saving' ? undefined : messages[saved];
  // Say it on an iPhone too: the live region below only speaks on Android.
  useAnnounce(message);

  if (message === undefined) {
    return (
      <Button
        title={saved === 'saving' ? i18n.t('common.saving') : i18n.t('received.save')}
        icon="bookmark-outline"
        disabled={saved === 'saving'}
        onPress={onSave}
      />
    );
  }

  return (
    <>
      <View style={[styles.note, { backgroundColor: theme.inputFill, borderColor: theme.border }]}>
        <Icon name="checkmark-circle-outline" size={20} color="success" />
        <ThemedText
          type="small"
          themeColor="textSecondary"
          accessibilityLiveRegion="polite"
          style={styles.grow}>
          {message}
        </ThemedText>
      </View>
      <Button
        title={i18n.t('shared.view')}
        icon="bookmark"
        variant="secondary"
        onPress={openSaved}
      />
    </>
  );
}

const styles = StyleSheet.create({
  form: { gap: Spacing.three },
  row: { flexDirection: 'row', gap: Spacing.two },
  grow: { flex: 1 },
  note: {
    alignItems: 'center',
    borderRadius: Radius.default,
    borderWidth: 1,
    flexDirection: 'row',
    gap: Spacing.two,
    padding: Spacing.three,
  },
});
