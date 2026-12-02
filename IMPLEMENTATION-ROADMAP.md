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

The user also directed: **"review should interract with the product and identify
issues. not just a code review"**. Technical/design approval and hands-on product
sign-off are separate evidence. For each implemented user-facing phase, Carbon
must personally use an accessible compiled preview in a fresh disposable browser
context: choose a realistic journey, change an input, exercise the affected
behavior/failure/recovery, and investigate at least one unprompted edge or
misleading result. Record revision and route, actions, expected versus actual,
impact, and a screenshot or concise visible measurement. Source concerns must
be distinguished from reproduced product defects. Close actionable findings
only after Carbon repeats the failing interaction on the corrected build.
A schema-only review remains a design prerequisite, not product sign-off;
browser inability leaves the product gate unverified. Do not deploy around
an open product finding.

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
annotations, both independent engines, legacy saved designs and share
links, hotkeys, real component policies, and capped stacked fleet cards with
actual instance counts. No distinct component is deprecated on this audit.
Controllers must not become fake traffic hops; icons are not implementations.

The original simplification scope preserved incumbent tokens and graph editing.
The user's later design request now prioritizes an original Learn entry,
lesson entry/return and necessary shared chrome, replacing inherited visual
layout/styling in that declared slice. Functional teaching/progress/Practice/
Designs semantics remain intact. Other visibly inherited surfaces require
subsequent reviewable redesign slices; do not claim the entire site replaced.
Backend activation, paid resources, real Linux tuning and Kubernetes
provisioning remain outside scope.

## Original Learn interface: current priority slice

The compiled before state at `learning/#/learn` is a scene-decorated chapter
accordion/card collection without topic search. The coordinator reproduced a
misleading category action: "Explore the deeper lessons" starts Consistent
hashing, whereas "Open track" browses 13 lessons.

The first implementation slice replaces that structure with a searchable
topic/lesson navigator and a selected, named lesson preview with a clear
Start/Resume action. Browsing a topic must not launch an unnamed lesson.
Preserve deep links, selection/return, progress, mobile and keyboard use,
licensed content and all section destinations. The learning and event-engine
models remain distinct. Independent model-contract preparation continues
without overlapping UI edits.

**Product acceptance:** Carbon personally finds the quorum lesson without
knowing its track, previews/starts it, returns/resumes and investigates an
unprompted edge or misleading state on the compiled new interface. Record
actual actions, outcomes and before/after same-route images. The previous
Phase-1 technical review and separate gallery product pass cannot approve this
redesign. No deployment before the new product gate clears.

The user subsequently allowed **"do a full redesign if required"** and clarified
**"theme"**. Continue the working Learn slice without restarting planning, then
sequence additional original surfaces by observed friction in Learn → worked
design → simulator/chaos → results and Practice transitions. Share typography,
spacing, navigation, buttons/forms, focus and labeled status colors across all
four activities; distinguish their purpose and next action, not four skins.
Preserve canvas accessibility, stacked instances, licensed content/progress,
saved work and old links. Do not conflate goals, measured outcomes and partial
unsupported model assumptions. Every changed journey needs Carbon's personal product pass
and repeated failing interactions after fixes. The existing 4173 baseline and
assets stay pinned until the coordinator releases that review; new builds use
isolated staging/output on another localhost port.

### Superseding primary-toolbar and Learn correction

The latest user direction removes the imported Guides collection from source
and generated releases. Learn belongs inside the primary simulator's existing
compact toolbar and theme: search, select, start/resume a lesson, and return to
the exact previous graph and workload. There must be no second app header,
ordinary navigation to the alternate learning canvas, or replacement guide
articles. All 41 lessons, scenario content, licenses and local progress remain.
Legacy lesson links must resolve directly without painting the old shell.
The current hands-on reviewer is **Gemini Neon (`gemini-4-neon`)**; earlier
Carbon results and pinned previews are bounded historical evidence.

Physical retirement has passed two focused source/upgrade tests, the clean
staged build and the 277-page reading contract. The combined compact-toolbar/
integrated-Learn browser gate remains open; this has not been deployed.

