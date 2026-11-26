# Design, chaos and diagnosis: phased implementation plan

## Status and release boundary

The public cache/geography release is commit
`5309508db0d60a969e1455e0eb1c858e5b8f62eb`:
https://nuthanreddy.github.io/system-design-simulator/.

The current working branch also contains an **unreleased** seeded chaos
workbench, versioned experiment settings, event-clock lifecycle, measured
baseline/fault/recovery outcomes, and a reviewed spare-capacity example.
Local verification is not a Pages deployment. Do not describe that code or
the proposed Linux/Kubernetes models below as already live.

The user subsequently directed: **"ignore astra 6.1 just use gemini carbon"**.
The sole phase reviewer is now `gemini-4-carbon`; there is no second-model
blocker. The completed Carbon plan review is not repeated. Each runtime/phase
gate still requires its independent Carbon review, accepted fixes and relevant
reruns before advancement or publication.

The runtime checkpoint is local-only commit
`9103c2f5687a4da9b9913fcf790c891b17b97ca6`. Deliver the partial plan as document
attachments, not by pushing this branch or its ancestors to `main`: every
`main` push triggers Pages. No runtime branch push or deployment is authorized
as a workaround for the unresolved gate. Keep unreleased example instructions
local until the actual Phase 4 public-route check succeeds.

See [AUDIT-FINDINGS.md](AUDIT-FINDINGS.md) for audit provenance, evidence,
findings/dispositions and the actual review record. A planned test is not a
passing result.

## Product and compatibility contract

The task is to design an architecture, state its steady-state hypothesis,
inject controlled failures, diagnose measured consequences, review a proposed
remedy and repeat the experiment. Chaos is part of architecture work, not a
hidden random-breakage dialog.

Simplify presentation, not semantics. Retain all 33 primary simulator kinds,
annotations, both independent workbenches, legacy saved designs and share
links, hotkeys, real component policies, and capped stacked fleet cards with
actual instance counts. No distinct component is deprecated on this audit.
Controllers must not become fake traffic hops; icons are not implementations.

Operate mode preserves the incumbent tokens, typography, glyphs, graph
editing and interaction style. No visual-world replacement, unrelated
redesign, backend activation, paid resources, real Linux tuning or Kubernetes
provisioning is included.

## Phase 0: inventory, evidence and bounded review

1. Three independent read-only audits cover presentation taxonomy, model/
   resource fidelity and seven representative interview-scenario families.
2. Record current behavior separately from proposals, illustrative values,
   missing measurements and unverified coverage.
3. Keep the existing chaos changes at a safe local checkpoint; do not silently
   discard or publish them while the new gate is unresolved.
4. Carbon reviews the combined audit/plan for consequential omissions,
   contradictions and unsafe acceptance criteria. Record findings and fix
   accepted issues in one bounded revision.
5. Record the user's revised sole-Carbon review requirement; preserve the
   historical review record without claiming an Astra review occurred.

**Exit:** source-grounded inventory, finite phases, acceptance criteria,
findings ledger and the Carbon review record. An absent required review is a blocked gate,
not a pass. Browser screenshots and executed checks are labeled separately
from source-only audit evidence.

## Phase 1: palette and progressively disclosed inspectors

**Local integration status:** common/full palette, per-kind Advanced disclosure,
four worked use cases, editable brief/fleet and three-cloud partial price UI are
implemented. Root typecheck/build, full regression (212 files / 3,671 tests) and
bounded compiled event-gallery confirmation pass after seven accepted Carbon
corrections and a serialization-compatible cache TTL correction. The expanded
82-case / 93-variant native gallery, personal case context and explicit-authored
native retail quote are implemented locally; integrated build and 20 focused
native tests pass. The final compiled desktop/mobile confirmation passes all
32 actual UI/state checks with zero page/asset errors, plus a separately
isolated synthetic nonpassing-reference notice on both viewports.
Carbon confirmed the original root corrections, but returned **HOLD** on the
native gallery: measurement labels, context safety, compact controls, visual
inspection, stale results and automatic-backup growth require an accepted fix
batch. The accepted UI/helper corrections and latest-20 distinct backup
migration/deduplication are implemented and verified; owned generated-date/cache
cleanup and intended line-ending normalization are complete.
**Gate passed:** Carbon's bounded final confirmation resolves P1-01..09,
the clarifier and N1-01..07, independently rerunning 20 native tests and
inspecting the compiled evidence. Approval covers the actual Phase-1 net
changes against `a87a31c0516a4b9881d4a9e4672433ee72f43f10`, not later model
phases, WebView host behavior or a Pages deployment. Phase 2A can now begin.

