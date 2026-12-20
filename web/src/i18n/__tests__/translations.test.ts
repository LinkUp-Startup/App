import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { browserLocale, translations } from '@/i18n';
import { formatDay, formatTime, formatEuros, formatKm, activityLabel } from '@/lib/format';
import { weatherText } from '@/lib/weather';

it.each([
  ['en', 'en'],
  ['es', 'es'],
  ['ca', 'ca'],
  ['fr,ca;q=0.8,es;q=0.8', 'ca'],
  ['en-US', 'en'],
  ['en-GB,es', 'en'],
  ['es-ES', 'es'],
  ['es-MX', 'es'],
  ['es-1, *, ca-ES', 'ca'],
  ['CA-es', 'ca'],
  ['fr-FR', 'en'],
  ['fr,ca-ES;q=0.8,es;q=0.5', 'ca'],
  ['es;q=0.2, ca;q=1', 'ca'],
  ['es;q=0, ca;q=0', 'en'],
  ['es-!;q=1,ca;q=2', 'en'],
  [null, 'en'],
  ['', 'en'],
])('negotiates %s as %s', (header, locale) => expect(browserLocale(header)).toBe(locale));

function catalog(locale: string) {
  const raw = readFileSync('src/i18n/locales/' + locale + '.json', 'utf8');
  const placeholders: Record<string, string[]> = {};
  let properties = 0;
  function visit(data: Record<string, unknown>, prefix: string) {
    expect(Object.keys(data).length).toBeGreaterThan(0);
    if ('one' in data || 'other' in data) {
      expect(data).toMatchObject({ one: expect.any(String), other: expect.any(String) });
    }
    for (const [key, value] of Object.entries(data)) {
      properties++;
      const path = prefix + key;
      if (typeof value === 'string') {
        expect(value.trim()).not.toBe('');
        placeholders[path] = (value.match(/%\{\w+\}/g) ?? []).sort();
      } else {
        expect(value).toBeTypeOf('object');
        expect(Array.isArray(value)).toBe(false);
        visit(value as Record<string, unknown>, path + '.');
      }
    }
  }
  visit(JSON.parse(raw), '');
  expect(properties).toBe(raw.match(/^\s*"\w+"\s*:/gm)?.length);
  return placeholders;
}

it('keeps unique keys, nonempty translations and matching placeholders', () => {
  const english = catalog('en');
  expect(catalog('es')).toEqual(english);
  expect(catalog('ca')).toEqual(english);
});
it('falls back to English for a missing Catalan entry', async () => {
  vi.resetModules();
  vi.doMock('@/i18n/locales/ca.json', () => ({
    default: { home: { title: 'Tota la nit planificada.' } },
  }));
  try {
    const { translations: lookup } = await import('@/i18n');
    expect(lookup('ca')('home.title')).toBe('Tota la nit planificada.');
    expect(lookup('ca')('save.action')).toBe('Save to my plans');
  } finally {
    vi.doUnmock('@/i18n/locales/ca.json');
    vi.resetModules();
  }
});
it('uses plural forms and interpolates counts', () => {
  expect(translations('ca')('home.people', { count: 1 })).toBe('1 persona');
  expect(translations('ca')('home.people', { count: 4 })).toBe('4 persones');
  expect(translations('es')('plan.more', { count: 2 })).toBe('y 2 paradas más');
});
it('uses Madrid dates and local decimal separators without translating identifiers', () => {
  expect(formatDay('2026-11-06T23:30:00Z', 'es')).toContain('sábado');
  expect(formatTime('2026-11-06T23:30:00Z', 'ca')).toBe('00:30');
  expect(formatEuros(7.5, 'ca')).toMatch(/7,50\s€/);
  expect(formatKm(1.65, 'es')).toBe('1,7 km');
  expect(activityLabel('drinks', 'ca')).toBe('Copes');
  expect(activityLabel('karaoke', 'es')).toBe('karaoke');
});
it('distinguishes known, stale, unavailable and unfamiliar weather snapshots', () => {
  expect(weatherText('Forecast (may be outdated) · -1°C · Snow expected', 'ca')).toBe(
    'Previsió (pot estar desactualitzada) · -1°C · Es preveu neu',
  );
  expect(weatherText('Forecast at planning · Rain expected', 'es')).toBe(
    'Previsión al planificar · Se prevé lluvia',
  );
  for (const missing of [null, ' ', 'Weather forecast unavailable'])
    expect(weatherText(missing, 'ca')).toBe('Previsió del temps no disponible');
  for (const text of [
    'Other · Clear',
    'Forecast at planning · ? · Clear',
    'Forecast at planning · Hail',
  ])
    expect(weatherText(text, 'ca')).toBe(text);
});
