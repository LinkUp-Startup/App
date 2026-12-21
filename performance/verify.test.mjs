import test from 'node:test';
import assert from 'node:assert/strict';
import childProcess, { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, isAbsolute, join } from 'node:path';
import { register } from 'node:module';
import { run } from './run.mjs';
import { configure, optionsFor, stats } from './config.mjs';
import { defaults, endpoint, report, validate } from './workload.mjs';

const env = {
  TARGET: 'disposable', API_URL: 'http://127.0.0.1:8080', SCENARIO: 'smoke',
  TEST_EMAIL: 'test@example.invalid', TEST_PASSWORD: randomUUID(), REVISION: 'a'.repeat(40),
};
const marker = 'linkup-disposable-postgres18';
const config = changes => configure({ ...env, ...changes }, marker);

test('syntax without a network or local API', () => {
  for (const file of ['load.js', 'run.mjs'])
    assert.doesNotThrow(() => execFileSync(process.execPath, ['--check', 'performance/' + file]), file);
});

test('only exact private origin plus target and isolation marker', () => {
  const production = readFileSync('docs/production.md', 'utf8').match(/https:\/\/linkup-api\.[\w.-]+/)[0];
  for (const API_URL of [undefined, '', production, 'http://localhost:8080',
    env.API_URL + '@example.org', env.API_URL + '/redirect', 'https://staging.example.org'])
    assert.throws(() => config({ API_URL }), /approved/);
  assert.throws(() => config({ TARGET: 'production' }));
  assert.throws(() => configure(env, 'other'));
  assert.equal(config().target.url, env.API_URL);
});

test('synthetic credentials, revision, scenario and bounds required', () => {
  for (const changes of [
    { TEST_EMAIL: undefined }, { TEST_EMAIL: 'real@example.com' }, { TEST_PASSWORD: undefined },
    { TEST_PASSWORD: randomUUID().slice(0, 15) }, { REVISION: '' }, { SCENARIO: undefined }, { SCENARIO: 'stress' },
    { USERS: '2' }, { USERS: '1.5' }, { SECONDS_HOLD: '31' }, { PAUSE_SECONDS: '0' },
    { SCENARIO: 'normal', USERS: '9' }, { SCENARIO: 'normal', USERS: '8', PAUSE_SECONDS: '1' },
    { SCENARIO: 'increased', SECONDS_HOLD: '240', RAMP_UP: '90' },
    { SCENARIO: 'plans', PAUSE_SECONDS: '1' }, { MIX: 'generate' }, { TIMEOUT_SECONDS: '11' },
    { P99_MS: '100' }, { ERROR_PERCENT: '100' }, { RAMP_UP: '10' }, { MIX: 'detail' },
  ]) assert.throws(() => config(changes));
});

test('all profiles have thresholds and use real OpenAPI operations', () => {
  const { paths } = JSON.parse(readFileSync('shared/openapi.json'));
  for (const SCENARIO of ['smoke', 'normal', 'increased', 'mixed', 'plans']) {
    const c = config({ SCENARIO });
    const options = optionsFor(c);
    assert.equal(options.maxRedirects, 0);
    assert.deepEqual(stats, ['avg', 'med', 'p(90)', 'p(95)', 'p(99)', 'count']);
    assert.equal(options.scenarios.workload.executor, c.up ? 'ramping-vus' : 'constant-vus');
    assert.deepEqual(options.thresholds.timeouts, ['count==0']);
    for (const key of c.mix) {
      const spec = endpoint(key, { id: '{id}' });
      assert.ok(paths[spec.path][(spec.method || 'GET').toLowerCase()]);
      assert.ok(options.thresholds['http_req_duration{name:' + key + '}']);
      assert.ok(options.thresholds['http_req_failed{name:' + key + '}']);
    }
  }
});

test('status, JSON, identity, preferences, plan budget and venue checks', () => {
  const venue = { id: 1, name: 'Test', category: 'pub', openingHours: [] };
  const plan = { id: 'a', estimatedTotalCost: 40, estimatedCostPerPerson: 10, items: [{ venue }] };
  const bodies = { venues: [venue], detail: venue, me: { email: env.TEST_EMAIL, id: 'x' },
    groups: { groups: [] }, saved: { plans: [{ plan }] }, update: defaults, preferences: defaults,
    generate: { plans: [plan, plan] } };
  for (const [key, body] of Object.entries(bodies)) {
    const spec = endpoint(key, { id: 1, email: env.TEST_EMAIL, planId: 'a' });
    assert.equal(validate({ status: 200, json: () => body }, spec), body);
    for (const status of [301, 400, 401, 429, 500])
      assert.equal(validate({ status, json: () => body }, spec), null);
    assert.equal(validate({ status: 200, json: () => ({}) }, spec), null);
    assert.equal(validate({ status: 200, json: () => JSON.parse('bad') }, spec), null);
  }
  plan.estimatedCostPerPerson = 51;
  assert.equal(endpoint('generate').valid(bodies.generate), false);
  assert.equal(endpoint('detail', { id: 2 }).valid(venue), false);
});