**Entry prerequisite:** Carbon must review the existing chaos runtime
checkpoint before its UI or dependent models are changed. Cover lifecycle,
owned cleanup, schema/wire tails and every persistence normalizer; fix accepted
findings and rerun the affected checks. The present Carbon document review
does not approve that runtime. This prerequisite was completed through
`a87a31c0516a4b9881d4a9e4672433ee72f43f10`; it does not approve Phase-1 additions.

Keep all kinds searchable and addable. Favor a small common building-block
entry point, with existing domain groups and full search for the rest.
Determine prominence from the design task, not by merging superficially
similar components.

Define an explicit per-kind essential-field map. Keep identity, current
status, principal capacity/role controls and task-relevant knobs visible.
Place secondary tuning in keyboard-accessible Advanced disclosures. Conditional
fields remain conditional, and hidden default values remain active.

Collapsed summaries must expose customized or materially surprising settings:
placement, link overrides including explicit zero, loss/cuts, freshness,
durability and other enabled opt-ins. Compare effective semantics, not just
numeric equality: an absent placement differs from Region 0, and a zero
override can differ from an inherited delay. Never reset on collapse.
Active challenge `lockedFields` and their `lockNote` also remain visible in
the summary, even when a locked value equals the default; preserve disabled
controls and challenge-workspace enforcement.

The chaos surface keeps the hypothesis, targets, run/stop controls, active
phase and measured outcome discoverable. Detailed timing/selection tuning can
be disclosed. Do not obscure an active experiment or its bounded scope.

**Use-case designs (implementation requirement):** add a separate discoverable
catalog, not a component-palette group or a renamed Practice exercise. URL
shortener is the first complete runnable design: distinguish link creation
from resolution and show actual cache-hit bypass/miss-to-store behavior.
Include other genuine matched runnable designs from existing content only
when their topology is present. Each entry briefly describes the problem and
key choice, opens a populated editable copy without overwriting unsaved work,
and separately links to the matching local Practice exercise where available.
Preserve the unspoiled Practice flow and attribution; primary-engine graphs/
metrics are not the learning engine's graphs/metrics. Verify main-site
discoverability, direct link/reload/back under the Pages base path, safe copy
opening, actual simulation behavior and editability. This is shipped interface
work in Phase 1, with deeper fault/remedy claims gated by Phase 3 evidence.

**Full native catalog acceptance:** index all 82 canonical cases and 93 actual
named `editorial.designs` variants, not just four event-engine examples and not
82 newly invented event models. Verify every stable variant ID loads its
nonempty graph; exercise representative inspect/open-personal-copy/edit/run,
direct-link/reload/back and storage-failure paths. Preserve existing native
drafts and canonical Practice attempts, unlocks and trusted replay. Show
case-specific operations, per-operation p99 versus queued-work deadlines,
private reads, freshness/read-your-writes, proofs and retention where present;
keep tiny positive mixes visible rather than rounding them to zero. Reference
expectations are static authored records, not the user's day outcome. Distinguish
rough preflight, observed native day, seeded event chaos and retail prices.
Native illustrative costs and graphs have no automatic retail/event mapping;
unsupported constraints remain explicit.