The preceding user direction is **"merge practice and simulator"**. Simulator is
one actual workspace with **Practice a scenario** (fixed case/brief/workload,
traffic day and graded debrief) and **Experiment freely** (personal topology/
workload, faults/diagnostics/comparisons, ungraded). Learn stays distinct;
worked designs are starting points and daily challenges belong with guided
practice, not competing top-level destinations. Preserve the two engines'
measurement/scoring contracts behind the coherent workspace rather than
pretending their graphs or metrics are interchangeable.

From a guided native graph, free experimentation uses an exact personal native
copy with isolated overrides and no editorial spoiler or score mutation.
Resume an existing linked experiment without overwriting edits; return to the
intact practice attempt. Mode entry/switch must not auto-run. Old Practice,
Sandbox, share and example links remain usable aliases with back/reload
behavior. Carbon's product journey must start from Learn, run a guided case,
switch/edit an ungraded copy, return to the intact attempt, and test a legacy
link and mobile mode switching. Root and native UI workers have disjoint
ownership, with shared chrome/theme/navigation contracts and one combined
isolated preview before review.

### Current organization and budget suspension

**Examples is the single catalog inside Simulator** for starter architectures
and meaningful worked variants. Reuse the existing event-engine presets and
82-case / 93-variant native collection; compare overlaps by behavior rather
than inventing duplicate models. Remove the separate Use-case designs
destination. Legacy design/example/copy links resolve to the appropriate
Examples selection or personal experiment without overwriting work. Protected
worked solutions open ungraded personal copies, never a graded attempt.

The user subsequently directed **"drop the budget for now. we will plan once
everything is organized"**. Financial budget work is suspended: no active cap
controls, cloud quotes, cost-estimator/debrief work or budget-specific review
criteria in this redesign. Do not plan a replacement. Preserve existing
research, saved metadata and historical scores without destructive cleanup or
retroactive rescoring. A new guided verdict must use explicit non-budget goal
checks, not an undisclosed cost-weighted total. Keep the legacy rubric/history
intact and do not write incompatible new-policy outcomes as legacy scores.
CPU/memory/connection limits, retry limits and rollout availability constraints
are physical/model controls, not the suspended financial budgeting feature.

### Immediate incidents and free workload controls

Use the native Sandbox's existing 36-event definitions across Traffic, Data,
Infrastructure, Dependencies, Cost, Compliance, Security and Changes. Its
catalog and default workload were personally verified by the coordinator;
do not reconstruct a parallel catalog. Audit actual handler behavior,
applicability, counters, bounds and recovery. Existing four-kind scheduled
event-engine chaos is a different experiment mode, not coverage of this deck.

The subsequent container direction requires these capabilities on the
**primary canvas and discrete-event runtime**, not an embedded/linked Sandbox.
Inherited definitions and controls are reference/reuse evidence, not primary
support. The primary engine currently has no general no-reset immediate-event
API and lacks many requested mechanisms; add genuinely modeled effects in
gated slices rather than labeling generic faults as 36 implemented events.

Expose immediate controls in the actual ungraded primary workspace.
Distinguish an event queued before Run from one fired at the current simulated
time on a running experiment. Show affected targets, onset, expiry/recovery,
and explicit not-exercised reasons for absent targets or unsupported effects.
Do not auto-run, restart a day, replace a canvas or modify a graded workload.
Preserve replay, abort and restoration. Zero successful completions means
latency unavailable, not "p99 0 ms."

Adapt editable peak rates, the 16 additional operation controls, the day curve
and audience split. A new free preset is 600 reads/s plus 100 writes/s,
Evening peak, North America 70%, Europe 30%, Asia Pacific 0%, South America 0%.
These are offered peak rates and source locations, not monthly averages or
component placement. Validate rates/shares and preserve existing case/design
values, tiny positive operation shares and independent deadlines.

