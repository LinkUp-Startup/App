# Production

Production is the API at `https://linkup-api.th7bo.dev` and the website at `https://linkup.th7bo.dev`, both on Dokploy. Testers install an Android APK that talks to that API (#297).

## Database (#298)

Production has its own PostgreSQL 18 database. `project_dev` stays for development and is never used by production.

1. In Dokploy, create a PostgreSQL 18 database in the production project, for example `linkup_prod`, with a long random password. Don't expose a public port.
2. Copy its **internal** connection URL (`postgresql://user:password@host:5432/linkup_prod`).
3. On the API application set `ConnectionStrings__Default` to that URL and redeploy. The API runs the migrations and seeds the venues on startup.
4. Check `https://linkup-api.th7bo.dev/health` answers `Healthy`.

Production also has its own values, all as Dokploy environment variables: `Jwt__SigningKey` (a new one, not the dev key), `Ai__ApiKey`, `Stripe__SecretKey` and `Stripe__WebhookSecret` (test mode).

## Error monitoring (#300)

Errors, traces (10% of requests) and logs go to Sentry, organization `linkup-yl`, one project per part. A DSN only allows sending events, so the DSNs are in the code; only production sends anything.

| Part | Project | DSN set in |
| --- | --- | --- |
| API | `linkup-api` | `backend/src/LinkUp.Api/appsettings.Production.json` (used by the Docker image) |
| Website | `linkup-web` | `web/src/lib/sentry.ts`, sends only from production builds. Browser errors go through the site itself (`tunnel`), so the Content Security Policy stays `connect-src 'self'` |
| App | `linkup-app` | `EXPO_PUBLIC_SENTRY_DSN` in `app/eas.json` (the APK build) |

No personal data is sent: no user, IP address, cookies, headers or request bodies. No Session Replay for the same reason.

### Readable stack traces

The website and app are minified in production. Their builds upload source maps when they have a Sentry auth token (Sentry → Settings → Auth Tokens, organization token). Never commit it.

- Website: in Dokploy, on the website application, **Environment → Build-time Secrets**: add `SENTRY_AUTH_TOKEN=sntrys_...` and redeploy. It is mounted as a build secret, so it never ends up in the image.
- App: the EAS environment `preview` has the secret `SENTRY_AUTH_TOKEN` (`npx eas-cli@latest env:list --environment preview`), so APK builds upload their source maps.

## Android APK (#301)

`app/eas.json` has a `preview` profile: an installable APK that uses the production API.

Once, from `app/`:

```bash
npx eas-cli@latest login
npx eas-cli@latest init                 # links the project, adds its id to app.json
```

Each build:

```bash
npx eas-cli@latest build -p android --profile preview
```

The APK only contains arm64 code (`expo-build-properties` in `app.json`): every Android phone from the last years, at about a quarter of the size. It does not install on an x86 emulator.

The free plan queues the build on Expo's servers. When it finishes, the build page has a QR code and a download link: open it on an Android phone and install the APK (allow installs from the browser when Android asks).
