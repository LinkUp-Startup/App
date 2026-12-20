import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { getExchangeRates } from '@/api/currency';
import { useAuth } from '@/features/auth/auth-context';
import { Euro, formatMoney } from '@/features/currency/currencies';
import { formatEuros } from '@/features/plans/format';
import { useI18n } from '@/i18n';
import type { ExchangeRates } from '@/types/api';

const StorageKey = 'linkup.exchangeRates';
/** The server refreshes twice a day; the phone asks again after the same time. */
const RefreshAfterMs = 12 * 60 * 60 * 1000;

type StoredRates = { rates: ExchangeRates; fetchedAt: number };

export type Money = {
  /** A euro amount as the user sees it: converted for premium, "price unknown" when missing. */
  format: (euros: number | null | undefined) => string;
  /** The currency prices are shown in right now: the chosen one, or EUR while it can't be used. */
  currency: string;
  /** The day the rate was published, when prices are converted. */
  ratesDate: string | null;
};

// Unchanged from before #317, so euro prices look exactly as they always did.
const euros: Money = {
  format: formatEuros,
  currency: Euro,
  ratesDate: null,
};

const MoneyContext = createContext<Money>(euros);

/**
 * Prices in the user's currency (#317). Every price is stored in euros; a premium account that picked another
 * currency sees them converted with the server's daily rates (#316). Free accounts, guests, and anyone whose rate
 * isn't known (offline on first use, or the server has none) see euros.
 */
export function MoneyProvider({ children }: { children: ReactNode }) {
  const i18n = useI18n();
  const { user } = useAuth();
  const wanted = user?.isPremium ? (user.currency ?? Euro) : Euro;
  const [stored, setStored] = useState<StoredRates | null>(null);

  // Rates are only needed for another currency; read the phone's copy first, then ask when it's missing or old.
  useEffect(() => {
    if (wanted === Euro) return;
    let active = true;
    const controller = new AbortController();
    void (async () => {
      let current: StoredRates | null = null;
      try {
        const raw = await AsyncStorage.getItem(StorageKey);
        current = raw ? (JSON.parse(raw) as StoredRates) : null;
      } catch {
        current = null;
      }
      if (active && current) setStored(current);
      if (current && Date.now() - current.fetchedAt < RefreshAfterMs && current.rates.rates[wanted])
        return;
      try {
        const rates = await getExchangeRates(controller.signal);
        const fresh = { rates, fetchedAt: Date.now() };
        if (!active) return;
        setStored(fresh);
        await AsyncStorage.setItem(StorageKey, JSON.stringify(fresh)).catch(() => undefined);
      } catch (error) {
        if (active)
          console.warn('Could not load exchange rates; showing the last known or euros', error);
      }
    })();
    return () => {
      active = false;
      controller.abort();
    };
  }, [wanted]);

  const money = useMemo<Money>(() => {
    const rate = wanted === Euro ? undefined : stored?.rates.rates[wanted];
    if (!rate && i18n.locale === 'en') return euros;
    const currency = rate ? wanted : Euro;
    return {
      format: (amount) =>
        amount == null
          ? i18n.t('common.unknownPrice')
          : formatMoney(rate ? amount * rate : amount, currency, i18n.locale),
      currency,
      ratesDate: rate ? (stored?.rates.date ?? null) : null,
    };
  }, [wanted, stored, i18n]);

  return <MoneyContext.Provider value={money}>{children}</MoneyContext.Provider>;
}

/** How to show prices: in euros, or converted for a premium user who picked another currency. */
export function useMoney(): Money {
  return useContext(MoneyContext);
}