Cost blowout and Metrics explosion mean modeled resource-use and telemetry
growth, not dollars or budget grading. The existing Metrics explosion
`nodeCostMul` alone is not telemetry/cardinality coverage; an affected usage
counter and an appropriate observable effect are required. Security events
are strictly abstract in-memory state/counters, with no real traffic, keys,
scraping or infrastructure actions. Compliance audit checks modeled evidence,
not certification.

**Product gate:** Carbon personally changes free workload, fires representative
incidents, observes onset/recovery and no-target handling, checks no-sample
latency, and verifies navigation/mode switching/saved-work continuity. Record
pre-existing versus newly implemented behavior and genuine remaining limits.
Keep the 4173 review baseline unchanged; use the isolated redesigned preview.

### Composable offered-traffic profile

Design → Workload separates the baseline rate curve from individual arrival
spacing and component service-time distributions. Offer steady and smooth
daily bell-shaped targets (overnight low, morning rise, daytime peak, evening
decline), with overnight/peak RPS and peak time; width stays Advanced. Preserve
explicit evening/example profiles and all unopted legacy behavior.

Additional demand layers on that baseline. Fixed surges have a start,
duration and **extra requests/s**; simultaneous extras sum, each uses a
half-open interval, and ending one returns to the then-current baseline plus
remaining overlays. Optional spikes compile into a reproducible seeded
schedule. Simulated time, including midnight crossings, drives every layer.
No external load generation or implicit challenge-goal changes.

A 400/s steady baseline with 300/s extra from 09:00 until 09:15 targets
700/s inside and 400/s after. Its 270,000 surplus target requests are not an
exact sampled-arrival count. Before Run show baseline/combined targets; in the
brief retain the same schedule separately from actual offered/served samples.
Capture the profile, seed and compiled spike schedule for comparison; seed
alone is not comparability.

The local primary core supplies validated v1 runtime/run-input data, weighted
clients and independent arrival randomness; it does not add unreviewed
structured fields to d3 topology shares. The core worker's 382 targeted tests
include current-time extra-RPS surges with explicit acknowledgements and a
bounded intervention journal. Coordinator validation of those selectors plus
actual-run safety passes 451 tests and typecheck; all 27 unopted preset
snapshots remain byte-identical.

Manual additions preserve existing overlays and do not reset/advance the
clock, toggle a profile, or mutate client settings. Inactive profiles, changed
sources and out-of-window inputs have explicit failure reasons. Replaying
their resulting intervals as precompiled surges is not generally arrival-RNG
equivalent; the journal requires dynamic application replay, whose loader is
not implemented. Ordinary comparability must be vetoed after such changes.
UI integration, versioned profile/run persistence, manual replay and Carbon's
personally observed onset/end remain open. A topology-only share does not
include a profile; do not imply that it does. The day-clock offset changes
the baseline's phase, not elapsed simulation time; overlays use elapsed SIM
seconds, which the controls must label accurately.

### Workspace: Set requirements, Design, Simulate and Evaluate

The organizing flow is **Set requirements → Design → Simulate → Evaluate**
inside one workspace, not four destinations or a mandatory wizard. Summary
and recommendations belong to Evaluate. Goals are distinct from traffic
assumptions. Practice uses fixed
scenario goals; free experiments accept defaults or editable goals, without
financial budgeting. Per-operation latency and applicable safety/recovery
criteria require actual runtime evidence; unsupported signals remain explicit.

Standard scenario entry presents one readable requirements brief with key
assumptions, constraints, workload and measurable goals upfront. Design is
one action away: no question tally, separate Numbers stage, simultaneous
component palette or run HUD. Supporting calculations can be inline detail;
explicit interview exercises preserve their own stored progress. The shared
scenario walkthrough generator uses the same four labels and contextual
scenario links without auto-running or inventing evaluation outcomes.

Design is the editable primary canvas with blank/open/Examples starting points
that preserve current work. A measured Run explicitly captures the goals,
design, workload, fault schedule and seed at its start, distinct from a live
preview. Manual simulated incidents record actual timing. A finished bounded
run naturally reaches its brief; a continuous experiment needs Finish/review
or capture. Pause is not completion, and abort/no-sample/unsupported states
are not successful runs.

