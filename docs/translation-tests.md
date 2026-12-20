# Translation audit for #351

## Scope and evidence

The app and website use i18n-js with English, Spanish and Catalan catalogs. The app reads the first device language on startup and resume. The website ranks supported languages by the request’s Accept-Language weights, preserving browser order for ties. Both fall back to English.

| Surface | Routes reviewed in all three languages |
| --- | --- |
| App entry and authentication | Welcome, welcome preferences, login, registration |
| App tabs and settings | Planner, My plans, account, default preferences, currency |
| App plans | Plan results, saved plan details, received plans, shared plan, Tonight |
| App friends and groups | Find friends, My friends, groups, new group, group details, add members, group plan, group vote |
| Website | `/`, `/login`, `/for-venue-owners`, `/premium` (paid and cancelled), `/plan/[token]` |
| Website supporting views | Missing page, missing plan, plan error, global error, calendar export and both Open Graph previews |

The mobile route suite renders each of the 22 screens with a representative visible string in each language. It checks for leftover English equivalents and unresolved accessibility labels. The guest journey follows the account link, saves defaults, checks the generated request and retries a failed request. It uses real screens and mocked navigation, storage and HTTP. Existing tests also exercise authenticated flows. The website tests render the root layout on the server, hydrate the login form and navigate to a second page while checking the language and form identity.

The local Chrome check used a fixture API and widths of 320, 390, 768, 1024 and 1440 pixels. All 120 combinations of eight page states, three languages and five widths passed the overflow checks. Keyboard navigation, history, reload, calendar downloads and preview images also worked. The browser check was a local verification step. CI runs Jest and Vitest.

## Findings

- Each language has 637 mobile keys (646 strings including plural forms) and 129 website keys (131 strings). The catalogs agree on structure, placeholders and plural forms. The app’s three iOS permission prompts are also checked in each language.
- The source review found no missing literal translation keys or clearly obsolete entries. Activity names, weather conditions, weekdays, currency codes and saved-plan tabs include runtime lookups.
- The app accepted malformed locale tags such as `es-1` and `ca-ES-ES`. The updated code validates the entire normalized tag. Group rating percentages now use locale-aware spacing.
- Weather, sponsorship, authentication, save actions and shared-link instructions agree across platforms. The English activity labels “Outdoor” and “Outside” and the Spanish retry labels “Reintentar” and “Volver a intentarlo” are equivalent in context. The website has no standalone preference editor or plan generator.
- LinkUp, Lleida, example URLs, names, addresses, user text and generated plan titles and summaries retain their original values. Unknown weather formats are preserved. The audit checks interface copy and known weather snapshots, not the language of arbitrary API content.

## Reproduce

Run from the repository root with Node 22 and dependencies installed in both projects. The website terminology tests read the app catalogs from the same checkout.

```powershell
Push-Location app
npm.cmd run typecheck
npm.cmd run lint -- --no-cache
npm.cmd run test:coverage -- --maxWorkers=3
Pop-Location

Push-Location web
npm.cmd run typecheck
npm.cmd run lint
npm.cmd run test:coverage -- --maxWorkers=3
npm.cmd run build
Pop-Location
```

The tests use local fixtures. The existing Next.js production build can require access to Google Fonts. The SonarQube workflow imports both LCOV files. Confirm the official new-code metric in CI. Native rendering, system permission dialogs and assistive technology still warrant physical-device checks. Component tests include a narrow phone and larger font settings but cannot measure native text overlap.
