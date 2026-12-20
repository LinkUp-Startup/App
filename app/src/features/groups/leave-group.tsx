import { translate, useI18n } from '@/i18n';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { ErrorNote } from '@/components/error-note';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { describeGroupError } from '@/features/groups/errors';

type LeaveGroupProps = {
  groupName: string;
  /** How many members the group has, the person leaving included. */
  members: number;
  /** The person leaving owns the group. */
  isOwner: boolean;
  /** Leaves the group. When it throws, the reason is shown and the person stays. */
  onLeave: () => Promise<void>;
};

/** What happens to the group when this person leaves, said before they confirm. */
export function leaveExplanation(members: number, isOwner: boolean) {
  if (members <= 1) {
    return translate('membership.last');
  }
  if (isOwner) {
    return translate('membership.transfer');
  }
  return translate('membership.leaveHint');
}

/** Leave the group: a button that asks to confirm, and says what happens, before anything is done. */
export function LeaveGroup({ groupName, members, isOwner, onLeave }: LeaveGroupProps) {
  const i18n = useI18n();
  const [confirming, setConfirming] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState<string>();

  async function leave() {
    setLeaving(true);
    setError(undefined);
    try {
      await onLeave();
      // On success the screen is replaced, so there is nothing left to update here
    } catch (caught) {
      setError(describeGroupError(caught));
      setConfirming(false);
      setLeaving(false);
    }
  }

  return (
    <View style={styles.container}>
      {error && <ErrorNote>{error}</ErrorNote>}
      {confirming ? (
        // Read out when it appears, so it is clear that the next press leaves the group
        <Card accessibilityLiveRegion="polite" style={styles.confirm}>
          <ThemedText type="smallBold">
            {i18n.t('membership.leave', { value: groupName })}
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {leaveExplanation(members, isOwner)}
          </ThemedText>
          <Button
            title={leaving ? i18n.t('membership.leaving') : i18n.t('membership.yesLeave')}
            variant="secondary"
            destructive
            icon="log-out-outline"
            accessibilityLabel={i18n.t('membership.leaveNamed', { value: groupName })}
            disabled={leaving}
            onPress={leave}
          />
          <Button
            title={i18n.t('membership.stay')}
            variant="secondary"
            disabled={leaving}
            onPress={() => setConfirming(false)}
          />
        </Card>
      ) : (
        <Button
          title={i18n.t('membership.leaveGroup')}
          variant="secondary"
          destructive
          icon="log-out-outline"
          onPress={() => {
            setError(undefined);
            setConfirming(true);
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: Spacing.two,
  },
  confirm: {
    gap: Spacing.two,
  },
});
