/**
 * Offline USD retail snapshot checked 2026-11-26. Inputs are authored billing
 * quantities, never peak RPS, MAU, desired replicas, or learning-engine scores.
 */
export const CLOUD_PRICE_DATE = '2026-11-26' as const;
export type CloudProvider = 'azure' | 'aws' | 'gcp';

export interface CloudPriceMeter {
  name: string;
  sku: string;
  region: string;
  unit: string;
  unitPrice: number;
  source: string;
  date: typeof CLOUD_PRICE_DATE;
  billingBoundary: string;
  relatedSources: readonly string[];
}

const azureRecord = (id: string) =>
  `https://prices.azure.com/api/retail/prices?$filter=meterId%20eq%20%27${id}%27`;
const ec2 =
  'https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonEC2/20261124231417/us-east-1/index.csv';
const transfer =
  'https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AWSDataTransfer/20261119105841/us-east-1/index.json';
const dynamo =
  'https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonDynamoDB/20261125150209/us-east-1/index.json';
const alb =
  'https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AWSELB/20261125185832/us-east-1/index.json';
const gcpSku = (id: string) =>
  `https://cloud.google.com/skus?currency=USD&filter=${id}`;

function meter(
  name: string,
  sku: string,
  region: string,
  unit: string,
  unitPrice: number,
  source: string,
  billingBoundary: string,
  ...relatedSources: string[]
): CloudPriceMeter {
  return Object.freeze({
    name,
    sku,
    region,
    unit,
    unitPrice,
    source,
    date: CLOUD_PRICE_DATE,
    billingBoundary,
    relatedSources: Object.freeze(relatedSources),
  });
}

