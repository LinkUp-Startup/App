# LinkUp API load test results

Sprint 3 · 21 December 2026 · [#364](https://github.com/LinkUp-Startup/App/issues/364) · [Run ledger](../performance/issue-366.md#run-ledger) · [Measurement data (CSV)](load-test-results.csv)

## Executive summary

**The venue catalogue was faster under repeated catalogue requests. Normal application reads showed no overall speedup.** After #366 split the venue query, the catalogue-only median fell **18.22%** and PostgreSQL sent **68.89% less data**. In the six-endpoint workload, mean latency rose **3.81%** and p95 rose **8.42%**. Throughput changed by less than 1% in both profiles.

All eight comparison runs passed the provisional engineering thresholds. They covered **997 workload requests** plus **56 setup requests**, with zero HTTP failures, timeouts or failed checks. All traffic stayed inside approved, disposable local environments. The live API was never tested.

The local before-and-after numbers are documented. [Production Setup #297](https://github.com/LinkUp-Startup/App/issues/297) still blocks representative deployment testing for #364. These results cannot establish production capacity or compliance with a production service-level objective.

## Before and after

Each column summarizes **two runs** of the same profile and version. Latencies are in milliseconds. Positive improvement means faster responses or higher throughput. A negative value means a regression.

| Metric | Catalogue before | Catalogue after | Improvement | Normal before | Normal after | Improvement |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Mean latency | 8.565 | 6.975 | +18.56% | 6.429 | 6.674 | −3.81% |
| Median latency | 6.892 | 5.636 | +18.22% | 4.112 | 4.299 | −4.56% |
| p90 latency | 10.599 | 8.866 | +16.35% | 8.874 | 9.241 | −4.14% |
| p95 latency | 13.738 | 12.547 | +8.67% | 17.339 | 18.799 | −8.42% |
| p99 latency | 47.675 | 36.234 | +24.00% | 39.226 | 39.149 | +0.20% |
| k6 workload requests/s | 2.741 | 2.733 | −0.29% | 1.542 | 1.537 | −0.27% |
| Workload requests, total | 318 | 319 | — | 180 | 180 | — |
| HTTP requests including setup, total | 332 | 333 | — | 194 | 194 | — |
| HTTP failure rate | 0% | 0% | Unchanged | 0% | 0% | Unchanged |
| Timeouts, total | 0 | 0 | Unchanged | 0 | 0 | Unchanged |

**p95 latency** · Each block represents approximately 1 ms, rounded to the nearest millisecond.

```text
Catalogue  before  ██████████████       13.738 ms
           after   █████████████        12.547 ms
Normal     before  █████████████████    17.339 ms
           after   ███████████████████  18.799 ms
```

We averaged the two run-level statistics for each cell, including the percentiles. A mean of two p95 values differs from a pooled p95. Counts are sums. We calculated latency improvement as `100 × (before − after) / before` and throughput improvement as `100 × (after − before) / before` using unrounded inputs. Rates starting at zero are compared directly.

The k6 request rate uses each export's elapsed time. The configured window was 60 seconds, while the comparison exports recorded 57.96–58.62 seconds. Dividing by the scheduled window instead gives 2.650 → 2.658 catalogue requests/s and 1.500 → 1.500 normal requests/s. The two-second pause after every request limits throughput, so neither rate measures saturation.

## Endpoint results under normal load

Each run issued 90 GET requests. The counts below also give the observed distribution. The catalogue-only profile above sent every workload request to `GET /api/venues`.

| Endpoint | Calls/run | Mean before (ms) | Mean after (ms) | Mean improvement | p95 before (ms) | p95 after (ms) | p95 improvement |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| GET `/api/venues` | 9 | 9.687 | 10.273 | −6.05% | 15.846 | 17.230 | −8.73% |
| GET `/api/venues/{id}` | 27 | 5.835 | 5.890 | −0.95% | 12.420 | 9.022 | +27.35% |
| GET `/api/saved-plans` | 18 | 7.538 | 7.746 | −2.76% | 14.589 | 15.206 | −4.23% |
| GET `/api/groups` | 9 | 8.339 | 9.200 | −10.33% | 26.161 | 27.025 | −3.30% |
| GET `/api/users/me/preferences` | 18 | 4.972 | 5.102 | −2.63% | 9.729 | 10.281 | −5.67% |
| GET `/api/auth/me` | 9 | 3.743 | 3.899 | −4.17% | 6.090 | 6.331 | −3.94% |

Normal reads exposed a trade-off. The catalogue averaged 9.22 → 11.26 ms in the first pair and 10.16 → 9.29 ms in the reverse-order pair. Each run had only nine catalogue samples. Unchanged endpoints varied too, so the measurements do not identify the cause of the normal-load regression. Groups had the highest normal p95 in both versions. Saved plans and groups remain candidates for profiling with larger account histories.

## What changed in #366

The original [venue service](../backend/src/LinkUp.Api/Services/VenueService.cs) joined 71 venues to 589 opening slots. Each row repeated the venue fields. PostgreSQL's `sum(pg_column_size(v))` measured 124,116 bytes of venue rows across the join versus 15,193 bytes for the 71 separate rows. The [query plans and resource measurements](../performance/issue-366.md#why-this-query) showed that the original join already used the primary key and opening-hours foreign-key index.

[The change](https://github.com/LinkUp-Startup/App/commit/fcae82a1b462cdd3622be4a22a6053d3005f7354) applies EF Core `AsSplitQuery()` only to `VenueService.GetAllAsync`. One query loads venues and a second loads their hours. Ordering, DTOs and read-only access stayed intact. No indexes, migrations, caching or other endpoints changed.

| Catalogue-only evidence | Before | After |
| --- | ---: | ---: |
| PostgreSQL container output, mean per run | 30.60 MB | 9.52 MB |
| Equivalent SQL execution times, two runs | 0.377 / 0.362 ms | 0.590 / 0.469 ms combined |
| Database commits per run | 419 / 419 | 572 / 577 |
| Mean sampled CPU, API / database | 13.19% / 3.15% | 13.20% / 2.58% |
| Peak memory, API / database | 159.90 / 87.21 MiB | 160.20 / 86.88 MiB |

The split reduced repeated data transfer while increasing SQL execution time and adding a round trip. Docker output includes setup and probes. PostgreSQL row sizes and network bytes are different measurements. Retest the extra round trip at representative database latency. If venues become editable during requests, review consistency between the two reads.

## Environment and method

- **Isolation.** Docker Desktop Linux with 12 CPUs and 7.42 GiB shared memory ran the generator, Release .NET 10 API and PostgreSQL 18 Alpine together. Each [Compose stack](../performance/compose.yml) used a fresh in-memory filesystem for PostgreSQL, startup EF migrations and the same curated seed. The internal network had no published ports. k6 shared API loopback, bypassing public DNS, TLS and the production proxy.
- **Fixtures.** Each [setup](../performance/load.js) checked health, read the catalogue, registered one synthetic account, verified its JWT, set preferences, generated stub plans and saved one. All virtual users reused that token. These seven requests provided the only warm-up. The [fixture](../performance/workload.mjs) used a fixed historical Lleida evening, four people, €50 each, dinner and drinks within 5 km on foot. AI used the stub, weather was unavailable and external integrations were disabled. Provider latency was outside scope.
- **Normal.** The [normal profile](../performance/config.mjs) ran three virtual users for 60 seconds with no ramp. It rotated through the same weighted GET cycle and seeded venue IDs. The mix is an engineering assumption.
- **Catalogue.** The increased profile with `MIX=venues` started at three virtual users, ramped to six over 10 seconds, held for 40 seconds and ramped to zero over 10 seconds. Both profiles used a five-second workload timeout, a two-second pause after each request and identical bodyless GETs within each profile.
- **Pass criteria.** Grafana k6 1.4.0 checked status and response content. The provisional limits were p95 below 500 ms, p99 below 1,000 ms, HTTP failures below 1%, zero timeouts and all checks passing. Every selected endpoint had to be sampled.

The paired runs used identical exported configuration within each profile. The normal pairs ran in opposite orders. Both catalogue controls ran before both optimized runs. Host contention, cold queries, the small seed and two repeats limit interpretation. Catalogue p99 ranges overlapped. No statistical significance or production traffic distribution is established.

## Evidence and version history

**#365 diagnostic.** The [completed smoke run](../performance/README.md#local-verification-only-21-december-2026) at `c57e84f` used one virtual user for 30 seconds, a three-second pause and a preference update. It recorded 16 HTTP requests, nine in the workload, 0.168 workload requests/s, zero failures and zero timeouts. Mean, median, p90, p95 and p99 were 378.978, 238.287, 767.071, 954.040 and 1,103.615 ms. It failed the latency thresholds. A single saved-plan read took 1,141 ms. An earlier setup timeout produced no workload. Neither run is a comparable control.

**#366 comparison.** All eight JSON files record HEAD `1f59313` because the optimized runs preceded the commit. The [run ledger](../performance/issue-366.md#reproduction) recorded the service Git blobs. They match [the baseline](https://github.com/LinkUp-Startup/App/commit/1f5931346002cc7a00464730a16c361db08142b8) (`6b1b17f`) and the subsequent fix at `fcae82a` (`e98f597`). The scripts and other backend source files were unchanged. The classification comes from that ledger and source comparison, since the JSON revision alone cannot distinguish the builds.

**Audit trail.** The [CSV](load-test-results.csv) preserves full-precision values from the completed smoke report and eight comparison reports. Each `file` is relative to the ignored `performance/results/` directory. Filter `series=workload` for one row per run. Other rows are endpoint subsets keyed by the [workload definitions](../performance/workload.mjs). Never sum the repeated `run_*` columns across endpoint rows. The sources are k6's `http_req_duration`, `http_reqs` and `http_req_failed` tagged by scenario or endpoint, plus overall HTTP count, timeout counter and elapsed time. The [ledger](../performance/issue-366.md#run-ledger) maps the labels and IDs to Docker statistics, database snapshots and diagnostic plans.

## Reproduce safely

Use separate clean checkouts of `1f59313` and `fcae82a`. Install Git, Node 22 and Docker Compose v2.39+ with Linux containers. The [launcher](../performance/run.mjs) uses the pinned k6 image and generates the synthetic account credentials, database password and signing key. No host k6 installation or production credentials are needed.

1. Follow the [safety guide](../performance/README.md#safety-and-execution). Obtain explicit approval for the isolated target, load and time window. Never point these scripts at production, preview, a proxy or a tunnel.
2. From each repository root run `node --test performance/verify.test.mjs` offline. Then use the [exact PowerShell commands for both profiles](../performance/issue-366.md#reproduction) in clean sessions. Run each approved profile twice per version. Keep the catalogue overrides out of the normal session.
3. Each `node performance/run.mjs` invocation automatically exports `normal.json` or `increased.json`, `containers.jsonl`, `before.csv` and `after.csv` to a unique directory under `performance/results/`. Set `REPORT_DIR` to change the output root. Preserve the printed location, revision, scenario and host details. The diagnostic `explain.txt` files were collected separately.

Before using these numbers for deployment decisions, repeat both profiles on a separately approved isolated copy with representative synthetic account histories, database sizing, network latency and resource limits. The [production setup checklist](../performance/README.md#production-setup-handoff) describes the remaining work.
