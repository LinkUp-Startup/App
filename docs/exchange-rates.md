# Exchange rates (issue #316)

The server keeps daily exchange rates so the app can show prices in another currency (#315, #317). **Prices are always
stored in euros**; the rates only convert them for display.

## Endpoint

`GET /api/exchange-rates` (public, no login):

```json
{ "base": "EUR", "date": "2026-12-04", "rates": { "EUR": 1, "GBP": 0.83413, "USD": 1.0801 } }
```

- A price in another currency is the euro price × `rates[currency]`.
- `rates` always includes `EUR: 1`.
- `date` is the day the rates were published.
- The endpoint always answers 200, even when the rate source is down (see below).

## Source

[Frankfurter](https://frankfurter.dev) is free, needs no API key, and serves the European Central Bank's reference
rates (about 30 currencies, published each working day around 16:00 CET). The settings are in the `ExchangeRates`
config section (`ExchangeRateOptions`):

| Setting | Default | Meaning |
| --- | --- | --- |
| `BaseUrl` | `https://api.frankfurter.dev/v1/` | Where the rates come from. |
| `RefreshAfterHours` | 12 | Cached rates older than this are fetched again. |
| `RetryAfterFailureMinutes` | 15 | After a failed fetch, the source isn't asked again for this long. |
| `TimeoutSeconds` | 5 | How long a request waits for the source. |

## Caching

- No background job. The first request after the cached rates are 12 hours old fetches new ones; every other request is
  answered from memory.
- Each successful fetch replaces the rows in the `ExchangeRates` table (one per currency), so a restart starts with the
  last rates.

## When the rate source is down

- **Rates fetched before:** the last stored rates are served, with their own `date`. The source isn't asked again for 15
  minutes.
- **Never fetched yet** (a fresh database while the source is down): only `EUR: 1` is returned, with `date: null`. The
  app should then show prices in euros.
- **Fetched but not saved** (the database fails while storing): the new rates are still served from memory.

`ExchangeRatesTests` covers each of these cases.