/** Each rate retains its own billing unit; GB is not universally GiB. */
export const CLOUD_PRICE_SNAPSHOT = Object.freeze({
  azureCompute: meter(
    'Linux app VM',
    'Standard_D2s_v5',
    'East US',
    'VM-hour',
    0.096,
    azureRecord('36cc2454-47d7-517f-884f-be4d6b7efa55'),
    'Ordinary consumption, 2 vCPU / 8 GiB; no Windows, disk, network or commitments.',
    'https://learn.microsoft.com/en-us/azure/virtual-machines/sizes/general-purpose/dsv5-series',
  ),
  azureDisk: meter(
    'Premium SSD app disk',
    'P10 LRS',
    'East US',
    'disk-month',
    19.71,
    azureRecord('93a6a529-4f49-47cb-9b1e-db9e5f23263f'),
    'Fixed provisioned 128 GiB tier, not a per-GiB rate; LRS.',
    'https://learn.microsoft.com/en-us/azure/virtual-machines/disks-types#premium-ssd',
  ),
  awsCompute: meter(
    'Linux app VM',
    'm6i.large / B8JJ44GS8MG4RPR4',
    'us-east-1',
    'instance-hour',
    0.096,
    ec2,
    '2 vCPU / 8 GiB, shared tenancy; on-demand terms effective 2026-11-01; excludes EBS, reservations, Savings Plans and Spot.',
  ),
  awsDisk: meter(
    'gp3 app disk capacity',
    'gp3 / JG3KUJMBRGHV3N8G',
    'us-east-1',
    'GB-month (1 GB = 1 GiB)',
    0.08,
    ec2,
    'EBS billing GB = 1,024³ bytes. Per volume includes 3,000 IOPS and 125 MiB/s; extra IOPS $0.005/IOPS-month and throughput $0.04/MiB/s-month are not included.',
    'https://aws.amazon.com/ebs/pricing/',
    'https://docs.aws.amazon.com/ebs/latest/userguide/general-purpose.html',
  ),
  gcpCpu: meter(
    'N2 app vCPU',
    'n2-standard-2 / 5571-8F21-9137',
    'us-east4',
    'vCPU-hour',
    0.035605,
    gcpSku('5571-8F21-9137'),
    '2 vCPU per host; gross Linux list price, no paid OS, CUD, Spot or sustained-use discount. Eligible full-month N2 can receive up to 20% sustained-use discount.',
    'https://cloud.google.com/products/compute/pricing/general-purpose#n2-standard-machine-types',
    'https://docs.cloud.google.com/compute/docs/sustained-use-discounts',
  ),
  gcpRam: meter(
    'N2 app RAM',
    'n2-standard-2 / A96B-6699-99E0',
    'us-east4',
    'GiB-hour',
    0.004771,
    gcpSku('A96B-6699-99E0'),
    '8 GiB per host; gross before any sustained-use discount.',
  ),
  gcpDisk: meter(
    'Balanced app disk capacity',
    'zonal pd-balanced / 7D52-6D58-14FF',
    'us-east4',
    'GiB-month',
    0.11,
    gcpSku('7D52-6D58-14FF'),
    'Provisioned zonal capacity, I/O included; snapshots and regional replicated disks are separate.',
    'https://cloud.google.com/compute/disks-image-pricing#persistentdisk',
  ),
  azureInternet: meter(
    'Internet egress, first paid band',
    'North America premium network',
    'North America',
    'decimal GB',
    0.087,
    'https://azure.microsoft.com/en-us/pricing/details/bandwidth/',
    'Shared first 100 GB/month allowance is opt-in remaining allowance, not per replica. Next 10 TB (10,000 decimal GB) $0.087/GB, next 40 TB $0.083/GB. Higher bands unpriced.',
  ),
  azureInterRegion: meter(
    'Inter-region transfer',
    'Within North America or within Europe',
    'North America / Europe',
    'decimal GB',
    0.02,
    'https://azure.microsoft.com/en-us/pricing/details/bandwidth/',
    'Actual crossing bytes and direction only; from North America or Europe to another continent $0.05/GB.',
  ),
  azureCosmos: meter(
    'Cosmos DB provisioned throughput',
    'Paid provisioned, single write region',
    'East US',
    '100 RU/s-hour',
    0.008,
    azureRecord('65d4ded2-41ae-43a8-bb68-3c200e1ba864'),
    'Provisioned RU/s, NOT operations or requests/s; excludes storage. Not serverless or multi-region writes; size, query, consistency and indexing affect RU consumption.',
    'https://learn.microsoft.com/en-us/azure/cosmos-db/request-units',
  ),
  awsInternet: meter(
    'Internet egress, first paid band',
    'HQEH3ZWJVT46JHRG',
    'us-east-1',
    'billable GB',
    0.09,
    transfer,
    'Shared 100 GB/month across eligible services and Regions, opt-in remaining allowance. Paid breakpoints 10,240 / 51,200 / 153,600 GB; subsequent rates $0.085 / $0.07 / $0.05. Not EBS capacity units; inter-AZ, inter-region, NAT and CDN excluded. Catalog terms effective 2026-11-01.',
    'https://aws.amazon.com/ec2/pricing/on-demand/',
  ),
  awsReads: meter(
    'DynamoDB on-demand reads',
    'Standard / 4W4ZMC46EHE8XTTZ',
    'us-east-1',
    'million RRU',
    0.125,
    dynamo,
    'Each started 4 KB: strong 1 RRU, eventual 0.5, transactional 2. Actual reads after cache, retries and index work. No provisioned-capacity free offer applied to on-demand. Terms effective 2026-11-01.',
    'https://aws.amazon.com/dynamodb/pricing/',
  ),
  awsWrites: meter(
    'DynamoDB on-demand writes',
    'Standard / FGXVD96DKJMUASY3',
    'us-east-1',
    'million WRU',
    0.625,
    dynamo,
    'Each started 1 KB: standard 1 WRU, transactional 2. Input must include actual index, replica and retry writes; these are not inferred. Terms effective 2026-11-01.',
    'https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/global-tables-billing.html',
  ),
  awsAlbHours: meter(
    'Application Load Balancer running time',
    '37CUWUT8GSNQEPUV',
    'us-east-1',
    'running hour',
    0.0225,
    alb,
    'HTTP ALB, not generic L4. Excludes LCUs, IPs and transfer. Terms effective 2026-11-01.',
  ),
  awsAlbLcu: meter(
    'Application Load Balancer capacity',
    'P2XGEJ8N3KU52WA8',
    'us-east-1',
    'LCU-hour',
    0.008,
    alb,
    'Integrate actual highest normalized new-connection, active-connection, processed-byte or rule-evaluation dimension each billing interval, NOT their sum or monthly maxima. Terms effective 2026-11-01.',
    'https://aws.amazon.com/elasticloadbalancing/pricing/',
  ),
  gcpInternet: meter(
    'Standard Tier internet egress',
    '6435-2C97-95D2',
    'us-east4 → US internet clients',
    'GiB',
    0.085,
    gcpSku('6435-2C97-95D2'),
    'Standard must be selected (Premium usual default). First 200 GiB/month per account across regions; paid band through 10,240 GiB. Not Premium or Europe destinations; higher bands unpriced.',
    'https://cloud.google.com/vpc/network-pricing#internet_egress',
  ),
  gcpLbHours: meter(
    'Regional external Application Load Balancer minimum forwarding rule',
    'Regional External Application Load Balancer Virginia',
    'us-east4',
    'minimum forwarding-rule hour',
    0.028,
    gcpSku('Regional%20External%20Application%20Load%20Balancer%20Virginia'),
    'Minimum rule meter aggregated by project, NOT per replica; additional rule schedules unpriced. Transfer and optional services extra.',
    'https://cloud.google.com/load-balancing/pricing',
  ),
  gcpLbInbound: meter(
    'Regional external Application Load Balancer inbound processing',
    'Regional External Application Load Balancer Virginia',
    'us-east4',
    'GiB inbound',
    0.009,
    gcpSku('Regional%20External%20Application%20Load%20Balancer%20Virginia'),
    'Processing separate from internet transfer.',
  ),
  gcpLbOutbound: meter(
    'Regional external Application Load Balancer outbound processing',
    'Regional External Application Load Balancer Virginia',
    'us-east4',
    'GiB outbound',
    0.009,
    gcpSku('Regional%20External%20Application%20Load%20Balancer%20Virginia'),
    'Processing separate from internet transfer.',
  ),
  gcpReads: meter(
    'Firestore document reads',
    'Firestore Standard',
    'us-east4',
    '100,000 document reads',
    0.033,
    'https://cloud.google.com/firestore/pricing',
    'Gross actual operations, including applicable query document/index-entry reads. No quota deducted: free quota is daily, project-scoped and only an eligible database can use it.',
  ),
  gcpWrites: meter(
    'Firestore document writes',
    'Firestore Standard',
    'us-east4',
    '100,000 document writes',
    0.099,
    'https://cloud.google.com/firestore/pricing',
    'Gross actual operations; no automatic daily-to-monthly free quota deduction.',
  ),
  gcpDeletes: meter(
    'Firestore document deletes',
    'Firestore Standard',
    'us-east4',
    '100,000 document deletes',
    0.011,
    'https://cloud.google.com/firestore/pricing',
    'Gross actual operations; no automatic daily-to-monthly free quota deduction.',
  ),
});

