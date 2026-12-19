import { translate } from '@/i18n';
import type { OpeningHours, VenueDetails } from '@/types/api';

type Day = OpeningHours['day'];

/** Monday first, as venues list their week. */
const Week: Day[] = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];

const JsDays: Day[] = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
];

/** "18:00:00" → "18:00". */
function hhmm(time: string) {
  return time.slice(0, 5);
}

export type WeekRow = { day: Day; name: string; hours: string; today: boolean };

/**
 * One row per day, Monday first: "18:00–03:00", two slots joined with a comma, or "Closed".
 * A slot that closes at or before it opens ends after midnight, and stays on the day it opens.
 */
export function openingWeek(hours: OpeningHours[], now: Date): WeekRow[] {
  const today = JsDays[now.getDay()];
  return Week.map((day) => {
    const name = translate('weekdays.' + day);
    const slots = hours.filter((slot) => slot.day === day);
    return {
      day,
      name,
      hours:
        slots.length === 0
          ? translate('venue.closed')
          : slots.map((slot) => `${hhmm(slot.opens)}–${hhmm(slot.closes)}`).join(', '),
      today: day === today,
    };
  });
}

/** "€€" out of "€€€€"; nothing when the level is unknown. */
export function priceLevelLabel(level: number | null | undefined) {
  if (level == null) return undefined;
  return '€'.repeat(Math.min(Math.max(level, 1), 4));
}

const Settings: Record<NonNullable<VenueDetails['setting']>, string> = {
  get indoor() {
    return translate('options.indoor');
  },
  get outdoor() {
    return translate('activity.outdoor');
  },
  get indoorAndOutdoor() {
    return translate('venue.mixed');
  },
};

/**
 * What the venue is known to offer, as short labels. Unknown details (null) are left out, never guessed; a known
 * "no" is only shown for wheelchair access, where it matters to know before going.
 */
export function venueFacts(venue: VenueDetails): string[] {
  const facts: string[] = [];
  if (venue.setting) facts.push(Settings[venue.setting]);
  if (venue.vegetarianOptions) facts.push(translate('venue.vegetarian'));
  if (venue.veganOptions) facts.push(translate('venue.vegan'));
  if (venue.glutenFreeOptions) facts.push(translate('venue.glutenFree'));
  if (venue.wheelchairAccessible === true) facts.push(translate('filters.wheelchair'));
  if (venue.wheelchairAccessible === false) facts.push(translate('venue.inaccessible'));
  return facts;
}