**Editable scenario brief and three-cloud budget:** each case provides workload
inputs (monthly audience, explicitly authored arrival/peak rates, read/write
mix and audience shares/home), goals (p99, successful requests, acknowledged
write safety and maximum queued age), and sizing assumptions (code length,
bytes/record, average creations and per-server target) as separate categories.
URL shortener reference defaults: 50M people/month, roughly 5,000 peak requests/s,
99% reads, 200 ms p99, 99.90% success, no lost acknowledged writes; queue-age
limits 900 s reads/3,600 s writes; USD 12,000/month cap, audience NA 70%/Europe
30% and home NA; seven-character codes, 0.5 KB/link, average 20 creations/s and
illustrative 1,000 requests/s per app server. Label unsupported checks instead
of implying these inputs enforce them. MAU does not determine arrival rates,
queued age is not latency, and audience geography is not a deployment plan.

The cost view compares Azure/AWS/Google Cloud for the same explicit topology
and usage assumptions using dated official region/SKU/rate snapshots available
offline on Pages. Each line shows rate times billable units, tier/currency,
source/as-of, priced subtotal and explicit unpriced items. Budget cap and
estimate are separate; an incomplete subtotal cannot be called under budget.
Use topology fleet counts, explicitly provisioned hours, storage/operations/
transfer; do not bill sustained peak as monthly use or count Pods/collector
companions as additional hosts. Detailed usage assumptions remain editable
behind disclosure. Initial official launch-meter evidence is supplied by the
coordinator, not duplicated research or credentialed provisioning. Prices and
model assumptions are estimates, not binding quotes or universal performance
claims; record refresh/unsupported-SKU limitations.

**Acceptance:**

- All 33 kinds and annotations remain addable; search has no lost/duplicated
  kinds, and existing useful search terms still work.
- Essential tasks can be completed without Advanced. Every supported setting
  remains reachable, labeled, keyboard operable and value-preserving.
- A nondefault or unsafe Advanced state is visible and accessible while
  collapsed. Tests cover absent/legacy values and explicit zero overrides.
- Default-valued challenge locks remain discoverable while collapsed, with
  their explanation and enforcement intact after workspace save/reload.
- Collapse/reopen, selection changes, undo/redo, shelf, file and share reload
  preserve both configuration and simulation behavior.
- Fleet cards keep their bounded layers, live count badge, readable aggregate
  metrics, selection and connection handles.
- One batched desktop/mobile visual inspection and at most one confirmation
  pass; no open-ended cosmetic review loop.

**Gate:** independent Carbon review, accepted fixes, focused UI/compatibility
checks. No source-format or engine behavior changes just to group controls.

## Phase 2: sourced operation and resource semantics

### 2A. Operation-specific service profiles

Inventory each operation's request identity, service boundary, sampling
distribution, revision and provenance. Distinguish measured, published-bound,
estimated, illustrative and unknown values. Existing generic cache/database
timings are illustrative, not vendor benchmark means.

Do not fabricate a hardware-independent average matrix. Weighted operation
mixes sample operations and retain request-local identity rather than replacing
the mix with one deterministic weighted delay. Preserve the primary mean/CV
and learning p50/p99 model distinction. Separate own service from network,
queueing, durability and downstream work; avoid counting specialized
search/vector/graph costs twice.

First reproduce M-01 and define business-to-dependency operation mapping.
Unopted legacy designs (`cacheReadPolicy` absent/`legacy`, no operation profile)
must preserve existing RNG draws, routing and surcharges exactly, including
unconditional admission draws. Apply changed classification only to explicitly
managed cache/profile semantics; retain legacy seeded fixtures as evidence.

**Acceptance:** operation-mix distribution/identity tests; profile revision
round trips; explicit units/boundaries/provenance; no silent change to legacy
default behavior; targeted research for unresolved configuration effects.

### 2B. Linux physical budgets

Add opt-in, explicitly scoped limits with acquisition, occupancy, release and
observable failure semantics. Separate per-process FDs, host file handles,
source-address/destination-tuple ephemeral ports, SYN and accepted backlogs,
conntrack/NAT and CPU/memory/bandwidth. Pooling, multiplexed streams and
sockets are not interchangeable. There is no global 65,535 server-connection
limit.

Use deployment-configurable values; versioned kernel reference values are
examples, not universal hardware performance defaults. Show what rejected,
queued, throttled or exhausted, including scope and units.