The brief uses a few plain-language sentences followed by evidence: logical
user offered/served/failure timeline, event targets and actual onset/recovery,
goals versus observations and scoped data-safety checks. Internal retries and
synthetic attack work are not logical user arrivals. True whole-run p99 must
come from the run's latency sample/tally, never the slowest interval or a mean
of interval p99s. Distinguish overlapping events from demonstrated causes and
scheduled recovery from observed recovery.

Recommendations name an evidence-grounded change and trade-off. An autoscaler
or cache being present is not proof it prevented harm; untested alternatives
are hypotheses. Return to Design and explicitly rerun for comparison without
changing the first result. Comparability checks inputs and fault timing, not
seed alone. Carbon personally follows the four stages, drills to evidence,
edits/reruns and checks preservation of the first result.

### Primary pool and safety slice

Reuse existing semantic zoom/fleet telemetry where supported. Compact nodes
retain labels, connections, actual fleet counts and critical state; full cards
show measured throughput, utilization/headroom and successful-request p99.
Zoom/fit must not change layout, anchors, selection, workload, clock or runtime.
The pool inspector distinguishes serving, pending and configured instances
with at most six explicitly labeled summary groups. Illustrative distributions
are not separately simulated replicas, and no completions means unavailable
latency. Do not hard-code the reference's utilization, p99 or availability.

Existing fleet/ASG count, capacity, zones/region, retry/backoff/timeout and
delayed instance warm-up can support a bounded usable slice. They are not a
Pod/worker-node scheduler, readiness gate or Kubernetes rollout. Those distinct
resource/lifecycle states remain subject to the model/schema/product gates
below. Sizing controls must affect supported runtime capacity rather than
provide decorative hardware labels. Budgeting stays absent.

The separate primary video fixture has total peak 150/s with read 60%, stream
30%, analytics 7.8%, write 2%, upload 0.2%: 90, 45, 11.7, 3, 0.3/s. Preserve
the rare upload class and distinguish per-operation p99 from queued-age limits,
origins, private-cache bypass and freshness. The unintegrated operation-profile
API is not evidence of primary fixture support.

The compact Data safety readout uses the actual run's operation log and
existing checks for lost acknowledged buffered writes, duplicate committed
charge paths and eligible read-your-writes staleness. Do not use dropped
requests, retry counts or rolling cache seconds as lifetime safety evidence.
Pending, truncated, unsupported and no-sample states are inconclusive; use
the scenario's stale threshold/eligible denominator. Keep observations through
recovery and clear ownership at reset/new comparison. The local helper and
scoped component pass 69 targeted repository-runner tests and typecheck;
actual App integration and Carbon seeded-violation/no-sample/reset proof are
still pending.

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
**Technical gate passed:** Carbon's bounded final confirmation resolves P1-01..09,
the clarifier and N1-01..07, independently rerunning 20 native tests and
inspecting the compiled evidence. Approval covers the actual Phase-1 net
changes against `a87a31c0516a4b9881d4a9e4672433ee72f43f10`, not later model
phases, WebView host behavior or a Pages deployment. Phase 2A design work can
now begin. Under the subsequently requested hands-on gate, the coordinator is
commissioning a separate Carbon product pass on the compiled Phase-1 gallery;
its results are pending and this session must not duplicate that pass.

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
rough preflight, observed native day and seeded event chaos.
Native illustrative costs and graphs have no automatic retail/event mapping;
unsupported constraints remain explicit.

**Editable scenario brief:** each case provides workload
inputs (monthly audience, explicitly authored arrival/peak rates, read/write
mix and audience shares/home), goals (p99, successful requests, acknowledged
write safety and maximum queued age), and sizing assumptions (code length,
bytes/record, average creations and per-server target) as separate categories.
URL shortener reference defaults: 50M people/month, roughly 5,000 peak requests/s,
99% reads, 200 ms p99, 99.90% success, no lost acknowledged writes; queue-age
limits 900 s reads/3,600 s writes; audience NA 70%/Europe
30% and home NA; seven-character codes, 0.5 KB/link, average 20 creations/s and
illustrative 1,000 requests/s per app server. Label unsupported checks instead
of implying these inputs enforce them. MAU does not determine arrival rates,
queued age is not latency, and audience geography is not a deployment plan.

