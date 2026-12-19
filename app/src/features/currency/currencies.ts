/**
 * The currencies prices can be shown in (#317): the euro, in which every price is stored, and the European Central
 * Bank's reference currencies. Mirrors Currencies.Supported on the server, which checks the choice.
 */
export const Euro = 'EUR';

export const CurrencyNames: Record<string, string> = {
  EUR: 'Euro',
  AUD: 'Australian dollar',
  BRL: 'Brazilian real',
  CAD: 'Canadian dollar',
  CHF: 'Swiss franc',
  CNY: 'Chinese yuan',
  CZK: 'Czech koruna',
  DKK: 'Danish krone',
  GBP: 'British pound',
  HKD: 'Hong Kong dollar',
  HUF: 'Hungarian forint',
  IDR: 'Indonesian rupiah',
  ILS: 'Israeli new shekel',
  INR: 'Indian rupee',
  ISK: 'Icelandic króna',
  JPY: 'Japanese yen',
  KRW: 'South Korean won',
  MXN: 'Mexican peso',
  MYR: 'Malaysian ringgit',
  NOK: 'Norwegian krone',
  NZD: 'New Zealand dollar',
  PHP: 'Philippine peso',
  PLN: 'Polish złoty',
  RON: 'Romanian leu',
  SEK: 'Swedish krona',
  SGD: 'Singapore dollar',
  THB: 'Thai baht',
  TRY: 'Turkish lira',
  USD: 'US dollar',
  ZAR: 'South African rand',
};

/** "4 Dec", the day a rate was published ("2026-12-04"). */
export function formatRateDay(isoDate: string) {
  const [year, month, day] = isoDate.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
}

/** "US dollar (USD)", or just the code for one this app has no name for. */
export function currencyLabel(code: string) {
  const name = CurrencyNames[code];
  return name ? `${name} (${code})` : code;
}

/**
 * An amount in a currency with its usual symbol and decimals: "€27.40", "US$29.59", "¥4,766". Falls back to
 * "27.40 XYZ" where the platform can't format the currency.
 */
export function formatMoney(amount: number, currency: string, locale = 'en') {
  try {
    return new Intl.NumberFormat(locale === 'en' ? 'en-GB' : locale, {
      style: 'currency',
      currency,
    }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency}`;
  }
}
