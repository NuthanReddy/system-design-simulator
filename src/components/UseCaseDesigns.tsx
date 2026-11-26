import { useState } from 'react';
import {
  USE_CASE_DESIGNS,
  createUseCaseDesign,
  withUrlShortenerWorkload,
  getUseCasePracticeHref,
} from '../content/useCaseDesigns';
import type { EditableUseCaseDesign, UseCaseId } from '../content/useCaseDesigns';
import type { Topology } from '../sim/types';
import { SimulationNumber } from './NetworkControls';
import { CloudEstimate } from './CloudEstimate';
import './UseCaseDesigns.css';

export function UseCaseDesigns({
  selectedId,
  onSelect,
  onBack,
  onOpen,
}: {
  selectedId: string | null;
  onSelect: (id: UseCaseId) => void;
  onBack: () => void;
  onOpen: (topology: Topology, title: string) => string | null;
}) {
  const [drafts, setDrafts] = useState<Record<UseCaseId, EditableUseCaseDesign>>(
    () => ({
      'url-shortener': createUseCaseDesign('url-shortener'),
      chat: createUseCaseDesign('chat'),
      'social-feed': createUseCaseDesign('social-feed'),
      'rate-limiter': createUseCaseDesign('rate-limiter'),
    }),
  );
  const [invalid, setInvalid] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);
  const selected =
    USE_CASE_DESIGNS.find((entry) => entry.id === selectedId) ?? USE_CASE_DESIGNS[0]!;
  const design = drafts[selected.id];
  const brief = design.brief;
  const edit = (change: (next: EditableUseCaseDesign) => void | boolean) => {
    const next = structuredClone(design);
    if (change(next) === false) return false;
    setDrafts((all) => ({ ...all, [selected.id]: next }));
    setError(null);
    return true;
  };
  const number = (
    label: string,
    value: number | undefined,
    unit: string,
    change: (next: EditableUseCaseDesign, value: number | undefined) => void | boolean,
    max = 1e12,
    step = 0.0001,
    min = 0,
    required = false,
  ) => (
    <SimulationNumber
      key={`${selected.id}:${label}`}
      label={label}
      value={value}
      unit={unit}
      min={min}
      max={max}
      step={step}
      required={required}
      blankWhenUnset
      revertInvalidOnBlur
      onValidityChange={(valid) =>
        setInvalid((all) => {
          const key = `${selected.id}:${label}`;
          return all[key] === !valid ? all : { ...all, [key]: !valid };
        })
      }
      onChange={(value) => {
        if (required && value === undefined) return false;
        return edit((next) => change(next, value));
      }}
    />
  );
  const setUrlLoad = (
    design: EditableUseCaseDesign,
    peak: number | undefined,
    reads: number | undefined,
  ) => {
    if (selected.id !== 'url-shortener' || peak === undefined || reads === undefined)
      return;
    const next = withUrlShortenerWorkload(
      { ...design, id: 'url-shortener' },
      { peakRps: peak, readFraction: reads },
    );
    design.brief = next.brief;
    design.topology = next.topology;
  };
  const practice = getUseCasePracticeHref(selected.id);
  const hasInvalid = Object.entries(invalid).some(
    ([key, bad]) => key.startsWith(`${selected.id}:`) && bad,
  );

  return (
    <main className="uc-root">
      <header className="uc-head">
        <button className="btn" onClick={onBack}>
          Back to simulator
        </button>
        <h1>Use-case designs</h1>
        <p>
          Worked architectures to open, edit and test. Practice remains a separate,
          unspoiled exercise.
        </p>
      </header>
      <section className="uc-native" aria-label="Native learning worked designs">
        <h2>All learning use-case designs</h2>
        <p>
          Browse the complete canonical collection of named worked variants in the
          native learning workbench, inspect their case-specific contracts and open
          personal runnable copies. Practice remains separate; reference expectations
          are not your run results.
        </p>
        <a
          className="btn"
          href={`${import.meta.env.BASE_URL}learning/#/designs`}
          target="_blank"
          rel="noreferrer"
        >
          Browse all native worked designs
        </a>
        <p className="uc-note">
          Native day simulation, illustrative scoring and graph format differ from the
          event engine. The supported event-engine / chaos mappings below are a separate
          subset. The gallery opens a new tab so this canvas stays open. Native diagrams
          are not silently converted into event components or retail cloud bills.
        </p>
      </section>
      <div className="uc-layout">
        <nav aria-label="Use-case designs">
          {USE_CASE_DESIGNS.map((entry) => (
            <button
              key={entry.id}
              className={`uc-case${entry.id === selected.id ? ' is-selected' : ''}`}
              aria-current={entry.id === selected.id ? 'page' : undefined}
              onClick={() => {
                setError(null);
                onSelect(entry.id);
              }}
            >
              {entry.title}
            </button>
          ))}
        </nav>
        <article className="uc-content">
          <h2>{selected.title}</h2>
          <p>{selected.problem}</p>
          <p>
            <strong>Design choice:</strong> {selected.keyChoice}
          </p>
          <div className="uc-actions">
            <button
              className="btn"
              disabled={hasInvalid}
              onClick={() => setError(onOpen(design.topology, selected.title))}
            >
              Open editable copy
            </button>
            {practice && <a href={practice}>Practice this use case</a>}
          </div>
          <p className="uc-note">
            Opening a copy saves your current canvas in Your designs first and adds one
            Undo step. If it cannot be saved, it is not replaced.
          </p>
          {error && (
            <p role="alert" className="is-danger">
              {error}
            </p>
          )}

          <section>
            <h3>Workload</h3>
            {selected.id === 'url-shortener' && (
              <>
                {number(
                  'Peak requests',
                  brief.workload.peakRps,
                  'requests/s',
                  (next, value) => setUrlLoad(next, value, brief.workload.readFraction),
                  5000,
                  0.0001,
                  0,
                  true,
                )}
                {number(
                  'Read share',
                  brief.workload.readFraction === undefined
                    ? undefined
                    : Number((brief.workload.readFraction * 100).toFixed(4)),
                  '%',
                  (next, value) =>
                    setUrlLoad(
                      next,
                      brief.workload.peakRps,
                      value === undefined ? undefined : value / 100,
                    ),
                  100,
                  0.0001,
                  0,
                  true,
                )}
                <p className="uc-note">
                  Peak and read share change the creation/resolution client rates.
                  Traffic and percentages use four-decimal input precision. Monthly
                  audience and average creation are independent sizing inputs.
                </p>
              </>
            )}
            {brief.workload.clientRates.map((client) =>
              number(
                client.label,
                client.rps,
                client.unit,
                (next, value) => {
                  if (value === undefined) return;
                  const target = next.topology.nodes.find(
                    (node) => node.id === client.nodeId,
                  );
                  const rate = next.brief.workload.clientRates.find(
                    (row) => row.nodeId === client.nodeId,
                  );
                  if (target && rate) {
                    target.config.rps = Number(value.toFixed(4));
                    rate.rps = target.config.rps;
                  }
                  if (selected.id === 'url-shortener') {
                    const rates = next.brief.workload.clientRates;
                    const total = Number(
                      rates.reduce((sum, row) => sum + row.rps, 0).toFixed(4),
                    );
                    next.brief.workload.peakRps = total;
                    next.brief.workload.readFraction =
                      total > 0
                        ? (rates.find((row) => row.nodeId === 'redirects')?.rps ?? 0) /
                          total
                        : 0;
                  }
                },
                selected.id === 'url-shortener'
                  ? Number(
                      (
                        5000 -
                        brief.workload.clientRates
                          .filter((row) => row.nodeId !== client.nodeId)
                          .reduce((sum, row) => sum + row.rps, 0)
                      ).toFixed(4),
                    )
                  : 5000,
                0.0001,
                0,
                true,
              ),
            )}
            <details>
              <summary>Audience and sizing traffic assumptions</summary>
              {number(
                'Monthly people',
                brief.workload.monthlyPeople,
                'people/month',
                (next, value) => {
                  next.brief.workload.monthlyPeople = value;
                },
                1e10,
                1,
              )}
              {number(
                'Average new links',
                brief.workload.averageCreatesPerSecond,
                'creates/s',
                (next, value) => {
                  next.brief.workload.averageCreatesPerSecond = value;
                },
              )}
              {number(
                'North America audience',
                brief.workload.audience?.northAmerica === undefined
                  ? undefined
                  : Number((brief.workload.audience.northAmerica * 100).toFixed(4)),
                '%',
                (next, value) => {
                  next.brief.workload.audience =
                    value === undefined
                      ? undefined
                      : {
                          northAmerica: value / 100,
                          europe: 1 - value / 100,
                          home: next.brief.workload.audience?.home ?? 'northAmerica',
                        };
                },
                100,
              )}
              <label className="uc-select">
                Home audience region
                <select
                  value={brief.workload.audience?.home ?? ''}
                  disabled={!brief.workload.audience}
                  onChange={(event) => {
                    const home = event.target.value;
                    if (home === 'northAmerica' || home === 'europe')
                      edit((next) => {
                        if (next.brief.workload.audience)
                          next.brief.workload.audience.home = home;
                      });
                  }}
                >
                  <option value="">Unspecified; enter audience shares first</option>
                  <option value="northAmerica">North America</option>
                  <option value="europe">Europe</option>
                </select>
              </label>
              <p className="uc-note">
                Europe is the remaining audience share
                {brief.workload.audience
                  ? ` (${Number((brief.workload.audience.europe * 100).toFixed(4))}%)`
                  : ''}
                . Audience/home are brief assumptions, not deployments or billable
                transfer. Price quotes keep their explicitly named North America
                regions, not a selected audience home. Blank means unspecified.
              </p>
            </details>
          </section>

          <section>
            <h3>Goals</h3>
            {number(
              'Successful-call p99 goal',
              brief.goals.latencyP99Ms,
              'ms',
              (next, value) => {
                next.brief.goals.latencyP99Ms = value;
              },
            )}
            {number(
              'Successful requests goal',
              brief.goals.successFraction === undefined
                ? undefined
                : Number((brief.goals.successFraction * 100).toFixed(4)),
              '%',
              (next, value) => {
                next.brief.goals.successFraction =
                  value === undefined ? undefined : value / 100;
              },
              100,
              0.01,
            )}
            <details>
              <summary>Safety and queued-work age goals</summary>
              <label className="uc-check">
                <input
                  type="checkbox"
                  checked={brief.goals.acknowledgedWrites === 'no-loss'}
                  onChange={(event) =>
                    edit((next) => {
                      next.brief.goals.acknowledgedWrites = event.target.checked
                        ? 'no-loss'
                        : undefined;
                    })
                  }
                />{' '}
                No lost acknowledged writes
              </label>
              {number(
                'Maximum read queue age',
                brief.goals.maxReadQueueAgeSeconds,
                's',
                (next, value) => {
                  next.brief.goals.maxReadQueueAgeSeconds = value;
                },
              )}
              {number(
                'Maximum write queue age',
                brief.goals.maxWriteQueueAgeSeconds,
                's',
                (next, value) => {
                  next.brief.goals.maxWriteQueueAgeSeconds = value;
                },
              )}
              <p className="uc-note">
                Queue age is not the interactive latency goal. These brief goals do not
                rewrite Practice scoring or automatically configure chaos hypotheses.
                Missing checks are not passes.
              </p>
            </details>
          </section>

          <section>
            <h3>Sizing assumptions</h3>
            {design.topology.nodes
              .filter((node) => node.kind === 'service' || node.kind === 'worker')
              .map((node) =>
                number(
                  `${node.label} instances`,
                  node.config.instances ?? 1,
                  'instances',
                  (next, value) => {
                    if (value === undefined || !Number.isInteger(value)) return false;
                    const target = next.topology.nodes.find(
                      (candidate) => candidate.id === node.id,
                    );
                    if (target) target.config.instances = value;
                    if (node.id === 'resolve-api')
                      next.brief.sizing.resolveApiInstances = value;
                    if (node.id === 'create-api')
                      next.brief.sizing.createApiInstances = value;
                  },
                  512,
                  1,
                  1,
                  true,
                ),
              )}
            <details>
              <summary>
                Record size, code length and illustrative server capacity
              </summary>
              {number(
                'Short code length',
                brief.sizing.shortCodeCharacters,
                'characters',
                (next, value) => {
                  next.brief.sizing.shortCodeCharacters = value;
                },
                128,
                1,
                1,
              )}
              {number(
                'Stored link including metadata',
                brief.sizing.storedLinkKB,
                'decimal KB/link',
                (next, value) => {
                  next.brief.sizing.storedLinkKB = value;
                },
              )}
              {number(
                'Illustrative capacity per server',
                brief.sizing.illustrativeRpsPerServer,
                'requests/s',
                (next, value) => {
                  next.brief.sizing.illustrativeRpsPerServer = value;
                },
              )}
              <p className="uc-note">
                These sizing inputs do not generate records or replace measured
                slot/service-time capacity. Fleet inputs above change both the proposed
                editable copy and its app-host estimate; this is not the existing
                canvas.
              </p>
              {brief.sizing.notes.map((note) => (
                <p className="uc-note" key={note}>
                  {note}
                </p>
              ))}
            </details>
          </section>

          <CloudEstimate
            key={selected.id}
            topology={design.topology}
            budgetUsd={brief.goals.monthlyBudgetUsd}
            onBudget={(value) =>
              edit((next) => {
                next.brief.goals.monthlyBudgetUsd = value;
              })
            }
          />
          <section>
            <h3>Model boundaries</h3>
            <ul>
              {selected.modelLimitations.map((limit) => (
                <li key={limit}>{limit}</li>
              ))}
            </ul>
            <p className="uc-note">
              Brief edits stay in this catalog session. The opened graph is autosaved
              normally; canonical Practice requirements and scores are unchanged.
              Existing worked topologies retain upstream MIT attribution.
            </p>
          </section>
        </article>
      </div>
    </main>
  );
}
