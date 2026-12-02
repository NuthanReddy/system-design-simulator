import { describe, expect, it } from 'vitest';
import { defaultConfig } from './presets';
import type { NodeKind, SimNode } from './types';
import {
  validateOperationModel,
  type OperationClass,
  type OperationModel,
  type ServiceOperation,
} from './operation-model';

function node(id: string, kind: NodeKind): SimNode {
  return { id, kind, label: id, x: 0, y: 0, config: defaultConfig(kind) };
}

function topology(kind: NodeKind = 'service') {
  return {
    nodes: [node('custom ingress 🚪', 'client'), node('own/backend:東京', kind)],
  };
}

function op(
  id = 'lookup',
  classification: OperationClass = 'read',
): Extract<ServiceOperation, { evidence: 'illustrative' }> {
  return {
    id,
    class: classification,
    unit: 'one-component-request',
    requestRatio: '1:1',
    evidence: 'illustrative',
    meanMs: 2,
    provenance: {
      source: 'Scenario assumption',
      scenario: 'One admitted component request',
    },
  };
}

function fixture(): OperationModel {
  return {
    version: 1,
    ingressMixes: [
      {
        id: 'business mix',
        entries: [
          { sourceOperationId: 'browse', class: 'read', weight: 0.000001 },
          { sourceOperationId: 'purchase', class: 'write', weight: 0.999999 },
        ],
      },
    ],
    serviceProfiles: [
      {
        id: 'own service',
        revision: 'scenario-1',
        boundary: 'own-service',
        operations: [op(), op('append', 'write')],
      },
    ],
    ingressAssignments: [{ nodeId: 'custom ingress 🚪', mixId: 'business mix' }],
    serviceAssignments: [
      {
        nodeId: 'own/backend:東京',
        profileId: 'own service',
        acceptedClasses: 'both',
        selectors: ['browse', 'purchase'].flatMap((sourceOperationId) => [
          { sourceOperationId, incomingClass: 'read' as const, operationId: 'lookup' },
          { sourceOperationId, incomingClass: 'write' as const, operationId: 'append' },
        ]),
      },
    ],
  };
}

function reject(input: unknown, message?: RegExp, nodes = topology()) {
  const result = validateOperationModel(input, nodes);
  expect(result.ok).toBe(false);
  if (!result.ok && message) expect(result.error).toMatch(message);
}

function accept(input: unknown, nodes = topology()) {
  const result = validateOperationModel(input, nodes);
  expect(result.ok, result.ok ? undefined : result.error).toBe(true);
  if (!result.ok) throw new Error(result.error);
  return result.model;
}

function operationInput(patch: Record<string, unknown>): unknown {
  const model = fixture();
  return {
    ...model,
    serviceProfiles: [
      {
        ...model.serviceProfiles[0],
        operations: [{ ...op(), ...patch }, op('append', 'write')],
      },
    ],
  };
}