export interface CloudCostItem extends CloudPriceMeter {
  quantity: number;
  subtotal: number;
}

export interface UnpricedCloudItem {
  name: string;
  reason: string;
  sku?: string;
  quantity?: number;
  unit?: string;
}

export interface MonthlyEgressUsage {
  /** Exact verified route below; other routes are explicitly unpriced. */
  route: string;
  quantity: number;
  /** In the provider meter's unit. Default 0; caller owns shared allowance allocation. */
  sharedAllowanceRemaining?: number;
  /** Paid quantity already occupying the shared schedule before this design. */
  previouslyBilledQuantity?: number;
}

export interface DynamoReadUsage {
  operations: number;
  itemSizeKB: number;
  consistency: 'strong' | 'eventual' | 'transactional';
}
export interface DynamoWriteUsage {
  operations: number;
  itemSizeKB: number;
  transactional: boolean;
}

export interface CloudCostInput {
  /** UI supplies aggregated billable app hosts; not pods, sidecars or audience regions. */
  instances: number;
  instanceHoursPerMonth: number;
  /** One full-month app volume per host. 0 explicitly means no app volumes. */
  diskGiBPerInstance: number;
  budgetUsd: number;
  azure?: {
    internetEgress?: MonthlyEgressUsage;
    interRegion?: { route: string; decimalGB: number };
    cosmos?: { mode: string; provisionedRuPerSecond: number; hours: number };
  };
  aws?: {
    internetEgress?: MonthlyEgressUsage;
    dynamoReads?: readonly DynamoReadUsage[];
    dynamoWrites?: readonly DynamoWriteUsage[];
    alb?: { runningHours: number; lcuHours: number };
  };
  gcp?: {
    internetEgress?: MonthlyEgressUsage;
    /** Actual monthly operations, gross: no quota assumed or extrapolated. */
    firestore?: { reads: number; writes: number; deletes: number };
    regionalApplicationLb?: {
      ruleSchedule: string;
      minimumForwardingRuleHours: number;
      inboundGiB: number;
      outboundGiB: number;
    };
  };
  /** Unsupported requested SKUs/meters remain visible, even at zero quantity. */
  unpricedRequests?: readonly (UnpricedCloudItem & { provider: CloudProvider })[];
}

