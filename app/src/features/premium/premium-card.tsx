import { useEffect, useRef, useState } from 'react';
import { AppState, Linking, StyleSheet, View } from 'react-native';

import { startCheckout } from '@/api/billing';
import { ApiError } from '@/api/client';
import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { Icon } from '@/components/icon';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { useAuth } from '@/features/auth/auth-context';
import { useTheme } from '@/hooks/use-theme';

/** What one premium period costs; the server's Stripe settings decide the real price at Checkout. */
export const PremiumPrice = '€3.99 for 30 days';

const Perks = [
  'No ads',
  'More filters when planning',
  'Your full plan history',
  'Prices in your currency',
];

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

/**
 * The account's plan, and a button that opens Stripe Checkout (test mode) in the browser. Coming back to the app
 * fetches the account again, so the new plan shows as soon as Stripe has told the server.
 */
export function PremiumCard() {
  const theme = useTheme();
  const { user, accessToken, refreshUser } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const awaitingReturn = useRef(false);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active' || !awaitingReturn.current) return;
      awaitingReturn.current = false;
      void refreshUser();
    });
    return () => subscription.remove();
  }, [refreshUser]);

  if (!user || !accessToken) return null;

  const goPremium = async () => {
    setBusy(true);
    setError(null);
    try {
      const { url } = await startCheckout(accessToken);
      awaitingReturn.current = true;
      await Linking.openURL(url);
    } catch (caught) {
      awaitingReturn.current = false;
      setError(
        caught instanceof ApiError && caught.status === 503
          ? 'Payments are not available right now.'
          : 'Could not open the payment page. Check your connection and try again.',
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card style={styles.card}>
      <View style={styles.header}>
        <View style={[styles.icon, { backgroundColor: theme.inputFill }]}>
          <Icon name={user.isPremium ? 'star' : 'star-outline'} size={22} color="highlight" />
        </View>
        <View style={styles.text}>
          <ThemedText type="smallBold">{user.isPremium ? 'Premium' : 'Free plan'}</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {user.isPremium && user.premiumUntil
              ? `Until ${formatDate(user.premiumUntil)}`
              : `Go premium: ${PremiumPrice}`}
          </ThemedText>
        </View>
      </View>

      {user.isPremium ? null : (
        <>
          <View style={styles.perks}>
            {Perks.map((perk) => (
              <View key={perk} style={styles.perk}>
                <Icon name="checkmark" size={16} color="tint" />
                <ThemedText type="small">{perk}</ThemedText>
              </View>
            ))}
          </View>
          <Button
            title={busy ? 'Opening payment…' : 'Go premium'}
            icon="star-outline"
            onPress={goPremium}
            disabled={busy}
          />
          <ThemedText type="small" themeColor="textSecondary">
            Test mode: pay with card 4242 4242 4242 4242, any future date and any CVC.
          </ThemedText>
        </>
      )}
      {error ? (
        <ThemedText type="small" themeColor="danger" accessibilityRole="alert">
          {error}
        </ThemedText>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: Spacing.three },
  header: { alignItems: 'center', flexDirection: 'row', gap: Spacing.three },
  icon: {
    alignItems: 'center',
    borderRadius: Radius.md,
    height: 40,
    justifyContent: 'center',
    width: 40,
  },
  text: { flex: 1, gap: 2 },
  perks: { gap: Spacing.one },
  perk: { alignItems: 'center', flexDirection: 'row', gap: Spacing.two },
});
