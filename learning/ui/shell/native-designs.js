export function variantId(design) {
  return design.name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

export async function nativeDesignIndex(content) {
  const cases = await Promise.all(content.problems.map(p => content.ensureProblem(p.id)));
  return cases.flatMap(problem => {
    const seen = new Set();
    return (problem.editorial?.designs || []).map(design => {
      const id = variantId(design);
      if (!id || seen.has(id)) throw new Error(`Ambiguous native variant in ${problem.id}`);
      seen.add(id);
      return { caseId: problem.id, variantId: id, problem, design };
    });
  });
}

export function designHash(entry) {
  return '#/simulator/practice?' + new URLSearchParams({ example: entry.caseId, variant: entry.variantId });
}

export function copyHash(id) {
  return '#/simulator/free/' + encodeURIComponent(id);
}

export function personalProblem(problem) {
  const copy = JSON.parse(JSON.stringify(problem));
  // Worked answers and correctness questions are reference material, never graded evidence.
  delete copy.editorial;
  delete copy.correctness;
  delete copy.twist;
  delete copy.warmUp;
  return copy;
}

export function operationShare(share) {
  return `${Number((share * 100).toPrecision(6))}%`;
}

export function applyPersonalContext(problem, fields, catalog, { hideBudget = false } = {}) {
  const input = JSON.parse(fields.context);
  if (!plainObject(input) || !plainObject(input.requirements)) throw new Error('Native context and requirements must be plain objects.');
  const req = input.requirements;
  if (hideBudget && Object.hasOwn(req, 'budgetPerMonth')) throw new Error('Financial fields are preserved but are not editable in this workspace.');
  if (hideBudget && input.goal?.metric === 'cost') throw new Error('Financial goals are deferred; edit non-financial goals only.');
  const present = (object, key) => Object.hasOwn(object, key);
  const finite = (value, min, max = Infinity) => Number.isFinite(value) && value >= min && value <= max;
  const request = id => id !== 'attack' && catalog.requestById.has(id);
  const map = (value, keys, positive = false) => plainObject(value) &&
    Object.entries(value).every(([id, n]) => keys(id) && finite(n, positive ? Number.MIN_VALUE : 0));
  const clock = value => typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
  const regions = new Set(catalog.world.regions.map(r => r.id));
  if (!map(req.mix, request) || !Object.values(req.mix).some(value => value > 0) ||
      !finite(req.peakRps, 0) || (!hideBudget && (fields.budget.trim() === '' || !finite(Number(fields.budget), 0))) ||
      !finite(req.availability, 0, 1) || !map(req.latencyP99Ms, id => id === 'default' || request(id), true) ||
      (present(req, 'queueDeadlineSec') && !map(req.queueDeadlineSec, request, true)) ||
      (present(req, 'queueLimitMin') && !finite(req.queueLimitMin, Number.MIN_VALUE)) ||
      (present(req, 'privateReads') && !finite(req.privateReads, 0, 1)) ||
      (present(req, 'retentionDays') && !finite(req.retentionDays, 0)) ||
      (present(req, 'maxRetentionDays') && !finite(req.maxRetentionDays, 0)) ||
      (present(req, 'latencyBar') && !finite(req.latencyBar, Number.MIN_VALUE, 1)) ||
      ['monthlyUsers', 'storageTb'].some(key => present(req, key) && !finite(req[key], 0)) ||
      (present(req, 'users') && typeof req.users !== 'string') ||
      (present(req, 'homeRegion') && !regions.has(req.homeRegion)) ||
      (present(req, 'userRegions') && !map(req.userRegions, id => regions.has(id))) ||
      (present(req, 'notes') && (!Array.isArray(req.notes) || req.notes.some(note => typeof note !== 'string'))) ||
      (present(req, 'readYourWrites') && typeof req.readYourWrites !== 'boolean') ||
      typeof fields.brief !== 'string' ||
      !['best-effort', 'rpo-1m', 'no-loss'].includes(req.dataSafety) ||
      !Array.isArray(req.compliance) || req.compliance.some(id => typeof id !== 'string' || !catalog.world.complianceChecks.some(c => c.id === id))) {
    throw new Error('Invalid native requirements: use known operation/region/proof IDs, numeric goals, plain maps and string-array notes. Attack traffic is not an operation mix.');
  }
  const traffic = input.traffic;
  if (!plainObject(traffic) || typeof traffic.curve !== 'string' ||
      !(Array.isArray(catalog.world.curves[traffic.curve]) || ['drop', 'deadline'].includes(traffic.curve)) ||
      (present(traffic, 'sources') && !map(traffic.sources, () => true)) ||
      (present(traffic, 'sourceRps') && !map(traffic.sourceRps, () => true)) ||
      (present(traffic, 'params') && !plainObject(traffic.params)) ||
      ['dropAt', 'deadlineAt'].some(key => present(traffic.params || {}, key) && !clock(traffic.params[key])) ||
      (present(traffic, 'sourceTypes') && (!plainObject(traffic.sourceTypes) ||
        Object.values(traffic.sourceTypes).some(types => !Array.isArray(types) || types.some(id => !request(id)))))) {
    throw new Error('Invalid native traffic object, curve, source map, request assignments or HH:MM clock.');
  }
  const textTree = value => typeof value === 'string' || (plainObject(value) && Object.values(value).every(textTree));
  if (!Array.isArray(input.events) || input.events.some(event => !plainObject(event) ||
      typeof event.id !== 'string' || !catalog.eventById.has(event.id) || !clock(event.at) ||
      (present(event, 'params') && !plainObject(event.params)) ||
      (present(event, 'text') && (!plainObject(event.text) || !textTree(event.text))) ||
      ['factor', 'factorOfPeak', 'durationSec', 'share', 'holdSec', 'rampSec', 'decaySec', 'rpsCapFactor'].some(key => present(event.params || {}, key) && !finite(event.params[key], 0)) ||
      (present(event.params || {}, 'types') && (!Array.isArray(event.params.types) || event.params.types.some(id => !request(id)))))) {
    throw new Error('Invalid event: use a known catalog event, HH:MM time and correctly typed parameter/text objects.');
  }
  if (present(input, 'goal') && (!plainObject(input.goal) || typeof input.goal.metric !== 'string' ||
      ['value', 'threshold', 'min', 'max', 'holdMs'].some(key => present(input.goal, key) && !finite(input.goal[key], 0)))) {
    throw new Error('Invalid goal object or numeric goal fields.');
  }
  if (['id', 'title', 'editorial', 'correctness', 'twist', 'mode', 'starter', 'palette', 'nativeContextKeys'].some(key => Object.hasOwn(input, key))) {
    throw new Error('Canonical identity, Practice material and graph setup are not personal context fields.');
  }
  const normalize = value => {
    const sum = Object.values(value).reduce((total, n) => total + n, 0);
    if (!Number.isFinite(sum) || !(sum > 0)) throw new Error('Operation, source and region shares need a finite positive total.');
    if (Math.abs(sum - 1) <= Number.EPSILON * 8) return { ...value };
    return Object.fromEntries(Object.entries(value).map(([id, share]) => [id, share / sum]));
  };
  const nextReq = { ...req, mix: normalize(req.mix), userRegions: normalize(req.userRegions ?? { [req.homeRegion || 'us']: 1 }),
    ...(hideBudget ? (Object.hasOwn(problem.requirements, 'budgetPerMonth') ? { budgetPerMonth: problem.requirements.budgetPerMonth } : {}) : { budgetPerMonth: Number(fields.budget) }) };
  const nextTraffic = { ...traffic, ...(traffic.sources ? { sources: normalize(traffic.sources) } : {}) };
  const nativeContextKeys = [...new Set([...(Array.isArray(problem.nativeContextKeys) ? problem.nativeContextKeys : []),
    ...Object.keys(input).filter(key => !['requirements', 'traffic', 'events'].includes(key))])];
  return JSON.parse(JSON.stringify({ ...problem, ...input, brief: fields.brief, traffic: nextTraffic, requirements: nextReq,
    ...(nativeContextKeys.length ? { nativeContextKeys } : {}) }));
}

export function personalContextInput(problem, { hideBudget = false } = {}) {
  const input = JSON.parse(JSON.stringify({ ...Object.fromEntries((problem.nativeContextKeys || []).map(key => [key, problem[key]])),
    requirements: problem.requirements, traffic: problem.traffic, events: problem.events }));
  if (hideBudget) delete input.requirements.budgetPerMonth;
  if (hideBudget && input.goal?.metric === 'cost') delete input.goal;
  return input;
}

export function personalContextDraft(problem, draft) {
  const applied = JSON.stringify(personalContextInput(problem, { hideBudget: true }), null, 2);
  if (!draft) return { text: applied };
  try {
    const input = JSON.parse(draft);
    if (plainObject(input?.requirements)) delete input.requirements.budgetPerMonth;
    if (input?.goal?.metric === 'cost') delete input.goal;
    return { text: JSON.stringify(input, null, 2) };
  } catch {
    if (!/"budgetPerMonth"\s*:|"metric"\s*:\s*"cost"/.test(draft)) return { text: draft };
    return { text: applied, notice: 'Your unfinished legacy context is retained in local recovery data. Applied non-financial values are shown because financial controls are deferred.' };
  }
}

export function plainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) &&
    (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}

export function operationEvidence(type, measured) {
  if (!type?.interactive) return 'Per-operation latency is unsupported for this non-interactive operation; queued-work evidence is separate.';
  if (!measured?.measured) return 'Inconclusive: no served interactive latency samples. Not a demonstrated pass.';
  return `Served-successful-volume weighted mean of lane interval p99s: ${measured.p99Ms} ms (not a daywide request percentile). ` +
    `${operationShare(measured.shareOk)} of served-successful volume belongs to intervals whose modeled p99 meets the target.`;
}