export interface CloudProviderEstimate {
  provider: CloudProvider;
  currency: 'USD';
  date: typeof CLOUD_PRICE_DATE;
  budgetUsd: number;
  items: CloudCostItem[];
  pricedSubtotal: number;
  unpricedItems: UnpricedCloudItem[];
  status: 'partial';
  partial: true;
  nonEquivalence: string;
}

export const VERIFIED_EGRESS_ROUTES = Object.freeze({
  azure: 'north-america-premium-internet',
  aws: 'us-east-1-internet',
  gcp: 'us-east4-standard-to-us-internet',
});

export const APP_TIER_EXCLUSIONS: readonly UnpricedCloudItem[] = Object.freeze(
  [
    {
      name: 'Authoritative database capacity and storage',
      reason:
        'App disks are not the database; optional throughput/operations do not price database storage or all capacity.',
    },
    {
      name: 'Cache',
      reason: 'Cache hosts, capacity and managed-service charges not priced.',
    },
    {
      name: 'Redundancy and replication',
      reason:
        'Additional regions, replicas and transfer must be authored separately; audience location does not deploy hosts.',
    },
    {
      name: 'Backup and data protection',
      reason: 'Snapshots, retained backups and restore costs not priced.',
    },
    {
      name: 'NAT and IP addresses',
      reason: 'Gateway time, processing and public IP charges not priced.',
    },
    {
      name: 'Telemetry',
      reason:
        'Collection, ingestion, retention and query costs not priced; collectors sharing hosts are not extra VMs.',
    },
    {
      name: 'Network beyond explicit verified usage',
      reason:
        'Inter-AZ, CDN, other routes, tiers and transfer not supplied remain unpriced.',
    },
    {
      name: 'Load balancing beyond explicit verified usage',
      reason:
        'Optional named meters do not cover all rules, dimensions, IPs or services.',
    },
    {
      name: 'Taxes, discounts and credits',
      reason:
        'Public gross USD snapshot only; not a quote or a full-design budget/resilience verdict.',
    },
  ].map((item) => Object.freeze(item)),
);

function nonnegative(value: number, name: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new RangeError(`${name} must be a finite nonnegative number`);
  }
  return value;
}
function positive(value: number, name: string): number {
  nonnegative(value, name);
  if (value === 0) throw new RangeError(`${name} must be positive`);
  return value;
}
function count(value: number, name: string): number {
  nonnegative(value, name);
  if (!Number.isSafeInteger(value))
    throw new RangeError(`${name} must be a safe integer`);
  return value;
}
function text(value: string, name: string) {
  if (typeof value !== 'string' || !value.trim())
    throw new TypeError(`${name} must be a nonempty string`);
}

/** Reject misspelled/unsupported inputs rather than silently treating usage as zero. */
function keys(value: object, allowed: readonly string[], name: string) {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new TypeError(`${name} must be an object`);
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key))
      throw new TypeError(`Unsupported ${name} input: ${key}`);
  }
}

