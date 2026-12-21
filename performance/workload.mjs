export const defaults = {
  budgetPerPerson: 50, groupSize: 4, activities: ['dinner', 'drinks'],
  maxDistanceKm: 5, transport: ['walking'],
};

const generation = {
  preferences: {
    ...defaults, startLocation: { latitude: 41.6164, longitude: 0.6236 },
    startTime: '2026-10-30T20:00:00Z', endTime: '2026-10-31T02:00:00Z',
  },
};

function venue(v) {
  return Number.isInteger(v?.id) && !!v.name && !!v.category && Array.isArray(v.openingHours);
}

function plan(p) {
  return !!p?.id && !!p.items?.length && !!p.items[0].venue?.id &&
    Number.isFinite(p.estimatedCostPerPerson) && p.estimatedCostPerPerson >= 0 &&
    p.estimatedCostPerPerson <= defaults.budgetPerPerson &&
    Number.isFinite(p.estimatedTotalCost) && p.estimatedTotalCost >= 0;
}

function preferences(p) {
  return p?.budgetPerPerson === defaults.budgetPerPerson && p.groupSize === defaults.groupSize &&
    p.maxDistanceKm === defaults.maxDistanceKm && p.activities?.includes('dinner') &&
    p.transport?.includes('walking');
}

export function endpoint(key, data) {
  switch (key) {
    case 'venues':
      return { path: '/api/venues', valid: list => Array.isArray(list) && venue(list[0]) };
    case 'detail':
      return { path: '/api/venues/' + data.id, valid: v => venue(v) && v.id === data.id };
    case 'preferences':
    case 'update':
      return { path: '/api/users/me/preferences', valid: preferences,
        ...(key === 'update' ? { method: 'PUT', body: defaults } : {}) };
    case 'me':
      return { path: '/api/auth/me', valid: user => !!user?.id && user.email === data.email };
    case 'saved':
      return { path: '/api/saved-plans', valid: result => Array.isArray(result?.plans) &&
        plan(result.plans[0]?.plan) && result.plans[0].plan.id === data.planId };
    case 'groups':
      return { path: '/api/groups', valid: result => Array.isArray(result?.groups) };
    case 'generate':
      return { path: '/api/plans/generate', method: 'POST', body: generation,
        valid: result => Array.isArray(result?.plans) && result.plans.length >= 2 && result.plans.every(plan) };
    default:
      throw new Error('Unknown workload');
  }
}

export function validate(response, spec) {
  if (response.status !== (spec.status ?? 200)) return null;
  try {
    const body = response.json();
    return spec.valid(body) ? body : null;
  } catch {
    return null;
  }
}

// Never serialize k6 setup_data, request headers, account fields or responses.
export function report(data, config) {
  const metrics = {};
  const failures = [];
  for (const [name, metric] of Object.entries(data.metrics)) {
    if (!metric.thresholds && !['http_reqs', 'vus', 'vus_max', 'iterations'].includes(name)) continue;
    metrics[name] = metric.values;
    for (const [rule, verdict] of Object.entries(metric.thresholds || {})) {
      if (!verdict.ok) failures.push(name + ' ' + rule);
    }
  }
  const summary = {
    finishedUtc: new Date().toISOString(), config,
    elapsedMs: data.state.testRunDurationMs, metrics, failures,
  };
  const lines = [config.name + ' | latency in ms | HTTP failure rate as fraction | k6 rates include setup time'];
  const scheduledSeconds = config.up + config.hold + config.down;
  const count = metrics['http_reqs{scenario:workload}']?.count;
  if (count) {
    summary.requestsPerScheduledSecond = count / scheduledSeconds;
    lines.push('workload requests per scheduled second=' + summary.requestsPerScheduledSecond);
  }
  for (const key of ['scenario:workload', ...new Set(config.mix.map(k => 'name:' + k))]) {
    const latency = metrics['http_req_duration{' + key + '}'];
    const requests = metrics['http_reqs{' + key + '}'];
    const errors = metrics['http_req_failed{' + key + '}'];
    lines.push(`${key} requests=${requests?.count} rps=${requests?.rate} success=${errors?.fails} failed=${errors?.passes} failureRate=${errors?.rate} ${JSON.stringify(latency)}`);
  }
  lines.push('timeouts=' + metrics.timeouts?.count + ' failed checks=' + metrics.checks?.fails,
    failures.length ? 'FAILED: ' + failures.join(', ') : 'Thresholds passed');
  return { stdout: lines.join('\n') + '\n', ['/reports/' + config.name + '.json']: JSON.stringify(summary, null, 2) };
}