The earlier local financial estimator and its source research are preserved
as historical implementation evidence, not active redesign scope or acceptance
criteria. New active flows omit budget controls and cloud quotes under the
user's suspension above.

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

#### 2A contract: Carbon design prerequisite approved

This is a proposed contract, not implemented behavior. The bounded runtime and
codec fleet found that independent store classification can mismatch managed
cache identity, replica admission/release pools and search/time-series costs.
Existing passing M-01 tests characterize those mismatches rather than fixing them.
Carbon's design-only prerequisite verdict was **HOLD** (S2A-01..05).
Carbon's bounded confirmation resolves S2A-01..05 and returns **PASS, design
prerequisite only**. The contract below is approved for implementation, not
evidence of working runtime behavior. Technical and personally hands-on
implementation gates remain open; the original Learn slice is the current UI
priority and the separate Phase-1 gallery product pass remains pending.

**Finite delivery sequence:** 2A.1 implements the versioned contract, client
ingress and `service/cache/db/replica/searchindex/timeseriesdb` profiles, M-01
corrections and compatibility. 2A.2 completes remaining specialized-boundary
work, including graph/vector overlap and M-07 asynchronous archive restoration,
with a separately reviewed schema extension. Both remain within Phase 2A;
do not advance to 2B while those declared completion targets remain open.
The other 33 existing component behaviors stay available; unsupported profile
assignments are rejected instead of becoming decorative controls.

**Proposed `Topology.operationModel` v1:**

- `ingressMixes`: stable mix IDs and entries containing business-operation ID,
  read/write classification and positive finite fractional weight. Select one
  source operation at a configured client ingress; serialization preserves
  weights such as `0.000001` without integer quantization.
- `serviceProfiles`: stable ID/revision, optional product/version, and
  `boundary: own-service`. Each named operation declares read/write
  classification, `meanMs` as a number or explicit null, optional Gamma CV and
  its assumption, evidence class and bounded plain-text provenance/context.
  The operation unit is fixed at one component admission/request (`1:1`).
  No transaction, statement-count or batch-size multiplication is inferred;
  published measurements with a different unit remain provenance, not a
  substituted per-request mean.
- Evidence classes are measured, estimated, illustrative, published-bound and
  unknown. Only the first three permit numerical own-service means.
  Published statistics retain statistic/unit/boundary and are not converted.
  Measured means require a dated scenario/result reference; user declarations
  are not independently verified measurements. Measured mean plus assumed CV
  is labeled **measured mean, assumed Gamma variability**, not a measured
  distribution. Empirical-distribution import and percentile-to-mean fitting
  are unsupported in this delivery.
- `ingressAssignments` bind clients to mixes. `serviceAssignments` bind supported
  nodes to profiles and an explicit source-operation/incoming-call-classification
  selector to a local profile operation. First-delivery mappings preserve the
  call's read/write classification; named lookup/append/range operations are
  distinct from business identity. Multi-operation transactions and automatic
  side-effect inference are unsupported. Each assignment explicitly declares
  its accepted incoming classes (read, write, or both); every declared source
  operation crossed with those accepted classes has exactly one selector, with
  no wildcard. This permits read-only/write-only profiles without dummy
  operations and does not claim that other classes are statically unreachable.
  An unregistered source or unaccepted class is a separately counted fallback,
  not an incomplete mapping accepted for a declared source/class.
- Source identity survives retries/fanout/queues/detached delivery. A forced
  cache-fill read retains its local read intent without changing business
  identity. Resolve and retain local classification per node admission/call;
  parent pool release must never observe a downstream-overwritten global field.
  Profile/model edits apply to later ingress requests; existing requests retain
  their coherent model revision through child calls, queueing and completion.
  Queue acknowledgement buffers and bounded stream partition rings retain
  source identity, incoming class and a shared immutable model-revision
  reference alongside the key; detached emission restores those fields.
  Per-call admission/release state includes `fromPrimary` and applies with an
  operation model or a non-legacy cache policy, fixing M-01 even without a
  profile. With neither opt-in, existing request fields and RNG draws remain
  unchanged.
  Legacy live-config behavior stays unchanged.
