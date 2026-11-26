import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

export async function compiledQuoteModule() {
  const compiled = await build({ entryPoints: [fileURLToPath(new URL('../ui/shell/native-cloud-costs.js', import.meta.url))],
    bundle: true, format: 'esm', write: false, logLevel: 'warning' });
  return compiled.outputFiles[0].text;
}
const source = await compiledQuoteModule();
const { quoteAuthoredHosts } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));

test('native retail adapter uses only explicitly authored billing inputs and remains partial', () => {
  const input = { instances: 3, instanceHoursPerMonth: 120, diskGiBPerInstance: 0, budgetUsd: 1000 };
  assert.throws(() => quoteAuthoredHosts({ authored: false, scope: 'app hosts', input }), /author/);
  assert.throws(() => quoteAuthoredHosts({ authored: true, scope: '', input }), /author/);
  assert.throws(() => quoteAuthoredHosts({ authored: true, scope: 'app hosts', input: { budgetUsd: 1000 } }), /Supply authored/);
  assert.throws(() => quoteAuthoredHosts({ authored: true, scope: 'app hosts', input: { ...input, instances: 1.5 } }), /safe-integer/);
  const estimates = quoteAuthoredHosts({ authored: true, scope: 'Three physical app VM hosts only', input });
  assert.equal(estimates.length, 3);
  for (const estimate of estimates) {
    assert.equal(estimate.status, 'partial');
    assert.equal(estimate.items[0].quantity, estimate.provider === 'gcp' ? 720 : 360,
      'explicit 3 hosts × 120 hours; GCP’s first meter is 2-vCPU hours, not graph counts or RPS/month');
    assert.ok(estimate.nonEquivalence);
    assert.ok(estimate.unpricedItems.length);
    assert.ok(estimate.items.every(item => item.source && item.date && item.unit && Number.isFinite(item.unitPrice)));
  }
  assert.throws(() => quoteAuthoredHosts({ authored: true, scope: 'app hosts', input: { ...input, peakRps: 1000 } }), /peakRps/);
});
