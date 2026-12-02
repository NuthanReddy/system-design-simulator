import type { Topology } from './types';

export type OperationClass = 'read' | 'write';
export type AcceptedOperationClasses = OperationClass | 'both';

export interface IngressMixEntry {
  sourceOperationId: string;
  class: OperationClass;
  weight: number;
}

export interface IngressMix {
  id: string;
  entries: IngressMixEntry[];
}

export interface OperationProvenance {
  source: string;
  scenario: string;
  context?: string;
  sourceUrl?: string;
}

export interface PublishedStatistic {
  statistic: string;
  originalValue: number | string;
  unit: string;
  boundary: string;
}

interface OperationFields {
  id: string;
  class: OperationClass;
  unit: 'one-component-request';
  requestRatio: '1:1';
  cv?: number | null;
  /** Absent/null CV with a numeric mean uses configured CV, never measured Gamma. */
  cvAssumption?: 'configured' | 'assumed' | 'deterministic' | 'inactive';
}

export type ServiceOperation = OperationFields &
  (
    | {
        evidence: 'measured';
        meanMs: number;
        provenance: OperationProvenance & {
          asOf: string;
          resultRef: string;
          verification: 'user-declared-not-verified';
        };
      }
    | {
        evidence: 'estimated';
        meanMs: number;
        provenance: OperationProvenance & { derivation: string };
      }
    | {
        evidence: 'illustrative';
        meanMs: number;
        provenance: OperationProvenance;
      }
    | {
        evidence: 'published-bound';
        meanMs: null;
        fallback: 'configured-base';
        provenance: OperationProvenance & { publishedStatistic: PublishedStatistic };
      }
    | {
        evidence: 'unknown';
        meanMs: null;
        fallback: 'configured-base';
        provenance: OperationProvenance;
      }
  );

export interface ServiceProfile {
  id: string;
  revision: string;
  product?: string;
  productVersion?: string;
  boundary: 'own-service';
  operations: ServiceOperation[];
}

export interface IngressAssignment {
  nodeId: string;
  mixId: string;
}

export interface OperationSelector {
  sourceOperationId: string;
  incomingClass: OperationClass;
  operationId: string;
}

export interface ServiceAssignment {
  nodeId: string;
  profileId: string;
  acceptedClasses: AcceptedOperationClasses;
  selectors: OperationSelector[];
}

export interface OperationModel {
  version: 1;
  ingressMixes: IngressMix[];
  serviceProfiles: ServiceProfile[];
  ingressAssignments: IngressAssignment[];
  serviceAssignments: ServiceAssignment[];
}

export type OperationModelValidationResult =
  { ok: true; model: OperationModel } | { ok: false; error: string };

export const OPERATION_MODEL_BOUNDS = {
  mixes: 16,
  profiles: 16,
  sourceOperations: 32,
  operationsPerProfile: 32,
  totalOperations: 128,
  assignments: 200,
  selectorsPerAssignment: 64,
  jsonBytes: 32 * 1024,
  idBytes: 64,
  sourceBytes: 160,
  contextBytes: 512,
  urlBytes: 2048,
  meanMs: 86_400_000,
  cv: 10,
} as const;

const encoder = new TextEncoder();
const serviceKinds = new Set([
  'service',
  'cache',
  'db',
  'replica',
  'searchindex',
  'timeseriesdb',
]);

function fail(path: string, message: string): never {
  throw new Error(`${path}: ${message}`);
}

function wellFormed(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(++i);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return false;
    } else if (code >= 0xdc00 && code <= 0xdfff) return false;
  }
  return true;
}

function text(value: unknown, path: string, max: number): asserts value is string {
  if (
    typeof value !== 'string' ||
    value.trim().length === 0 ||
    !wellFormed(value) ||
    encoder.encode(value).length > max
  )
    fail(path, `expected nonblank well-formed text of at most ${max} UTF-8 bytes`);
}

function record(
  value: unknown,
  path: string,
): asserts value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    fail(path, 'expected a plain object');
}

