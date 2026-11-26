import { useState } from 'react';
import {
  estimateCloudCosts,
  VERIFIED_EGRESS_ROUTES,
  CLOUD_PRICE_DATE,
} from '../content/cloudCosts';
import type { CloudCostInput } from '../content/cloudCosts';
import type { Topology } from '../sim/types';
import { SimulationNumber } from './NetworkControls';

const names = { azure: 'Azure', aws: 'AWS', gcp: 'Google Cloud' };
const money = (value: number) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(value);

export function CloudEstimate({
  topology,
  budgetUsd,
  onBudget,
}: {
  topology: Topology;
  budgetUsd?: number;
  onBudget: (value: number | undefined) => void;
}) {
  const [hours, setHours] = useState(730);
  const [disk, setDisk] = useState(128);
  const [database, setDatabase] = useState(false);
  const [network, setNetwork] = useState(false);
  const [balancers, setBalancers] = useState(false);
  const [reads, setReads] = useState(0);
  const [writes, setWrites] = useState(0);
  const [itemKB, setItemKB] = useState(0.5);
  const [ru, setRu] = useState(1000);
  const [azureGB, setAzureGB] = useState(0);
  const [awsGB, setAwsGB] = useState(0);
  const [gcpGiB, setGcpGiB] = useState(0);
  const [lcuHours, setLcuHours] = useState(0);
  const [lbHours, setLbHours] = useState(0);
  const [gcpInbound, setGcpInbound] = useState(0);
  const [gcpOutbound, setGcpOutbound] = useState(0);
  const [invalid, setInvalid] = useState<Record<string, boolean>>({});
  const hosts = topology.nodes
    .filter((node) => node.kind === 'service' || node.kind === 'worker')
    .reduce((count, node) => count + (node.config.instances ?? 1), 0);
  const input: CloudCostInput = {
    instances: hosts,
    instanceHoursPerMonth: hours,
    diskGiBPerInstance: disk,
    budgetUsd: budgetUsd ?? 0,
    azure: {
      ...(database
        ? {
            cosmos: {
              mode: 'paid-provisioned-single-write-region',
              provisionedRuPerSecond: ru,
              hours,
            },
          }
        : {}),
      ...(network
        ? { internetEgress: { route: VERIFIED_EGRESS_ROUTES.azure, quantity: azureGB } }
        : {}),
    },
    aws: {
      ...(database
        ? {
            dynamoReads: [
              { operations: reads, itemSizeKB: itemKB, consistency: 'strong' },
            ],
            dynamoWrites: [
              { operations: writes, itemSizeKB: itemKB, transactional: false },
            ],
          }
        : {}),
      ...(network
        ? { internetEgress: { route: VERIFIED_EGRESS_ROUTES.aws, quantity: awsGB } }
        : {}),
      ...(balancers ? { alb: { runningHours: lbHours, lcuHours } } : {}),
    },
    gcp: {
      ...(database ? { firestore: { reads, writes, deletes: 0 } } : {}),
      ...(network
        ? { internetEgress: { route: VERIFIED_EGRESS_ROUTES.gcp, quantity: gcpGiB } }
        : {}),
      ...(balancers
        ? {
            regionalApplicationLb: {
              ruleSchedule: 'project-aggregated-minimum',
              minimumForwardingRuleHours: lbHours,
              inboundGiB: gcpInbound,
              outboundGiB: gcpOutbound,
            },
          }
        : {}),
    },
  };
  const number = (
    label: string,
    value: number,
    unit: string,
    change: (value: number) => void,
    max = 1e12,
    min = 0,
    step = 0.1,
  ) => (
    <SimulationNumber
      key={label}
      label={label}
      value={value}
      unit={unit}
      max={max}
      min={min}
      step={step}
      required
      revertInvalidOnBlur
      onChange={(next) => {
        if (next === undefined || (step === 1 && !Number.isSafeInteger(next)))
          return false;
        change(next);
      }}
      onValidityChange={(valid) =>
        setInvalid((all) => (all[label] === !valid ? all : { ...all, [label]: !valid }))
      }
    />
  );
  const bad = Object.values(invalid).some(Boolean);
  const estimates = bad ? [] : estimateCloudCosts(input);

  return (
    <section aria-label="Three-cloud retail estimate">
      <h3>Cloud budget estimate</h3>
      <SimulationNumber
        label="Monthly budget cap"
        value={budgetUsd}
        unit="USD/month"
        max={1e12}
        blankWhenUnset
        revertInvalidOnBlur
        onChange={onBudget}
        onValidityChange={(valid) =>
          setInvalid((all) =>
            all.budget === !valid ? all : { ...all, budget: !valid },
          )
        }
      />
      <p>
        <strong>{hosts} authored app instances</strong>, one 2-vCPU/8-GiB Linux VM per
        service/worker instance, {hours} supplied active hours and one {disk}-GiB app
        disk per instance.
      </p>
      <p className="uc-note">
        This is an explicit illustrative hosting mapping, not measured cloud performance
        or a deployment. DB/cache/storage are separate unpriced resources. Pods and
        collectors sharing a node are not extra VMs. Autoscaling requires billable
        instance-hours, not peak or desired replicas; this view uses authored counts and
        supplied hours.
      </p>
      <details>
        <summary>Billable usage assumptions and optional meters</summary>
        {number('Active hours per app instance', hours, 'h/month', setHours, 744)}
        {number('App disk capacity per instance', disk, 'GiB-month', setDisk)}
        <label className="uc-check">
          <input
            type="checkbox"
            checked={database}
            onChange={(event) => setDatabase(event.target.checked)}
          />{' '}
          Price explicitly authored database operations/throughput
        </label>
        {database && (
          <>
            {number(
              'Monthly database reads after cache and retries',
              reads,
              'operations',
              setReads,
              1e12,
              0,
              1,
            )}
            {number(
              'Monthly database writes including retries and indexes',
              writes,
              'operations',
              setWrites,
              1e12,
              0,
              1,
            )}
            {number('DynamoDB item size', itemKB, 'KB', setItemKB, 400, 0.001, 0.001)}
            {number('Cosmos DB provisioned throughput', ru, 'RU/s', setRu)}
            <p className="uc-note">
              AWS uses strong reads and nontransactional writes with size-rounded units.
              Cosmos uses single-write-region provisioned RU/s, not requests/s.
              Firestore is gross document operations without daily free-quota
              assumptions. These are different services, not equivalent database
              performance. Monthly operations are independently supplied, not inferred
              from peak traffic, MAU or a cache preset hit percentage.
            </p>
          </>
        )}
        <label className="uc-check">
          <input
            type="checkbox"
            checked={network}
            onChange={(event) => setNetwork(event.target.checked)}
          />{' '}
          Price explicitly authored transfer on verified routes
        </label>
        {network && (
          <>
            {number(
              'Azure North America premium internet transfer',
              azureGB,
              'decimal GB/month',
              setAzureGB,
            )}
            {number(
              'AWS us-east-1 internet transfer',
              awsGB,
              'billable GB/month',
              setAwsGB,
            )}
            {number(
              'Google Virginia Standard Tier to US transfer',
              gcpGiB,
              'GiB/month',
              setGcpGiB,
            )}
            <p className="uc-note">
              All quantities are explicit provider billing units; no shared allowance is
              automatically granted. Google Standard Tier to US is not Premium or a
              Europe quote. Audience shares do not imply transfer bytes or deployments.
              Other routes remain unpriced.
            </p>
          </>
        )}
        <label className="uc-check">
          <input
            type="checkbox"
            checked={balancers}
            onChange={(event) => setBalancers(event.target.checked)}
          />{' '}
          Price explicit verified HTTP load-balancer meters
        </label>
        {balancers && (
          <>
            {number(
              'Load-balancer running/rule schedule hours',
              lbHours,
              'h/month',
              setLbHours,
              744,
            )}
            {number(
              'AWS ALB normalized maximum-dimension usage',
              lcuHours,
              'LCU-hours',
              setLcuHours,
            )}
            {number(
              'Google regional ALB inbound processing',
              gcpInbound,
              'GiB/month',
              setGcpInbound,
            )}
            {number(
              'Google regional ALB outbound processing',
              gcpOutbound,
              'GiB/month',
              setGcpOutbound,
            )}
            <p className="uc-note">
              AWS LCUs are the maximum normalized usage dimension, not their sum. Google
              uses the verified minimum regional rule schedule plus processing. Azure's
              equivalent balancer is unpriced. A running-hours input alone is not a
              complete LB bill.
            </p>
          </>
        )}
      </details>
      {bad ? (
        <p role="alert">
          Correct the invalid billing draft to see its estimate. Rejected drafts revert
          on blur or Escape.
        </p>
      ) : (
        <>
          <div className="uc-cost-scroll">
            <table>
              <caption>
                USD list prices observed {CLOUD_PRICE_DATE}; gross app-tier and supplied
                optional meters only
              </caption>
              <thead>
                <tr>
                  <th>Provider and region</th>
                  <th>Priced subtotal</th>
                  <th>Coverage</th>
                </tr>
              </thead>
              <tbody>
                {estimates.map((estimate) => (
                  <tr key={estimate.provider}>
                    <th>
                      {names[estimate.provider]}
                      <br />
                      {estimate.items[0]?.region}
                    </th>
                    <td>{money(estimate.pricedSubtotal)}</td>
                    <td>Partial; not a full-design budget verdict</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {estimates.map((estimate) => (
            <details key={estimate.provider}>
              <summary>
                {names[estimate.provider]} rate calculation and unpriced items
              </summary>
              <p className="uc-note">{estimate.nonEquivalence}</p>
              <div className="uc-cost-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Resource/SKU</th>
                      <th>Rate x billable units</th>
                      <th>Subtotal</th>
                    </tr>
                  </thead>
                  <tbody>
                    {estimate.items.map((item, index) => (
                      <tr key={`${item.sku}:${index}`}>
                        <td>
                          {item.name}
                          <br />
                          {item.sku}
                          <br />
                          {item.region}
                          <br />
                          <a href={item.source} target="_blank" rel="noreferrer">
                            Source ({item.date})
                          </a>
                        </td>
                        <td>
                          ${item.unitPrice} x {Number(item.quantity.toFixed(6))}{' '}
                          {item.unit}
                          <p className="uc-note">{item.billingBoundary}</p>
                        </td>
                        <td>{money(item.subtotal)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <h4>Unpriced or excluded</h4>
              <ul>
                {estimate.unpricedItems.map((item, index) => (
                  <li key={`${item.name}:${index}`}>
                    <strong>{item.name}:</strong> {item.reason}
                  </li>
                ))}
              </ul>
            </details>
          ))}
        </>
      )}
      <p className="uc-note">
        A budget-cap edit does not change cost or Practice scores. Prices are a dated
        offline snapshot, not a live quote; taxes, credits and commitments are excluded.
        Every displayed result remains partial, even when its subtotal is less than your
        cap.
      </p>
    </section>
  );
}
