# LinkUp — mobile app

React Native + TypeScript app built with [Expo](https://expo.dev) (SDK 58) and Expo Router. One codebase for Android and iOS; the school release targets Android first.

## App translations

The root layout reads the first Expo device locale at startup and on return to the foreground.
Spanish and Catalan regional variants use `es` and `ca`. All other languages use English.
The dictionaries ship with the app and work offline. Rebuild existing native development clients
after adding Expo Localization so the native module and supported locales are available.

Add matching feature keys to `src/i18n/locales/{en,es,ca}.json`. Keep placeholders identical.
In components, call `const i18n = useI18n()` from `@/i18n` and translate during render.
For example, `i18n.t('summary.stops', { count: items.length })` selects the singular or plural.
Missing translations fall back to English. Use `i18n.locale` with display formatters and keep
API identifiers, timestamps and monetary amounts unchanged.

## Requirements

- Node 22 (`nvm use` reads `.nvmrc`)
- Android: Android Studio emulator, or the **Expo Go** app on a phone
- iOS: Expo Go on an iPhone (no Mac needed for development). Simulator builds need macOS + Xcode.

Step-by-step emulator and device setup: [docs/android-setup.md](../docs/android-setup.md).

## Getting started

```bash
cd app
npm install
cp .env.example .env   # set EXPO_PUBLIC_API_URL to the backend
npm start              # then press a (Android) / i (iOS), or scan the QR code with Expo Go
```

`EXPO_PUBLIC_API_URL`:

| Running on       | Value                          |
| ---------------- | ------------------------------ |
| Android emulator | `http://10.0.2.2:<port>`       |
| Physical device  | `http://<your-LAN-IP>:<port>`  |
| Deployed API     | `https://linkup-api.th7bo.dev` |

`EXPO_PUBLIC_*` values are bundled into the app — never put secrets (e.g. AI API keys) there. AI calls stay on the backend.

## Scripts

| Command                 | What it does                          |
| ----------------------- | ------------------------------------- |
| `npm start`             | Start Metro dev server                |
| `npm run android`       | Start and open on Android             |
| `npm run ios`           | Start and open on iOS                 |
| `npm run lint`          | ESLint (`eslint-config-expo`)         |
| `npm run format`        | Format all files with Prettier        |
| `npm run format:check`  | Check formatting (no changes)         |
| `npm run typecheck`     | TypeScript check                      |
| `npm test`              | Run Jest tests                        |
| `npm run test:coverage` | Tests + coverage report (`coverage/`) |
| `npm run doctor`        | Check Expo dependency/config health   |

Tests live in `__tests__/` folders next to the code they test (never inside `src/app/`, where every file becomes a route). They use Jest (`jest-expo`) and React Native Testing Library.

Add packages with `npx expo install <pkg>` (not `npm install`) so versions match the Expo SDK.

## Structure

```
src/
├── app/                 Routes (Expo Router — every file is a screen)
│   ├── _layout.tsx      Root stack + theme
│   ├── (tabs)/          Bottom tabs: Plan (index), Saved, Account
│   ├── plans.tsx        Generated plans screen
│   ├── login.tsx        Log in
│   └── register.tsx     Create account
├── api/                 REST client + endpoint functions
├── components/          Reusable UI (Screen, Button, ThemedText, ThemedView)
├── constants/theme.ts   Colors, spacing, fonts
├── features/            Per-feature logic: preferences form, plans, auth (form rules, session, errors)
├── hooks/               Theme / color scheme hooks
├── storage/             Local (guest) persistence — AsyncStorage
├── types/api.ts         API contract with the ASP.NET Core backend
└── config.ts            Env-based config
```

Keep non-route code out of `src/app/`. Import from `src` with the `@/` alias.

### Accounts

**Account → Default preferences** lets guests save planning defaults on this phone
and signed-in users save them to their account. Guest defaults stay separate and
are never uploaded automatically. See [default preferences](../docs/app-default-preferences.md)
for optional fields, saving behavior, validation, and verification.

The Plan tab uses saved defaults for guests and accounts. Changes there only affect
the current plan. Edited drafts survive tab visits; **Start a new plan** resets the
form and reloads saved defaults. See [plan form prefilling](../docs/plan-form-prefill.md)
for initialization priority, account isolation, and verification.

The app works fully as a guest; an account is optional. The **Account** tab opens the login and register screens. Their form rules (`features/auth/form.ts`) mirror the server's limits, and a test fails if they drift apart.

**The session survives closing the app.** After a login or registration the account and access token are kept in the phone's secure storage (iOS Keychain / Android Keystore, via `expo-secure-store`, not backed up or moved to another device); `storage/session.ts` is the only code that touches it. On launch (`features/auth/auth-context.tsx`):

- the saved session is restored, unless it has expired or is damaged (then it is removed and the user starts as a guest). The splash screen stays up until this is done, so a signed-in user never sees the app flash as a guest.
- the token is confirmed in the background with `GET /api/auth/me`. A `401` (expired, or the server no longer accepts it) signs the user out; being offline or a server error does not, because the app can't tell.
- while the app runs, the user is signed out when the token expires (30 seconds early, so a request never leaves with a token about to lapse), including after the app was in the background.
- **Log out** removes the session from the device.

On the **web** there is no secure storage, so a production web build keeps the session in memory only (a reload logs out). In development builds the browser preview uses `localStorage` instead, only so a reload behaves like reopening the app; never rely on it for anything real.

To try it against a local API, run the backend and set `EXPO_PUBLIC_API_URL` to it (see `.env.example`); `npx expo start --web` also works for a quick look in a browser. Tests use an in-memory stand-in for the secure storage (`jest.setup.ts`), emptied before every test.

## Estimated prices (#51)

Every generated plan card shows each stop's **estimated EUR price per person**, the
estimated per-person plan cost, and an **estimated total for the group**. Amounts
include cents, including known free prices (€0.00). The group total comes directly
from the API's `estimatedTotalCost`; the app does not sum venue prices or multiply
by group size again. For example, €42.00 per person for four participants displays
a backend total of €168.00.

Unknown stop prices display “Price unknown”. Null or missing group totals display
“Estimated total for the group: price unavailable”; known stop prices remain visible.
This also supports older saved plans without totals. Current generated plans are
required by backend budget validation to have complete prices. The shared card is
used in results and saved-plan details, with prices included in accessible stop labels.

Run `npm test` in `app/` for the UI tests, or `npm run test:coverage` for the LCOV
report consumed by the existing SonarQube workflow. `npm run typecheck` checks the
API types, and `npx expo export --platform web` builds the web app.

## Native builds

`android/` and `ios/` are generated (Continuous Native Generation) and git-ignored — configure native settings in `app.json`. Build installable binaries with EAS. The `preview` profile in `eas.json` builds an Android APK for testers that uses the production API: `npx eas-cli@latest build -p android --profile preview`. First-time setup and the Sentry DSN are in [docs/production.md](../docs/production.md).
