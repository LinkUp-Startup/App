# Venue catalogue query measurements (#366)

Local engineering evidence for the [#367 performance report](../docs/load-test-results.md), 21 December 2026. Production Setup and a separately approved representative deployment are still required for production-like conclusions.

## Why this query

The [#365 smoke result](README.md#local-verification-only-21-december-2026) had one saved-plan request at 1,141 ms. In the first normal run, saved plans had a 4.99 ms median across 18 requests, groups 4.91 ms and venue detail 3.98 ms. GET /api/venues had the highest median (8.38 ms). The service already uses no tracking. The catalogue query joined the complete venue to every opening slot.

On disposable PostgreSQL 18, EXPLAIN (ANALYZE, BUFFERS) for the equivalent ordered left join used PK_Venues and IX_VenueOpeningHours_VenueId. Execution took 0.377 and 0.362 ms. Across 589 joined rows, sum(pg_column_size(v)) was 124,116 bytes versus 15,193 for the 71 separate venue rows. These are PostgreSQL row sizes. Docker network counters below measure actual container traffic.

Only VenueService.GetAllAsync uses AsSplitQuery. It reads venues once, then their hours in one additional command. The two SQL plans together took 0.590 and 0.469 ms. The benefit comes from transferring fewer repeated fields, with an extra round trip and more transactions. No index change was justified. The catalogue is seeded at startup and has no API writer. If live catalogue edits are introduced, revisit snapshot consistency between statements. Recheck latency on hosts with a larger database round trip.

## Reproduction

Base commit `1f5931346002cc7a00464730a16c361db08142b8`. Both versions report that HEAD because the fix was uncommitted. The Git blob for `backend/src/LinkUp.Api/Services/VenueService.cs` changed from `6b1b17fc3cf371160ddbc80dd04a50d56f0a3ae0` to `e98f597dd3c5dd63aa7720314ba2e091c7a278dd`. The control repeat used an archive of the base commit.

Use the [#365 safeguards](README.md) with explicit approval. Docker Desktop Linux, 12 CPUs, 7.42 GiB shared memory, Release .NET 10, Postgres 18 Alpine tmpfs, k6 1.4.0, internal network, no external services. Every run used a fresh migrated stack, one synthetic JWT account and the same seven setup requests including one catalogue read and one stub plan generation. No extra warm-up. Two seconds of think time and five-second workload timeout. From each checkout, use a clean PowerShell session and run each approved command separately, twice per version.

```powershell
$env:TARGET = 'disposable'
$env:API_URL = 'http://127.0.0.1:8080'
$env:SCENARIO = 'normal'  # 3 VUs, 60 s, default weighted reads
node performance/run.mjs

$env:SCENARIO = 'increased'  # 3 to 6 VUs, hold, then down to 0
$env:MIX = 'venues'
$env:RAMP_UP = '10'
$env:SECONDS_HOLD = '40'
$env:RAMP_DOWN = '10'
node performance/run.mjs
```

Local artifacts are ignored under `performance/results/366/<label>/linkup-load-<id>/`. Each directory contains scenario JSON, Docker stats and PostgreSQL snapshots. Focused runs also contain explain.txt from read-only diagnostic queries. The Windows Compose stats child sometimes outlived teardown and was stopped by matching that disposable project. CPU samples and database counters include setup and probes. Compare within each profile. The normal mix includes just nine catalogue requests per run.

## Run ledger

All times in ms. RPS is the k6 workload counter rate. All eight runs passed thresholds with zero HTTP failures, timeouts and failed checks. Each excluded seven fixture requests from the workload series.

| Label | ID | Requests | Mean | Median | p90 | p95 | p99 | RPS | DB output (MB) |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| baseline | d6c3ae594dff | 90 | 6.589 | 4.304 | 9.678 | 18.410 | 39.358 | 1.546 | 2.26 |
| before1 | bd1006f1d815 | 159 | 8.884 | 6.893 | 11.093 | 13.332 | 55.522 | 2.739 | 30.6 |
| before2 | afca85368400 | 159 | 8.246 | 6.891 | 10.104 | 14.144 | 39.827 | 2.743 | 30.6 |
| split1 | 43b563719b0d | 159 | 7.405 | 5.770 | 9.292 | 13.261 | 42.496 | 2.724 | 9.49 |
| split2 | 278c9b1222b7 | 160 | 6.546 | 5.502 | 8.440 | 11.833 | 29.972 | 2.742 | 9.55 |
| normal-after | 30bc6707e225 | 90 | 6.961 | 4.453 | 10.715 | 18.720 | 42.278 | 1.535 | 0.936 |
| normal-after2 | 591d91a763c2 | 90 | 6.387 | 4.145 | 7.767 | 18.879 | 36.020 | 1.539 | 0.936 |
| baseline2 | fd3949366c12 | 90 | 6.269 | 3.919 | 8.069 | 16.268 | 39.093 | 1.537 | 2.26 |

Compare arithmetic means of each pair's run statistics, without pooling percentiles.

- **Catalogue only** (before1/2 vs split1/2). Average latency fell 18.56%, median 18.22%, p90 16.35%, p95 8.67% and p99 24.00%. Tail samples are sparse and p99 ranges overlap. Database output fell 68.9%. k6 RPS fell 0.29%, while requests per scheduled second rose from 2.650 to 2.658. Fixed pacing limits throughput conclusions.
- **Resources for catalogue runs**. Mean sampled API CPU was 13.19% before and 13.20% after, database CPU 3.15% and 2.58%. Peak API memory was 159.9 and 160.2 MiB, database memory 87.21 and 86.88 MiB. Database commits rose from 419 per run to 572–577. Buffer hits dropped from 19,774–20,048 to 11,630–11,658. Each run read 63 blocks with no additional rollbacks, deadlocks or temporary bytes.
- **Normal reads** (baseline/2 vs normal-after/2). Mean latency rose 3.81%, median 4.56%, p90 4.14% and p95 8.42%. p99 fell 0.20%. k6 RPS fell 0.27%, with both versions completing 1.50 requests per scheduled second. The nine catalogue requests per run averaged 9.22 vs 11.26 ms in the first pair and 10.16 vs 9.29 ms in reverse order. The other 81 requests also varied (6.30 vs 6.48 ms and 5.84 vs 6.07 ms). There is no demonstrated workload-wide latency win. Retest the extra round trip and mixed traffic on representative infrastructure before extrapolating.
