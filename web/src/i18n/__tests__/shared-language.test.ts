import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { translations } from '@/i18n';
import { formatDay, formatEuros, formatKm, formatTime } from '@/lib/format';
import { weatherText } from '@/lib/weather';

// These instructions link directly to controls in the app. Check the shipped
// catalogs without importing the React Native runtime into the website.
it.each(['en', 'es', 'ca'] as const)(
  'uses the app’s terms for shared actions and labels in %s',
  (locale) => {
    const app = JSON.parse(readFileSync('../app/src/i18n/locales/' + locale + '.json', 'utf8'));
    const site = JSON.parse(readFileSync('src/i18n/locales/' + locale + '.json', 'utf8'));
    expect(site.weather).toEqual(app.weather);
    expect(site.stop.sponsored).toBe(app.venue.sponsored);
    expect(site.owners.clearText).toContain(app.venue.sponsored);
    expect(site.auth).toMatchObject({
      login: app.account.login,
      logout: app.account.logout,
      email: app.auth.email,
      password: app.auth.password,
    });
    expect(site.save.action).toBe(app.received.save);
    expect(site.plan.copy).toContain(app.navigation.saved);
    expect(site.plan.copy).toContain(app.account.openLink);
    if (locale !== 'en') {
      expect(site.activity).toEqual(app.activity);
      expect(site.owners.constraints).toContain(app.defaults.groupSize.toLowerCase());
      expect(site.owners.constraints).toContain(locale === 'es' ? 'presupuesto' : 'pressupost');
    }
  },
);

it.each([
  [
    'en',
    'Saturday',
    '€0',
    '€12.50',
    '1.5 km',
    'and 0 more stops',
    'and 1 more stop',
    'and 3 more stops',
    'Rain expected',
  ],
  [
    'es',
    'sábado',
    '0 €',
    '12,50 €',
    '1,5 km',
    'y 0 paradas más',
    'y 1 parada más',
    'y 3 paradas más',
    'Se prevé lluvia',
  ],
  [
    'ca',
    'dissabte',
    '0 €',
    '12,50 €',
    '1,5 km',
    'i 0 parades més',
    'i 1 parada més',
    'i 3 parades més',
    'Es preveu pluja',
  ],
] as const)(
  'preserves values across midnight and plural forms in %s',
  (locale, day, zero, amount, km, none, one, many, rain) => {
    const t = translations(locale);
    const start = '2026-11-06T23:30:00Z';
    expect(formatDay(start, locale)).toContain(day);
    expect(formatTime(start, locale)).toBe('00:30');
    expect(formatEuros(0, locale).replace(/\s/g, ' ')).toBe(zero);
    expect(formatEuros(12.5, locale).replace(/\s/g, ' ')).toBe(amount);
    expect(formatKm(1.5, locale)).toBe(km);
    expect([0, 1, 3].map((count) => t('plan.more', { count }))).toEqual([none, one, many]);
    expect(t('stop.maps', { name: 'L’Àngel & Cía' })).toContain('L’Àngel & Cía');
    expect(t('stop.maps')).toContain('[missing "%{name}" value]');
    expect(weatherText('Forecast at planning · -2°C · Rain expected', locale)).toContain(
      '-2°C · ' + rain,
    );
  },
);
