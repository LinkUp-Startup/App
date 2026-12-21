import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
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
    execFileSync(process.execPath, ['--check', 'performance/' + file]);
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
    { TEST_PASSWORD: 'short' }, { REVISION: '' }, { SCENARIO: undefined }, { SCENARIO: 'stress' },
    { USERS: '2' }, { USERS: '1.5' }, { SECONDS_HOLD: '31' }, { PAUSE_SECONDS: '0' },
    { SCENARIO: 'normal', USERS: '9' }, { SCENARIO: 'normal', USERS: '8', PAUSE_SECONDS: '1' },
    { SCENARIO: 'increased', SECONDS_HOLD: '240', RAMP_UP: '90' },
    { SCENARIO: 'plans', PAUSE_SECONDS: '1' }, { MIX: 'generate' }, { TIMEOUT_SECONDS: '11' },
    { P99_MS: '100' }, { ERROR_PERCENT: '100' },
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
