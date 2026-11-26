import { describe, expect, it } from 'vitest';
import {
  CLOUD_PRICE_DATE,
  CLOUD_PRICE_SNAPSHOT,
  VERIFIED_EGRESS_ROUTES,
  estimateCloudCosts,
  type CloudCostInput,
} from './cloudCosts';

const base: CloudCostInput = {
  instances: 6,
  instanceHoursPerMonth: 730,
  diskGiBPerInstance: 128,
  budgetUsd: 12000,
};
const rounded = (input: CloudCostInput) =>
  estimateCloudCosts(input).map((estimate) =>
    Number(estimate.pricedSubtotal.toFixed(2)),
  );
const extra = (input: Partial<CloudCostInput>) =>
  estimateCloudCosts({ ...base, ...input }).map(
    (estimate, i) =>
      estimate.pricedSubtotal - estimateCloudCosts(base)[i].pricedSubtotal,
  );

describe('offline retail cloud comparison', () => {
  it('matches the three reference totals without rounding underlying CPU/RAM meters', () => {
    expect(rounded(base)).toEqual([538.74, 481.92, 563.56]);
    const gcp = estimateCloudCosts(base)[2];
    expect(
      gcp.items.slice(0, 2).reduce((sum, item) => sum + item.subtotal, 0),
    ).toBeCloseTo(479.07564);
    for (const estimate of estimateCloudCosts(base)) {
      expect(estimate.status).toBe('partial');
      expect(estimate.partial).toBe(true);
      expect(estimate).not.toHaveProperty('underBudget');
      expect(
        estimate.unpricedItems.some((item) =>
          item.name.includes('Authoritative database'),
        ),
      ).toBe(true);
      expect(estimate.nonEquivalence).not.toBe('');
      for (const line of estimate.items) {
        expect(line.date).toBe(CLOUD_PRICE_DATE);
        expect(line.source).toMatch(/^https:\/\//);
        expect(line.sku).not.toBe('');
        expect(line.region).not.toBe('');
        expect(line.unit).not.toBe('');
      }
    }
  });

  it('counts supplied app hosts once and keeps budgets outside cost arithmetic', () => {
    const noDisk = { ...base, diskGiBPerInstance: 0 };
    const six = estimateCloudCosts(noDisk);
    const seven = estimateCloudCosts({ ...noDisk, instances: 7 });
    expect(seven[0].pricedSubtotal - six[0].pricedSubtotal).toBeCloseTo(70.08);
    expect(seven[1].pricedSubtotal - six[1].pricedSubtotal).toBeCloseTo(70.08);
    expect(rounded({ ...base, budgetUsd: 0 })).toEqual(
      rounded({ ...base, budgetUsd: 999999 }),
    );
    const frozen = Object.freeze({ ...base });
    estimateCloudCosts(frozen);
    expect(frozen).toEqual(base);
  });

  it('distinguishes explicit zero volumes from unsupported Azure disk capacity', () => {
    const zero = estimateCloudCosts({ ...base, diskGiBPerInstance: 0 })[0];
    expect(zero.items.find((item) => item.sku === 'P10 LRS')?.subtotal).toBe(0);
    const unsupported = estimateCloudCosts({ ...base, diskGiBPerInstance: 64 })[0];
    expect(unsupported.pricedSubtotal).toBeCloseTo(420.48);
    expect(unsupported.items.some((item) => item.sku === 'P10 LRS')).toBe(false);
    expect(
      unsupported.unpricedItems.find((item) => item.name === 'App disk capacity')
        ?.quantity,
    ).toBe(384);
    const request = estimateCloudCosts({
      ...base,
      unpricedRequests: [
        {
          provider: 'aws',
          name: 'Unknown SKU',
          sku: 'unsupported',
          quantity: 0,
          reason: 'Not verified',
        },
      ],
    })[1];
    expect(
      request.unpricedItems.find((item) => item.sku === 'unsupported')?.quantity,
    ).toBe(0);
  });

  it.each([
    { instances: -1 },
    { instances: 1.5 },
    { instances: Infinity },
    { instanceHoursPerMonth: NaN },
    { diskGiBPerInstance: -1 },
    { budgetUsd: Infinity },
  ])('rejects invalid base input %j', (bad) => {
    expect(() => estimateCloudCosts({ ...base, ...bad })).toThrow();
  });

  it('rejects unsupported inputs rather than silently dropping billing quantities', () => {
    expect(() =>
      estimateCloudCosts({ ...base, aws: null } as unknown as CloudCostInput),
    ).toThrow();
    expect(() =>
      estimateCloudCosts({
        ...base,
        aws: { internetEgress: null },
      } as unknown as CloudCostInput),
    ).toThrow();
    expect(() =>
      estimateCloudCosts({ ...base, peakRps: 5000 } as CloudCostInput),
    ).toThrow(/Unsupported/);
    expect(() =>
      estimateCloudCosts({
        ...base,
        aws: { dynamoReads: [{ operations: 1, itemSizeKB: 0, consistency: 'strong' }] },
      }),
    ).toThrow(/positive/);
    expect(() =>
      estimateCloudCosts({
        ...base,
        aws: { alb: { runningHours: 730, lcuHours: -1 } },
      }),
    ).toThrow();
    expect(() =>
      estimateCloudCosts({
        ...base,
        gcp: { firestore: { reads: Infinity, writes: 0, deletes: 0 } },
      }),
    ).toThrow();
    expect(() =>
      estimateCloudCosts({
        ...base,
        instances: Number.MAX_SAFE_INTEGER,
        instanceHoursPerMonth: Number.MAX_VALUE,
      }),
    ).toThrow();
  });
});

describe('explicit monthly optional meters', () => {
  it('applies Dynamo started size units and consistency, not client request counts', () => {
    const costs = extra({
      aws: {
        dynamoReads: [
          { operations: 1e6, itemSizeKB: 4.1, consistency: 'strong' },
          { operations: 1e6, itemSizeKB: 4, consistency: 'eventual' },
          { operations: 1e6, itemSizeKB: 4, consistency: 'transactional' },
        ],
        dynamoWrites: [
          { operations: 51.84e6, itemSizeKB: 0.5, transactional: false },
          { operations: 1e6, itemSizeKB: 1.1, transactional: true },
        ],
      },
    });
    expect(costs[1]).toBeCloseTo(0.25 + 0.0625 + 0.25 + 32.4 + 2.5);
    expect(costs[0]).toBe(0);
    expect(costs[2]).toBe(0);
  });

  it('prices Cosmos provisioned RU/s-hours and marks other modes unpriced', () => {
    expect(
      extra({
        azure: {
          cosmos: {
            mode: 'paid-provisioned-single-write-region',
            provisionedRuPerSecond: 1000,
            hours: 730,
          },
        },
      })[0],
    ).toBeCloseTo(58.4);
    const serverless = estimateCloudCosts({
      ...base,
      azure: {
        cosmos: { mode: 'serverless', provisionedRuPerSecond: 1000, hours: 730 },
      },
    })[0];
    expect(serverless.pricedSubtotal).toBeCloseTo(538.74);
    expect(serverless.unpricedItems.some((item) => item.sku === 'serverless')).toBe(
      true,
    );
  });

  it('keeps Firestore gross and never invents a monthly free allowance', () => {
    expect(
      extra({ gcp: { firestore: { reads: 0, writes: 51.84e6, deletes: 0 } } })[2],
    ).toBeCloseTo(51.3216);
    expect(
      extra({
        gcp: { firestore: { reads: 100000, writes: 100000, deletes: 100000 } },
      })[2],
    ).toBeCloseTo(0.143);
    expect(CLOUD_PRICE_SNAPSHOT.gcpReads.billingBoundary).toMatch(
      /daily, project-scoped/,
    );
  });

  it('requires opt-in remaining shared allowances and retains provider byte units', () => {
    const azure = { route: VERIFIED_EGRESS_ROUTES.azure, quantity: 1000 };
    const aws = { route: VERIFIED_EGRESS_ROUTES.aws, quantity: 1000 };
    const gcp = { route: VERIFIED_EGRESS_ROUTES.gcp, quantity: 1000 };
    expect(
      extra({
        azure: { internetEgress: azure },
        aws: { internetEgress: aws },
        gcp: { internetEgress: gcp },
      }),
    ).toEqual(
      expect.arrayContaining([
        expect.closeTo(87),
        expect.closeTo(90),
        expect.closeTo(85),
      ]),
    );
    const usage: Partial<CloudCostInput> = {
      azure: { internetEgress: { ...azure, sharedAllowanceRemaining: 100 } },
      aws: { internetEgress: { ...aws, sharedAllowanceRemaining: 100 } },
      gcp: { internetEgress: { ...gcp, sharedAllowanceRemaining: 200 } },
    };
    expect(extra(usage)[0]).toBeCloseTo(78.3);
    expect(extra(usage)[1]).toBeCloseTo(81);
    expect(extra(usage)[2]).toBeCloseTo(68);
    const moreHosts = estimateCloudCosts({ ...base, ...usage, instances: 12 });
    expect(
      moreHosts[0].items
        .filter((line) => line.name.includes('egress'))
        .reduce((sum, line) => sum + line.subtotal, 0),
    ).toBeCloseTo(78.3);
    expect(CLOUD_PRICE_SNAPSHOT.azureInternet.unit).toBe('decimal GB');
    expect(CLOUD_PRICE_SNAPSHOT.gcpInternet.unit).toBe('GiB');
    expect(CLOUD_PRICE_SNAPSHOT.awsDisk.unit).toBe('GB-month (1 GB = 1 GiB)');
    expect(() =>
      estimateCloudCosts({
        ...base,
        gcp: { internetEgress: { ...gcp, sharedAllowanceRemaining: 201 } },
      }),
    ).toThrow();
  });

  it('uses marginal paid tier occupancy and exposes unsupported routes and higher bands', () => {
    expect(
      extra({
        aws: {
          internetEgress: {
            route: VERIFIED_EGRESS_ROUTES.aws,
            quantity: 20,
            previouslyBilledQuantity: 10230,
          },
        },
      })[1],
    ).toBeCloseTo(10 * 0.09 + 10 * 0.085);
    expect(
      extra({
        azure: {
          internetEgress: {
            route: VERIFIED_EGRESS_ROUTES.azure,
            quantity: 20,
            previouslyBilledQuantity: 9990,
          },
        },
      })[0],
    ).toBeCloseTo(10 * 0.087 + 10 * 0.083);
    const beyond = estimateCloudCosts({
      ...base,
      gcp: {
        internetEgress: {
          route: VERIFIED_EGRESS_ROUTES.gcp,
          quantity: 10241,
          sharedAllowanceRemaining: 200,
        },
      },
    })[2];
    expect(
      beyond.unpricedItems.find((item) => item.name.includes('beyond verified'))
        ?.quantity,
    ).toBe(1);
    const wrong = estimateCloudCosts({
      ...base,
      gcp: { internetEgress: { route: 'premium-to-europe', quantity: 0 } },
    })[2];
    expect(wrong.unpricedItems.some((item) => item.sku === 'premium-to-europe')).toBe(
      true,
    );
  });

  it('prices actual named LB meters separately and preserves inter-region direction', () => {
    const costs = extra({
      azure: {
        interRegion: {
          route: 'north-america-or-europe-to-another-continent',
          decimalGB: 1000,
        },
      },
      aws: { alb: { runningHours: 730, lcuHours: 20 } },
      gcp: {
        regionalApplicationLb: {
          ruleSchedule: 'project-aggregated-minimum',
          minimumForwardingRuleHours: 730,
          inboundGiB: 100,
          outboundGiB: 200,
        },
      },
    });
    expect(costs[0]).toBeCloseTo(50);
    expect(costs[1]).toBeCloseTo(730 * 0.0225 + 20 * 0.008);
    expect(costs[2]).toBeCloseTo(730 * 0.028 + 300 * 0.009);
    expect(CLOUD_PRICE_SNAPSHOT.awsAlbLcu.billingBoundary).toMatch(/NOT their sum/);
    const invalid = estimateCloudCosts({
      ...base,
      gcp: {
        regionalApplicationLb: {
          ruleSchedule: 'additional-rules',
          minimumForwardingRuleHours: 730,
          inboundGiB: 0,
          outboundGiB: 0,
        },
      },
    })[2];
    expect(invalid.unpricedItems.some((item) => item.sku === 'additional-rules')).toBe(
      true,
    );
  });
});
