import { displayLocale, translations, type Locale } from '@/i18n';
import en from '@/i18n/locales/en.json';

// Plans always use Lleida's time zone, whatever the viewer's.
const timeZone = 'Europe/Madrid';
export const formatTime = (iso: string, locale: Locale = 'en') =>
  new Intl.DateTimeFormat(displayLocale(locale), {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone,
  }).format(new Date(iso));
export const formatDay = (iso: string, locale: Locale = 'en') =>
  new Intl.DateTimeFormat(displayLocale(locale), {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone,
  }).format(new Date(iso));

export function formatEuros(amount: number, locale: Locale = 'en') {
  const digits = Number.isInteger(amount) ? 0 : 2;
  return new Intl.NumberFormat(displayLocale(locale), {
    style: 'currency',
    currency: 'EUR',
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(amount);
}
export function formatKm(km: number, locale: Locale = 'en') {
  const metres = km < 1;
  return new Intl.NumberFormat(displayLocale(locale), {
    style: 'unit',
    unit: metres ? 'meter' : 'kilometer',
    maximumFractionDigits: metres ? 0 : 1,
  }).format(metres ? km * 1000 : km);
}
export function activityLabel(activity: string, locale: Locale = 'en') {
  return Object.hasOwn(en.activity, activity)
    ? translations(locale)('activity.' + activity)
    : activity;
}
export function priceLabel(amount: number | null, locale: Locale) {
  const t = translations(locale);
  return amount === null
    ? t('stop.unknown')
    : t('stop.cost', { price: formatEuros(amount, locale) });
}

export const directionsUrl = (latitude: number, longitude: number) =>
  `https://www.google.com/maps/search/?api=1&query=${latitude},${longitude}`;
