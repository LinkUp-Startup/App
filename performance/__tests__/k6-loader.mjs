// Resolve the k6-only imports in Node's offline test process.
const modules = new Map([
  ['k6/http', 'export default globalThis.k6.http'],
  ['k6/execution', 'export default globalThis.k6.execution'],
  ['k6', 'export const { check, sleep } = globalThis.k6'],
  ['k6/metrics', 'export const { Counter } = globalThis.k6'],
]);

export function resolve(specifier, context, nextResolve) {
  if (!modules.has(specifier)) return nextResolve(specifier, context);
  return { shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(modules.get(specifier)) };
}
