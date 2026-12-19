import en from '@/i18n/locales/en.json';
import { translate, getI18n, displayLocale } from '@/i18n';
/**
 * The currencies prices can be shown in (#317): the euro, in which every price is stored, and the European Central
 * Bank's reference currencies. Mirrors Currencies.Supported on the server, which checks the choice.
 */
export const Euro = 'EUR';

export function currencyName(code: string) {
  return Object.hasOwn(en.currencies, code) ? translate('currencies.' + code) : undefined;
}

export function formatBudget(amount: number) {
  return new Intl.NumberFormat(displayLocale(), {
    style: 'currency',
    currency: 'EUR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
    useGrouping: false,
  }).format(amount);
}

/** "4 Dec", the day a rate was published ("2026-12-04"). */
export function formatRateDay(isoDate: string) {
  const [year, month, day] = isoDate.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString(displayLocale(), {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
}

/** "US dollar (USD)", or just the code for one this app has no name for. */
export function currencyLabel(code: string) {
  const name = currencyName(code);
  return name ? `${name} (${code})` : code;
}

/**
 * An amount in a currency with its usual symbol and decimals: "€27.40", "US$29.59", "¥4,766". Falls back to
 * "27.40 XYZ" where the platform can't format the currency.
 */
export function formatMoney(amount: number, currency: string, locale = getI18n().locale) {
  try {
    return new Intl.NumberFormat(locale === 'en' ? 'en-GB' : locale, {
      style: 'currency',
      currency,
    }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency}`;
  }
}
