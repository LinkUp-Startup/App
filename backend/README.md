# LinkUp API (ASP.NET Core)

Backend for the LinkUp night planner. .NET 10 SDK is pinned in `global.json`.

## Run

```bash
dotnet run --project backend/src/LinkUp.Api
```

Listens on `http://0.0.0.0:5000` (what the app's `EXPO_PUBLIC_API_URL` expects; Android emulator reaches it via `10.0.2.2`).

- Swagger UI (development only): http://localhost:5000/swagger
- OpenAPI spec: http://localhost:5000/openapi/v1.json
- Health check: `GET /health` — `200` when the API and database are reachable, `503` otherwise
- Generate plans: `POST /api/plans/generate`

## Lleida weather (#343)

Inject `IWeatherForecastService` and pass the plan's `StartTime`, `EndTime` and cancellation token to
`GetForecastAsync`. The service uses the venue time zone
(`Europe/Madrid`) and accepts windows up to the planner's 12-hour limit, within today and the next 15 local dates.

[Open-Meteo](https://open-meteo.com/en/docs) reports precipitation over the preceding hour. For a 21:00–02:00
visit the five intervals end at 22:00 through 02:00. Partial hours are included. UTC queries and Unix timestamps
preserve skipped and repeated local hours. Temperature is measured at the interval end. Missing temperature,
rain, showers or weather code remain null. Missing hourly totals, probabilities or timestamps invalidate the window.

The in-process cache shares requests covering the same hourly intervals. `Fetched` and `Cached` are fresh.
After a failed refresh, `Stale` preserves the original UTC `FetchedAt` until the maximum age. Failures pause
retries for that window for one minute. `Unavailable` has no hours or retrieval time and implies no weather conditions.
Restarts clear the cache. Instances do not share data.

Override `WeatherOptions` defaults through the `Weather` configuration section or environment variables.

| Variable | Default |
| --- | --- |
| `Weather__BaseUrl` | `https://api.open-meteo.com/v1/` |
| `Weather__Latitude` | 41.6164 |
| `Weather__Longitude` | 0.6236 |
| `Weather__TimeoutSeconds` | 5 |
| `Weather__RefreshMinutes` | 30 |
| `Weather__MaxAgeMinutes` | 120 from retrieval, including fresh time |

### Outdoor stops (#344)

After the standard venue and price filters, the solo and group planners request one forecast for the night.
`Indoor` and `IndoorAndOutdoor` venues can host guests inside.
`Outdoor` and unknown settings need a dry interval, including promoted venues. No classification is guessed
from the activity, name or tags. The existing outdoor preference matches venues with a terrace or outside space.

An hour is unsuitable if the forecast shows any precipitation, rain or showers, a wet WMO code
(drizzle, rain, rain showers or thunderstorms), or certain precipitation (100%). A probability below 100%
alone does not establish rain. A required zero total can establish dry conditions when optional components
are absent. Missing hours never count as dry. Only fresh fetched or cached forecasts support outdoor visits.
Stale or unavailable forecasts leave indoor options eligible. Too few suitable venues returns HTTP 422.

Adjacent dry hours form windows. Every outdoor stop must fit entirely inside a window, so a visit may end
when rain starts or begin when rain ends. Candidates must have a usable dry opening slot before ranking.
The AI receives the windows and the server checks each stop after trimming to opening hours on both attempts.
Invalid stops are dropped before pricing. The local planner and swap suggestions also respect dry windows.

### Weather on the plan (#345)

`PlanDto.weatherSummary` is an optional display snapshot. Generation and swaps share one forecast across
outdoor validation and all resulting plans, even when every venue has indoor space. For each final plan,
the server selects the elapsed hours overlapping its first start through its last end, including travel.
It averages the available hourly temperatures, counting partial hours once, and rounds to whole °C.
Missing temperature is omitted. Wet conditions take precedence over clear or cloudy periods, using the
same dry-hour decision as the outdoor filter.

A stale forecast is explicitly marked as potentially outdated. A missing or incomplete forecast yields
null, which both clients show as “Weather forecast unavailable”. Saved, shared, received and group plans
retain the planning-time line without making fresh weather requests. Like the plan title and description,
the saved snapshot is display text only. Eligibility always uses the server forecast.

## Local database

PostgreSQL 18 runs in a container defined in `docker-compose.yml` at the repo root. The image is multi-arch (x86-64 and ARM64), so it works on every laptop and on the VPS.

### Requirements

| OS      | Install                                                                                                  |
| OS      | Install                                                                                                      |
| ------- | ------------------------------------------------------------------------------------------------------------ |
| Windows | [Docker Desktop](https://docs.docker.com/desktop/setup/install/windows-install/) (WSL 2 backend)             |
| macOS   | [Docker Desktop](https://docs.docker.com/desktop/setup/install/mac-install/)                                 |
| Linux   | Docker Engine + Compose plugin, Docker Desktop, or Podman (use `podman compose` instead of `docker compose`) |

Plus the .NET 10 SDK (any 10.0 feature band, see `global.json`).

### First-time setup

From the repo root:

```bash
docker compose up -d                          # 1. start PostgreSQL
docker compose ps                             # 2. wait until STATUS shows "healthy"
cd backend && dotnet tool restore && cd ..    # 3. install the pinned dotnet-ef CLI
dotnet run --project backend/src/LinkUp.Api   # 4. start the API
curl http://localhost:5000/health             # 5. expect "database":"healthy"
```

No extra configuration needed: `appsettings.Development.json` already points at this database.

### Everyday commands

```bash
docker compose up -d          # start (data persists in the `linkup_db-data` volume)
docker compose down           # stop, keep data
docker compose down -v        # stop and wipe the database
docker compose exec db psql -U linkup -d linkup   # SQL shell
```

| Setting  | Default     |
| -------- | ----------- |
| Host     | `localhost` |
| Port     | `5432`      |
| Database | `linkup`    |
| User     | `linkup`    |
| Password | `linkup`    |

These are local-only development credentials. To change them, copy `.env.example` to `.env` in the repo root and edit it, then set the matching connection string (see [Configuration](#configuration)).

### Troubleshooting

| Problem                                                                       | Fix                                                                                                                          |
| ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `failed to connect to the docker API` / `Cannot connect to the Docker daemon` | Docker isn't running: start Docker Desktop, or `sudo systemctl start docker`. Podman: `systemctl --user start podman.socket` |
| `port is already allocated` / `address already in use` on 5432                | A local PostgreSQL is running. Stop it, or set `POSTGRES_PORT=5433` in `.env` and use `Port=5433` in the connection string   |
| `/health` returns `503` with `"database":"unhealthy"`                         | Container not running or not healthy yet (`docker compose ps`), or the connection string doesn't match `.env`                |
| `password authentication failed` after changing `.env`                        | The password is only set when the volume is first created. Reset with `docker compose down -v` (wipes data)                  |
| `A compatible .NET SDK was not found`                                         | Install a .NET 10 SDK                                                                                                        |

## Database tooling

EF Core (with the Npgsql PostgreSQL provider) is the ORM. The `dotnet-ef` CLI is pinned as a local tool in `dotnet-tools.json`; restore it once per clone:

```bash
cd backend
dotnet tool restore
dotnet ef --version
```

Migrations live in `src/LinkUp.Api/Data/Migrations`. Run from `backend/`:

```bash
dotnet ef migrations add <Name> --project src/LinkUp.Api --output-dir Data/Migrations   # after changing entities
dotnet ef database update --project src/LinkUp.Api                                     # apply to the local database
dotnet ef migrations remove --project src/LinkUp.Api                                   # undo the last, unapplied migration
```

To apply to another database (e.g. `project_dev`), set `ConnectionStrings__Default` for that command. Commit the generated migration files together with the entity changes.

### Data model

| Table | Holds | Relations |
| --- | --- | --- |
| `Venues` | Curated Lleida venues, seeded from `Data/Seed` | has many `VenueOpeningHours` |
| `VenueOpeningHours` | One opening slot per row (day, opens, closes) | deleted with its venue |
| `users` | Accounts | has many `Plans` |
| `Plans` | A night plan: title, summary, cost per person, total distance | belongs to at most one of: an account (`UserId`), a group round (`GroupPlanRoundId`) or a sent plan (`SentPlanId`); deleted with it; has many `PlanItems` |
| `PlanItems` | One stop: venue, `Position` (0-based, unique per plan), times, cost, distance from the previous stop (the first from the start location) | deleted with its plan; a venue used in a plan can't be deleted (set `IsActive = false` instead) |
| `Groups` | Friends who plan together: a name | has many `GroupMembers` |
| `GroupMembers` | One user in one group, with a `Role` (`Owner` or `Member`); exactly one owner, the creator | deleted with the group or the account; a user can be in several groups |
| `GroupPlanRounds` | The 2-3 plans generated together for a group, with the group size (member count), who generated them and `ClosedAt` (set when the owner closes the vote) | deleted with the group (only the newest 20 are kept); `CreatedById` is cleared when that account is deleted |
| `GroupPlanVotes` | One member's vote for one plan of a round; the key is round + member, so a member has one vote per round and changes it by updating the row | deleted with its round, its plan or the member's account; votes of members who left the group are kept but not counted |
| `GroupPlanAnswers` | Whether one member is going to the plan the group chose; the key is round + member, so a member has one answer per round and changes it by updating the row | deleted with its round, its plan or the member's account; answers of members who left the group, or about a plan that is no longer the chosen one, are kept but not counted |
| `SentPlans` | A plan a user sent to a friend: who sent it, who received it, when; owns the friend's copy in `Plans` | deleted with the recipient's account (only the newest 100 per recipient are kept); `SenderId` is cleared when the sender's account is deleted |

Plan item times are stored in UTC; EF converts any offset on write. Read items sorted by `Position`.

## Docker image

`backend/Dockerfile` is a multi-stage build that works on ARM64 (the VPS) and x86-64. Build context is `backend/`:

```bash
docker build -t linkup-api backend
docker compose up -d   # the database
docker run --rm --network linkup_default -p 8080:8080   -e "ConnectionStrings__Default=Host=db;Port=5432;Database=linkup;Username=linkup;Password=linkup" linkup-api
curl http://localhost:8080/health
```

- Listens on port **8080** in the container, runs as a non-root user, and uses the `Production` environment (no Swagger).
- All configuration comes from environment variables, e.g. `ConnectionStrings__Default`, `Cors__AllowedOrigins__0`.
- To build for ARM64 from another machine: `docker buildx build --platform linux/arm64 backend`. The build stage always runs on your own architecture, so no emulation of the .NET SDK is needed.

### Migrations on startup

The API applies pending migrations when it starts (`Database:MigrateOnStartup`, default `true`), so deploying a new migration updates the database. It retries for a few seconds while the database comes up, and refuses to start if migrating still fails (a failed deploy beats running against an outdated schema). EF Core locks the database while migrating, so several instances starting at once is safe. `MigrationOnStartupTests` checks this against a database that is one migration behind.

| Setting (env var)                      | Default |                                                                            |
| -------------------------------------- | ------- | -------------------------------------------------------------------------- |
| `Database__MigrateOnStartup`           | `true`  | Set `false` to apply migrations manually with `dotnet ef database update`. |
| `Database__MigrationMaxAttempts`       | `5`     | Connection attempts before giving up.                                      |
| `Database__MigrationRetryDelaySeconds` | `3`     | Wait between attempts.                                                     |

## Accounts

| Endpoint | Success | Errors |
| --- | --- | --- |
| `POST /api/auth/register` `{ email, password, displayName }` | `201` with `{ accessToken, expiresAt, user }` | `400` invalid input, `409` email already registered |
| `POST /api/auth/login` `{ email, password }` | `200` with `{ accessToken, expiresAt, user }` | `400` missing fields, `401` wrong email or password |
| `GET /api/auth/me` (needs a token) | `200` with `{ id, email, displayName }` | `401` no, invalid, expired or unknown-account token |

- Send the token as `Authorization: Bearer <accessToken>`. In Swagger UI (`/swagger`) use the **Authorize** button; `/api/auth/me` and `/api/saved-plans` show a lock. Plan generation stays public so the app works without an account (guest mode).
- Tokens are JWTs signed with HMAC-SHA256, valid for 60 minutes by default, and carry the account id (`sub`), email and display name. A valid token for an account that has been deleted gets `401`.
- Passwords are hashed with ASP.NET Core's `PasswordHasher` (PBKDF2); only the hash is stored and it is never returned.
- Emails are trimmed and lowercased, so they are case-insensitive. Password length is 8-128.
- Login gives the same `401` for an unknown email and a wrong password, and takes the same time for both.
- Request bodies are only logged in Development (they contain personal data such as the start location and notes), and never for `/api/auth/*`; tokens are never logged. Keep that when adding auth endpoints: put `[HttpLogging(...)]` without `RequestBody` on the controller.
- To protect an endpoint, add `[Authorize]`. The signed-in account id is `User.FindFirst("sub")`.

### Token settings

| Setting (env var) | Default | |
| --- | --- | --- |
| `Jwt__SigningKey` | none | **Required, at least 32 characters.** The API refuses to start without it. Anyone who knows it can sign in as any account, so never commit it: generate a long random value and set it in Dokploy next to the connection string. |
| `Jwt__AccessTokenMinutes` | `60` | Token lifetime. |
| `Jwt__Issuer` / `Jwt__Audience` | `linkup-api` / `linkup-app` | Tokens for other values are rejected. |

`appsettings.Development.json` has a development-only key so `dotnet run` works locally. Changing the key signs everyone out.

## Saved plans

Plans saved to an account, so they show up on every device (#88). Guests keep their plans on the device only (see the app's `storage/saved-plans.ts`); the app uploads them when the person logs in.

| Endpoint (all need a token) | Success | Errors |
| --- | --- | --- |
| `GET /api/saved-plans` | `200` with `{ plans: [{ plan, savedAt }] }`, most recently saved first | `401` |
| `PUT /api/saved-plans/{id}` with a plan as returned by `/api/plans/generate` | `200` with `{ plan, savedAt }` | `400` invalid plan, `401` (also when the account was deleted), `409` the account is at its limit of 200 plans |
| `DELETE /api/saved-plans/{id}` | `204`, also when it wasn't saved | `401` |

- `PUT` is idempotent: saving the same id again replaces the plan and counts as saved now. The id must be a GUID (what the generator returns) and match the plan's `id`.
- The venues are read from the database: only each stop's venue id, times, costs and activity are taken from the request, so a request can't change a venue's name or address.
- A plan has 1 to 10 stops in order without overlap, each ending after it starts; costs and distances must be non-negative and fit their columns (at most €999,999.99 per person, 1000 km). A price that was unknown stays unknown (`null`).
- Plans belong to the account (`Plans.UserId`) and are deleted with it. Plan ids are per account (`Plans.SourcePlanId`, unique per account): another account saving the same id, e.g. a shared plan, gets its own copy. One account can't see, replace or delete another's plans; `DELETE` answers `204` either way so it doesn't reveal whether a plan exists.
- Saves for one account run one after the other (a PostgreSQL advisory lock per account), so a double tap or two devices saving at once can't create duplicates, fail, or overshoot the limit.

## Saved default preferences

`GET /api/users/me/preferences` and `PUT /api/users/me/preferences` require a bearer
token and read/replace only the signed-in user's defaults. PUT replaces all five
fields; omitted or null values clear them. See [Preferences API](../docs/user-preferences-api.md)
for examples, shared plan validation, and persistence details.

## AI

Plans are combined by OpenAI **GPT-6 Luna** (`gpt-6-luna`, Responses API with Structured Outputs), called only from the API (`Ai/OpenAiClient.cs`). The app never sees the key or talks to OpenAI.

### API key

Create a key in the OpenAI dashboard (project **LinkUp**, with a monthly budget limit) and keep it out of the repo, `appsettings*.json` and the app:

```bash
dotnet user-secrets set "Ai:ApiKey" "sk-..." --project backend/src/LinkUp.Api   # local
```

On the server (Dokploy) set the environment variable `Ai__ApiKey`. Without a key the API still starts and logs a warning; `/api/plans/generate` then returns stub plans, a night at each of the first two candidates, so the app works end to end.

### Settings

| Setting (env var) | Default | |
| --- | --- | --- |
| `Ai__Model` | `gpt-6-luna` | |
| `Ai__ReasoningEffort` | `low` | `none` … `max`; higher costs more output tokens and time |
| `Ai__MaxOutputTokens` | `4000` | Caps one request's cost; reasoning tokens count towards it |
| `Ai__AttemptTimeoutSeconds` | `25` | One attempt |
| `Ai__TotalTimeoutSeconds` | `55` | All AI work for one generation, retries included; stays under the app's 60 s timeout |
| `Ai__MaxRetries` | `2` | Retried on 429, 5xx and timeouts |
| `Ai__InputPricePerMillionTokens` / `Ai__OutputPricePerMillionTokens` | `0.10` / `0.50` | USD list prices, only for the cost estimate in the logs |

### Plan generation

#### Promoted venues (#333)

The database flag `Venues.IsPromoted` defaults to false. Only database operators can set it.
After eligibility, pricing and taste filtering, each activity's weighted shuffle gives an ordinary
venue weight 1, a promotion 1.5 and a liked venue 3. Weights do not stack. Disliked venues and
categories get no promotion boost. When the whole list fits, all candidates reach the AI.
The prompt uses promotion only to break ties after group preferences.

Each plan may keep zero or one promoted stop. The validator keeps the earliest valid promoted
visit, discards repeat visits and later promotions, then prices the remaining stops for the group.
It applies the same checks to both AI attempts. The local stub considers eligible promotions first,
fits visits to opening slots and checks pairs against the same budget and promotion limit.
Swap options count promoted stops that would remain after replacement.

#### Generation steps

`POST /api/plans/generate`: filter venues → select candidates → `AiPlanService` → validate → plans.

1. **Candidates** (`Planning/CandidateSelector.cs`): at most `PlanGeneration__MaxAiCandidates` (default 20) of the filtered venues go to the AI, split evenly across the selected activities and picked at random, so a broad request stays at about 3,500 input tokens (~$0.0007) and repeating it gives other venues. The AI may only use the venues it was sent.
2. **Prompt** (`Planning/PlanPrompt.cs`): instructions plus compact JSON with the preferences and only the filtered candidates (id, name, category, prices, opening hours, tags, and `distanceFromStartKm` when the request has a `startLocation`), all times in `Europe/Madrid`. `PlanPrompt.Version` (e.g. `plans-v3`) is logged with every generation: bump it whenever the prompt, its input or the schema change.
3. **Structured output** (`Planning/PlanSchema.cs`): OpenAI strict JSON schema `{ plans: [{ title, summary, stops: [{ venueId, startTime, endTime }] }] }`. Output that doesn't parse gets one more try.
4. **Validation** (`Planning/PlanValidator.cs`), repairing rather than rejecting:
   - stops whose venue is not a candidate, has unreadable times or lies outside the window are dropped; stops spilling over the window are trimmed to it
   - a stop must lie inside one of the venue's opening slots (overnight slots included): one that runs past closing time is trimmed to the slot it overlaps most, and dropped when less than 30 minutes are left
   - stops are sorted; overlapping stops, repeat visits and stops beyond 4 are dropped
   - empty plans, plans with the same venues as an earlier one (in any order) and plans beyond 3 are dropped
   - prices and distances come from the database, never from the AI; #48's cost estimator prices the repaired plan, and #50 rejects incomplete or over-budget group totals before returning any successful plan. See [budget validation](../docs/plan-budget-validation.md).
5. **2 or 3 plans** (#71): with fewer than 2 distinct valid plans the AI gets one more try, and the valid plans from both attempts are combined. Every alternative is budget-checked. Still fewer than 2, or the AI is down: `502` problem details, with a specific budget explanation when costs prevent a verified result. Fewer than 2 matching venues never reach the AI (`422`, see [venue-filtering.md](../docs/venue-filtering.md)).

### Usage logs

Every request logs one line with tokens, latency, estimated cost and OpenAI's request id, never the prompt or the key:

```
AI gpt-6-luna completed in 2140 ms: 3000 input + 800 output tokens (200 reasoning), ~$0.00070 (request req_123)
```

Failures (error status, timeout, refusal, truncated output) are logged as warnings or errors with the same request id.

## Rate limiting

Keeps scrapers and bots from flooding the API or spending the AI budget, while staying loose enough for a classroom demo where many phones share one Wi-Fi (one public IP). Over a limit the API answers `429` problem details with a `Retry-After` header, and the app shows "Too many requests right now. Wait a minute and try again."

| Setting (env var) | Default | Counted per |
| --- | --- | --- |
| `RateLimiting__RequestsPerMinute` | `300` | client IP, every endpoint (only stops floods) |
| `RateLimiting__GenerationsPerMinute` | `5` | account when logged in, otherwise client IP |
| `RateLimiting__GenerationsPerHour` | `30` | account when logged in, otherwise client IP |
| `RateLimiting__GenerationsPerDay` | `1000` | everyone together (≈ $0.70 a day at ~$0.0007 per generation) |

- Logged-in users are limited per account, so demo accounts on one network don't share a limit. For a big demo with guests, raise the values in Dokploy and redeploy.
- Behind Dokploy's Traefik the client IP comes from `X-Forwarded-For`, trusted only from private addresses (`RateLimiting__TrustedProxyNetworks__0`, …; defaults to the Docker ranges). A client reaching the API directly can't fake its IP with that header.
- Counters live in memory: a restart resets them, and each instance counts separately.

## Tests

xUnit tests live in `tests/LinkUp.Api.Tests`: unit tests, isolated SQLite relational tests, and HTTP tests that run the real API in memory (`WebApplicationFactory`, see `ApiFactory`). Most need no database server. The full suite also includes PostgreSQL tests for accounts, migrations, persistence and filtering: start it with `docker compose up -d` first. Each PostgreSQL test class creates a throwaway database, migrates it with the real migrations and drops it afterwards. To use another test server, set `TEST_POSTGRES` to an Npgsql connection string that may create databases. CI supplies PostgreSQL automatically.

```bash
dotnet test backend/LinkUp.sln
dotnet test backend/LinkUp.sln --collect:"XPlat Code Coverage;Format=opencover"   # with coverage
```

Run all portable filtering and Haversine tests from the repository root with one command,
without Docker, a running PostgreSQL server, API keys or interactive setup:

```bash
dotnet test backend/LinkUp.sln --filter "(FullyQualifiedName~VenueFiltering|FullyQualifiedName~VenueOpenAtTests|FullyQualifiedName~GeoDistanceTests)&FullyQualifiedName!~Postgres"
```

Append `--collect:"XPlat Code Coverage;Format=opencover"` to collect the same report format as
SonarQube CI. The existing CI solution command also discovers the native PostgreSQL combination
tests. See [filtering verification](../docs/venue-filtering.md#filtering-regression-suite-61)
for scenarios, isolation and provider limitations.

## Structure

```
backend/src/LinkUp.Api/
  Controllers/   HTTP endpoints. Thin: bind, call a service, return a DTO.
  Services/      Business logic behind interfaces (IPlanService), registered in Program.cs.
  Dtos/          Request/response records. Mirror app/src/types/api.ts (camelCase JSON, enums as camelCase strings).
  Data/          EF Core AppDbContext and entity configurations.
  Middleware/    Cross-cutting: global exception handling (ProblemDetails).
  Options/       Strongly typed configuration sections.
```

Conventions: constructor injection, one interface per service, controllers never touch data access directly.

## Configuration

- `appsettings.json` holds defaults, `appsettings.Development.json` holds local development overrides.
- Never commit secrets. Override any setting with an environment variable, using `__` for nesting, e.g. `Cors__AllowedOrigins__0=https://example.com`. Future secrets (DB connection string, AI key) go the same way, e.g. `ConnectionStrings__Default`.
- `appsettings.*.local.json` and `.env` are git-ignored for machine-specific values.
- Database: `ConnectionStrings:Default`. Accepts the Npgsql format (`Host=...;Port=...;Database=...;Username=...;Password=...`) or a `postgresql://user:password@host:port/database` URL (the format Dokploy shows). The API refuses to start without it.
  - **Local** (default): `appsettings.Development.json`, matching the docker-compose database.
  - **Local against another database** (e.g. the dev server): use user-secrets, stored outside the repo:
    ```bash
    dotnet user-secrets set "ConnectionStrings:Default" "<connection string>" --project backend/src/LinkUp.Api
    dotnet user-secrets clear --project backend/src/LinkUp.Api   # back to the local database
    ```
  - **Server** (Dokploy): set the environment variable `ConnectionStrings__Default`.

## Error monitoring

Unhandled errors, traces and logs go to Sentry (project `linkup-api`) when `Sentry:Dsn` is set. `appsettings.Production.json` sets it, so only the Docker image sends anything; local runs and tests don't. No personal data is sent: no IP addresses, users, cookies or request bodies. Setup: [docs/production.md](../docs/production.md).

## Premium (Stripe, test mode)

Premium is bought in 30-day periods through Stripe Checkout, **in test mode only**: a live key (`sk_live_…`) stops the API at startup.

- `POST /api/billing/checkout` (logged in): returns `{ url }`, a Checkout page for one period. `503` when the server has no Stripe keys.
- `POST /api/billing/webhook`: Stripe calls this on `checkout.session.completed`. The `Stripe-Signature` header is checked against the webhook secret, and old timestamps are refused. Each paid session is stored once in `PremiumPurchases`, so a repeated event changes nothing. Paying extends premium from its current end, or from now.
- `GET /api/auth/me` (and login/register) return `isPremium` and `premiumUntil`.

Keys stay out of the repo. Locally:

```bash
dotnet user-secrets set "Stripe:SecretKey" "sk_test_..." --project backend/src/LinkUp.Api
dotnet user-secrets set "Stripe:WebhookSecret" "whsec_..." --project backend/src/LinkUp.Api
stripe listen --forward-to localhost:5000/api/billing/webhook   # prints the whsec_ for local testing
```

On the server (Dokploy) set `Stripe__SecretKey` and `Stripe__WebhookSecret`. In the Stripe dashboard (test mode) add a webhook endpoint `https://linkup-api.th7bo.dev/api/billing/webhook` for the `checkout.session.completed` event; its signing secret is `Stripe__WebhookSecret`.

| Setting (env var) | Default | |
| --- | --- | --- |
| `Stripe__PriceCents` | `399` | Price of one period |
| `Stripe__Currency` | `eur` | |
| `Stripe__PremiumDays` | `30` | Length of one period |
| `Stripe__ReturnUrl` | `https://linkup.th7bo.dev/premium` | Checkout returns here with `?status=paid` or `?status=cancelled` |

Pay with test card `4242 4242 4242 4242`, any future date and any CVC.