**Representation:** use explicit opt-in topology host records with stable IDs
and per-instance process/host assignments. Shared host budgets aggregate
occupancy across assigned instances; process FDs remain process-scoped.
Unassigned legacy components do not acquire a synthetic shared host. Host
records are simulation state exposed in resource controls, not `Section`
annotations, new traffic hops or implicit per-component copies of a host pool.

**Acceptance:** FD/socket lifecycle and release; source/destination tuple reuse
and exhaustion; separate backlog versus active connections; shared-host
contention; CPU throttling/memory exhaustion and recovery; legacy opt-out
parity. Do not offer a control whose physical effect is not modeled.

### 2C. Kubernetes-based simulation

Model desired, scheduled, Running and Ready distinctly. Requests determine
scheduling; limits cause the modeled throttle/OOM behavior. Service/Ingress
routes only to ready endpoints. Deployment/HPA/cluster controllers are
control-plane relationships, not added request work.

Reuse real fleet, autoscaler, fault and geography mechanisms. Distinguish
readiness, liveness, controller cadence, rollout and node/domain failures.
PDBs do not prevent arbitrary crashes. Network policy requires simulated
enforcement, and stateful persistence/attach recovery must be explicit if
offered. Unsupported semantics stay documented rather than decorative.

**Representation:** retain the 33 existing traffic kinds. Opt-in workload
modes on service/worker fleets reference explicit node-pool/host records and
per-replica scheduler/readiness state. Service/Ingress presets use existing
`lb`/`apigateway`/`sidecar` routing; autoscaler/fleet controller modes hold
Deployment/HPA relationships without becoming traffic hops. Pool records
provide shared allocatable capacity and node-versus-pod failure identity.
Network-policy support means an explicitly bounded caller/edge admission
model with enforced ingress/egress rules, not a claim of full CNI/API fidelity.
Resource-pool controls must be discoverable; visual `Section` frames never
become engine resources. Review these proposed schemas before implementation.

**Acceptance:** unschedulable pending replicas; readiness-gated routing;
node/pod failure and recovery; requests versus limits; HPA timing and maximums;
node capacity/cluster scaling; domain placement and actual live stacked
replica counts. Implement a finite supported subset first and label remaining
Kubernetes API behavior unsupported.

#### Autoscaling, respawn, rollout and telemetry additions

These are **proposed**, not current Kubernetes behavior. Existing fleet counts,
autoscaler polling/warmup/downscale, traffic-sidecar retries and app charts
remain; do not replace or duplicate them with decorative controller nodes.

- **Metric-driven scaling:** extend the existing autoscaler with declared
  observed metric/target, minimum/maximum replicas, sampling/cadence,
  stabilization and readiness delay. Requested replicas can stay Pending when
  node allocatable capacity is exhausted. Missing/stale metrics must not read
  as zero or trigger a fabricated scale decision. Show desired, scheduled and
  Ready counts separately; the card badge reports its clearly labeled fleet
  count rather than implying all desired replicas serve traffic.
- **Respawn:** distinguish same-Pod container restart with restart-policy/
  backoff and readiness reset from a controller-created replacement Pod with
  a new identity, scheduling and possible volume-attach delay. Node crash can
  remove many Pods; restart is not migration or restoration of ephemeral data.
  State which persistence survives each event; retain existing manual fault
  semantics outside this opt-in lifecycle.
- **Rolling updates:** revisioned workload templates, maxSurge and
  maxUnavailable budgets, resource-constrained scheduling, readiness-gated
  routing, stalled progress and user-explicit rollback to the retained prior
  revision. Old and new replicas coexist within budgets; a bad/unready revision
  is not automatically called successful. Rollback creates/replaces according
  to the same budget and readiness model, not instantaneous healing.
- **Metrics:** derive low-cardinality counters, gauges and explicit latency
  histogram buckets from actual simulator events on the simulation clock.
  Declare units, sample/counter reset semantics, window timestamps and metric
  schema revision. Labels may identify a bounded component/workload/region,
  never per-request/key/connection IDs. Missing series and zero differ.
  Histogram counts/buckets and sum must agree with the recorded completion
  boundary; expose traffic, failures, resource occupancy, replica states,
  restarts/rollout progress and telemetry freshness without synthetic success.
