# LinkUp API load checks (#365)

See the [Sprint 3 performance report](../docs/load-test-results.md) for before-and-after results and the [run ledger](issue-366.md#run-ledger) for individual measurements.

Run manually from the repository root with Node 22, Git and Docker Compose v2.39+ (Linux containers). No npm install or host k6 required. The stack uses Grafana k6 1.4.0 and the existing backend Dockerfile. No ordinary CI job generates traffic.

## Safety and execution

Only run a scenario with explicit approval for that target, load and time window. The #365 smoke run and #366 comparisons had separate approval for disposable local stacks. Production Setup still blocks a production-like benchmark. The preview APK points to production. Never use it, a public URL, a proxy or a tunnel.

The launcher uses fixed executable locations to avoid PATH lookup. Windows uses Git in `C:\Program Files\Git\cmd` and Docker Desktop in `C:\Program Files\Docker\Docker\resources\bin`. Linux uses `/usr/bin/git` and `/usr/bin/docker`. macOS uses `/usr/bin/git` and Docker Desktop's `/Applications/Docker.app/Contents/Resources/bin/docker`. Other installations require a reviewed path change. No fallback searches the caller's PATH.

Offline verification needs only Node 22 and the checkout. The tests mock child processes for the launcher and supply in-memory k6 modules for the script. The syntax check uses the running Node executable. Run from the repository root to produce repository-relative LCOV paths for SonarQube.

```powershell
node --experimental-test-coverage --test-coverage-lines=80 --test-coverage-branches=80 --test-coverage-exclude='**/*.test.mjs' --test-coverage-exclude='**/__tests__/**' --test-reporter=spec --test-reporter-destination=stdout --test-reporter=lcov --test-reporter-destination=performance/lcov.info --test performance/verify.test.mjs
```

For an approved disposable smoke run use a clean PowerShell session.

```powershell
$env:TARGET = 'disposable'
$env:API_URL = 'http://127.0.0.1:8080'
$env:SCENARIO = 'smoke'
node performance/run.mjs
```

The URL is loopback **inside the API container's network namespace**. No host API, DNS lookup, published port or shared development database is involved. Both the launcher and k6 check the exact allowlist entry. k6 requires a Compose-mounted isolation marker, disables redirects per request and globally, and receives only selected variables. No arbitrary k6 options pass through the launcher. Use the launcher exclusively.

Each invocation creates a unique Compose project and checks its resolved configuration. The internal-only network contains a fresh PostgreSQL 18 tmpfs and Release .NET 10 API with the LoadTest environment, startup migrations, curated Lleida seed and normal JWT, authorization, logging and rate limits. No production settings, keys or DSN. Weather points to closed loopback and the fixed historical Friday fixture avoids live forecasts. AI uses StubPlanService. No billing, email, share, route or exchange-rate calls. The runner waits for health, inspects with k6, runs one scenario and removes the project in a finally block. If interrupted, inspect Docker for the printed project name before removing only that project's resources.

Setup checks database health and venues, registers one synthetic account, verifies its JWT, sets preferences, generates one stub plan set and saves one plan. The VUs share that token and fixture. Updates replace identical defaults. No data survives teardown. Optional TEST_EMAIL must be a lowercase synthetic address at example.invalid and TEST_PASSWORD must be a new test-only value of 16–128 characters. Leave both unset for automatic provisioning with a random password. DB and signing secrets are independently generated each run. Never share Docker inspect output or enable HTTP debug logging.

## Workload

These are engineering assumptions drawn from app/src/api, web/src/lib/api.ts and the controllers. No production traffic distribution or latency objectives were found. The clients use detail, account and plan reads. The venue list also exercises the full catalogue query.

| SCENARIO | VUs | Schedule | Pause after each request | Cycle |
| --- | ---: | --- | ---: | --- |
| smoke | 1 | 30 s | 3 s | reads plus update |
| normal | 3 | 60 s | 2 s | weighted reads |
| increased | 3 to 6 to 0 | 30 s up, 60 s hold, 30 s down | 2 s | weighted reads |
| mixed | 3 | 60 s | 2 s | weighted reads plus update |
| plans | 1 | 60 s | 16 s | generate only |

Reads cycle through detail, venues, preferences, saved, me and groups. Weighted reads add detail twice, saved once and preferences once. Mixed inserts update before those extra reads. One global iteration index rotates through the cycle and seeded venue IDs. This is a closed workload. Throughput falls as latency grows.

| Key | Request |
| --- | --- |
| detail | GET /api/venues/{id} |
| venues | GET /api/venues |
| preferences, update | GET and PUT /api/users/me/preferences |
| saved | GET /api/saved-plans |
| me | GET /api/auth/me |
| groups | GET /api/groups |
| generate | POST /api/plans/generate |

Setup also uses GET /health, POST /api/auth/register and PUT /api/saved-plans/{id}. Registration expects 201, all others 200 and endpoint-specific JSON. No intentional error traffic. A 401, 422, 429, redirect or server failure fails the check. Filtering has no standalone HTTP route. Generation uses dinner and drinks, €50 per person, four people, walking within 5 km of Lleida centre and a fixed opening-hours window. It checks populated plans and cost bounds. This measures filtering and stub processing without provider latency.

For a **separately approved** scenario retain TARGET and API_URL above, select exactly one of the following commands and run it manually.

```powershell
$env:SCENARIO = 'normal'; node performance/run.mjs
$env:SCENARIO = 'increased'; node performance/run.mjs
$env:SCENARIO = 'mixed'; node performance/run.mjs
$env:SCENARIO = 'plans'; node performance/run.mjs
```

USERS caps at 8 (1 for smoke/plans, minimum 4 for increased). SECONDS_HOLD accepts 10–240 (smoke up to 30). RAMP_UP and RAMP_DOWN each accept 10–90 seconds for increased only. Total scheduled time caps at 300 seconds plus up to 10 seconds graceful stop and separate setup. TIMEOUT_SECONDS defaults to 5 (1–10). PAUSE_SECONDS caps at 30 and must keep sustained workload at or below 4 requests/s, below the API's 300/minute IP limit. Smoke requires at least 3 seconds, generation 16 seconds to respect 5/minute including setup. MIX accepts up to 30 comma-separated keys from the scenario, with repeats for weights. Include every smoke key. Allow enough time for each selected endpoint or its count threshold fails.

## Reading the results

The runner prints the output directory. REPORT_DIR overrides the default performance/results root. Every run gets a separate linkup-load-* directory. Keep the following files together outside Git.

- `<scenario>.json` records UTC finish, Git HEAD, effective configuration, k6 elapsed time, VUs, total requests, workload and endpoint counters/rates, mean, median, p90, p95 and p99 in ms, checks, timeouts and failed rules. Use a clean checkout for comparisons. The revision identifies HEAD and cannot capture uncommitted changes.
- `containers.jsonl` samples Docker CPU and memory for the API and database where supported. `before.csv` and `after.csv` contain cumulative pg_stat_database counters. Subtract the snapshots for transactions, blocks, temporary bytes and deadlocks. These include setup, health probes and measurement overhead. They cannot attribute resource use to an individual query.

Use the scenario:workload series for comparisons and the name series to locate outliers. The unfiltered http_reqs includes fixtures. Rate values use k6's elapsed denominator. For http_req_failed the positive samples (passes) are HTTP failures and the negative samples (fails) are successful responses. CLI labels show this directly. Setup uses a separate 30 s request timeout, 180 s overall. Checks and timeouts include setup. An empty workload or failed setup is invalid for benchmarking.

Provisional engineering thresholds are p95 below P95_MS (500), p99 below P99_MS (1000), HTTP failure percentage below ERROR_PERCENT (1), zero timeouts and all correctness checks passing. Every selected endpoint must be sampled. Incorrect responses fail even when the aggregate HTTP error rate is low. k6 exits nonzero and prints failed rules. See Grafana's [thresholds](https://grafana.com/docs/k6/latest/using-k6/thresholds/), [error codes](https://grafana.com/docs/k6/latest/javascript-api/error-codes/) and [custom summaries](https://grafana.com/docs/k6/latest/results-output/end-of-test/custom-summary/).

## Local verification only, 21 December 2026

The PowerShell smoke command above ran against backend HEAD `c57e84fbc96c9fead751030e6f7051dac1779fa8` with the new scripts uncommitted. The completed run's local artifacts are under `performance/results/linkup-load-4e85ab8a8888/`. The directory is ignored. The 71-venue seed, shared Docker Desktop resources, single account and cold queries limit interpretation.

All 16 checks passed (7 setup and 9 workload requests). Zero HTTP failures or timeouts. The 30 s scheduled window yielded 0.30 workload requests per scheduled second. k6 reported 0.168 workload requests/s over 53.63 s including setup. Workload latency in ms was 379.0 mean, 238.3 median, 767.1 p90, 954.0 p95 and 1103.6 p99. The run exited nonzero on the provisional latency rules.

Saved plans (1141 ms, one sample) exceeded both latency rules. Venue detail (642 ms p95, two samples) and groups (528 ms, one sample) exceeded p95. These are candidates to remeasure. The sample cannot establish a bottleneck. Database snapshots showed 110 additional commits, 40 blocks read, 3207 cache hits and no additional rollbacks, deadlocks or temporary bytes. CPU and memory samples were unavailable because Compose rejected multiple service filters. The runner now requests project-wide stats. A previous fixture attempt timed out before the workload under the original 5 s setup limit.

## Production Setup handoff

1. Obtain a dedicated non-production Docker host with approved resources and explicit scenario and time limits. Verify isolated routing, denied egress, no shared DB, mounts, secrets or production integrations. Keep the API and k6 sidecar on private loopback. A remote URL alone is never sufficient. A different topology needs a reviewed allowlist and isolation check before use.
2. Match the production CPU, memory, architecture, PostgreSQL version, indexes and middleware as closely as possible. Document proxy/TLS differences, shared generator resources, tmpfs, cold caches and the single synthetic account. Replace the small seed with an approved reproducible synthetic fixture at representative volume before drawing production conclusions. Preserve the seed version, host specs, image digests and load script version with the artifacts.
3. From a clean checkout on that host run offline checks and smoke first. Review errors, sample counts and resource headroom. Only then run individually approved normal, increased, mixed and stub plan workloads. Stop on sustained failures or resource exhaustion. Repeat under identical conditions.
4. For #366 compare like-for-like read cycles, throughput, median and tails, failure rates and request volume. Prioritize repeatable high-impact endpoints, correlate with resources and investigate using isolated logs. Sparse samples cannot establish tail latency. For #367 retain both revisions' artifacts, commands, environment notes and matching configurations. No production baseline or optimization claim is implied by smoke output.