test('report exposes failures and omits credentials and setup data', () => {
  const output = report({ state: { testRunDurationMs: 42 }, setup_data: env,
    metrics: { checks: { values: { fails: 1 }, thresholds: { 'rate==1': { ok: false } } } } }, config());
  assert.match(output.stdout, /FAILED/);
  assert.deepEqual(JSON.parse(output['/reports/smoke.json']).failures, ['checks rate==1']);
  assert.ok(!JSON.stringify(output).includes(env.TEST_PASSWORD));
  assert.ok(!JSON.stringify(output).includes(env.TEST_EMAIL));
});

test('custom ramp and distribution stay within the approved limits', () => {
  const c = config({ SCENARIO: 'increased', USERS: '8', MIX: 'me,detail,me',
    RAMP_UP: '20', SECONDS_HOLD: '100', RAMP_DOWN: '15' });
  assert.deepEqual(c.mix, ['me', 'detail', 'me']);
  assert.deepEqual(optionsFor(c).scenarios.workload.stages, [
    { duration: '20s', target: 8 }, { duration: '100s', target: 8 }, { duration: '15s', target: 0 },
  ]);
  assert.throws(() => endpoint('checkout'), /Unknown workload/);
});

function mockLauncher(t) {
  const directory = mkdtempSync(join(tmpdir(), 'linkup-verify-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const input = { ...env, REPORT_DIR: directory, PATH: 'untrusted', Path: 'untrusted' };
  const state = { calls: [], internal: true, count: 9, status: 0, stopped: false };

  function record(binary, args, options) {
    assert.ok(isAbsolute(binary));
    assert.ok(!options.shell);
    assert.ok(!Object.values(options.env).includes('untrusted'));
    assert.ok(options.env.PATH.split(delimiter).every(segment => isAbsolute(segment)));
    assert.ok(!args.includes(input.TEST_PASSWORD));
    if (args[0] === 'rev-parse') {
      assert.match(binary, /[\\/]git(\.exe)?$/);
      assert.deepEqual(args, ['rev-parse', 'HEAD']);
      return;
    }
    assert.match(binary, /[\\/]docker(\.exe)?$/);
    assert.match(args[2], /^linkup-load-[a-f0-9]{12}$/);
    assert.deepEqual(args.slice(0, 5), ['compose', '-p', args[2], '-f', 'compose.yml']);
    state.calls.push(args.slice(5));
  }

  t.mock.method(childProcess, 'execFileSync', (binary, args, options) => {
    record(binary, args, options);
    if (args[0] === 'rev-parse') return env.REVISION;
    assert.deepEqual(args.slice(5), ['config', '--format', 'json']);
    const environment = {
      ConnectionStrings__Default: 'Host=db;Database=loadtest;Username=loadtest;Password=' + options.env.DB_SECRET,
      ASPNETCORE_ENVIRONMENT: 'LoadTest', Sentry__Dsn: '', Ai__ApiKey: '', Stripe__SecretKey: '', Routes__ApiKey: '',
      ...state.overrides,
    };
    return JSON.stringify({
      networks: { default: { internal: state.internal } },
      services: { api: { environment }, db: { tmpfs: ['/var/lib/postgresql'] }, k6: { network_mode: 'service:api' } },
    });
  });
  t.mock.method(childProcess, 'spawn', (binary, args, options) => {
    record(binary, args, options);
    return { kill() { state.stopped = true; } };
  });
  t.mock.method(childProcess, 'spawnSync', (binary, args, options) => {
    record(binary, args, options);
    if (args[5] === 'run' && args.at(-1) === 'k6') {
      const summary = { failures: [], metrics: { 'http_reqs{scenario:workload}': { count: state.count } } };
      writeFileSync(join(options.env.REPORT_DIR, 'smoke.json'), JSON.stringify(summary));
      return { status: state.status };
    }
    return { status: 0, stdout: 'sample' };
  });
  return { input, state };
}

test('launcher uses trusted executables and fixed arguments, inspects first and tears down', t => {
  const { input, state } = mockLauncher(t);
  assert.doesNotThrow(() => run(input));
  assert.deepEqual(state.calls.map(args => args[0]), ['config', 'up', 'run', 'exec', 'stats', 'run', 'exec', 'down']);
  assert.deepEqual(state.calls[2], ['run', '--rm', '--no-deps', 'k6', 'inspect', '--include-system-env-vars', '/tests/load.js']);
  assert.deepEqual(state.calls[5], ['run', '--rm', '--no-deps', 'k6']);
  assert.deepEqual(state.calls.at(-1), ['down', '--volumes', '--rmi', 'local']);
  assert.equal(state.stopped, true);
});

test('launcher rejects unapproved origin and unsafe Compose model before startup', t => {
  const { input, state } = mockLauncher(t);
  assert.throws(() => run({ ...input, API_URL: 'https://example.org' }), /approved/);
  assert.equal(state.calls.length, 0);
  state.internal = false;
  assert.throws(() => run(input), /Unsafe Compose/);
  assert.equal(state.calls.length, 1);
  state.internal = true;
  for (const key of ['ConnectionStrings__Default', 'ASPNETCORE_ENVIRONMENT', 'Ai__ApiKey', 'Sentry__Dsn', 'Stripe__SecretKey', 'Routes__ApiKey']) {
    state.overrides = { [key]: 'unexpected' };
    assert.throws(() => run(input), /Unsafe Compose/);
  }
  assert.ok(state.calls.every(args => args[0] === 'config'));
});

test('launcher cleans up on k6 failure or empty report', t => {
  const { input, state } = mockLauncher(t);
  state.status = 99;
  assert.throws(() => run(input), /Compose failed: run/);
  assert.equal(state.stopped, true);
  assert.equal(state.calls.at(-1)[0], 'down');
  state.status = 0;
  state.count = 0;
  assert.throws(() => run(input), /Incomplete/);
  assert.equal(state.calls.at(-1)[0], 'down');
});

test('k6 entry point seeds once, reuses JWT, enforces pacing and aborts on fixture timeout', async t => {
  const venue = { id: 1, name: 'Test', category: 'pub', openingHours: [] };
  const plan = { id: 'a', estimatedTotalCost: 40, estimatedCostPerPerson: 10, items: [{ venue }] };
  const token = randomUUID();
  const replies = new Map([
    ['/health', { status: 'healthy', checks: { database: 'healthy' } }],
    ['/api/venues', [venue]],
    ['/api/auth/register', { accessToken: token, user: { email: env.TEST_EMAIL } }],
    ['/api/auth/me', { id: 'user', email: env.TEST_EMAIL }],
    ['/api/users/me/preferences', defaults],
    ['/api/plans/generate', { plans: [plan, plan] }],
    ['/api/saved-plans/a', { plan }],
    ['/api/venues/1', venue],
  ]);
  const requests = [];
  const timeouts = [];
  const sleep = t.mock.fn();
  const log = t.mock.method(console, 'error', () => {});
  t.after(() => {
    delete globalThis.k6;
    delete globalThis.__ENV;
    delete globalThis.open;
  });
  globalThis.__ENV = env;
  globalThis.open = path => {
    assert.equal(path, '/isolation');
    return marker;
  };
  globalThis.k6 = {
    execution: { scenario: { iterationInTest: 0 } },
    sleep,
    check: (response, checks) => Object.values(checks).every(predicate => predicate(response)),
    Counter: class { add(value) { timeouts.push(value); } },
    http: {
      expectedStatuses: status => status,
      request(method, url, body, options) {
        assert.equal(new URL(url).origin, env.API_URL);
        assert.equal(options.redirects, 0);
        const path = new URL(url).pathname;
        requests.push({ method, path, body, options });
        if (!replies.has(path)) return { status: 0, error_code: 1050 };
        return { status: path === '/api/auth/register' ? 201 : 200, json: () => replies.get(path) };
      },
    },
  };
  register('./__tests__/k6-loader.mjs', import.meta.url);
  const script = await import('./load.js');
  const data = script.setup();
  script.default(data);
  assert.equal(requests.length, 8);
  assert.equal(requests[2].method, 'POST');
  assert.equal(JSON.parse(requests[2].body).email, env.TEST_EMAIL);
  assert.equal(requests.at(-1).path, '/api/venues/1');
  assert.equal(requests.at(-1).options.timeout, '5s');
  assert.ok(requests.slice(3).every(r => r.options.headers.Authorization === 'Bearer ' + token));
  assert.deepEqual(sleep.mock.calls[0].arguments, [3]);
  const output = script.handleSummary({ state: { testRunDurationMs: 30000 }, metrics: {
    'http_reqs{scenario:workload}': { values: { count: 9 }, thresholds: { 'count>0': { ok: true } } },
    http_reqs: { values: { count: 16 } }, data_sent: { values: { count: 123 } },
  } });
  const result = JSON.parse(output['/reports/smoke.json']);
  assert.equal(result.requestsPerScheduledSecond, 0.3);
  assert.equal(result.metrics.http_reqs.count, 16);
  assert.equal(result.metrics.data_sent, undefined);
  assert.match(output.stdout, /Thresholds passed/);
  replies.delete('/health');
  assert.throws(() => script.setup(), /Fixture failed: health/);
  assert.equal(timeouts.at(-1), 1);
  assert.equal(log.mock.callCount(), 1);
});