- **Sideload assumption:** interpret this as an opt-in per-workload collector/
  exporter companion, not the existing request-path `sidecar` proxy. It consumes
  declared resource requests/limits in the workload's node/Pod budget; collector
  restart, queue overflow or scrape loss affects telemetry and may cause real
  shared-resource contention, not automatically application request failure.
  Keep collection/retention bounded and expose missing/stale data.
- **Grafana/Prometheus boundary:** browser-local charts, validated dashboard
  definition import/export and versioned metric snapshots are not a live
  Grafana data source or scrapeable Prometheus endpoint. Plan a separately
  opt-in local bridge if genuine scrape integration is wanted: explicit
  localhost listener, consent, clock/reset semantics and bounded metric
  transfer, with no hosted service or upstream credentials. No bridge is
  implied by static Pages deployment. Review the schema/dependencies before
  implementation; no new hosted provisioning belongs in this phase.

Keep scaling target/replica bounds, run/restart/rollback actions and telemetry
health discoverable. Put scrape intervals, histogram buckets, restart backoff,
rollout budgets and retention behind Advanced with active nondefault summaries.
Carbon reviews implemented behavior and declared limitations at this phase's
gate; the planning addition does not restart the completed Phase-0 review.

**Gate for each 2A/2B/2C delivery:** primary-source uncertainty resolved or
explicitly retained as an assumption, focused behavioral evidence, compatibility
checks and independent Carbon review.

**Serialization prerequisite for every 2A/2B/2C delivery:** review the wire and
file schema before adding controls. Structured profiles, provenance and host/
pool records must use a validated, versioned optional Generation-3 block or an
explicitly new wire prefix, not arrays/objects silently omitted by the scalar
packer. Do not overflow safe-integer config masks or the full edge flags byte.
Unopted designs retain byte-identical legacy encoding. Keep clipboard,
`.breakscale` validation/version migration, shelf/history, share decoding and
`mcp/src/design.ts` aligned, including malformed and unknown-version rejection.
Run `tools/share-bench.ts`: preserve its existing sub-2,000-character corpus
budget and check representative new opt-ins; oversized designs must use the
explicit file-export fallback, never truncated configuration.

## Phase 3: chaos diagnosis and representative interview scenarios

The existing runtime review is a Phase 1 entry prerequisite, not deferred
here. Preserve its seeded bounds, baseline gate, exact phase measurements,
no-sample/non-exercised outcomes, owned cleanup and persistence guarantees.

Extend a bounded scenario matrix, one existing representative topology
per family, not a claim that all 82 learning problems have new chaos coverage:

| Family              | Required evidence beyond a viable baseline                                                                                                                            |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| URL shortener/cache | Cache/database fault, real miss fallback, freshness and recovery; do not claim URL/collision correctness without a modeled signal.                                    |
| Feed/fanout         | Worker/dependency fault, measured amplification/backlog and explicit degraded behavior, scenario-specific capacity/fanout remedy.                                     |
| Chat/WebSockets     | Real connection lifecycle/capacity and gateway fault/recovery; distinguish request proxies from message delivery/ordering.                                            |
| Checkout/inventory  | Timeout or lost reply after commit, retries/duplicates, explicit idempotency/data-safety evidence; availability alone is insufficient.                                |
| Async/video         | Accepted work, worker/queue fault, bounded backlog, retry-budget exhaustion/deadLetters and modeled durability/recovery; poison-payload identity remains unsupported. |
| Rate limiter        | Declared enforcement/failure policy, configured burst/rate bounds, fault and recovery; no unmodeled global-fairness claims.                                           |
| Multi-region        | Active-path outage, configured failover delay/deadline and healthy alternative, recovery; geography alone does not replicate data.                                    |

Use existing scenario loads/goals to set illustrative, measurable thresholds.
For each claim, record configuration, seeds, observation duration, sample
counts, baseline/fault/recovery results, reviewed remedy and tradeoffs.
Static risks and reproduced failures have different labels.