describe('operation model standalone validation', () => {
  it('retains tiny fractional weights, URL text, and source data without coercion or shared references', () => {
    const input = fixture();
    input.ingressMixes[0].entries[0].weight = 1e-300;
    input.serviceProfiles[0].operations[0].provenance.sourceUrl =
      'https://EXAMPLE.com:443/results/%2f?q=Case#raw';
    const before = JSON.stringify(input);
    const model = accept(input);
    expect(JSON.stringify(model)).toBe(before);
    expect(model.ingressMixes[0].entries[0].weight).toBe(1e-300);
    expect(model.serviceProfiles[0].operations[0].provenance.sourceUrl).toBe(
      'https://EXAMPLE.com:443/results/%2f?q=Case#raw',
    );
    input.ingressMixes[0].entries[0].weight = 9;
    expect(model.ingressMixes[0].entries[0].weight).toBe(1e-300);
    const signedZero = accept(operationInput({ meanMs: -0, cv: -0 }));
    expect(Object.is(signedZero.serviceProfiles[0].operations[0].meanMs, -0)).toBe(
      true,
    );
  });

  it.each(['read', 'write'] as const)(
    'permits complete %s-only matrices without dummy operations',
    (classification) => {
      const model = fixture();
      model.serviceProfiles[0].operations = [op('only', classification)];
      const assignment = model.serviceAssignments[0];
      assignment.acceptedClasses = classification;
      assignment.selectors = ['browse', 'purchase'].map((sourceOperationId) => ({
        sourceOperationId,
        incomingClass: classification,
        operationId: 'only',
      }));
      accept(model);
    },
  );

  it.each([
    'service',
    'cache',
    'db',
    'replica',
    'searchindex',
    'timeseriesdb',
  ] as const)('accepts real custom node IDs on supported %s nodes', (kind) => {
    accept(fixture(), topology(kind));
    accept(fixture(), { nodes: topology(kind).nodes.reverse() });
  });

  it('permits unused definitions and empty mandatory arrays for dependency retention', () => {
    const model = fixture();
    model.ingressAssignments = [];
    model.serviceAssignments = [];
    model.serviceProfiles.push({
      ...model.serviceProfiles[0],
      id: 'unused',
      operations: [op()],
    });
    model.ingressMixes.push({
      id: 'unused',
      entries: [{ sourceOperationId: 'browse', class: 'read', weight: 2 }],
    });
    accept(model);
    accept({
      version: 1,
      ingressMixes: [],
      serviceProfiles: [],
      ingressAssignments: [],
      serviceAssignments: [],
    });
  });

  it('requires consistent global classification and unique IDs within each namespace', () => {
    const model = fixture();
    model.ingressMixes.push({
      id: 'second',
      entries: [{ sourceOperationId: 'browse', class: 'write', weight: 1 }],
    });
    reject(model, /inconsistent/);
    model.ingressMixes[1].entries[0].class = 'read';
    accept(model);
    model.ingressMixes[0].entries.push({ ...model.ingressMixes[0].entries[0] });
    reject(model, /duplicate/);
    model.ingressMixes[0].entries.pop();
    model.ingressMixes[1].id = model.ingressMixes[0].id;
    reject(model, /duplicate/);
    model.ingressMixes.pop();
    model.serviceProfiles.push({ ...model.serviceProfiles[0] });
    reject(model, /duplicate/);
    model.serviceProfiles.pop();
    model.serviceProfiles[0].operations.push(op());
    reject(model, /duplicate/);
  });

  it('rejects incomplete, duplicate, unregistered and unaccepted selectors, rather than runtime fallbacks', () => {
    const incomplete = fixture();
    incomplete.serviceAssignments[0].selectors.pop();
    reject(incomplete, /incomplete/);
    const duplicate = fixture();
    duplicate.serviceAssignments[0].selectors.push({
      ...duplicate.serviceAssignments[0].selectors[0],
    });
    reject(duplicate, /duplicate selector/);
    const unknown = fixture();
    unknown.serviceAssignments[0].selectors[0].sourceOperationId = 'unregistered';
    reject(unknown, /unregistered/);
    const unaccepted = fixture();
    unaccepted.serviceAssignments[0].acceptedClasses = 'read';
    reject(unaccepted, /not accepted/);
    const wildcard = fixture();
    wildcard.serviceAssignments[0].selectors[0].sourceOperationId = '*';
    reject(wildcard, /unregistered/);
    const mismatch = fixture();
    mismatch.serviceAssignments[0].selectors[0].operationId = 'append';
    reject(mismatch, /mismatch/);
    mismatch.serviceAssignments[0].selectors[0].operationId = 'missing';
    reject(mismatch, /dangling/);
  });

  it('covers all global sources, including unused ingress definitions and differing business/local classes', () => {
    const model = fixture();
    model.ingressMixes.push({
      id: 'retained',
      entries: [{ sourceOperationId: 'retained write', class: 'write', weight: 1 }],
    });
    reject(model, /incomplete/);
    for (const incomingClass of ['read', 'write'] as const)
      model.serviceAssignments[0].selectors.push({
        sourceOperationId: 'retained write',
        incomingClass,
        operationId: incomingClass === 'read' ? 'lookup' : 'append',
      });
    accept(model);
  });

  it('rejects dangling mix/profile/node references, duplicate assignments and ambiguous topology IDs', () => {
    for (const field of ['nodeId', 'mixId'] as const) {
      const model = fixture();
      model.ingressAssignments[0][field] = 'missing';
      reject(model, /existing client|dangling/);
    }
    for (const field of ['nodeId', 'profileId'] as const) {
      const model = fixture();
      model.serviceAssignments[0][field] = 'missing';
      reject(model, /existing supported|dangling/);
    }
    const model = fixture();
    model.serviceAssignments.push({ ...model.serviceAssignments[0] });
    reject(model, /duplicate/);
    const ingress = fixture();
    ingress.ingressAssignments.push({ ...ingress.ingressAssignments[0] });
    reject(ingress, /duplicate/);
    const nodes = topology();
    nodes.nodes.push({ ...nodes.nodes[0] });
    reject(fixture(), /ambiguous node/, nodes);
  });

  it.each([
    'client',
    'lb',
    'queue',
    'worker',
    'objectstore',
    'vectordb',
    'graphdb',
  ] as const)('rejects unsupported service assignment kind %s', (kind) =>
    reject(fixture(), /supported service node/, topology(kind)),
  );

  it('accepts measured means only with valid dated user-declared result provenance', () => {
    const provenance = {
      source: 'Local result',
      scenario: 'Single request, warm cache, one replica',
      asOf: '2024-02-29',
      resultRef: 'run-17',
      verification: 'user-declared-not-verified',
    };
    accept(
      operationInput({
        evidence: 'measured',
        provenance,
        cv: 0.5,
        cvAssumption: 'assumed',
      }),
    );
    accept(operationInput({ evidence: 'measured', provenance, cv: null }));
    for (const asOf of [
      '2025-02-29',
      '2024-04-31',
      '2024-13-01',
      '2024-00-01',
      'today',
      '2024-02-29T00:00:00Z',
    ])
      reject(
        operationInput({ evidence: 'measured', provenance: { ...provenance, asOf } }),
        /calendar date/,
      );
    reject(
      operationInput({
        evidence: 'measured',
        provenance: { source: 'x', scenario: 'x' },
      }),
      /required/,
    );
    reject(
      operationInput({
        evidence: 'measured',
        provenance: { ...provenance, resultRef: '' },
      }),
      /text/,
    );
    reject(
      operationInput({
        evidence: 'measured',
        provenance: { ...provenance, verification: 'verified' },
      }),
      /not independently verified/,
    );
    reject(
      operationInput({
        evidence: 'measured',
        provenance,
        cv: 1,
        cvAssumption: 'measured',
      }),
      /assumed/,
    );
  });

  it('distinguishes estimated derivations, illustrative values, unknown fallback and published originals', () => {
    const common = {
      source: 'Declared assumption',
      scenario: 'One component admission',
    };
    accept(
      operationInput({
        evidence: 'estimated',
        provenance: { ...common, derivation: 'Budget divided by admitted requests' },
      }),
    );
    reject(
      operationInput({ evidence: 'estimated', provenance: common }),
      /derivation.*required/,
    );
    const unknown = {
      evidence: 'unknown',
      meanMs: null,
      fallback: 'configured-base',
      provenance: common,
    };
    accept(operationInput(unknown));
    accept(operationInput({ ...unknown, cv: 7, cvAssumption: 'inactive' }));
    reject(operationInput({ ...unknown, meanMs: 0 }), /explicit null/);
    reject(operationInput({ ...unknown, fallback: 'zero' }), /configured-base/);
    reject(operationInput({ ...unknown, cvAssumption: 'configured' }), /inactive/);
    reject(operationInput({ meanMs: null }), /finite number/);
    reject(operationInput({ fallback: 'configured-base' }), /unknown property/);
    const published = {
      evidence: 'published-bound',
      meanMs: null,
      fallback: 'configured-base',
      provenance: {
        ...common,
        publishedStatistic: {
          statistic: 'p99 bound',
          originalValue: '5–12',
          unit: 'hours per restored object',
          boundary: 'availability, not service admission',
        },
      },
    };
    const accepted = accept(operationInput(published));
    expect(accepted.serviceProfiles[0].operations[0].provenance).toEqual(
      published.provenance,
    );
    reject(operationInput({ ...published, meanMs: 18_000_000 }), /explicit null/);
    reject(
      operationInput({ ...published, provenance: common }),
      /publishedStatistic.*required/,
    );
    accept(
      operationInput({
        ...published,
        provenance: {
          ...common,
          publishedStatistic: {
            statistic: 'p99',
            originalValue: 12,
            unit: 'hours',
            boundary: 'restore availability',
          },
        },
      }),
    );
  });

  it('requires explicit CV assumption and handles deterministic zero exactly', () => {
    accept(operationInput({ cv: null }));
    accept(operationInput({ cvAssumption: 'configured' }));
    accept(operationInput({ cv: 0.8, cvAssumption: 'assumed' }));
    reject(operationInput({ cv: 0.8 }), /assumed/);
    reject(operationInput({ cv: null, cvAssumption: 'assumed' }), /configured/);
    for (const meanMs of [0, 86_400_000]) accept(operationInput({ meanMs, cv: 0 }));
    for (const cv of [null, 0])
      accept(operationInput({ meanMs: 0, cv, cvAssumption: 'deterministic' }));
    accept(operationInput({ meanMs: 0 }));
    reject(
      operationInput({ meanMs: 0, cv: 0.000001, cvAssumption: 'assumed' }),
      /zero work/,
    );
    reject(operationInput({ meanMs: 0, cvAssumption: 'configured' }), /deterministic/);
    reject(operationInput({ cv: 0, cvAssumption: 'assumed' }), /deterministic/);
  });

  it.each([0, -1, NaN, Infinity, -Infinity, '0.5', null])(
    'rejects invalid weight %s',
    (weight) => {
      const model = fixture();
      reject(
        {
          ...model,
          ingressMixes: [
            {
              ...model.ingressMixes[0],
              entries: [{ sourceOperationId: 'browse', class: 'read', weight }],
            },
          ],
        },
        /positive|nonfinite/,
      );
    },
  );

  it('rejects overflowed sums without normalizing valid non-unit weight sums', () => {
    const model = fixture();
    model.ingressMixes[0].entries.forEach((entry) => {
      entry.weight = Number.MAX_VALUE;
    });
    reject(model, /sum overflow/);
    model.ingressMixes[0].entries.forEach((entry) => {
      entry.weight = 20;
    });
    expect(accept(model).ingressMixes[0].entries.map((entry) => entry.weight)).toEqual([
      20, 20,
    ]);
  });

  it.each([-1, 86_400_001, Infinity, NaN, '2'])(
    'rejects unsupported means %s',
    (meanMs) => {
      reject(operationInput({ meanMs }), /finite|nonfinite/);
    },
  );

  it.each([-1, 10.0001, Infinity, NaN, '1'])(
    'rejects unsupported CV %s even with null means',
    (cv) => {
      reject(operationInput({ cv, cvAssumption: 'assumed' }), /finite|nonfinite/);
      reject(
        operationInput({
          evidence: 'unknown',
          meanMs: null,
          fallback: 'configured-base',
          cv,
        }),
        /finite|nonfinite/,
      );
    },
  );

  it('enforces UTF-8 rather than code-unit ID/source/context bounds and rejects malformed Unicode', () => {
    const model = fixture();
    model.ingressMixes[0].id = '🚀'.repeat(16);
    model.ingressAssignments[0].mixId = model.ingressMixes[0].id;
    accept(model);
    model.ingressMixes[0].id += 'a';
    reject(model, /64 UTF-8/);
    for (const invalid of ['\ud800', '\udc00', 'a\ud800b'])
      reject(
        operationInput({ provenance: { source: invalid, scenario: 'test' } }),
        /malformed Unicode/,
      );
    accept(
      operationInput({
        provenance: { source: 'é'.repeat(80), scenario: 'x', context: 'é'.repeat(256) },
      }),
    );
    reject(
      operationInput({ provenance: { source: 'é'.repeat(81), scenario: 'x' } }),
      /160 UTF-8/,
    );
    reject(
      operationInput({
        provenance: { source: 'x', scenario: 'x', context: 'é'.repeat(257) },
      }),
      /512 UTF-8/,
    );
    const revision = fixture();
    revision.serviceProfiles[0].revision = 'r'.repeat(161);
    reject(revision, /160 UTF-8/);
    reject(operationInput({ id: '  ' }), /nonblank/);
  });

  it.each([
    'http://example.com',
    '//example.com',
    'https:example.com',
    'https://user:secret@example.com',
    'https://@example.com',
    'https://example.com\\path',
    ' https://example.com',
    'https://example.com/a\nb',
    'data:text/plain,test',
    'https://',
  ])('rejects invalid or credential-bearing URL %s', (sourceUrl) => {
    reject(
      operationInput({ provenance: { source: 'x', scenario: 'x', sourceUrl } }),
      /URL/,
    );
  });

  it('bounds source URL bytes without rewriting the original URL', () => {
    const prefix = 'https://example.com/';
    const sourceUrl = prefix + 'a'.repeat(2048 - prefix.length);
    accept(operationInput({ provenance: { source: 'x', scenario: 'x', sourceUrl } }));
    reject(
      operationInput({
        provenance: { source: 'x', scenario: 'x', sourceUrl: sourceUrl + 'a' },
      }),
      /2048 UTF-8/,
    );
  });

  it('rejects missing mandatory arrays, future versions and unknown properties throughout the schema', () => {
    const model = fixture();
    const { ingressMixes: _mixes, ...missing } = model;
    reject(missing, /required/);
    reject({ ...model, version: 2 }, /unsupported version/);
    reject({ ...model, version: '1' }, /unsupported version/);
    reject({ ...model, operationModel: {} }, /unknown property/);
    reject(operationInput({ productMeanMs: 5 }), /unknown property/);
    reject(
      operationInput({ provenance: { source: 'x', scenario: 'x', p99Ms: 3 } }),
      /unknown property/,
    );
    reject(operationInput({ unit: 'transaction' }), /unit/);
    reject(operationInput({ requestRatio: '1:10' }), /unit/);
    reject(operationInput({ evidence: 'vendor' }), /evidence/);
    reject(operationInput({ class: 'both' }), /read or write/);
    reject(
      {
        ...model,
        serviceProfiles: [{ ...model.serviceProfiles[0], boundary: 'end-to-end' }],
      },
      /boundary/,
    );
    reject(
      { ...model, ingressMixes: [{ ...model.ingressMixes[0], title: 'extra' }] },
      /unknown property/,
    );
    reject(
      { ...model, ingressAssignments: [{ ...model.ingressAssignments[0], index: 0 }] },
      /unknown property/,
    );
    reject(
      {
        ...model,
        serviceAssignments: [{ ...model.serviceAssignments[0], wildcard: true }],
      },
      /unknown property/,
    );
    reject(
      {
        ...model,
        serviceAssignments: [
          {
            ...model.serviceAssignments[0],
            selectors: [{ ...model.serviceAssignments[0].selectors[0], weight: 1 }],
          },
        ],
      },
      /unknown property/,
    );
  });

  it('rejects accessors without invoking them, nonplain data, hidden/symbol fields, undefined and sparse arrays', () => {
    let called = false;
    const model = fixture();
    Object.defineProperty(model, 'version', {
      enumerable: true,
      get() {
        called = true;
        throw new Error('must not execute');
      },
    });
    reject(model, /accessor/);
    expect(called).toBe(false);
    reject(new Date(), /plain JSON/);
    class Custom {
      version = 1;
    }
    reject(new Custom(), /plain JSON/);
    reject(operationInput({ provenance: new Map() }), /plain JSON/);
    const hidden = fixture();
    Object.defineProperty(hidden, 'hidden', { value: true });
    reject(hidden, /nonenumerable/);
    const symbol = fixture();
    Object.defineProperty(symbol, Symbol('extra'), { value: true, enumerable: true });
    reject(symbol, /property key/);
    reject(operationInput({ cv: undefined }), /JSON data/);
    const sparse = fixture();
    sparse.ingressMixes[0].entries = new Array(2);
    reject(sparse, /holes/);
    const extra = fixture();
    Object.defineProperty(extra.ingressMixes, 'extra', { value: 1, enumerable: true });
    reject(extra, /extra properties/);
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    reject(cyclic, /cyclic/);
    reject(
      {
        ...fixture(),
        toJSON() {
          called = true;
        },
      },
      /JSON data/,
    );
    expect(called).toBe(false);
    for (const value of [null, 42, 'model', true, [], undefined]) reject(value);
    const plain = Object.assign(Object.create(null), fixture());
    accept(plain);
  });

  it('enforces definition, global source, local operation and selector caps', () => {
    const model = fixture();
    reject(
      {
        ...model,
        ingressMixes: Array.from({ length: 17 }, (_, i) => ({
          ...model.ingressMixes[0],
          id: `mix${i}`,
        })),
      },
      /0..16/,
    );
    reject(
      {
        ...model,
        serviceProfiles: Array.from({ length: 17 }, (_, i) => ({
          ...model.serviceProfiles[0],
          id: `p${i}`,
        })),
      },
      /0..16/,
    );
    reject(
      {
        ...model,
        serviceProfiles: [
          {
            ...model.serviceProfiles[0],
            operations: Array.from({ length: 33 }, (_, i) => op(`op${i}`)),
          },
        ],
      },
      /1..32/,
    );
    reject(
      {
        ...model,
        serviceAssignments: [
          {
            ...model.serviceAssignments[0],
            selectors: Array.from(
              { length: 65 },
              () => model.serviceAssignments[0].selectors[0],
            ),
          },
        ],
      },
      /0..64/,
    );
    const sources = fixture();
    sources.ingressAssignments = [];
    sources.serviceAssignments = [];
    sources.ingressMixes = [
      {
        id: 'first',
        entries: Array.from({ length: 32 }, (_, i) => ({
          sourceOperationId: `s${i}`,
          class: 'read',
          weight: 1,
        })),
      },
      {
        id: 'extra',
        entries: [{ sourceOperationId: 's32', class: 'write', weight: 1 }],
      },
    ];
    reject(sources, /32 global/);
    sources.ingressMixes.pop();
    accept(sources);
    const manyOps = fixture();
    manyOps.serviceAssignments = [];
    manyOps.serviceProfiles = Array.from({ length: 4 }, (_, i) => ({
      id: `p${i}`,
      revision: '1',
      boundary: 'own-service',
      operations: Array.from({ length: 32 }, (_, j) => op(`op${j}`)),
    }));
    accept(manyOps);
    manyOps.serviceProfiles.push({
      id: 'extra',
      revision: '1',
      boundary: 'own-service',
      operations: [op()],
    });
    reject(manyOps, /128 local/);
  });

  it('accepts the full 32-source × both-classes matrix at exactly 64 selectors', () => {
    const model = fixture();
    model.ingressMixes[0].entries = Array.from({ length: 32 }, (_, i) => ({
      sourceOperationId: `s${i}`,
      class: i % 2 ? 'read' : 'write',
      weight: 0.000001,
    }));
    model.serviceAssignments[0].selectors = model.ingressMixes[0].entries.flatMap(
      (entry) =>
        (['read', 'write'] as const).map((incomingClass) => ({
          sourceOperationId: entry.sourceOperationId,
          incomingClass,
          operationId: incomingClass === 'read' ? 'lookup' : 'append',
        })),
    );
    accept(model);
  });

  it('enforces the combined assignment cap before dangling-ref checks', () => {
    const model = fixture();
    model.ingressMixes[0].entries = [
      { sourceOperationId: 's', class: 'read', weight: 1 },
    ];
    model.ingressAssignments = Array.from({ length: 100 }, (_, i) => ({
      nodeId: `c${i}`,
      mixId: 'business mix',
    }));
    model.serviceAssignments = Array.from({ length: 100 }, (_, i) => ({
      nodeId: `n${i}`,
      profileId: 'own service',
      acceptedClasses: 'read',
      selectors: [
        { sourceOperationId: 's', incomingClass: 'read', operationId: 'lookup' },
      ],
    }));
    const nodes = {
      nodes: [
        ...model.ingressAssignments.map((a) => node(a.nodeId, 'client')),
        ...model.serviceAssignments.map((a) => node(a.nodeId, 'service')),
      ],
    };
    accept(model, nodes);
    model.ingressAssignments.push({ nodeId: 'missing', mixId: 'business mix' });
    reject(model, /combined cap/, nodes);
  });

  it('checks exact compact JSON byte size including escaped text without stripping data', () => {
    const model = fixture();
    model.serviceAssignments = [];
    model.serviceProfiles[0].operations = Array.from({ length: 32 }, (_, i) => ({
      ...op(`op${i}`),
      provenance: { source: 'x', scenario: 's'.repeat(512), context: 'c' },
    }));
    let needed = 32768 - new TextEncoder().encode(JSON.stringify(model)).length;
    for (const operation of model.serviceProfiles[0].operations) {
      const length = Math.min(511, needed);
      operation.provenance.context = 'c'.repeat(length + 1);
      needed -= length;
    }
    expect(needed).toBe(0);
    expect(new TextEncoder().encode(JSON.stringify(model)).length).toBe(32768);
    accept(model);
    model.serviceProfiles[0].operations[0].provenance.source += 'x';
    reject(model, /32 KiB/);
    const escaped = fixture();
    escaped.serviceAssignments = [];
    escaped.serviceProfiles[0].operations = Array.from({ length: 32 }, (_, i) => ({
      ...op(`op${i}`),
      provenance: {
        source: 'x',
        scenario: '\n'.repeat(512),
        context: '\n'.repeat(512),
      },
    }));
    reject(escaped, /32 KiB/);
  });
});