- Known means replace full own-service work, including overlapping intrinsic
  index/range work; lock/queue/network/durability/downstream costs remain separate.
  `meanMs: null` requires `fallback: configured-base`: use configured service
  mean/CV plus existing intrinsic work, with an uncalibrated reason/count;
  never draw an implicit zero. With a numeric mean, omitted/null CV uses the
  configured numeric CV, labeled assumed Gamma spread. Resolve those numeric
  fallbacks once per admission and retain them through queueing/completion.
  CV metadata is inactive when the mean is null. Unassigned clients, cron and
  other unattributed origins use configured-base fallback without inventing an
  operation; classification follows legacy behavior unless managed-cache
  per-call semantics already apply. Registered-source fallback retains its
  incoming call class rather than drawing a contradictory store class.
  Inspectors identify active assignments: overridden service mean/read-fraction
  controls are disabled or explicitly marked inactive, configured fallback
  controls stay editable, and effective CV provenance is visible.

**Proposed validation bounds:** 16 mixes, 16 profiles, 32 business-operation IDs,
32 operations per profile/128 total, 200 total assignments and 64 selectors per
assignment; 32 KiB serialized model block. IDs are at most 64 UTF-8 bytes,
source/revision 160, context 512 and source URL 2,048. Reject malformed Unicode,
duplicate/ambiguous IDs/selectors, dangling references, unknown properties,
unsupported kinds/versions, nonfinite or nonpositive weights and nonfinite
sums. Supported own means are 0..86,400,000 ms and CV 0..10: implementation
bounds, not hardware/provider limits. Explicit zero work is deterministic;
zero-work CV is zero/omitted. Unknown is null, not zero. Source URLs, when present, are absolute HTTPS without
credentials and are stored verbatim, not fetched or treated as proof.

**Version and persistence guards:** model-free encodings stay byte-identical
`d3`. Model-bearing shares use `d4`: distinct raw/deflate framing flags (2/3,
versus legacy 0/1) around
length-delimited unchanged d3 base bytes and a schema-versioned model block.
The same generation dispatch applies to encrypted stored-share bytes, which
have no fragment prefix; old readers reject flags 2/3 rather than misparse them.
The d3 base regenerates node IDs. `packOperationModel(model, originalTopology)`
therefore writes assignment node indices in the exact base packing order;
`unpackOperationModel(block, decodedBase)` bounds-checks and remaps them to
decoded IDs before shared validation. JSON formats retain actual node IDs.
Decode the exact base slice; reject malformed lengths, unknown block versions,
trailing data and decompression overflow as a whole, without partial retention.
No new scalar-mask or edge-flag bits are added.
Engine clone/export and replay-link paths retain cloned operation models.

Emit `.breakscale` v1 and the existing clipboard marker unchanged without a
model; model-bearing data uses file v2 and a clipboard v2 envelope containing
`subgraph: { nodes, edges, operationModel }`, with no root nodes/edges. A marker
alone is insufficient: old clipboard readers ignore it, but reject this shape.
New readers support v1/v2 and reject future versions.
Partial model-backed clipboard copies must retain all references or fail with
an explicit explanation; never silently strip a profile. Model-only history
changes participate in equality and Undo.
Delete/unsupported-kind retype atomically prune affected assignments. Duplicate
and paste remap assignments to minted node IDs, retaining required definitions.
Paste deduplicates exactly identical definitions; incompatible ID collisions or
validation/cap overflow refuse the entire paste with an explanation, never a
partial mutation or implicit renaming.

