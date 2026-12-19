import { useI18n } from '@/i18n';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { Avatar } from '@/components/avatar';
import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { Icon } from '@/components/icon';
import { LinkRow } from '@/components/link-row';
import { PageHeader } from '@/components/page-header';
import { Screen } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { DarkModeSwitch } from '@/features/appearance/dark-mode-switch';
import { useAuth } from '@/features/auth/auth-context';
import { currencyLabel, Euro } from '@/features/currency/currencies';
import { PremiumCard } from '@/features/premium/premium-card';

export default function AccountScreen() {
  const i18n = useI18n();
  const { user, signOut } = useAuth();

  return (
    <Screen gap={Spacing.four}>
      <PageHeader icon="person-circle-outline" title={i18n.t('navigation.account')} />

      {user ? (
        <Card style={styles.profile}>
          <Avatar name={user.displayName} size={48} />
          <View style={styles.profileText}>
            <ThemedText type="smallBold">
              {i18n.t('account.signedIn', { value: user.displayName })}
            </ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {user.email}
            </ThemedText>
          </View>
        </Card>
      ) : (
        <Card style={styles.guest}>
          <View style={styles.guestText}>
            <Icon name="person-outline" size={22} color="highlight" />
            <ThemedText type="small" themeColor="textSecondary" style={styles.flex}>
              {i18n.t('account.guest')}
            </ThemedText>
          </View>
          <Button
            title={i18n.t('account.login')}
            icon="log-in-outline"
            onPress={() => router.push('/login')}
          />
          <Button
            title={i18n.t('account.register')}
            icon="person-add-outline"
            variant="secondary"
            onPress={() => router.push('/register')}
          />
        </Card>
      )}

      {user && <PremiumCard />}

      <View style={styles.links}>
        <LinkRow
          title={i18n.t('account.defaults')}
          icon="options-outline"
          description={i18n.t('account.defaultsHint')}
          onPress={() => router.push('/default-preferences')}
        />
        {user && (
          <LinkRow
            title={i18n.t('account.currency')}
            icon="cash-outline"
            iconColor="accent"
            description={
              user.isPremium
                ? i18n.t('account.prices', { value: currencyLabel(user.currency ?? Euro) })
                : i18n.t('account.currencyPremium')
            }
            onPress={() => router.push('/currency')}
          />
        )}
        {user && (
          <LinkRow
            title={i18n.t('account.friends')}
            icon="people-outline"
            iconColor="accent"
            description={i18n.t('account.friendsHint')}
            onPress={() => router.push('/my-friends')}
          />
        )}
        {user && (
          <LinkRow
            title={i18n.t('account.groups')}
            icon="people-circle-outline"
            iconColor="highlight"
            description={i18n.t('account.groupsHint')}
            onPress={() => router.push('/groups')}
          />
        )}
        <LinkRow
          title={i18n.t('account.openLink')}
          icon="link-outline"
          iconColor="highlight"
          description={i18n.t('account.linkHint')}
          onPress={() => router.push('/shared-plan')}
        />
      </View>

      <DarkModeSwitch />

      {user && (
        <Button
          title={i18n.t('account.logout')}
          icon="log-out-outline"
          variant="secondary"
          destructive
          onPress={signOut}
        />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  profile: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: Spacing.three,
  },
  profileText: {
    flex: 1,
    gap: 2,
  },
  guest: {
    gap: Spacing.three,
  },
  guestText: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: Spacing.two,
  },
  flex: {
    flex: 1,
  },
  links: {
    gap: Spacing.two,
  },
});
