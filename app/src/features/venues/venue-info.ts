import type { OpeningHours, VenueDetails } from '@/types/api';

type Day = OpeningHours['day'];

/** Monday first, as venues list their week. */
const Week: { day: Day; name: string }[] = [
  { day: 'monday', name: 'Monday' },
  { day: 'tuesday', name: 'Tuesday' },
  { day: 'wednesday', name: 'Wednesday' },
  { day: 'thursday', name: 'Thursday' },
  { day: 'friday', name: 'Friday' },
  { day: 'saturday', name: 'Saturday' },
  { day: 'sunday', name: 'Sunday' },
];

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
  return Week.map(({ day, name }) => {
    const slots = hours.filter((slot) => slot.day === day);
    return {
      day,
      name,
      hours:
        slots.length === 0
          ? 'Closed'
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
  indoor: 'Indoor',
  outdoor: 'Outdoor',
  indoorAndOutdoor: 'Indoor and outdoor',
};

/**
 * What the venue is known to offer, as short labels. Unknown details (null) are left out, never guessed; a known
 * "no" is only shown for wheelchair access, where it matters to know before going.
 */
export function venueFacts(venue: VenueDetails): string[] {
  const facts: string[] = [];
  if (venue.setting) facts.push(Settings[venue.setting]);
  if (venue.vegetarianOptions) facts.push('Vegetarian options');
  if (venue.veganOptions) facts.push('Vegan options');
  if (venue.glutenFreeOptions) facts.push('Gluten-free options');
  if (venue.wheelchairAccessible === true) facts.push('Wheelchair accessible');
  if (venue.wheelchairAccessible === false) facts.push('Not wheelchair accessible');
  return facts;
}
