import type { I18n } from 'i18n-js';

import { formatMoney } from '@/features/currency/currencies';
import { translate, getI18n } from '@/i18n';
import { formatTime } from '@/components/form/time-field';
import type { Activity, Plan } from '@/types/api';

export function activityName(activity: Activity) {
  return translate('activity.' + activity);
}

/** "20:30-22:00" in the device's time zone. */
export function formatTimeRange(start: string, end: string) {
  return `${formatTime(new Date(start))}-${formatTime(new Date(end))}`;
}

/**
 * "18:00-03:00" as "18:00 to 03:00" for a screen reader, which says a dash between two times in different ways, or
 * not at all. Handles several ranges ("12:00-16:00, 19:00-01:00") and leaves other text alone.
 */
export function spokenRange(text: string, i18n: I18n) {
  return text.replace(
    /(\d{1,2}:\d{2})\s*[–-]\s*(\d{1,2}:\d{2})/g,
    (_match, from: string, to: string) => i18n.t('access.to', { from, to }),
  );
}

/** EUR with cents; missing amounts are unknown, never free. */
export function formatEuros(amount: number | null | undefined) {
  return amount == null
    ? translate('common.unknownPrice')
    : getI18n().locale !== 'en'
      ? formatMoney(amount, 'EUR')
      : `€${amount.toFixed(2)}`;
}

/** "850 m" below a kilometre, "1.3 km" above. */
export function formatDistance(km: number, locale = getI18n().locale) {
  if (km < 1) return `${Math.round(km * 1000)} m`;
  return `${km.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1, useGrouping: false })} km`;
}

/** "Fri 30 Oct": the night a plan is for. */
export function formatNightDate(iso: string, locale = getI18n().locale) {
  return new Date(iso).toLocaleDateString(locale === 'en' ? 'en-GB' : locale, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
}

/** Elapsed hours from the first stop to the last. */
export function planDurationHours(plan: Plan) {
  if (plan.items.length === 0) return undefined;
  const start = Math.min(...plan.items.map((item) => Date.parse(item.startTime)));
  const end = Math.max(...plan.items.map((item) => Date.parse(item.endTime)));
  return Math.round(((end - start) / (60 * 60 * 1000)) * 10) / 10;
}

/** Google Maps directions to a stop; opens the Maps app when installed. */
export function directionsUrl(latitude: number, longitude: number) {
  return `https://www.google.com/maps/search/?api=1&query=${latitude},${longitude}`;
}

/**
 * Walking directions from where the person is to a stop (#354). iPhones open Apple Maps, which is always there;
 * everything else opens Google Maps (its app when installed, otherwise the website). Both start from the
 * current location, so no start point is sent.
 */
export function walkingDirectionsUrl(latitude: number, longitude: number, platform: string) {
  return platform === 'ios'
    ? `maps://?daddr=${latitude},${longitude}&dirflg=w`
    : `https://www.google.com/maps/dir/?api=1&destination=${latitude},${longitude}&travelmode=walking`;
}