Model-bearing shelves/sessions use separate versioned v2 keys; preserve legacy
v1 data rather than migrate destructively or let old readers strip new fields.
Before adoption, model-free sessions keep their existing v1 path. Once adopted,
all later sessions, including model-free presets/model removal, write a v2
envelope; v1 remains a fallback snapshot, not a competing active session.
The envelope records active revision/writer and the last observed v1 fingerprint.
Cross-tab guards compare both raw keys and revision stamps: a changed legacy
snapshot or competing writer requires explicit recovery, while an unchanged
fallback does not create a normal reload conflict.
The shelf exposes at most 20 logical designs across both stores with existing
exact-name semantics. A v2 replacement/tombstone records the superseded v1
fingerprint; unchanged superseded rows do not duplicate or resurrect, but a
conflicting legacy edit requires recovery. Cap checks precede atomic writes.
Backups with any v2 state emit outer version 2, rejected by old version-1
readers; purely legacy backups stay version 1. Restoring v1 in the new app
explicitly reconciles/clears superseded v2 state after confirmation rather than
leaving a hidden active session. Outer storage version is independent of the
operation-model version, permitting later supported model extensions.
Preserve
malformed/future roots verbatim and refuse writes instead of treating them as
empty. Conflicting retained sessions require an explicit recovery choice, not a
success-shaped fallback. MCP widget storage interception/compact export and
WebView storage bridges support v2 envelopes and preserve model data.
Model controls are unavailable in scored challenges until a separately reviewed
allowance exists. Challenge conformance, attempts and file/clipboard entry
boundaries exclude models from both live topology and judge input; importing a
model-bearing design requires leaving the challenge explicitly. No live-versus-
judged model stripping divergence or locked-field bypass is permitted.

**Evidence gate:** baseline share benchmark covers 27 curated presets (largest
observed full URL 1,524 characters), not all 51 application examples. Preserve
that sub-2,000-character corpus and add lean enriched fixtures, precise fractional
round trips, high-entropy oversized opt-ins and explicit file-export fallback.
Keep file, clipboard, shelf/session, backup, history and MCP validators aligned.
Include custom-ID and reordered-node wire fixtures, out-of-range indices,
encrypted stored shares/replays, nested clipboard rejection by the legacy
reader, atomic delete/duplicate/paste, managed-cache M-01 without profiles,
buffered async identity, dual-key supersession/cross-tab conflict, backup
version refusal and challenge live/judge equivalence.
Proposed schema review precedes code/controls; actual implementation requires
another Carbon gate.

**Archive follow-up evidence:** AWS Flexible Retrieval publishes typical
expedited 1–5 minutes, standard 3–5 hours and bulk 5–12 hours; Deep Archive
publishes within-12-hour/48-hour statements. None is an arithmetic mean or a
universal guarantee. Restore acceptance is separate from availability and
temporary-copy expiry. Google Archive and Glacier Instant Retrieval differ.
2A.2 must explicitly opt into a Glacier-like lifecycle with configurable,
assumption-labeled delay/TTL and object/version tests, retaining the legacy
2,800 ms synchronous model when unopted.
Primary references:
[OpenTelemetry database metrics](https://opentelemetry.io/docs/specs/semconv/db/database-metrics/),
[NIST Gamma distribution](https://www.itl.nist.gov/div898/handbook/apr/section1/apr165.htm),
[S3 RestoreObject](https://docs.aws.amazon.com/AmazonS3/latest/API/API_RestoreObject.html),
[S3 retrieval options](https://docs.aws.amazon.com/AmazonS3/latest/userguide/restoring-objects-retrieval-options.html),
[Google storage classes](https://docs.cloud.google.com/storage/docs/storage-classes).
Observed 2026-11-26; these are rolling primary references, not newly measured
performance defaults.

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

Each phase receives one independent Carbon technical review and, for implemented
user-facing changes, a personal hands-on product pass, one bounded accepted-fix
batch and focused confirmation including repeated failing interactions. A genuinely new material
finding can reopen its affected criterion; cosmetic preferences do not create
an infinite loop. Stop at a concrete unresolved permission/provider/model
gate, preserve the checkpoint and report it plainly.

The previous unconfirmed Astra reviewer blocker was removed by explicit user
direction. Proceed in finite phases with Carbon gates; do not treat plan approval
as approval of runtime or unimplemented later phases.