The current lab judges completion errors and successful-call p99 only; this
is not a correctness/safety verdict. Before claiming a family, add explicit
scenario goals using real counters (for example duplicate charges, lost
acknowledged writes, stale-read bounds and dead letters). A violated required
goal must prevent an overall pass; an absent required signal is unsupported/
inconclusive, not passing. Label any separate performance-only result clearly.
Dead-letter counts are not universally failures: compare them with that
scenario's declared handling/budget rather than treating zero as a universal
goal.

Checkout requires bounded, seeded asymmetric reply-loss and duplicate-delivery
experiment actions that reuse the existing link behaviors, record their
settings and restore only owned changes. Do not assume the current four chaos
kinds inject them or that an arbitrary manual schedule can express them.
Prove post-commit retry/duplicate correctness with the existing charge/write
counters. Async/video initially covers modeled retry exhaustion and durability;
deterministic poison-payload behavior is a separate opt-in model, not supplied
by transient failures.

**Additional lifecycle/telemetry acceptance experiments:** seeded load spike
must increase desired replicas within bounds and route only after readiness;
an exhausted node pool leaves explicit Pending replicas. A container crash
must record same-Pod restart/backoff while a Pod/node loss records replacement
identity and scheduling delay. An unready revision must respect rollout
availability/surge budgets, stall visibly, and recover through explicit
rollback without pretending the failed update succeeded. Scrape/collector loss
must produce absent/stale series, not zeros, while application traffic continues
unless actual shared resource limits are exceeded. Verify counter/histogram
conservation and snapshot/dashboard round trips, and declare whether evidence
is browser-local export or an actually running optional localhost bridge.

Equal seeds reproduce a fixed design. Topology changes can alter shared
workload/service RNG consumption; do not call remedy runs identical arrival/
key/packet traces. Count calls where they complete, and disclose phase-boundary
cohort effects. Do not weaken a hypothesis automatically to make a remedy pass.

**Acceptance:** at least one baseline/fault/remedy case per claimed family;
real model-specific counters, not UI-only synthetic results; no-sample and
skipped experiments never promoted to resilience passes; explicit limitations
for families whose required correctness signal is absent.

**Gate:** independent Carbon review over actual scenario assertions/results,
accepted fixes and targeted reruns.

## Phase 4: compatibility, accessibility and public release

- Run the smallest relevant suites during implementation, then the existing
  full simulator suite, typecheck, lint, production build and unchanged
  learning/API/Worker checks required by the release workflow.
- Check retained shared-source targets explicitly: `bun run build:webview` and
  `bun run --cwd mcp typecheck`. Pages CI alone does not cover them. Do not
  launch an MCP server, activate upstream hosted services or deploy backends
  to perform these compatibility checks.
- Check old links/files, malformed inputs, target remapping/deletion,
  configuration persistence without auto-start and legacy RNG behavior.
- Exercise the compiled application, not only component markup: real control
  changes, visible outcome tables, abort/restore, reviewed remedy and reload.
- Check desktop/mobile, keyboard labels/focus, contrast/motion, stacked fleets
  and that disclosures do not hide active unsafe state.
- Record the independent Carbon final review and close accepted actionable findings.
- Only then commit/push the approved release to `main`, await successful Pages,
  and verify the actual public base path, representative example query routes,
  learning navigation, share reload and page/asset errors.

**Exit:** exact deployed commit SHA, successful workflow, canonical public URL,
actual evidence and an updated parity/limitations report. A local build, a
script's existence or a green source-only review is not a deployment.

## Finite stop and blocker policy

Each phase receives one independent Carbon pass, one
bounded accepted-fix batch and focused confirmation. A genuinely new material
finding can reopen its affected criterion; cosmetic preferences do not create
an infinite loop. Stop at a concrete unresolved permission/provider/model
gate, preserve the checkpoint and report it plainly.

The previous unconfirmed Astra reviewer blocker was removed by explicit user
direction. Proceed in finite phases with Carbon gates; do not treat plan approval
as approval of runtime or unimplemented later phases.