function fields(
  value: Record<string, unknown>,
  path: string,
  required: string[],
  optional: string[] = [],
) {
  for (const key of required)
    if (!Object.hasOwn(value, key)) fail(`${path}.${key}`, 'required');
  for (const key of Object.keys(value))
    if (!required.includes(key) && !optional.includes(key))
      fail(`${path}.${key}`, 'unknown property');
}

function list(
  value: unknown,
  path: string,
  max: number,
  nonempty = false,
): asserts value is unknown[] {
  if (!Array.isArray(value) || value.length > max || (nonempty && value.length === 0))
    fail(path, `expected ${nonempty ? '1' : '0'}..${max} entries`);
}

function callClass(value: unknown, path: string): asserts value is OperationClass {
  if (value !== 'read' && value !== 'write') fail(path, 'expected read or write');
}

function finite(value: unknown, path: string, max: number): asserts value is number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > max)
    fail(path, `expected finite number in 0..${max}`);
}

function unique(ids: Set<string>, id: string, path: string) {
  if (ids.has(id)) fail(path, 'duplicate ID');
  ids.add(id);
}

/**
 * Snapshot data descriptors before validation: no getters/toJSON, holes, hidden
 * fields, symbols, custom prototypes, undefined, or cycles can cross this API.
 * Count exact compact JSON bytes while copying, without JSON numeric coercion.
 */
function snapshot(input: unknown): unknown {
  let bytes = 0;
  const active = new Set<object>();
  function charge(count: number) {
    bytes += count;
    if (bytes > OPERATION_MODEL_BOUNDS.jsonBytes)
      fail('model', 'exceeds 32 KiB JSON block');
  }
  function copy(value: unknown, path: string, depth: number): unknown {
    if (depth > 12) fail(path, 'excessive nesting');
    if (value === null) {
      charge(4);
      return null;
    }
    if (typeof value === 'string') {
      if (!wellFormed(value)) fail(path, 'malformed Unicode');
      if (value.length > OPERATION_MODEL_BOUNDS.jsonBytes) fail(path, 'oversized text');
      charge(encoder.encode(JSON.stringify(value)).length);
      return value;
    }
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) fail(path, 'nonfinite number');
      charge(JSON.stringify(value).length);
      return value;
    }
    if (typeof value === 'boolean') {
      charge(value ? 4 : 5);
      return value;
    }
    if (typeof value !== 'object') fail(path, 'expected JSON data');
    if (active.has(value)) fail(path, 'cyclic data');
    const array = Array.isArray(value);
    const prototype: unknown = Object.getPrototypeOf(value);
    if (
      array
        ? prototype !== Array.prototype
        : prototype !== Object.prototype && prototype !== null
    )
      fail(path, 'expected plain JSON data');
    const keys = Reflect.ownKeys(value);
    const descriptors = Object.getOwnPropertyDescriptors(value);
    const length: unknown = descriptors.length?.value;
    if (
      array &&
      (typeof length !== 'number' || length > OPERATION_MODEL_BOUNDS.jsonBytes)
    )
      fail(path, 'oversized array');
    active.add(value);
    charge(2);
    const result: Record<string, unknown> = {};
    const items: unknown[] = [];
    let count = 0;
    for (const key of keys) {
      if (array && key === 'length') continue;
      if (typeof key !== 'string' || !wellFormed(key))
        fail(path, 'invalid property key');
      const descriptor = descriptors[key];
      if (!descriptor || !Object.hasOwn(descriptor, 'value') || !descriptor.enumerable)
        fail(path, 'accessor or nonenumerable property');
      if (array && key !== String(count)) fail(path, 'array holes or extra properties');
      if (count++) charge(1);
      if (!array) charge(encoder.encode(JSON.stringify(key)).length + 1);
      const child: unknown = descriptor.value;
      const copied = copy(child, `${path}.${key}`, depth + 1);
      if (array) items.push(copied);
      else
        Object.defineProperty(result, key, {
          value: copied,
          enumerable: true,
          writable: true,
          configurable: true,
        });
    }
    if (array && count !== length) fail(path, 'array holes');
    active.delete(value);
    return array ? items : result;
  }
  return copy(input, 'model', 0);
}

