import { h, clear } from './dom.js';
import { plainObject } from './native-designs.js';
import { latencyTarget, queueLimitFor } from '../../sim/engine.js';

const numberInput = label => h('input', { class: 'sh-input', type: 'number', min: '0', step: 'any', 'aria-label': label });
const numberValue = input => input.value.trim() === '' ? null : Number(input.value);

export function scenarioControls(context, budget, catalog) {
  const peak = numberInput('Personal peak requests per second');
  const rows = h('tbody');
  const status = h('p', { class: 'sh-muted', role: 'status' });
  const host = h('fieldset', { class: 'native-controls' },
    h('legend', { text: 'Personal workload and operation goals' }),
    h('label', {}, 'Peak load (requests/second)', peak),
    h('p', { text: 'Operation, region and source shares are explicitly normalised to a total of 1 on Apply. Tiny positive shares are preserved. Interactive p99 targets and queued-work deadlines are independent.' }),
    h('div', { class: 'native-controls-scroll', tabindex: '0', 'aria-label': 'Operation goals — horizontally scrollable' },
      h('table', { class: 'native-op-controls' },
        h('thead', {}, h('tr', {}, ['Operation', 'Share (fraction)', 'Interactive p99 (ms)', 'Queued-work deadline (s)'].map(text => h('th', { text })))),
        rows)), status);
  let syncing = false, signature = '', fields = [];
  function read() {
    const input = JSON.parse(context.value);
    if (!plainObject(input) || !plainObject(input.requirements) || !plainObject(input.requirements.mix)) throw new Error('Fix the advanced context JSON to edit common controls.');
    return input;
  }
  function patch(edit) {
    try {
      const input = read();
      edit(input.requirements);
      context.value = JSON.stringify(input, null, 2);
      syncing = true;
      context.dispatchEvent(new Event('input', { bubbles: true }));
      syncing = false;
      status.textContent = 'Personal draft changed. Apply before running these settings.';
    } catch (e) { syncing = false; status.textContent = e.message; }
  }
  function refresh() {
    if (syncing) return;
    try {
      const input = read(), req = input.requirements;
      peak.value = req.peakRps ?? '';
      if (budget) budget.value = req.budgetPerMonth ?? '';
      const ids = Object.keys(req.mix).filter(id => id !== 'attack' && catalog.requestById.has(id));
      if (signature !== ids.join('|')) {
        signature = ids.join('|'); fields = []; clear(rows);
        for (const id of ids) {
          const type = catalog.requestById.get(id), share = numberInput(`Personal ${id} share`);
          const p99 = type.interactive ? numberInput(`Personal ${id} p99 target (ms)`) : null;
          const deadline = numberInput(`Personal ${id} queued-work deadline (s)`);
          rows.append(h('tr', {}, h('th', { scope: 'row', text: type.name }), h('td', {}, share),
            h('td', {}, p99 || h('span', { text: 'Unsupported interactive latency' })), h('td', {}, deadline)));
          share.addEventListener('input', () => patch(r => { r.mix[id] = numberValue(share); }));
          p99?.addEventListener('input', () => patch(r => {
            if (!plainObject(r.latencyP99Ms)) r.latencyP99Ms = {};
            r.latencyP99Ms[id] = numberValue(p99);
          }));
          deadline.addEventListener('input', () => patch(r => {
            if (!plainObject(r.queueDeadlineSec)) r.queueDeadlineSec = {};
            r.queueDeadlineSec[id] = numberValue(deadline);
          }));
          fields.push({ id, type, share, p99, deadline });
        }
      }
      for (const field of fields) {
        field.share.value = req.mix[field.id] ?? '';
        if (field.p99) field.p99.value = plainObject(req.latencyP99Ms) ? latencyTarget(req.latencyP99Ms, field.type) : '';
        field.deadline.value = req.queueDeadlineSec != null && !plainObject(req.queueDeadlineSec) ? '' : queueLimitFor(req, field.type);
      }
      status.textContent = 'Common controls and advanced JSON are the same personal draft; unknown untouched fields are retained.';
    } catch (e) { status.textContent = e.message; }
  }
  peak.addEventListener('input', () => patch(req => { req.peakRps = numberValue(peak); }));
  budget?.addEventListener('input', () => patch(req => { req.budgetPerMonth = numberValue(budget); }));
  context.addEventListener('input', refresh);
  refresh();
  return host;
}

export function billingControls(quote) {
  const inputs = new Map();
  const status = h('p', { class: 'sh-muted', role: 'status' });
  const host = h('fieldset', { class: 'native-controls' }, h('legend', { text: 'Explicit physical billing quantities — initially blank' }));
  const grid = h('div', { class: 'native-billing-grid' });
  let syncing = false;
  for (const [key, label] of [
    ['instances', 'Billable VM hosts'], ['instanceHoursPerMonth', 'Billable hours per host / month'],
    ['diskGiBPerInstance', 'Disk GiB per host'], ['budgetUsd', 'Authored retail budget (USD/month)'],
  ]) {
    const input = numberInput(label);
    if (key === 'instances') input.step = '1';
    inputs.set(key, input); grid.append(h('label', {}, label, input));
    input.addEventListener('input', () => {
      try {
        const data = quote.value.trim() ? JSON.parse(quote.value) : {};
        if (!plainObject(data)) throw new Error('Fix the advanced billing JSON object before using quantity controls.');
        data[key] = numberValue(input);
        quote.value = JSON.stringify(data, null, 2);
        syncing = true;
        quote.dispatchEvent(new Event('input', { bubbles: true }));
        syncing = false;
        status.textContent = 'Authored quantities changed; any previous quote is suppressed until recalculated.';
      } catch (e) { syncing = false; status.textContent = e.message; }
    });
  }
  function refresh() {
    if (syncing) return;
    try {
      const data = quote.value.trim() ? JSON.parse(quote.value) : {};
      if (!plainObject(data)) throw new Error('Billing input must be a plain JSON object.');
      for (const [key, input] of inputs) input.value = data[key] ?? '';
      status.textContent = 'No quantities are inferred from logical blocks, RPS or this graph. Advanced provider usage remains unchanged.';
    } catch (e) { status.textContent = e.message; }
  }
  quote.addEventListener('input', refresh);
  refresh(); host.append(grid, status);
  return host;
}

export function validBillingDraft(text) {
  try {
    const data = JSON.parse(text);
    return plainObject(data) && Number.isSafeInteger(data.instances) && data.instances >= 0 &&
      ['instanceHoursPerMonth', 'diskGiBPerInstance', 'budgetUsd'].every(key => Number.isFinite(data[key]) && data[key] >= 0);
  } catch { return false; }
}