/** Sum gross list-price lines without per-line rounding; UI rounds USD for display. */
export function estimateCloudCosts(input: CloudCostInput): CloudProviderEstimate[] {
  keys(
    input,
    [
      'instances',
      'instanceHoursPerMonth',
      'diskGiBPerInstance',
      'budgetUsd',
      'azure',
      'aws',
      'gcp',
      'unpricedRequests',
    ],
    'estimate',
  );
  count(input.instances, 'instances');
  nonnegative(input.instanceHoursPerMonth, 'instanceHoursPerMonth');
  nonnegative(input.diskGiBPerInstance, 'diskGiBPerInstance');
  nonnegative(input.budgetUsd, 'budgetUsd');
  const hours = nonnegative(
    input.instances * input.instanceHoursPerMonth,
    'total host hours',
  );
  const disks = nonnegative(
    input.instances * input.diskGiBPerInstance,
    'total disk GiB',
  );
  const estimates: CloudProviderEstimate[] = (['azure', 'aws', 'gcp'] as const).map(
    (provider) => ({
      provider,
      currency: 'USD',
      date: CLOUD_PRICE_DATE,
      budgetUsd: input.budgetUsd,
      items: [],
      pricedSubtotal: 0,
      unpricedItems: APP_TIER_EXCLUSIONS.map((item) => ({ ...item })),
      status: 'partial',
      partial: true,
      nonEquivalence: {
        azure:
          'D2s v5 / P10 LRS is a fixed 128 GiB premium tier, not gp3 or pd-balanced performance. Nominal 2 vCPU / 8 GiB does not establish measured throughput.',
        aws: 'm6i.large / gp3 includes 3,000 IOPS and 125 MiB/s per volume; not P10 or pd-balanced performance. EBS GB is GiB; internet billable GB is a distinct meter.',
        gcp: 'n2-standard-2 / zonal pd-balanced uses separate CPU/RAM rates; gross $0.109378/VM-hour before sustained-use discount. I/O included; neither performance nor discounts match the other providers.',
      }[provider],
    }),
  );
  const [azure, aws, gcp] = estimates;
  function add(target: CloudProviderEstimate, rate: CloudPriceMeter, quantity: number) {
    nonnegative(quantity, `${rate.name} quantity`);
    const subtotal = nonnegative(quantity * rate.unitPrice, `${rate.name} subtotal`);
    target.items.push({ ...rate, quantity, subtotal });
  }
  const s = CLOUD_PRICE_SNAPSHOT;
  add(azure, s.azureCompute, hours);
  if (input.diskGiBPerInstance === 128 || input.diskGiBPerInstance === 0) {
    add(azure, s.azureDisk, input.diskGiBPerInstance === 0 ? 0 : input.instances);
  } else {
    azure.unpricedItems.push({
      name: 'App disk capacity',
      sku: 'Unsupported Azure disk size',
      quantity: disks,
      unit: 'GiB-month',
      reason:
        'Only fixed 128 GiB P10 LRS verified; no linear interpolation or automatic tier selection.',
    });
  }
  add(aws, s.awsCompute, hours);
  add(aws, s.awsDisk, disks);
  add(gcp, s.gcpCpu, hours * 2);
  add(gcp, s.gcpRam, hours * 8);
  add(gcp, s.gcpDisk, disks);

  function egress(
    target: CloudProviderEstimate,
    usage: MonthlyEgressUsage | undefined,
    rate: CloudPriceMeter,
    allowance: number,
    bands: readonly [number, number][],
  ) {
    if (usage === undefined) return;
    keys(
      usage,
      ['route', 'quantity', 'sharedAllowanceRemaining', 'previouslyBilledQuantity'],
      'egress',
    );
    text(usage.route, 'egress route');
    nonnegative(usage.quantity, 'egress quantity');
    const remaining = nonnegative(
      usage.sharedAllowanceRemaining ?? 0,
      'shared allowance',
    );
    let prior = nonnegative(
      usage.previouslyBilledQuantity ?? 0,
      'previously billed quantity',
    );
    if (remaining > allowance)
      throw new RangeError(
        `shared allowance exceeds verified ${allowance} ${rate.unit}`,
      );
    if (usage.route !== VERIFIED_EGRESS_ROUTES[target.provider]) {
      target.unpricedItems.push({
        name: 'Internet egress',
        sku: usage.route,
        quantity: usage.quantity,
        unit: rate.unit,
        reason: 'Route/tier not in verified snapshot; no substitute rate applied.',
      });
      return;
    }
    const free = Math.min(usage.quantity, remaining);
    add(
      target,
      { ...rate, name: 'Internet egress allocated shared allowance', unitPrice: 0 },
      free,
    );
    let paid = usage.quantity - free;
    for (const [capacity, price] of bands) {
      const occupied = Math.min(prior, capacity);
      prior -= occupied;
      const quantity = Math.min(paid, capacity - occupied);
      add(
        target,
        { ...rate, name: `${rate.name} ($${price}/${rate.unit})`, unitPrice: price },
        quantity,
      );
      paid -= quantity;
    }
    if (paid > 0)
      target.unpricedItems.push({
        name: 'Internet egress beyond verified bands',
        quantity: paid,
        unit: rate.unit,
        sku: rate.sku,
        reason: 'Higher tier price not verified; pricedSubtotal excludes these bytes.',
      });
  }

  if (input.azure !== undefined) {
    keys(input.azure, ['internetEgress', 'interRegion', 'cosmos'], 'azure');
    egress(azure, input.azure.internetEgress, s.azureInternet, 100, [
      [10000, 0.087],
      [40000, 0.083],
    ]);
    const region = input.azure.interRegion;
    if (region !== undefined) {
      keys(region, ['route', 'decimalGB'], 'interRegion');
      text(region.route, 'inter-region route');
      nonnegative(region.decimalGB, 'inter-region GB');
      if (
        [
          'within-north-america',
          'within-europe',
          'north-america-or-europe-to-another-continent',
        ].includes(region.route)
      ) {
        add(
          azure,
          {
            ...s.azureInterRegion,
            sku: region.route,
            unitPrice:
              region.route === 'north-america-or-europe-to-another-continent'
                ? 0.05
                : 0.02,
          },
          region.decimalGB,
        );
      } else
        azure.unpricedItems.push({
          name: 'Inter-region transfer',
          sku: region.route,
          quantity: region.decimalGB,
          unit: 'decimal GB',
          reason: 'Unverified route/direction.',
        });
    }
    const cosmos = input.azure.cosmos;
    if (cosmos !== undefined) {
      keys(cosmos, ['mode', 'provisionedRuPerSecond', 'hours'], 'cosmos');
      text(cosmos.mode, 'Cosmos mode');
      nonnegative(cosmos.provisionedRuPerSecond, 'provisioned RU/s');
      nonnegative(cosmos.hours, 'Cosmos hours');
      if (cosmos.mode === 'paid-provisioned-single-write-region') {
        add(azure, s.azureCosmos, (cosmos.provisionedRuPerSecond / 100) * cosmos.hours);
      } else
        azure.unpricedItems.push({
          name: 'Cosmos throughput',
          sku: cosmos.mode,
          reason:
            'Only paid provisioned single-write-region meter verified; serverless/multi-region not interchangeable.',
        });
    }
  }
  if (input.aws !== undefined) {
    keys(input.aws, ['internetEgress', 'dynamoReads', 'dynamoWrites', 'alb'], 'aws');
    egress(aws, input.aws.internetEgress, s.awsInternet, 100, [
      [10240, 0.09],
      [40960, 0.085],
      [102400, 0.07],
      [Infinity, 0.05],
    ]);
    if (input.aws.dynamoReads !== undefined) {
      if (!Array.isArray(input.aws.dynamoReads))
        throw new TypeError('dynamoReads must be an array');
      for (const read of input.aws.dynamoReads) {
        keys(read, ['operations', 'itemSizeKB', 'consistency'], 'Dynamo read');
        count(read.operations, 'read operations');
        positive(read.itemSizeKB, 'read size KB');
        const factors = { strong: 1, eventual: 0.5, transactional: 2 };
        const consistency: DynamoReadUsage['consistency'] = read.consistency;
        if (!Object.hasOwn(factors, read.consistency))
          throw new TypeError('Unsupported Dynamo consistency');
        add(
          aws,
          {
            ...s.awsReads,
            billingBoundary: `${s.awsReads.billingBoundary} Authored ${read.itemSizeKB} KB / ${read.consistency}.`,
          },
          (read.operations * Math.ceil(read.itemSizeKB / 4) * factors[consistency]) /
            1e6,
        );
      }
    }
    if (input.aws.dynamoWrites !== undefined) {
      if (!Array.isArray(input.aws.dynamoWrites))
        throw new TypeError('dynamoWrites must be an array');
      for (const write of input.aws.dynamoWrites) {
        keys(write, ['operations', 'itemSizeKB', 'transactional'], 'Dynamo write');
        count(write.operations, 'write operations');
        positive(write.itemSizeKB, 'write size KB');
        if (typeof write.transactional !== 'boolean')
          throw new TypeError('transactional must be boolean');
        add(
          aws,
          {
            ...s.awsWrites,
            billingBoundary: `${s.awsWrites.billingBoundary} Authored ${write.itemSizeKB} KB / transactional=${write.transactional}.`,
          },
          (write.operations *
            Math.ceil(write.itemSizeKB) *
            (write.transactional ? 2 : 1)) /
            1e6,
        );
      }
    }
    if (input.aws.alb !== undefined) {
      keys(input.aws.alb, ['runningHours', 'lcuHours'], 'ALB');
      add(aws, s.awsAlbHours, input.aws.alb.runningHours);
      add(aws, s.awsAlbLcu, input.aws.alb.lcuHours);
    }
  }
  if (input.gcp !== undefined) {
    keys(input.gcp, ['internetEgress', 'firestore', 'regionalApplicationLb'], 'gcp');
    // Verified band ends at 10,240 GiB including the original 200 GiB free band.
    egress(gcp, input.gcp.internetEgress, s.gcpInternet, 200, [[10240 - 200, 0.085]]);
    if (input.gcp.firestore !== undefined) {
      const ops = input.gcp.firestore;
      keys(ops, ['reads', 'writes', 'deletes'], 'Firestore');
      add(gcp, s.gcpReads, count(ops.reads, 'Firestore reads') / 100000);
      add(gcp, s.gcpWrites, count(ops.writes, 'Firestore writes') / 100000);
      add(gcp, s.gcpDeletes, count(ops.deletes, 'Firestore deletes') / 100000);
    }
    const lb = input.gcp.regionalApplicationLb;
    if (lb !== undefined) {
      keys(
        lb,
        ['ruleSchedule', 'minimumForwardingRuleHours', 'inboundGiB', 'outboundGiB'],
        'GCP LB',
      );
      text(lb.ruleSchedule, 'ruleSchedule');
      nonnegative(lb.minimumForwardingRuleHours, 'forwarding rule hours');
      if (lb.ruleSchedule === 'project-aggregated-minimum') {
        add(gcp, s.gcpLbHours, lb.minimumForwardingRuleHours);
      } else
        gcp.unpricedItems.push({
          name: 'Forwarding rules',
          sku: lb.ruleSchedule,
          reason: 'Only project-aggregated minimum rule schedule verified.',
        });
      add(gcp, s.gcpLbInbound, lb.inboundGiB);
      add(gcp, s.gcpLbOutbound, lb.outboundGiB);
    }
  }
  if (input.unpricedRequests !== undefined) {
    if (!Array.isArray(input.unpricedRequests))
      throw new TypeError('unpricedRequests must be an array');
    for (const request of input.unpricedRequests) {
      keys(
        request,
        ['provider', 'name', 'reason', 'sku', 'quantity', 'unit'],
        'unpriced request',
      );
      const target = estimates.find((entry) => entry.provider === request.provider);
      if (!target) throw new TypeError('Unsupported provider');
      text(request.name, 'unpriced name');
      text(request.reason, 'unpriced reason');
      if (request.sku !== undefined) text(request.sku, 'unpriced SKU');
      if (request.unit !== undefined) text(request.unit, 'unpriced unit');
      if (request.quantity !== undefined)
        nonnegative(request.quantity, 'unpriced quantity');
      const { provider: _provider, ...item } = request;
      target.unpricedItems.push(item);
    }
  }
  for (const estimate of estimates) {
    estimate.pricedSubtotal = nonnegative(
      estimate.items.reduce((sum, item) => sum + item.subtotal, 0),
      'pricedSubtotal',
    );
  }
  return estimates;
}