function provenance(value: unknown, evidence: unknown, path: string) {
  record(value, path);
  const extra =
    evidence === 'measured'
      ? ['asOf', 'resultRef', 'verification']
      : evidence === 'estimated'
        ? ['derivation']
        : evidence === 'published-bound'
          ? ['publishedStatistic']
          : [];
  fields(value, path, ['source', 'scenario', ...extra], ['context', 'sourceUrl']);
  text(value.source, `${path}.source`, 160);
  text(value.scenario, `${path}.scenario`, 512);
  if (Object.hasOwn(value, 'context')) text(value.context, `${path}.context`, 512);
  if (Object.hasOwn(value, 'sourceUrl')) {
    text(value.sourceUrl, `${path}.sourceUrl`, 2048);
    let url: URL;
    try {
      url = new URL(value.sourceUrl);
    } catch {
      fail(path, 'invalid source URL');
    }
    if (
      !/^https:\/\/[^\s/?#]+/i.test(value.sourceUrl) ||
      /[\s\\]/u.test(value.sourceUrl) ||
      url.protocol !== 'https:' ||
      !url.hostname ||
      url.username ||
      url.password ||
      value.sourceUrl
        .slice(value.sourceUrl.indexOf('//') + 2)
        .split(/[/?#]/, 1)[0]
        .includes('@')
    )
      fail(path, 'source URL must be absolute credential-free HTTPS');
  }
  if (evidence === 'measured') {
    text(value.asOf, `${path}.asOf`, 160);
    const date = /^\d{4}-\d{2}-\d{2}$/.test(value.asOf)
      ? new Date(`${value.asOf}T00:00:00Z`)
      : null;
    if (
      !date ||
      !Number.isFinite(date.getTime()) ||
      date.toISOString().slice(0, 10) !== value.asOf
    )
      fail(path, 'asOf must be an actual calendar date (YYYY-MM-DD)');
    text(value.resultRef, `${path}.resultRef`, 160);
    if (value.verification !== 'user-declared-not-verified')
      fail(path, 'measurement is user-declared, not independently verified');
  }
  if (evidence === 'estimated') text(value.derivation, `${path}.derivation`, 512);
  if (evidence === 'published-bound') {
    const statistic = value.publishedStatistic;
    record(statistic, `${path}.publishedStatistic`);
    fields(statistic, path, ['statistic', 'originalValue', 'unit', 'boundary']);
    for (const field of ['statistic', 'unit', 'boundary'])
      text(statistic[field], `${path}.${field}`, 160);
    if (typeof statistic.originalValue === 'number') {
      if (!Number.isFinite(statistic.originalValue))
        fail(path, 'nonfinite original statistic');
    } else text(statistic.originalValue, `${path}.originalValue`, 160);
  }
}

function operation(value: unknown, path: string): asserts value is ServiceOperation {
  record(value, path);
  const nullMean = value.evidence === 'unknown' || value.evidence === 'published-bound';
  if (
    !nullMean &&
    value.evidence !== 'measured' &&
    value.evidence !== 'estimated' &&
    value.evidence !== 'illustrative'
  )
    fail(path, 'unknown evidence class');
  fields(
    value,
    path,
    [
      'id',
      'class',
      'unit',
      'requestRatio',
      'evidence',
      'meanMs',
      'provenance',
      ...(nullMean ? ['fallback'] : []),
    ],
    ['cv', 'cvAssumption'],
  );
  text(value.id, `${path}.id`, 64);
  callClass(value.class, `${path}.class`);
  if (value.unit !== 'one-component-request' || value.requestRatio !== '1:1')
    fail(path, 'unit must be one component request, 1:1');
  if (Object.hasOwn(value, 'cv') && value.cv !== null)
    finite(value.cv, `${path}.cv`, 10);
  if (nullMean) {
    if (value.meanMs !== null || value.fallback !== 'configured-base')
      fail(
        path,
        'unknown/published means require explicit null and configured-base fallback',
      );
    if (Object.hasOwn(value, 'cvAssumption') && value.cvAssumption !== 'inactive')
      fail(path, 'CV metadata is inactive with a null mean');
  } else {
    finite(value.meanMs, `${path}.meanMs`, 86_400_000);
    if (value.meanMs === 0 || value.cv === 0) {
      if (
        value.meanMs === 0 &&
        value.cv !== undefined &&
        value.cv !== null &&
        value.cv !== 0
      )
        fail(path, 'zero work requires zero/omitted/null CV');
      if (
        Object.hasOwn(value, 'cvAssumption') &&
        value.cvAssumption !== 'deterministic'
      )
        fail(path, 'zero work/CV is deterministic');
    } else if (value.cv === undefined || value.cv === null) {
      if (Object.hasOwn(value, 'cvAssumption') && value.cvAssumption !== 'configured')
        fail(path, 'omitted/null CV uses configured variability');
    } else if (value.cvAssumption !== 'assumed')
      fail(path, 'explicit Gamma CV must be labeled assumed');
  }
  provenance(value.provenance, value.evidence, `${path}.provenance`);
}

function validate(
  value: unknown,
  topology: Pick<Topology, 'nodes'>,
): asserts value is OperationModel {
  record(value, 'model');
  fields(value, 'model', [
    'version',
    'ingressMixes',
    'serviceProfiles',
    'ingressAssignments',
    'serviceAssignments',
  ]);
  if (value.version !== 1) fail('model.version', 'unsupported version');
  list(value.ingressMixes, 'ingressMixes', 16);
  list(value.serviceProfiles, 'serviceProfiles', 16);
  list(value.ingressAssignments, 'ingressAssignments', 200);
  list(value.serviceAssignments, 'serviceAssignments', 200);
  if (value.ingressAssignments.length + value.serviceAssignments.length > 200)
    fail('assignments', 'combined cap is 200');
  const sources = new Map<string, OperationClass>();
  const mixes = new Set<string>();
  for (const [i, mix] of value.ingressMixes.entries()) {
    const path = `ingressMixes.${i}`;
    record(mix, path);
    fields(mix, path, ['id', 'entries']);
    text(mix.id, `${path}.id`, 64);
    unique(mixes, mix.id, path);
    list(mix.entries, `${path}.entries`, 32, true);
    const local = new Set<string>();
    let sum = 0;
    for (const entry of mix.entries) {
      record(entry, path);
      fields(entry, path, ['sourceOperationId', 'class', 'weight']);
      text(entry.sourceOperationId, `${path}.sourceOperationId`, 64);
      callClass(entry.class, `${path}.class`);
      if (
        typeof entry.weight !== 'number' ||
        !Number.isFinite(entry.weight) ||
        entry.weight <= 0
      )
        fail(path, 'weight must be positive and finite');
      sum += entry.weight;
      if (!Number.isFinite(sum)) fail(path, 'weight sum overflow');
      unique(local, entry.sourceOperationId, path);
      const prior = sources.get(entry.sourceOperationId);
      if (prior !== undefined && prior !== entry.class)
        fail(path, 'inconsistent source classification');
      sources.set(entry.sourceOperationId, entry.class);
      if (sources.size > 32) fail(path, 'at most 32 global source operations');
    }
  }
  const profiles = new Map<string, Map<string, OperationClass>>();
  let totalOperations = 0;
  for (const [i, profile] of value.serviceProfiles.entries()) {
    const path = `serviceProfiles.${i}`;
    record(profile, path);
    fields(
      profile,
      path,
      ['id', 'revision', 'boundary', 'operations'],
      ['product', 'productVersion'],
    );
    text(profile.id, `${path}.id`, 64);
    text(profile.revision, `${path}.revision`, 160);
    for (const key of ['product', 'productVersion'])
      if (Object.hasOwn(profile, key)) text(profile[key], `${path}.${key}`, 160);
    if (profile.boundary !== 'own-service') fail(path, 'unsupported boundary');
    if (profiles.has(profile.id)) fail(path, 'duplicate profile ID');
    list(profile.operations, `${path}.operations`, 32, true);
    totalOperations += profile.operations.length;
    if (totalOperations > 128) fail(path, 'at most 128 local operations total');
    const operations = new Map<string, OperationClass>();
    for (const [j, op] of profile.operations.entries()) {
      operation(op, `${path}.operations.${j}`);
      if (operations.has(op.id)) fail(path, 'duplicate local operation ID');
      operations.set(op.id, op.class);
    }
    profiles.set(profile.id, operations);
  }
  const nodes = new Map<string, string>();
  for (const node of topology.nodes) {
    text(node.id, 'topology.nodeId', 64);
    if (nodes.has(node.id)) fail('topology', 'ambiguous node IDs');
    nodes.set(node.id, node.kind);
  }
  const assigned = new Set<string>();
  for (const assignment of value.ingressAssignments) {
    record(assignment, 'ingressAssignment');
    fields(assignment, 'ingressAssignment', ['nodeId', 'mixId']);
    text(assignment.nodeId, 'ingressAssignment.nodeId', 64);
    text(assignment.mixId, 'ingressAssignment.mixId', 64);
    unique(assigned, assignment.nodeId, 'ingressAssignment');
    if (nodes.get(assignment.nodeId) !== 'client')
      fail('ingressAssignment', 'requires an existing client node');
    if (!mixes.has(assignment.mixId))
      fail('ingressAssignment', 'dangling mix reference');
  }
  for (const assignment of value.serviceAssignments) {
    const path = 'serviceAssignment';
    record(assignment, path);
    fields(assignment, path, ['nodeId', 'profileId', 'acceptedClasses', 'selectors']);
    text(assignment.nodeId, `${path}.nodeId`, 64);
    text(assignment.profileId, `${path}.profileId`, 64);
    unique(assigned, assignment.nodeId, path);
    const kind = nodes.get(assignment.nodeId);
    if (kind === undefined || !serviceKinds.has(kind))
      fail(path, 'requires an existing supported service node');
    const ops = profiles.get(assignment.profileId);
    if (!ops) fail(path, 'dangling profile reference');
    const accepted = assignment.acceptedClasses;
    if (accepted !== 'read' && accepted !== 'write' && accepted !== 'both')
      fail(path, 'expected acceptedClasses read, write, or both');
    list(assignment.selectors, `${path}.selectors`, 64);
    const covered = new Map<string, Set<OperationClass>>();
    for (const selector of assignment.selectors) {
      record(selector, path);
      fields(selector, path, ['sourceOperationId', 'incomingClass', 'operationId']);
      text(selector.sourceOperationId, `${path}.sourceOperationId`, 64);
      text(selector.operationId, `${path}.operationId`, 64);
      callClass(selector.incomingClass, `${path}.incomingClass`);
      if (!sources.has(selector.sourceOperationId))
        fail(path, 'unregistered selector source');
      if (accepted !== 'both' && selector.incomingClass !== accepted)
        fail(path, 'selector class not accepted');
      if (ops.get(selector.operationId) !== selector.incomingClass)
        fail(path, 'dangling operation or local/incoming class mismatch');
      const classes =
        covered.get(selector.sourceOperationId) ?? new Set<OperationClass>();
      if (classes.has(selector.incomingClass))
        fail(path, 'ambiguous duplicate selector');
      classes.add(selector.incomingClass);
      covered.set(selector.sourceOperationId, classes);
    }
    for (const source of sources.keys()) {
      const classes = covered.get(source);
      if (
        ((accepted === 'both' || accepted === 'read') && !classes?.has('read')) ||
        ((accepted === 'both' || accepted === 'write') && !classes?.has('write'))
      )
        fail(path, 'incomplete global source × accepted-class selector matrix');
    }
  }
}

/** Shared strict data boundary; returns an independent, lossless validated snapshot. */
export function validateOperationModel(
  input: unknown,
  topology: Pick<Topology, 'nodes'>,
): OperationModelValidationResult {
  try {
    const model = snapshot(input);
    validate(model, topology);
    return { ok: true, model };
  } catch (error: unknown) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'Invalid operation model data',
    };
  }
}
