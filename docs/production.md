# Production

Production is the API at `https://linkup-api.th7bo.dev` and the website at `https://linkup.th7bo.dev`, both on Dokploy. Testers install an Android APK that talks to that API (#297).

## Database (#298)

Production has its own PostgreSQL 18 database. `project_dev` stays for development and is never used by production.

1. In Dokploy, create a PostgreSQL 18 database in the production project, for example `linkup_prod`, with a long random password. Don't expose a public port.
2. Copy its **internal** connection URL (`postgresql://user:password@host:5432/linkup_prod`).
3. On the API application set `ConnectionStrings__Default` to that URL and redeploy. The API runs the migrations and seeds the venues on startup.
4. Check `https://linkup-api.th7bo.dev/health` answers `Healthy`.

Production also has its own values, all as Dokploy environment variables: `Jwt__SigningKey` (a new one, not the dev key), `Ai__ApiKey`, `Stripe__SecretKey`, `Stripe__WebhookSecret` (test mode) and `Sentry__Dsn`.

## Backups (#299)

Dokploy backs up the database every day to S3-compatible storage.

1. **Settings → S3 Destinations**: add a bucket (for example Cloudflare R2 free tier or Backblaze B2) and use **Test connection**.
2. On the `linkup_prod` database, **Backups → Create backup**: that destination, schedule `0 3 * * *` (every day at 03:00), keep the last 7, prefix `linkup-prod/`.
3. Use **Run manually** once and check the file appears in the bucket.

### Trying a restore

Restore into a scratch database, never over production:

1. Create a temporary PostgreSQL 18 database in Dokploy, for example `linkup_restore_test`.
2. On it, **Backups → Restore**, pick the latest file of `linkup_prod`.
3. Check the data arrived, for example in the database's terminal:

   ```sql
   SELECT count(*) FROM "Venues";
   SELECT count(*) FROM "AspNetUsers";
   ```

4. Delete the temporary database.

## Error monitoring (#300)

Errors go to Sentry (free Developer plan). Each part only reports when its DSN is set, so local runs and tests send nothing.

| Part | Setting | Where |
| --- | --- | --- |
| API | `Sentry__Dsn` | Dokploy environment of the API |
| Website | `SENTRY_DSN` | Dokploy environment of the website (server-side errors) |
| App | `EXPO_PUBLIC_SENTRY_DSN` | EAS environment variable for the `preview` environment |

Create one Sentry project per part (ASP.NET Core, Next.js, React Native) and copy each DSN.

No personal data is sent: no user, IP address, cookies, headers or request bodies. The API only reports errors (no performance tracing), and its request bodies are never attached.

## Android APK (#301)

`app/eas.json` has a `preview` profile: an installable APK that uses the production API.

Once, from `app/`:

```bash
npx eas-cli@latest login
npx eas-cli@latest init                 # links the project, adds its id to app.json
npx eas-cli@latest env:create --environment preview --name EXPO_PUBLIC_SENTRY_DSN --value "https://...ingest.sentry.io/..." --visibility plaintext
```

Each build:

```bash
npx eas-cli@latest build -p android --profile preview
```

The free plan queues the build on Expo's servers. When it finishes, the build page has a QR code and a download link: open it on an Android phone and install the APK (allow installs from the browser when Android asks).
