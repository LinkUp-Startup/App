import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter } from 'k6/metrics';
import exec from 'k6/execution';
import { configure, optionsFor } from './config.mjs';
import { endpoint, validate, report } from './workload.mjs';

const config = configure(__ENV, open('/isolation').trim());
export const options = optionsFor(config);
const timeouts = new Counter('timeouts');

function request(name, spec, token) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  const response = http.request(spec.method || 'GET', config.target.url + spec.path,
    spec.body ? JSON.stringify(spec.body) : null, {
      headers, redirects: 0, timeout: name.startsWith('setup_') ? '30s' : config.timeout + 's', tags: { name },
      responseCallback: http.expectedStatuses(spec.status ?? 200),
    });
  timeouts.add([1050, 1211].includes(response.error_code) ? 1 : 0);
  const body = validate(response, spec);
  if (!check(response, { [name + ' status and body']: () => body !== null })) {
    console.error(name + ' unexpected response, status=' + response.status + ' error_code=' + response.error_code);
  }
  return body;
}

export function setup() {
  const email = __ENV.TEST_EMAIL;
  function seed(key, spec, token) {
    const body = request('setup_' + key, spec, token);
    if (!body) throw new Error('Fixture failed: ' + key);
    return body;
  }
  seed('health', { path: '/health', valid: h => h.status === 'healthy' && h.checks.database === 'healthy' });
  const venues = seed('venues', endpoint('venues'));
  const { accessToken } = seed('register', {
    path: '/api/auth/register', method: 'POST', status: 201,
    body: { email, password: __ENV.TEST_PASSWORD, displayName: 'Load Test' },
    valid: auth => !!auth.accessToken && auth.user?.email === email,
  });
  seed('me', endpoint('me', { email }), accessToken);
  seed('update', endpoint('update'), accessToken);
  const plan = seed('generate', endpoint('generate'), accessToken).plans[0];
  seed('save', {
    path: '/api/saved-plans/' + encodeURIComponent(plan.id), method: 'PUT', body: plan,
    valid: saved => saved.plan?.id === plan.id,
  }, accessToken);
  return { ids: venues.map(v => v.id), planId: plan.id, token: accessToken };
}

export default function (data) {
  const index = exec.scenario.iterationInTest;
  const key = config.mix[index % config.mix.length];
  const spec = endpoint(key, {
    email: __ENV.TEST_EMAIL, planId: data.planId, id: data.ids[index % data.ids.length],
  });
  request(key, spec, data.token);
  sleep(config.delay);
}

export function handleSummary(data) {
  return report(data, config);
}
