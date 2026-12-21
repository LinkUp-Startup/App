import { randomBytes } from 'node:crypto';
import childProcess from 'node:child_process';
import { mkdirSync, readFileSync, openSync, closeSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { configure } from './config.mjs';

const cwd = fileURLToPath(new URL('.', import.meta.url));
const secret = () => randomBytes(32).toString('hex');

// Fixed installation paths keep both the launcher and its children off the caller's PATH.
const windows = process.platform === 'win32';
const git = windows ? 'C:\\Program Files\\Git\\cmd\\git.exe' : '/usr/bin/git';
const unixDocker = process.platform === 'darwin' ? '/Applications/Docker.app/Contents/Resources/bin/docker' : '/usr/bin/docker';
const docker = windows ? 'C:\\Program Files\\Docker\\Docker\\resources\\bin\\docker.exe' : unixDocker;

export function run(input) {
  // Windows treats Path and PATH as the same environment variable.
  const trustedEnv = Object.fromEntries(Object.entries(input).filter(([key]) => key.toUpperCase() !== 'PATH'));
  // Docker Desktop can invoke its credential helper from the same installation.
  const systemPath = windows ? 'C:\\Windows\\System32;C:\\Windows' : '/usr/bin:/bin';
  trustedEnv.PATH = dirname(docker) + delimiter + systemPath;
  const project = 'linkup-load-' + secret().slice(0, 12);
  const directory = resolve(cwd, input.REPORT_DIR ?? 'results', project);
  const env = {
    ...trustedEnv, REPORT_DIR: directory, DB_SECRET: secret(), JWT_SECRET: secret(),
    REVISION: childProcess.execFileSync(git, ['rev-parse', 'HEAD'], { cwd, env: trustedEnv, encoding: 'utf8' }).trim(),
    TEST_EMAIL: input.TEST_EMAIL ?? 'load@example.invalid',
    TEST_PASSWORD: input.TEST_PASSWORD ?? secret(),
    COMPOSE_DISABLE_ENV_FILE: '1',
    REPORT_USER: process.getuid ? process.getuid() + ':' + process.getgid() : '12345:12345',
  };

  const flags = ['compose', '-p', project, '-f', 'compose.yml'];
  function compose(...args) {
    const result = childProcess.spawnSync(docker, [...flags, ...args], { cwd, env, stdio: 'inherit' });
    if (result.status !== 0) throw new Error('Compose failed: ' + args[0]);
  }

  const config = configure(env, 'linkup-disposable-postgres18');
  function databaseStats(phase) {
    const query = 'SELECT now(), xact_commit, xact_rollback, blks_read, blks_hit, temp_bytes, deadlocks ' +
      "FROM pg_stat_database WHERE datname = 'loadtest'";
    const result = childProcess.spawnSync(docker, [...flags, 'exec', '-T', 'db', 'psql', '-U', 'loadtest',
      '--csv', '-c', query], { cwd, env });
    if (result.status === 0) writeFileSync(resolve(directory, phase + '.csv'), result.stdout);
    else console.warn('PostgreSQL sampling unavailable');
  }
  const model = JSON.parse(childProcess.execFileSync(docker, [...flags, 'config', '--format', 'json'], { cwd, env }));
  const { api, db, k6 } = model.services;
  if (!model.networks.default.internal || Object.keys(model.networks).length !== 1 ||
      k6.network_mode !== 'service:api' || api.ports || db.ports || api.volumes || db.volumes ||
      !db.tmpfs?.includes('/var/lib/postgresql') ||
      api.environment.ConnectionStrings__Default !== 'Host=db;Database=loadtest;Username=loadtest;Password=' + env.DB_SECRET ||
      api.environment.ASPNETCORE_ENVIRONMENT !== 'LoadTest' ||
      ['Sentry__Dsn', 'Ai__ApiKey', 'Stripe__SecretKey', 'Routes__ApiKey'].some(key => api.environment[key] !== ''))
    throw new Error('Unsafe Compose configuration');

  mkdirSync(directory, { recursive: true, mode: 0o755 });
  console.log('Reports:', directory);
  try {
    compose('up', '--build', '--wait', 'api');
    compose('run', '--rm', '--no-deps', 'k6', 'inspect', '--include-system-env-vars', '/tests/load.js');
    databaseStats('before');
    const statsFile = openSync(resolve(directory, 'containers.jsonl'), 'w');
    // Compose supports a single optional service filter. Sample the whole isolated project.
    const monitor = childProcess.spawn(docker, [...flags, 'stats', '--format', 'json'],
      { cwd, env, stdio: ['ignore', statsFile, 'inherit'] });
    closeSync(statsFile);
    try {
      compose('run', '--rm', '--no-deps', 'k6');
    } finally {
      monitor.kill();
      databaseStats('after');
    }
    const summary = JSON.parse(readFileSync(resolve(directory, config.name + '.json')));
    if (summary.failures.length || !summary.metrics['http_reqs{scenario:workload}']?.count)
      throw new Error('Incomplete or failed run');
  } finally {
    compose('down', '--volumes', '--rmi', 'local');
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  run(process.env);
}
