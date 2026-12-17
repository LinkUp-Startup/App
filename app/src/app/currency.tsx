import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ApiError } from '@/api/client';
import { getExchangeRates, setCurrency } from '@/api/currency';
import { isPremiumRequired } from '@/api/errors';
import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { Icon } from '@/components/icon';
import { PageHeader } from '@/components/page-header';
import { Screen } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { useAuth } from '@/features/auth/auth-context';
import { CurrencyNames, Euro, formatMoney } from '@/features/currency/currencies';
import { useTheme } from '@/hooks/use-theme';
import type { ExchangeRates } from '@/types/api';

/**
 * The currency prices are shown in (#317). Premium users pick one; everyone else sees it marked premium. Only
 * currencies the server has a rate for are offered, euros first, then by name.
 */
export default function CurrencyScreen() {
  const { user, accessToken, refreshUser } = useAuth();
  const [rates, setRates] = useState<ExchangeRates | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const isPremium = user?.isPremium === true;

  useEffect(() => {
    if (!isPremium) return;
    const controller = new AbortController();
    getExchangeRates(controller.signal)
      .then(setRates)
      .catch((caught: unknown) => {
        if (controller.signal.aborted) return;
        console.warn('Could not load exchange rates', caught);
        setLoadFailed(true);
      });
    return () => controller.abort();
  }, [isPremium]);

  if (!user || !accessToken || !isPremium) {
    return (
      <Screen gap={Spacing.four}>
        <PageHeader
          icon="cash-outline"
          title="Prices in your currency"
          description="Plans are priced in euros. With premium, every price shows in your own currency too."
        />
        <Card style={styles.locked}>
          <View style={styles.badgeRow}>
            <Icon name="star" size={16} color="highlight" />
            <ThemedText type="smallBold">Premium</ThemedText>
          </View>
          <ThemedText type="small" themeColor="textSecondary">
            Choose from 30 currencies, converted at the European Central Bank&apos;s daily rate.
          </ThemedText>
          <Button
            title={user ? 'Go premium' : 'Log in to go premium'}
            icon="star-outline"
            onPress={() => router.navigate(user ? '/account' : '/login')}
          />
        </Card>
      </Screen>
    );
  }

  const choose = async (currency: string) => {
    if (currency === user.currency) return;
    setSaving(currency);
    setError(null);
    try {
      await setCurrency(accessToken, currency);
      await refreshUser();
    } catch (caught) {
      console.warn('Could not change the currency', caught);
      setError(
        caught instanceof ApiError && isPremiumRequired(caught.message)
          ? 'Your premium has ended, so prices are in euros again. Go premium to choose another currency.'
          : "Couldn't change the currency. Check your connection and try again.",
      );
    } finally {
      setSaving(null);
    }
  };

  const available = rates
    ? Object.keys(rates.rates)
        .filter((code) => CurrencyNames[code])
        .sort((a, b) =>
          a === Euro ? -1 : b === Euro ? 1 : CurrencyNames[a].localeCompare(CurrencyNames[b]),
        )
    : [];

  return (
    <Screen gap={Spacing.four}>
      <PageHeader
        icon="cash-outline"
        title="Prices in your currency"
        description="Plans are priced in euros and venues charge in euros. Prices are converted for you at the European Central Bank's daily rate."
      />
      {error && (
        <ThemedText type="small" themeColor="danger" accessibilityLiveRegion="polite">
          {error}
        </ThemedText>
      )}
      {loadFailed && (
        <ThemedText type="small" themeColor="textSecondary">
          Couldn&apos;t load the currencies. Check your connection and open this page again.
        </ThemedText>
      )}
      {rates && available.length <= 1 && (
        <ThemedText type="small" themeColor="textSecondary">
          Other currencies aren&apos;t available right now. Prices stay in euros.
        </ThemedText>
      )}
      {!rates && !loadFailed && (
        <ThemedText type="small" themeColor="textSecondary">
          Loading currencies…
        </ThemedText>
      )}
      <View style={styles.list} accessibilityRole="radiogroup">
        {available.map((code) => (
          <CurrencyRow
            key={code}
            code={code}
            example={code === Euro ? undefined : formatMoney(10 * rates!.rates[code], code)}
            selected={code === user.currency}
            busy={saving === code}
            disabled={saving !== null}
            onPress={() => void choose(code)}
          />
        ))}
      </View>
    </Screen>
  );
}

function CurrencyRow({
  code,
  example,
  selected,
  busy,
  disabled,
  onPress,
}: {
  code: string;
  /** What €10 is in this currency today. */
  example?: string;
  selected: boolean;
  busy: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();

  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={[
        `${CurrencyNames[code]} (${code})`,
        busy ? 'Saving' : example ? `€10 equals ${example}` : undefined,
      ]
        .filter((part) => part)
        .join(', ')}
      accessibilityState={{ checked: selected, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        {
          backgroundColor: theme.backgroundElement,
          borderColor: selected ? theme.tint : theme.border,
          opacity: pressed ? 0.8 : 1,
        },
      ]}>
      <View style={styles.rowText}>
        <ThemedText type="smallBold">{`${CurrencyNames[code]} (${code})`}</ThemedText>
        {(busy || example) && (
          <ThemedText type="caption" themeColor="textSecondary">
            {busy ? 'Saving…' : `€10 = ${example}`}
          </ThemedText>
        )}
      </View>
      <Icon
        name={selected ? 'radio-button-on' : 'radio-button-off'}
        size={22}
        color={selected ? 'tint' : 'textSecondary'}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  locked: {
    gap: Spacing.three,
  },
  badgeRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: Spacing.one,
  },
  list: {
    gap: Spacing.two,
  },
  row: {
    alignItems: 'center',
    borderRadius: Radius.md,
    borderWidth: 1.5,
    flexDirection: 'row',
    gap: Spacing.three,
    padding: Spacing.three,
  },
  rowText: {
    flex: 1,
    gap: 2,
  },
});
