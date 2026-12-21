// Only the private loopback shared by the disposable API and its k6 sidecar.
const targets = {
  disposable: {
    url: 'http://127.0.0.1:8080',
    isolation: 'linkup-disposable-postgres18',
    approved: true,
    description: 'Compose internal network, Release API, PostgreSQL 18 tmpfs, EF seed, stub plans',
  },
};

const reads = ['detail', 'venues', 'preferences', 'saved', 'me', 'groups'];
const profiles = {
  smoke: [1, 30, 3, [...reads, 'update']],
  normal: [3, 60, 2, reads],
  increased: [6, 60, 2, reads],
  mixed: [3, 60, 2, [...reads, 'update']],
  plans: [1, 60, 16, ['generate']],
};

export const stats = ['avg', 'med', 'p(90)', 'p(95)', 'p(99)', 'count'];

function integer(value, name, min, max) {
  if (!/^[1-9]\d*$/.test(value) || Number(value) < min || Number(value) > max)
    throw new Error(`${name} must be an integer in ${min}..${max}`);
  return Number(value);
}

function scenarioMix(name, allowed, override) {
  if (override === undefined) {
    if (name === 'smoke' || name === 'plans') return allowed;
    return [...allowed, 'detail', 'saved', 'detail', 'preferences'];
  }
  const mix = override.split(',');
  if (mix.length > 30 || mix.some(key => !allowed.includes(key)) ||
      (name === 'smoke' && !allowed.every(key => mix.includes(key))))
    throw new Error('Invalid MIX for scenario');
  return mix;
}

export function configure(env, isolation) {
  const target = targets[env.TARGET];
  if (!target?.approved || !env.API_URL || env.API_URL !== target.url ||
      !isolation || isolation !== target.isolation)
    throw new Error('Explicit approved isolated TARGET and API_URL required');
  if (!/^[a-f0-9]{40}$/.test(env.REVISION)) throw new Error('Missing Git revision');
  if (!/^[a-z0-9-]{1,40}@example\.invalid$/.test(env.TEST_EMAIL) ||
      !env.TEST_PASSWORD || env.TEST_PASSWORD.length < 16 || env.TEST_PASSWORD.length > 128)
    throw new Error('Synthetic TEST_EMAIL and TEST_PASSWORD required');

  const name = env.SCENARIO;
  if (!Array.isArray(profiles[name])) throw new Error('Choose an explicit SCENARIO');
  const [users, seconds, pause, allowed] = profiles[name];
  const ramp = name === 'increased';
  const single = name === 'smoke' || name === 'plans';
  const setting = (key, fallback, min, max) => integer(env[key] ?? fallback, key, min, max);
  const vus = setting('USERS', users, ramp ? 4 : 1, single ? 1 : 8);
  const hold = setting('SECONDS_HOLD', seconds, 10, name === 'smoke' ? 30 : 240);
  const delay = setting('PAUSE_SECONDS', pause, Math.max(Math.ceil(vus / 4), single ? pause : 1), 30);
  const timeout = setting('TIMEOUT_SECONDS', 5, 1, 10);
  if (!ramp && (env.RAMP_UP !== undefined || env.RAMP_DOWN !== undefined))
    throw new Error('Ramps only apply to increased');
  const up = ramp ? setting('RAMP_UP', 30, 10, 90) : 0;
  const down = ramp ? setting('RAMP_DOWN', 30, 10, 90) : 0;
  if (up + hold + down > 300) throw new Error('Maximum duration is 300 seconds');

  const mix = scenarioMix(name, allowed, env.MIX);
  const p95 = setting('P95_MS', 500, 1, 10000);
  const p99 = setting('P99_MS', 1000, p95, 15000);
  const errorPercent = setting('ERROR_PERCENT', 1, 1, 5);
  return { target, name, revision: env.REVISION, vus, hold, up, down, delay, timeout, mix, p95, p99, errorPercent };
}

export function optionsFor(c) {
  const scenario = c.up ? {
    executor: 'ramping-vus', startVUs: 3, gracefulRampDown: '0s',
    stages: [
      { duration: c.up + 's', target: c.vus },
      { duration: c.hold + 's', target: c.vus },
      { duration: c.down + 's', target: 0 },
    ],
  } : { executor: 'constant-vus', vus: c.vus, duration: c.hold + 's' };
  const thresholds = {
    checks: ['rate==1'],
    timeouts: ['count==0'],
    'http_reqs{scenario:workload}': ['count>0'],
    'http_req_failed{scenario:workload}': ['rate<' + c.errorPercent / 100],
    'http_req_duration{scenario:workload}': ['p(95)<' + c.p95, 'p(99)<' + c.p99],
  };
  for (const key of new Set(c.mix)) {
    thresholds[`http_req_duration{name:${key}}`] = ['p(95)<' + c.p95, 'p(99)<' + c.p99];
    thresholds[`http_req_failed{name:${key}}`] = ['rate<' + c.errorPercent / 100];
    thresholds[`http_reqs{name:${key}}`] = ['count>0'];
  }
  return {
    scenarios: { workload: { ...scenario, gracefulStop: '10s' } },
    setupTimeout: '180s', maxRedirects: 0, summaryTrendStats: stats, thresholds,
  };
}
