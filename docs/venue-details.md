# Venue details (issue #303)

Each venue records three details used by the advanced filters (#302): where guests sit, which diets the menu caters for,
and wheelchair access. Like prices ([venue-prices.md](venue-prices.md)), **unknown is `null`, never a guess**.

## Fields

| Venue field | Values | Meaning |
| --- | --- | --- |
| `Setting` | `Indoor`, `Outdoor`, `IndoorAndOutdoor`, `null` | Where guests sit or stand. A bar or restaurant with a terrace is `IndoorAndOutdoor`. |
| `VegetarianOptions` | `true`, `false`, `null` | The menu has vegetarian dishes. |
| `VeganOptions` | `true`, `false`, `null` | The menu has vegan dishes. |
| `GlutenFreeOptions` | `true`, `false`, `null` | The menu has gluten-free dishes. |
| `WheelchairAccessible` | `true`, `false`, `null` | A wheelchair can get in (step-free or adapted entrance). |

- `null` means no source we found states it.
- `false` is stored only when a source says so, for example "Not wheelchair accessible" or "No outdoor seating".
- A venue that serves no food at all (the museums, the library, Mercat del Pla) has `false` for all three diet fields.
  Venues that serve some food but whose menus don't say keep `null`. That includes the clubs: Biloba, for example, has
  a food truck.

`Setting` is stored as text (like `Category`). The three diet fields and wheelchair access are nullable booleans rather
than one list, so "no" and "unknown" stay different for each diet.

## Data

The values live in `lleida_venues_v2.json` next to the other venue data (`setting`, `vegetarian_options`, `vegan_options`,
`gluten_free_options`, `wheelchair_accessible`). Every venue with at least one value lists the pages it came from in
`details_sources`; a test fails if a venue has details but no source.

Sources, checked between 1 and 3 December 2026:

- **Restaurant Guru** venue pages:
  - the "Features" line (`Outdoor seating`, `No outdoor seating`, `Wheelchair accessible`, `Not wheelchair accessible`);
  - the cuisine line (`Vegetarian options`).

  The page link can carry an older business name. What counts is the name and address shown on the page.
- **TripAligner** venue pages: the feature list (`Outdoor Seating`, `Vegetarian friendly`, `Vegan options`,
  `Gluten free options`, `Wheelchair Accessible`). It has no "no" tags, so a missing tag stays `null`.
- **The venues' own sites and menus**, for example DeLocos' and Abat's allergen charts, Museu Morera's accessibility
  page, and HappyCow for Teresa Carles.
- **Google Maps**: the venue's photos and listing, checked by hand by the team. Those venues list
  `Google Maps (venue photos and listing), checked December 2026` in `details_sources`.

Only pages whose address matched the venue were used. A listing at another address (a second branch, or a different
business with a similar name) was skipped.

### Coverage

All 69 open venues have at least one known detail:

| Detail | Known |
| --- | --- |
| Setting | 69 |
| Vegetarian options | 52 |
| Vegan options | 27 |
| Gluten-free options | 25 |
| Wheelchair accessible | 66 |

To fill in more later, edit the JSON (with a source) and add a migration that updates existing databases.

### Closed venues

Una Bola de Farggi and G-Bar Lleida were closed in December 2026. They stay in the dataset with `"is_active": false`,
because plans may already use them and a venue in a plan can't be deleted. Plan generation skips inactive venues. If one
reopens, set it back to `true` and add a migration that does the same for existing databases.

## Existing databases

The seeder only inserts venues a database doesn't have yet. So `AddVenueDetails` adds the columns and then fills them in
for the venues that are already there, using an `UPDATE` generated from the dataset. It also marks the closed venues
inactive. A fresh database gets the same values from the dataset when the seeder runs. `MigrationOnStartupTests` checks
that a database seeded before this migration ends up with exactly the dataset's values.

## Venue screen (#372)

Tapping a stop in a plan opens a sheet with its venue, loaded from `GET /api/venues/{id}`:

- **Where:** a small map with the venue's pin (no map on the web), the address and a Directions button that opens
  Google Maps.
- **Opening hours:** Monday to Sunday, today marked. A slot that ends after midnight stays on the day it opens
  ("Friday 18:00–03:00"). A day without slots shows "Closed"; a venue without any hours shows "Opening hours unknown".
- **Price:** the price level (`€` to `€€€€`, left out when unknown), the stop's estimated price per person in this
  plan, and free entrance or the entrance fee.
- **Good to know:** the setting, the diets the menu caters for and wheelchair access. Only known details are shown,
  so an unknown diet never looks like a "no". Wheelchair access also shows a known "no".
- **Swap this stop:** where the plan can be changed (results, saved plans, group votes). On iOS the swap sheet opens
  once the venue sheet has slid away, because iOS can't present a sheet while another is closing.

The endpoint returns the details above next to the existing venue data (`setting`, `vegetarianOptions`,
`veganOptions`, `glutenFreeOptions`, `wheelchairAccessible`), with `null` for unknown.
