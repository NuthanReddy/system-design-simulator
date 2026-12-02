# Phase-0 audit, evidence and findings ledger

## Provenance and boundaries

Three independent runtime agents performed bounded read-only source audits:
presentation taxonomy, model/resource fidelity, and seven representative
scenario families. The scenario auditor made one bounded follow-up pass to
distinguish incumbent manual-fault tests from missing integrated chaos cases.
They did not run suites, edit source, certify the UI or validate all 82 problems.
This is not a full Impeccable critique/heuristic score or production assessment.

Public `main`/Pages remains
`5309508db0d60a969e1455e0eb1c858e5b8f62eb`. The inspected working tree's
**unreleased** runtime is now local checkpoint
`9103c2f5687a4da9b9913fcf790c891b17b97ca6`. Source line references describe
that tree and may move with formatting. Checks executed by the integrating
session below are separate from source-audit evidence.

The incumbent visual system is the authority. Impeccable distill/critique
guidance informed Operate-mode planning: preserve task completion, meaningful
hierarchy, accessibility and real functionality. No redesign or kind removal
is justified by these audits.

[IMPLEMENTATION-ROADMAP.md](IMPLEMENTATION-ROADMAP.md) defines finite phases,
acceptance criteria and review gates. The user subsequently directed
**"ignore astra 6.1 just use gemini carbon"**: Carbon is now the sole reviewer.
The previous second-model blocker is removed, not an executed Astra review.

## A. Component inventory and presentation audit

The primary simulator has **33 NodeKinds**, plus separate Note/Section
annotations (`src/sim/types.ts:1-34`, `src/clipboard.ts:23-56`).
The learning workbench's catalog is a different model and picker
(`learning/ui/play/inspector.js:1-14,40-130`); its catalog size is not added to
the primary kind count.

The following is a presentation proposal, not a kind/schema migration.
Every row retains its existing behavior, glyph, searchability and editing.

| Proposed discoverability tier        | Retained kinds                                                                                               | Disposition                                                                           |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------- |
| Common/task-relevant building blocks | client, lb, service, cache, db, queue, worker, replica, shard, autoscaler, cdn, ratelimiter, breaker, region | Keep; choose a small initial common subset, not fourteen mandatory prominent buttons. |
| Specialized stores                   | objectstore, searchindex, timeseriesdb, graphdb, coldstorage, vectordb, writebehind                          | Group, never replace with a generic store.                                            |
| Messaging and jobs                   | streambroker, pubsub, websocket, retryqueue, lambda, cron, transcoder                                        | Group, retain every distinct behavior.                                                |
| Traffic and resilience               | edgecompute, apigateway, sidecar, bulkhead, loadshedder                                                      | Group and preserve task-specific discovery.                                           |
| Preset-only replacements             | None                                                                                                         | A composed example does not replace a component.                                      |
| Advanced-only kinds                  | None                                                                                                         | Advanced hides secondary settings, not the existence of a distinct kind.              |
| Deprecated kinds                     | None                                                                                                         | No behavior-identical pair and compatible migration were established.                 |

Existing six-domain grouping is in `src/components/nodeVisuals.ts:507-554`;
search already uses names, hints and group titles
(`src/components/Palette.tsx:117-153,505+`). Preserve useful search aliases,
keyboard behavior and annotations.

### Inspector disclosure contract

`src/components/Inspector.tsx:158-406,650-675,3661-3820` already filters
fields by kind and conditional behavior. Keep identity, current observations,
principal role/capacity and task-relevant controls visible. Put secondary
tuning behind accessible Advanced disclosure, not every number indiscriminately.

All hidden defaults remain active. Collapse, selection, undo, save and share
must not reset values. A collapsed summary exposes customized or materially
unsafe/surprising state. Effective semantics matter: absent placement differs
from Region 0; explicit zero link delay can replace an inherited nonzero
profile; a legacy cache differs from an opt-in policy.
Challenge `lockedFields` and `lockNote` also remain discoverable when collapsed,
even for default-valued locks. Preserve disabled editing and workspace
enforcement; test these separately from nondefault-value summaries.

Network node and edge disclosures need different summaries
(`src/components/NetworkControls.tsx:81-210`). The chaos workbench must keep
activation, hypothesis, targets, active phase, stop/restore and measured
outcomes prominent while disclosing detailed timing. The proposed prominence
set is a testable design choice, not a measured usage ranking.

### Presentation findings

| ID   | Priority/type                 | Finding and acceptance                                                                                                                                                                                   | Disposition                                             |
| ---- | ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| P-01 | High compatibility constraint | Grouping must not remove/remap kinds. Add/search/clipboard/file/share all 33 plus annotations.                                                                                                           | Accepted phase-1 gate; no deprecation proposed.         |
| P-02 | High visibility constraint    | Collapsed Advanced must reveal active nondefault/unsafe state and challenge locks, including default-valued locks. Preserve effective defaults; test optional/legacy/zero and challenge-workspace cases. | Accepted phase-1 gate.                                  |
| P-03 | Medium discoverability        | Existing domain grouping/search can support fewer initial decisions without losing entries. Test name/alias discovery and keyboard access.                                                               | Proposed phase 1; not a redesign.                       |
| P-04 | Medium disclosure             | Per-kind essential maps must preserve current applicability/conditional rules. Core tasks should not require Advanced.                                                                                   | Proposed phase 1.                                       |
| P-05 | Medium network semantics      | Summarize placement, directional overrides, loss and observed paths separately; do not make configured effects appear absent.                                                                            | Proposed phase 1.                                       |
| P-06 | Medium unreleased surface     | Preserve chaos settings/report during disclosure; verify persistence and no auto-start before calling it established UI.                                                                                 | Local evidence below; public/review gate still blocked. |
| P-07 | Low scope boundary            | Do not apply a 33-kind primary taxonomy to the learning engine's separate catalog or infer semantic parity.                                                                                              | Accepted invariant across phases.                       |

## B. Model, defaults and resource audit

All numerical defaults below are source-audited educational assumptions, not
recommendations, vendor benchmarks or calibrated hardware capacities.

| Model family        | Existing boundary/default and source                                                                                                                                                                           | Evidence status                                                             |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Event timing        | Node-own `serviceMs` mean with gamma `serviceCv`, plus separate waits/specialized terms (`src/sim/types.ts:80-83`, `random.ts:39-56`, `engine.ts:4030-4059`).                                                  | Illustrative unless user calibrated; no per-operation provenance contract.  |
| SQL/replica/shard   | Generic read/write classification, 30 ms base, 15 ms concurrent-writer lock term; replica pools and shard slots (`presets.ts:102-120,145-169`, `behaviour-store.ts:405-430`, `behaviour-data.ts:169-190`).     | Illustrative; not product/query-specific.                                   |
| Cache/CDN           | Cache 3 ms, legacy 80% hit input; opt-in keyed policy/version model and separate CDN hit/miss hop (`presets.ts:93-104,174-185`, `behaviour-cache.ts:145-160,193-230`).                                         | Illustrative timings; actual policy effects modeled.                        |
| Search/time series  | Search 8 ms base, 60 ms index-write term, 1.5 s visibility lag; time-series append 1.5 ms, range term 120 ms (`presets.ts:302-334`, `behaviour-store.ts:490-536,589-612`).                                     | Illustrative, incomplete operation distinction.                             |
| Graph/vector        | Graph 6 ms base with depth/fanout formula; vector 0.5 ms base with index/recall multiplier (`presets.ts:335-347,369-386`, `behaviour-store.ts:645-665,701-721`).                                               | Illustrative formulas, not universal algorithms.                            |
| Object/archive      | Object 90 ms, eight fixed token buckets, 150 RPS per bucket; archive synchronous 2.8 s work and 24 slots (`presets.ts:280-299,350-366`, `behaviour-store.ts:50-68,112-170`).                                   | Illustrative; not byte transfer or real asynchronous restore lifecycle.     |
| Stream/pubsub/queue | Producer ack and detached partition/group delivery, retention, fanout and buffered work (`presets.ts:387-410,516-530`, `behaviour-messaging.ts:69-94`).                                                        | Illustrative; acknowledgment is not universal durable commit.               |
| WebSocket           | 5 ms handshake; 400 held connections per instance for 30 s (`presets.ts:412-429`, `behaviour-messaging.ts:474-485,552-579`).                                                                                   | Real modeled occupancy, illustrative limits; not a Linux capacity estimate. |
| Bulkhead/autoscaler | Eight outstanding calls and optional acquisition queue; generic cooldown 3 s/warmup 4 s (`presets.ts:220-257,500-514`, `behaviour-resilience.ts:109-175`, `behaviour-control.ts:156-186`).                     | Logical permits/controller, not physical sockets or Kubernetes HPA.         |
| Other kinds         | Client/LB/service/worker/gateway/sidecar/lambda/transcoder/edge own-work/slots; limiter/breaker/shedder/cron admission/control (`presets.ts:56-145,435-494,531-566,585-605`).                                  | Generic illustrative model boundaries, not product measurements.            |
| Geography           | Directed crossings with 0.5/2/80 ms same-zone/inter-zone/cross-region examples (`src/sim/network.ts:3-45`).                                                                                                    | Explicitly illustrative one-way delays, not measured regional RTT.          |
| Learning engine     | Aggregate catalog RPS and p50/p99, queue/region RTT/write terms; e.g. SQL 2/15 ms and object first-byte 30/150 ms (`learning/sim/route.js:23-40`, `flow.js:625-648`, `catalog/elements.json:641-652,904-909`). | Approximate aggregate estimates, not primary mean/CV samples.               |

Paths abbreviated to bare filenames in this table are under `src/sim/`.

### Model findings and proposed reproductions

These are source-inspection candidates/gaps, not newly reproduced test
results. A focused reproduction must confirm each defect before changing
behavior; new requested models are features, not pre-existing regressions.

| ID   | Priority/type             | Source-grounded finding                                                                                                                                                                                                                                                                                                             | Acceptance/disposition                                                                                                                                              |
| ---- | ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M-01 | P1 defect candidate       | Operation classification can disagree: cache classifies once and `markWrite` preserves it, but replica/search/time-series local draws can control routing/surcharges while later hooks read `req.isWrite` (`behaviour-cache.ts:154-159`, `engine.ts:5410-5418`, `behaviour-data.ts:169-183`, `behaviour-store.ts:523-530,599-610`). | Reproduce opposite local fractions after classified read/write; define business-to-dependency mapping, then align routing/work/counters. Pending phase-2 gate.      |
| M-02 | P1 defect candidate       | WebSocket expiries append and prune from the head, potentially retaining a later shorter-lived connection after a live duration edit (`behaviour-messaging.ts:487-525,564-573`).                                                                                                                                                    | Long connection, shorten lifetime, admit short connection; its expiry must release capacity/projected stats independently. Pending focused reproduction after gate. |
| M-03 | P1 profile feature gap    | Generic mean/CV and deterministic specialized terms lack per-operation provenance/boundaries (`engine.ts:4030-4059`, `behaviour-store.ts:523-530,603-610,660-665,714-721`).                                                                                                                                                         | Seeded illustrative 80/15/5 mix of 1/4/100 ms classes preserves frequencies/variance/identity; profile replaces relevant legacy surcharge exactly once. Phase 2A.   |
| M-04 | P1 resource feature gap   | Request slots, held connections and outstanding calls are not FD/host/tuple/conntrack/CPU/RAM/bandwidth budgets (`types.ts:51-58`, `behaviour-messaging.ts:529-573`, `behaviour-resilience.ts:109-160`).                                                                                                                            | Independently exhaust/release scoped budgets with correct failure evidence. Phase 2B.                                                                               |
| M-05 | P1 Kubernetes feature gap | Generic warmup/downscale has no scheduler or Running/Ready endpoint lifecycle (`behaviour-control.ts:150-168,220-245`).                                                                                                                                                                                                             | Pending requests, unready routing exclusion, independent readiness versus HPA cadence. Phase 2C.                                                                    |
| M-06 | P2 object-model limit     | Fixed hash-bucket limiter is not adaptive S3 prefixes or operation/byte transfer (`behaviour-store.ts:50-68,112-148`).                                                                                                                                                                                                              | Keep legacy illustrative mode; opt-in GET/PUT/size distinction and explicit boundaries. Phase 2A.                                                                   |
| M-07 | P2 archive-model limit    | A synchronous 2.8 s job is not restore acceptance/pending availability/retrieval (`behaviour-store.ts:156-170`).                                                                                                                                                                                                                    | Acceptance can precede availability; read waits for modeled completion. Phase 2A.                                                                                   |
| M-08 | P2 algorithm-model limit  | Graph/vector formulas are not universal workload costs (`behaviour-store.ts:645-665,701-721`).                                                                                                                                                                                                                                      | Scenario/index/query parameters and provenance; unknown remains unknown. Phase 2A.                                                                                  |
| M-09 | P2 aggregate limitation   | Learning connection limits are warning estimates (10 per compute or 250 per serverless), not runtime acquisition pools (`learning/sim/validate.js:154-157`, `flow.js:39`).                                                                                                                                                          | Test/label warning-only behavior; any aggregate runtime pool has its own lifecycle tests. No cross-engine claim.                                                    |
| M-10 | P2 adapter boundary       | Percentiles and aggregate RTT cannot silently become event means/own-work (`learning/sim/route.js:27-40`, `flow.js:625-648`, `src/sim/network.ts:20-45`).                                                                                                                                                                           | Own-work/network/durability each counted once; percentile-only sources do not populate unknown means. Phase 2A.                                                     |
| M-11 | P2 Kubernetes feature gap | Probes, voluntary eviction/PDB, crashes, policy enforcement and storage persistence need distinct transitions (`behaviour-control.ts:156-168,220-245`).                                                                                                                                                                             | Readiness removes routing, liveness restarts; PDB does not block crashes; model only supported enforced policy/persistence. Phase 2C.                               |

**M-01 compatibility guard:** first reproduce the candidate and define
business-to-dependency mapping. Unopted legacy designs preserve exact existing
admission RNG draws, routing and surcharges, including unconditional draws;
changed classification applies only to managed-cache/profile opt-ins. New
operation semantics must not silently shift old seeded challenges or links.

**Resource representation prerequisite:** Phase 2B proposes stable topology
host IDs and per-instance process/host assignments for shared budgets. Phase
2C adds explicit node-pool records and replica placement/readiness state,
using existing traffic kinds for workload and Service/Ingress presets and
non-traffic controller relationships. These are proposed schemas, not existing
features; visual Section annotations never supply host/cluster semantics.
Each 2A/2B/2C delivery must review structured wire/file versioning, legacy bytes,
share-length benchmarks, malformed inputs and MCP parity before implementation.

### Primary-source verification and unknowns

The model auditor directly checked these seven primary pages:

- [Linux listen(2)](https://man7.org/linux/man-pages/man2/listen.2.html)
- [Linux 6.12 IP sysctls](https://www.kernel.org/doc/html/v6.12/networking/ip-sysctl.html)
- [Kubernetes HPA](https://kubernetes.io/docs/concepts/workloads/autoscaling/horizontal-pod-autoscale/)
- [Kubernetes requests/limits](https://kubernetes.io/docs/concepts/configuration/manage-resources-containers/)
- [Kubernetes probes](https://kubernetes.io/docs/tasks/configure-pod-container/configure-liveness-readiness-startup-probes/)
- [Kubernetes disruptions/PDBs](https://kubernetes.io/docs/concepts/workloads/pods/disruptions/)
- [S3 performance guidance](https://docs.aws.amazon.com/AmazonS3/latest/userguide/optimizing-performance.html)

`somaxconn` 4096 since Linux 5.4 concerns the completed accept backlog, not
established server connections. Linux 6.12's 32768-60999 local port example is
editable and tuple-scoped, not a global server cap. HPA's documented 15 s
control interval and 5 min downscale stabilization are configurable controller
settings, not readiness delays. Requests schedule; CPU limits throttle and
memory exhaustion can OOM.

The supplied service/resource research was reused for PostgreSQL, MongoDB,
Cassandra, Redis, Glacier, Kafka and regional examples; these examples were not
independently reverified in this bounded audit. Query shape, hardware,
deployment, payload, consistency and measurement boundary remain unknown for
most repository defaults. No universal cross-product mean/ranking follows.

## C. Representative scenario coverage audit

This matrix separates existing tests/presets from integrated seeded
baseline/fault/remedy evidence. A bounded audit not verifying a case is not
proof that no such test exists elsewhere.

| Family               | Existing source evidence                                                                                                                                                                                                                                                                       | Integrated chaos gap / finite next assertion                                                                                                                                                                                                       |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| URL shortener/cache  | Cache suite asserts 64 filled keys, fewer than 160 cold DB completions, no further warm DB work and >0.99 hit rate; TTL, lag/staleness, write-back crash and cache/DB failure recovery (`src/sim/cache-policies.test.ts`; preset at `presets.ts:3778-3786`).                                   | Cache behavior is tested; URL creation/collision/redirect correctness is not established by these counters. S-01: representative fault/remedy only for signals actually modeled.                                                                   |
| Feed/fanout          | Learning `social-feed` and `central-traces.js` discuss bounded fanout/read-your-writes; generic routing/queue behavior exists.                                                                                                                                                                 | S-02: family-specific manual-fault and seeded remedy evidence unverified in this audit; measure backlog/amplification/degraded behavior in a chosen topology. Not a global absence claim.                                                          |
| Chat/WebSocket       | Discord preset (`presets.ts:4043-4044`), real held-connection component, fault eligibility/schedule sanitation (`instanceCrash.test.ts:255-276`).                                                                                                                                              | S-03: gateway disruption/reconnect/message guarantees need explicit signals; do not equate request capacity with message delivery. Family-specific runtime remedy unverified here.                                                                 |
| Checkout/idempotency | `duplicate.test.ts` asserts >900 duplicate-charge violations under duplicated delivery, zero with keys at charging component, and >900 with misplaced upstream keys; trace/replay cases. Checkout preset at `presets.ts:4036-4040`.                                                            | S-04: add bounded asymmetric reply-loss/duplicate experiment actions and a required zero-double-charge goal. Current four chaos kinds and p99/error verdicts do not establish this. Inventory reconciliation is not inferred.                      |
| Async/video          | Transcoder rendition bounds (`behaviour-resilience.bounds.test.ts:49-70`); exact acknowledged/actual write counts `[25,22]` and buffered crash loss (`oplog-writes.test.ts:88-118`); slow/recovery and lambda/archive effects (`slowFault.test.ts:134-205`); queue/worker preset descriptions. | S-05: verify accepted-work durability, modeled retry exhaustion/deadLetters, bounded backlog and recovery. Deterministic poison-payload identity is unsupported, not supplied by transient retry failures. Full video workflow remains unverified. |
| Rate limiter         | Rate-limited API topology (`presets.ts:1151-1168,3956-3960`); generic overload >0.5 errors, >0.9 utilization and goodput <= offered (`overload.test.ts:46-68`).                                                                                                                                | S-06: assert limiter-specific rate/burst and declared outage policy. Per-key/global fairness needs actual modeled evidence.                                                                                                                        |
| Multi-region         | Region readout/routing/default selection (`behaviour-control.region.test.ts:40-79`), network crossing/loss/deadline/cut/recovery tests; preset describes 5 s failover (`presets.ts:1395-1454,3995-4000`).                                                                                      | S-07: verify active-path outage, configured cutover and healthy alternate with a scenario deadline, then reviewed remedy. Zone outage/bound rejection is not failover/data replication proof.                                                      |

### Incumbent manual-fault evidence

- `instanceCrash.test.ts:73-160`: spare fleet loss <0.002, at most 12 crashed
  requests, only work on the failed instance lost; lines 214-240 check scheduled
  replay/link round trip.
- `slowFault.test.ts:134-171`: slowdown raises queue/p99 (over 3 times), healing
  restores queue/error/p50 bounds.
- `linkLoss.test.ts:84-120,156-181,234-263`: loss shares, total loss, deterministic
  replay, partition classification and only lossy LB branch affected.
- `oplog-writes.test.ts` distinguishes lost acknowledged, pending and landed
  writes; none automatically implies a complete video/checkout scenario.
- New `chaos.test.ts` covers seeded/frame-size lifecycle, baseline gating,
  exact phase outcomes, skip/no-sample semantics, owned abort/cleanup,
  domain bound, valid persistence/no-auto-start and reviewed spare rerun.
- New wire tests cover target remapping, deleted targets and invalid versions.
  Additional family assertions should reuse these, not restate them.

### Scenario acceptance limits

For S-01 through S-07 select one existing representative topology, viable
baseline, actual modeled fault, reviewed scenario-specific remedy, unchanged
experiment settings/seeds and recovery interval. Derive illustrative numerical
thresholds from that topology's authored load/goals. Document an absent
correctness signal rather than inventing a passing proxy.

The current chaos verdict measures completion errors and successful-call p99,
not correctness or durability. Required scenario goals must use actual
duplicate-charge, lost-acknowledged-write, stale-read or dead-letter counters
as applicable. A violated safety goal prevents overall pass; an absent required
signal produces unsupported/inconclusive, not passing. Clearly separate any
performance-only sub-result. Dead-letter acceptance depends on the declared
scenario budget/handling, not an assumed universal zero target.

Checkout's new reply-loss/duplication experiment actions must reuse actual link
behavior, record bounded seeded settings and preserve owned cleanup. Do not
assume those actions are already expressible by current chaos kinds or manual
schedules. Async/video initially claims retry-budget exhaustion and durability,
not unimplemented poison-message or full media correctness guarantees.

S-08 (comparison integration), S-09 (malformed/legacy/stale-target persistence)
and S-10 (representative public routes) are cross-cutting gates. Existing
manual-fault cases remain independent coverage; every one need not be
rewritten into the new lab.

The learning content runner's 82 passing first designs is aggregate-engine
content validation, not 82 new primary-engine chaos scenarios. Existing browser
coverage does not claim every practice path was clicked. Equal seeds after a
topology edit are not identical arrival/key/packet traces.

## D. Integrating-session local checkpoint evidence

These are execution results from this integrating session, not reruns by the
read-only auditors. Carbon inspected the smoke JSON/script and selected source;
it did not execute suites/builds, visually inspect the PNGs, fetch live Pages
or perform a full runtime checkpoint review.

The compiled Edge chaos smoke actually ran, with no page or same-site asset
errors. The unchanged example hypothesis was **2% completion errors / 200 ms
successful-call p99** before and after the reviewed spare:

| Observed phase | Before spare                    | After spare                  |
| -------------- | ------------------------------- | ---------------------------- |
| Baseline       | 0% errors, 10 ms p99, pass      | 0% errors, 10 ms p99, pass   |
| Fault 1        | 100% errors, no successes, fail | 0% errors, 10 ms p99, pass   |
| Fault 2        | 100% errors, no successes, fail | 1.1% errors, 10 ms p99, pass |
| Recovery       | Pass                            | Pass                         |

The residual 1.1% is visible; a spare does not preserve killed in-flight calls.
The smoke also observed zone outage failure despite two replicas, recovery,
abort restoration, shared config without auto-start and rejected whole-region
blast radius. These are local results, not public deployment or seven-family
coverage.

| ID   | Finding/result                                                                                           | Disposition                                                                                                                |
| ---- | -------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| V-01 | Visual inspection caught a flex child collapsing the outcome table although DOM text assertions passed.  | Fixed `flex-shrink: 0`; fresh compiled smoke passes actual table-height and mobile launcher/panel bounds assertions.       |
| V-02 | Full regression found five old 50-step/last-example expectations after appending the 51st chaos example. | Updated dependent counts/next-step fixture; final rerun passes all 3,528 tests across 204 files.                           |
| V-03 | Mechanical detector on new ChaosWorkbench returned `[]`.                                                 | Static check passed; not an overall accessibility or browser certificate.                                                  |
| V-04 | Production build, root/Worker typechecks, 190 focused tests and final full regression pass.              | Optional MCP typecheck also passes after frozen-lock dependency restore; no manifest changes or hosted service activation. |

Local run artifacts are retained with the session: `chaos-local/` screenshots/
JSON and `validation/` logs. They are not committed generated build output.

## E. Review and advancement ledger

| Gate                            | Actual status                                                                                                                                  | Consequence                                                                                               |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Three independent source audits | Complete, including bounded scenario follow-up.                                                                                                | Source evidence and limitations recorded above.                                                           |
| Carbon phase-0 review           | Completed using `gemini-4-carbon`; bounded confirmation resolves all eight documentation findings. Partial plan ready for attachment delivery. | Document review only, not runtime approval or a passed dual gate.                                         |
| Intended Astra6.1 review        | Not run; requirement removed by explicit user direction to use only Carbon.                                                                    | No second-model blocker remains. Independent Carbon runtime/phase gates still apply.                      |
| Carbon runtime entry review     | **Approved** through `a87a31c0516a4b9881d4a9e4672433ee72f43f10`; all six findings resolved in bounded confirmation.                            | Runtime entry gate cleared for Phase 1 only; later phases and deployment are not approved by this review. |
| Accepted fixes                  | Plan incorporates compatibility, provenance, scope and measurable acceptance constraints. Code candidates remain unreproduced/pending gate.    | A plan entry is not an implemented fix.                                                                   |
| Full simulator regression       | Final rerun: 3,528 pass across 204 files. Latest compiled chaos browser smoke also passes.                                                     | Test-environment canvas warnings remain; actual compiled-browser smoke reports zero page/asset errors.    |
| Public release                  | Unchanged at `5309508db0d60a969e1455e0eb1c858e5b8f62eb`.                                                                                       | No newly gated code deployed.                                                                             |

Verified runtime checkpoint: local-only commit
`9103c2f5687a4da9b9913fcf790c891b17b97ca6`. It has not been pushed or deployed.
Public main and its latest successful Pages workflow were checked after this
checkpoint and still identify the release recorded above. The working-branch
README and parity report explicitly distinguish the unreleased chaos work.

Partial Phase-0 publication means document attachments only. Do not push this
runtime branch or its ancestors to `main` before the final release gate:
the Pages workflow deploys every `main` push. No such gated push occurred.
Phase 1 entry must include Carbon's review of the existing runtime before
UI changes; this is no longer deferred to Phase 3.

### Carbon findings and dispositions

The following IDs map to the review's findings 1-8. Priorities are the
reviewer's labels; prospective plan risks are not proof of a runtime incident.

| ID   | Reported priority | Accepted correction / actual scope                                                                                                                                                                                           |
| ---- | ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| C-01 | Critical          | Explicit attachment-only publication boundary; no gated push occurred. Removed unreleased live example URL, corrected checkpoint wording and aligned the 27-example catalog.                                                 |
| C-02 | High              | Moved dual-model runtime checkpoint review to Phase 1 entry, before dependent UI/model edits. Current Carbon review remains document-only.                                                                                   |
| C-03 | High              | Added per-2A/2B/2C wire/file/MCP schema gate, scalar-mask/edge-flag bounds, legacy byte compatibility and 2,000-character benchmark/fallback requirements.                                                                   |
| C-04 | High              | Proposed explicit shared host/node-pool records and per-instance assignments; existing traffic kinds supply opt-in workloads/routing, never fake controller hops or simulated Section frames. Schema remains future work.    |
| C-05 | High              | Required model-specific safety goals and no false overall pass; explicit future reply-loss/duplication actions; scoped async work to modeled retry exhaustion/durability, not poison identity. No runtime extension claimed. |
| C-06 | Medium            | M-01 requires focused reproduction and opt-in classification; unopted legacy RNG draws, routing and surcharges remain exact.                                                                                                 |
| C-07 | Medium            | Default-valued challenge locks remain visible/enforced; Phase 4 explicitly includes retained webview build and MCP typecheck beyond Pages CI. Webview build was not executed in this checkpoint.                             |
| C-08 | Low-Medium        | Separated public/local SHAs, source-only review and integrating-session execution; refreshed final regression/smoke/MCP evidence and retained the blocked Astra gate.                                                        |

Carbon's single bounded confirmation marked **C-01 through C-08 resolved** with
no remaining concrete errors and recommended **phase0 partial plan ready**
for attachment-only delivery. It did not re-audit runtime, execute tests/builds,
inspect screenshots or perform network checks. The full initial independent
review is retained as session artifact `carbon-phase-zero-review-9103c2f.txt`.
The intended Astra6.1 review was never executed. Its requirement was later
removed explicitly by the user; historical C-01..C-08 decisions above reflect
the requirement in force at that review, not a current second-model blocker.

Phase 0 has the required sole-Carbon plan review. The finite implementation/
validation scope is in the roadmap; Phase 1 changes wait for the separate
Carbon runtime entry review and accepted fixes.

### Resumed retained-target evidence

`bun run build:webview` now passes on the unchanged runtime checkpoint.
The compile-time Caveat-font warning is resolved by the existing copy plugin:
the output font exists at `extension/media/fonts/Caveat/Caveat-latin.woff2`.
Generated assets are ignored. The large-chunk warning remains; a successful
build is not an executed VS Code webview integration test.

### M-02 deterministic reproduction

The reproduction worker confirmed the WebSocket-expiry defect through the
public `Engine.updateNodeConfig` live-edit path, not an internal mutation:
seed 7, one instance, capacity 2, accepted connections at 1,000/2,000 ms with
lifetimes 10,000/1,000 ms respectively. At 3,100 ms the expected occupancy is
one but observed occupancy is two. A 4,000 ms admission is refused despite the
expired short connection. At 11,000 ms both entries clear and admission recovers.
`src/sim/websocket-expiry.repro.test.ts` retains two passing characterization/
reference tests. These document the defect, not a fix; runtime remains unchanged.
The fix must handle non-monotonic admission-time expiries in both acquisition
and projected/tick metrics without changing existing connection lifetimes.

### M-01 deterministic reproduction

The operation worker confirmed disagreement for explicitly managed cache
requests (seed 7, 20 requests/s, 1,000 ms arrivals plus 1,000 ms drain, TTL 0,
opposing downstream fractions). Replica writes expected 17 completed/0 queued
but observed 8/9; reads expected 17/0 but observed 4/13. Search write/read work
expected 8/1 ms but observed 1/8 ms; time-series append/query expected 1/12 ms
but observed 12/1 ms. Legacy per-store draws remain intentional and exact;
write-policy-only configurations still use legacy read semantics.
`src/sim/operation-identity.repro.test.ts` contains 21 passing characterization
cases, not a fix. The worker ran those with existing cache/seed selectors
(41 tests passed). Any fix must constrain changed decisions to classified
managed requests while preserving random-number consumption and legacy behavior.

### Carbon runtime findings and local corrections

The separate runtime reviewer inspected chaos checkpoint `9103c2f...`, not the
later phases, and returned **needs corrections**. The six accepted findings:

| ID   | Finding                                                                                                               | Local correction / evidence status                                                                                                                                   |
| ---- | --------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R-01 | Plain browser-session reload omitted persisted chaos settings; shared-hash reload masked it.                          | Session loader includes validated config; no-hash local-session regression passes and compiled smoke now explicitly covers plain reload.                             |
| R-02 | Ordinary chaos-only history edits skipped undo; no-op Start dirtied untouched shared designs.                         | Topology equality includes chaos settings; identical config updates do nothing. Undo/redo and untouched-share/session regressions pass.                              |
| R-03 | Invalid numeric drafts could run stale settings or wedge Start after blur; percentages exposed floating artifacts.    | Independent draft-invalid state, explicit minima/cross-field validation, blur/Escape recovery and stable percentage display. Worker reports 35 focused tests passed. |
| R-04 | Live node/traffic edits contaminated active experiments.                                                              | Changed node config aborts before mutation and restores owned faults; true no-ops do not abort. Targeted engine regressions pass.                                    |
| R-05 | Undoing manual overrides could persist expired experiment-owned faults.                                               | BEFORE captures ignore still-owned fault identities/cut versions while preserving manual replacements. Node/edge ownership regressions pass.                         |
| R-06 | Menu/shortcut/manual/incidents/tour/task panels could overlap chaos; invalid topology prevented closing the launcher. | Shared manual toggle, incident/chaos exclusivity, tour/task suppression and close-safe launcher. Menu/shortcut/incomplete-topology regressions pass.                 |

Two independent implementation workers owned engine/fault-undo and form-control
fixes; this session integrated shell/history/persistence and tests. The combined
focused run passes 147 tests across eight matched files; root typecheck passes.
Production build and MCP typecheck pass. The updated compiled Edge smoke passes
plain no-hash session reload, share reload without auto-start, before/after
spare, owned abort, zone outage/recovery, bounds and mobile checks with zero
page/asset errors (`chaos-carbon-fixes/chaos-smoke-results.json`). Final full
regression passes **207 files / 3,584 tests**. Carbon's bounded confirmation
resolved R-01..R-06 with zero residual correctness findings and approved entry
to Phase 1. No checkpoint deployment occurred.

### Carbon Phase-1 findings and corrections

The independent `gemini-4-carbon` review returned **HOLD / CHANGES REQUIRED**.
Accepted source corrections are local; bounded confirmation remains required,
including the materially expanded native gallery scope.

| ID    | Finding                                                                                                | Local correction and evidence                                                                                                                                                                                         |
| ----- | ------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1-01 | Fractional database billing counts crashed render; item-size input step mismatched defaults.           | Safe-integer count validation, 0.001-KB item step, invalid-draft quote suppression and recovery; focused UI/model tests pass.                                                                                         |
| P1-02 | Copying over shared/preset/challenge views lost the actual own design; borrowed route tokens survived. | Resolve/back up actual own session or valid challenge aside; seed Undo/Redo with it, block full/failed shelf writes and remove share/legacy preset tokens. Protected copy, Undo/Redo/reload and challenge tests pass. |
| P1-03 | Fleet 1000 exceeded engine ceiling 512; label still claimed six instances after edits.                 | Maximum 512 and count-independent label; invalid fleet and changed-count/cost/graph tests pass.                                                                                                                       |
| P1-04 | Relative Practice href could drop the Pages repository base.                                           | Explicit configured BASE_URL, with no-trailing-slash-page regression.                                                                                                                                                 |
| P1-05 | Derived rates/percentages exposed floating artifacts or step mismatches.                               | Four-decimal authored/derived display and compatible steps; 100-RPS/57% and 10.5-creation-rate regressions pass.                                                                                                      |
| P1-06 | Hidden presentation keys and simulation loop continued in the catalog.                                 | Disable catalog key listeners and RAF progression, preserve run preference, leave presentation on copy; clock/presentation regressions pass.                                                                          |
| P1-07 | Build-generated learning date drift was unrelated to the phase.                                        | Removed only owned March22 sitemap/manifest entries and generated HTML after the integrated build. Recheck after any necessary rebuild.                                                                               |
| P1-08 | Compiled direct-catalog boot left header observers bound to absent DOM and covered palette controls.   | Rebind header measurement/fit on workspace mount/remount; geometry regression and compiled confirmation pass.                                                                                                         |
| P1-09 | URL template 24h TTL violated existing saved-topology 120s validation bound.                           | Use 120,000ms without expanding the wire format; fresh own/share/preset copy reload regressions pass.                                                                                                                 |

After source corrections, root full regression passes **212 files / 3,671 tests**.
Compiled confirmation has zero page/asset errors and preserves the real editable
copy through Back, fresh own reload, Undo and the prior-design shelf. The observed
10s shortener run (10 creation / 990 resolution RPS) reports 20ms p99, 1k/s
goodput, 0% failing and 0/s lost; performance-only evidence, not a unique-code or
acknowledged-write durability proof. Native 82/93 graph loading, personal-context
editing, real source-browser day/backup/quota/Practice-isolation and shared quote
adapter pass nine tests; integrated build passes. The baseline compiled
desktop/mobile run passed 26 checks, and the authored-clarification disclosure
passed two further targeted checks. Native quotes require explicit physical
hosting assumptions. Nothing in this batch is deployed.

### Native-gallery Carbon confirmation and accepted batch

Carbon confirmed the original root corrections and authored-clarification
disclosure, but retained **HOLD** for the following native-gallery findings.
Baseline verification is not approval of the subsequent correction batch.

| ID    | Finding                                                                                                                                  | Accepted correction plan at batch kickoff                                                                                                                                                                                                                                   |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| N1-01 | Successful served-volume weighting was labeled elapsed-time weighting; the modeled p99 aggregate was presented as a day-wide percentile. | Accepted. Correct labels, uneven-load interpretation and zero-sample inconclusive state are in the native worker's UI/test batch. Canonical scoring stays unchanged.                                                                                                        |
| N1-02 | Raw personal context could disagree with engine normalization or persist malformed mix, region, notes and event data.                    | Accepted. Validate and consistently normalize before persistence, retain valid small shares and untouched metadata, and refuse invalid drafts without replacing the copy.                                                                                                   |
| N1-03 | Common workload, operation deadlines and physical retail assumptions required raw JSON.                                                  | Accepted. Compact labeled controls are in progress; Advanced retains the full schema and unsupported/unknown assumptions remain explicit.                                                                                                                                   |
| N1-04 | Inspection exposed serialized graphs instead of the existing native diagram/settings presentation.                                       | Accepted. Reuse the readonly editorial presentation after spoiler consent, keep raw details and distinguish authored expectations from observed results.                                                                                                                    |
| N1-05 | Graph/context edits and reset left old trial results visible, while result clearing erased the import-normalization notice.              | Accepted. Invalidate changed-design results and separate notices/export output from trial output.                                                                                                                                                                           |
| N1-06 | Automatic snapshots accumulated without bounds, eventually obstructing safe navigation at quota.                                         | Latest 20 distinct backups, timestamp-insensitive consecutive deduplication and old-history compaction implemented. Five focused tests and scoped lint pass; quota/malformed-record failures retain existing storage. UI policy wording and final confirmation remain open. |
| N1-07 | Generated source-date drift, local hook cache and line-ending hygiene needed an explicit disposition.                                    | Recheck after the final build; remove only owned generated date entries/files and hook cache, normalize the intended changed file, and retain portable reproducible smoke commands.                                                                                         |

**Completed accepted batch:** all seven corrections are implemented locally.
Twenty focused native tests (including the five bounded-backup cases),
integrated typecheck/production build and full lint pass. Existing current-root
webview compilation also passes; host UI is not thereby verified.

The compiled desktop/390px run confirms all 32 actual UI/state checks with zero
page/asset errors. Two synthetic-reference checks initially failed because the
fixture did not reach loaded content; the first harness correction removed
opaque-document storage errors but incorrectly required the JS fallback module.
The final isolated fixture intercepts the primary JSON or fallback module with
service workers blocked only in that synthetic context. Its targeted desktop
and mobile checks pass with zero errors and no canonical mutation. No additional
visual polishing or application-code changes were made for the fixture.
Session evidence: `native-designs-phase-one/accepted-confirmation/acceptance.json`
and `native-designs-phase-one/synthetic-confirmation/acceptance.json`.

Owned March22 source-date entries/HTML and local generated hook cache were
removed after the final build; only intended native line endings were normalized.
Portable smoke commands retain reproducible behavior without personal paths.
**Carbon final disposition: PASS.** The sole `gemini-4-carbon` reviewer resolves
N1-01..07 and the previously confirmed root P1-01..09/clarifier, independently
reruns all 20 native tests and inspects both compiled reports. No remaining
consequential finding was identified in this bounded Phase-1 scope against
`a87a31c0516a4b9881d4a9e4672433ee72f43f10`. This permits Phase 2A, not deployment
or approval of later model phases. Existing M-01/M-02 characterization items
and the declared model/retail limits remain outstanding.

### Hands-on product gate: user-directed addition

The user subsequently requested **"review should interract with the product and
identify issues. not just a code review"**. The Phase-1 PASS above remains a
technical review; it is not evidence that Carbon personally drove the product.
The coordinator is commissioning a separate Carbon hands-on pass against the
compiled Phase-1 gallery at local commit
`9acaf2ba28914003feb3f35d3488c02056b64b4c`. Its disposition is pending; this
session is not duplicating that pass.

Subsequent implemented user-facing gates require Carbon to personally exercise
a compiled preview in a fresh disposable browser context, choose a realistic
journey, edit an input, test affected behavior/failure/recovery, and explore an
unprompted edge or misleading result. Record revision/route, actions,
expected/actual, impact and screenshot or visible measurement. Code concerns
are not reproduced defects. Accepted fixes remain open until Carbon repeats
the failing interaction. Browser inability means product sign-off is
unverified, not passed; an open product finding prevents deployment.
The current Phase-2A schema proposal is a design-only prerequisite and cannot
approve unimplemented product behavior.

### Phase-2A design prerequisite: HOLD and correction batch

Carbon reviewed the proposed contract against local HEAD
`9acaf2ba28914003feb3f35d3488c02056b64b4c`, not implemented UI behavior.
The verdict was **HOLD**. The roadmap now contains this bounded correction
batch; confirmation is pending and no Phase-2 runtime code is implemented.

| Finding | Verified concern                                                                                                                                        | Proposed correction / status                                                                                                                                                                            |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S2A-01  | d3 regenerates IDs; stored shares lack fragment generation prefixes; engine export/clone drops new model fields.                                        | Index-bound wire DTO, distinct d4 flags 2/3 for all byte paths, cloned export/replay preservation; custom-ID/reorder/stored-share tests required. Addressed in proposal, not verified in code.          |
| S2A-02  | Old clipboard readers ignore markers; graph edits can leave dangling references.                                                                        | Nested v2 envelope without root nodes/edges; atomic pruning/remapping and whole-paste refusal on incompatible IDs/caps. Addressed in proposal.                                                          |
| S2A-03  | Mandatory read/write selector pairs exclude single-class profiles; async buffers lose identity; units and managed-cache-only lease fix were incomplete. | Explicit accepted classes, complete source/class matrix, disclosed fallback, bounded async identity/revision retention, 1:1 component-request unit and managed-cache M-01 scope. Addressed in proposal. |
| S2A-04  | Switching keys can resurrect stale sessions; split shelves/backups and MCP widget can silently drop data.                                               | Post-adoption v2 authoritative sessions, dual-key stamps/conflict recovery, 20 logical exact-name shelf cap/supersession, guarded backups, widget/WebView preservation. Addressed in proposal.          |
| S2A-05  | Live challenge models can diverge from judged topology; null means/CV and overridden controls lack exact states.                                        | Challenge exclusion at all entry/conformance boundaries; explicit configured-base fallback and CV assumption; visible effective/overridden controls. Addressed in proposal.                             |

Carbon's bounded confirmation returns **PASS, design prerequisite only** and
resolves S2A-01..05 in the contract. No residual consequential contract
contradiction was identified. These are code-supported design concerns, not
browser-reproduced Phase-2 defects; confirmation does not close the later
technical or personally hands-on product gates. No Phase-2 runtime code was
part of this review. The original Learn UI slice is now the implementation
priority while independent model preparation continues.

### Original Learn redesign: baseline and separate gate

The user requested improved design; the coordinator narrowed the first original
interface slice to Learn entry, lesson entry/return and necessary shared chrome.
The integrator opened the actual compiled `learning/#/learn` route: 41 lessons
in illustrated chapter accordions/cards, no topic search. Fresh-context
1440x960 and 390x844 before images are retained in session evidence
`learn-redesign/before-desktop.png` and `before-mobile.png`.

The coordinator additionally reproduced a misleading browsing action:
"Explore the deeper lessons" launches Consistent hashing, while "Open track"
exposes the 13-lesson topic. The new navigator must distinguish topic browsing
from starting a named lesson. A focused worker is implementing the original
workspace slice; no completed redesign or product approval is claimed yet.
Carbon must personally find quorum without knowing its track, start a lesson,
return/resume and investigate usability edges on the corrected compiled UI.
The earlier technical/gallery gates do not cover this new surface. Remaining
inherited surfaces will be identified explicitly.

The subsequent merge direction extends this implementation to a single
Simulator workspace with guided Practice and ungraded Experiment modes.
Native and Root UI workers now have disjoint implementation ownership and
share the original navigation/theme contract. Exact native personal-copy and
return-to-practice behavior, legacy aliases, no-auto-run entry and mobile
switching remain unverified until the combined compiled journey and Carbon
personal pass. No hollow dual-app chooser or visual-only merge is acceptable.

The fresh-context baseline also observed competing product identities
("System Design Lab" in the native shell versus "System Design Simulator" on
the Root canvas). Native navigation exposes activity tabs; Root's Menu instead
offers a generic "Learn and practise interviews" link to the learning home.
The Root canvas uses its custom renderer, not React Flow; an initial generic
renderer selector timed out and was corrected to actual observed toolbar
controls. These observations inform unification, not a claimed rendering
defect. Session evidence is `learn-redesign/journey-before/`.

### Organization scope update and immediate-event acceptance inputs

Examples inside Simulator is now the sole catalog for reusable architectures
and variants; the outgoing Use-case designs destination must be removed with
safe legacy aliases. Learn remains distinct; guided Practice and ungraded
experimentation share the actual Simulator workspace.

The user suspended financial budgeting after the earlier challenge-budget
request. Both UI workers were redirected to stop cap/quote/estimator/debrief
work. Preserve research, saved metadata and historical scores; new active
flows must not hide a cost-dependent verdict. A new explicit non-budget
assessment must not overwrite incompatible legacy scores. There is no
replacement budget plan or budget-specific product gate.

The coordinator personally verified the deployed native Sandbox's exact
36-event/eight-group deck, 600 read/100 write peak controls, 16 additional
operation sliders, Evening peak and 70/30/0/0 audience split. This is
pre-existing UI evidence, not proof that every named effect is modeled.
Read-only native-handler and event-engine boundary audits are checking
behavior rather than reconstructing the catalog.

| Finding | Evidence and impact | Required correction / status |
| --- | --- | --- |
| I-01 | Coordinator clicked Database failover before Run: no visible acknowledgment; the event appeared only after starting. | Distinguish queued-for-start from fired-now; never silently auto-run/reset. Open. |
| I-02 | During that failover the SQL-backed starter served zero of 238/s while showing "p99 0 ms." | No successful samples means unavailable latency; verify visible recovery. Open. |
| I-03 | Coordinator reports Metrics explosion maps only to `nodeCostMul`, not telemetry usage/cardinality. | Add appropriate usage counters/effect or explicitly scope as unmodeled; no dollar-budget revival. Open, source/behavior audit pending. |
| I-04 | Root's four scheduled instance/zone/region/partition kinds are not the immediate 36-event deck. | Preserve separate actions/runtime applicability; targetless events are not exercised. Open. |

Viral spike was personally exercised during a running native sandbox: visible
demand rose from 81 to 195/s over the observed interval with an event banner.
That confirms this onset, not the full deck's recovery/replay or all-case
coverage. Carbon must personally test the redesigned workload/incident flow
and repeat actionable failing interactions after fixes. The pinned 4173
baseline remains unchanged; no new product approval or deployment is claimed.

### Primary-only scope and actual-run evidence

The subsequent container/workload direction explicitly requires the primary
canvas/discrete-event runtime. The native 36-event deck is not primary support;
a proposed native core extension was stopped before any file changes. The
read-only primary audit found no general immediate API: `startChaos` resets
into a baseline/fault/recovery experiment; existing immediate node/edge fault
primitives need owned expiry and applicability before becoming the new deck.
Resource, telemetry, credential, DNS/TLS and operation-origin mechanisms remain
real gaps, not renamed generic-latency coverage.

The primary fleet/ASG has serving/pending instance capacity and delayed
warm-up, but not distinct Pods/worker nodes, readiness probes or rollout
budgets. A bounded semantic-zoom/pool UI slice may expose existing telemetry
without Kubernetes claims. The video fixture is total 150/s with percent
shares 60/30/7.8/2/0.2, yielding 90/45/11.7/3/0.3 per second; an audit's initial
250/s interpretation was explicitly corrected and must not inform code.

The new organizing journey is Goals → Design → measured Run → Brief, within
one workspace. Actual input/goal snapshots, logical-user timelines, scoped
correctness, p99 and observed recovery must drive summaries; no separate
Learning report, invented points or counterfactual guarantees. Preserve the
first result on edit/rerun and compare actual inputs/schedules, not seed alone.

Local `data-safety.ts` and the compact readout reuse the actual operation-log
checks, sample at five simulated seconds or explicit final/check boundaries,
and reject changed run ownership/clock rollback. They distinguish pending,
unmeasured/no-sample and partial coverage and use the actual eligible-read
denominator. Repository Vitest passes 69 targeted tests (six new policy/
epoch/actual-engine cases plus existing correctness tests); typecheck passes. Lint exits
zero with existing-source warnings, not a warning-free claim. An initial
`bun test` invocation produced two typed-array/NaN equality failures in legacy
tests; the repository's supported Vitest runner passes those unchanged tests.
App wiring and Carbon's personally observed violation/recovery/reset/end-brief
journey are still open; these unit results are not product approval.

The actual-engine safety case uses the existing seeded write-buffer crash
schedule and checks the live recorder: loss is observed, remains after
recovery, and reset yields no samples. Instrumented snapshots match the same
run without logging/sampling. First captured violation records retain real
request, node, time and reason for evidence drill-down.

The new primary traffic core reports steady/daily bell targets, additive
half-open scheduled surges, compiled seeded spikes and independent arrival
randomness, with 382 targeted tests and byte-identical legacy preset snapshots.
Coordinator validation combines those eight selectors with four actual-log
safety selectors: 451 tests and typecheck pass. This is not a personally
exercised Workload editor or complete 36-event deck.

The primary Engine also applies bounded manual extra-RPS surges at its current
clock to eligible captured sources and reports target/start/end or a rejection
reason. Initial input stays immutable and intervention journals survive in
the result evidence. Dynamic arrival-timer rearming cannot generally replay
by precompiling the same interval sum; a dynamic journal loader is absent,
so ordinary comparability is vetoed. Root UI and latest-initial-input
persistence are now locally wired; completed results and journals remain
in-tab, not restored after reload. Old topology shares omit profiles.

The coherent isolated build `D82371B4F6FAFCCCD0E7C529E388B670B6F19CCAC8F4D0BC2B5D097754CCDDE6`
serves both primary and Learn routes on 4191. Owner desktop/mobile interaction
evidence covers real-pointer Tour dismissal, natural completion, paused
400-to-700 target acknowledgement, early capture and retained first results.
This is owner evidence, not independent Carbon approval. The pinned 4173
compiled hash is unchanged.

Source audit after that build found an overly broad continuity rule:
`MeasuredRunRecorder.observeInputs` marked any manual traffic journal as a
design/goal edit, suppressing goal observations for a completed legitimate
incident run. The pending integration correction removes only that trigger;
actual design/profile edits remain invalidating, journals remain captured,
and manual runs remain non-comparable without dynamic replay. Four relevant
selectors (27 tests) and typecheck pass. The running review build is unchanged;
Carbon must personally check the corrected completed-incident interaction
after the post-review integration batch.

### Carbon hands-on D823 checkpoint: HOLD

The independent `gemini-4-carbon` reviewer personally operated the pinned
4191 build on desktop. This is a bounded initial checkpoint, not approval
of the subsequent four-stage source changes or of a public release.

Observed: Learn search/no-match/clear and lesson resume survive return and
reload; legacy catalog links open the sole Examples surface without losing
the saved graph; a guided personal graph copies verbatim into a free
experiment, retains its workload edit on reuse, and returns to the intact
official result without autorun. A primary 15-second measured run naturally
completed with 3,741 offered, 3,738 served, zero failed, three unresolved and
69.3 ms successful-request p99. Pause was not completion; early capture had
no completed assessment, and the previous result remained selectable and
unchanged. No eligible safety samples were not labeled unconditionally Safe.
Static demand previews distinguished target integrals from sampled arrivals.

Three reproduced defects are assigned to the existing surface owners:

| Finding | Reproduction | Required correction |
|---|---|---|
| Event Examples default variant | Native Cache policies card selects Cache aside and emits `starter=cache-policies&variant=cache-aside`; other grouped cards likewise use their first variant. | Default to the variant matching the selected starter, preserving an explicit variant selection. |
| Suspended-budget copy | Guided URL-shortener Draw requirements still mention budget and Cost points. | Remove the financial requirement from the reorganized standard entry without rewriting historical scores or metadata. |
| Primary chrome occlusion | At 1440 x 960, opening/reloading Cache policies puts nodes at y=79-287 behind chrome extending to y=445; manual Fit is required to reach them. | Frame against the actual available canvas viewport without changing graph layout, anchors or simulation state. |

The native favicon also requests `/assets/favicon.svg` without the hosted
learning prefix; an unauthenticated GitHub metadata request returned 403.
Screenshots are in session files `carbon-gate/`, including
`carbon-primary-chrome-overlap-desktop.png` and
`carbon-primary-completed-summary-desktop.png`.

Still unverified: live 400-to-700-to-400 demand, manual-incident natural
completion after the continuity correction, survivor load and real safety
violation/recovery/reset, mobile, the new four-stage requirements entry and
rate-limiter guide-to-scenario return. These need targeted confirmation on
a newly compiled, separately pinned build; 4173 and 4191 stay unchanged.

The coordinator additionally reproduced two distinct Learn navigation issues
on 4191. The guide's old `../../learn/` header link returns 200 but opens the
legacy static index; the shared template now emits `index.html#/learn`, which
still needs regeneration and rendered confirmation. Primary-to-Learn reaches
the correct hash route without redirects, but briefly paints the legacy
six-item header before the new shell and Learn. Ancestor visibility was
included in the paint probe; the old hero heading was not visibly painted in
that observed run. Masking only `.sh-main` leaves the old chrome visible.
The native owner must cover the whole non-home prerendered shell until the
requested route is ready, while preserving no-JS/home and explicit boot-error
surfaces. Cold and warm first-paint/header-to-target checks, plus Start/Back,
are required on the new build; a final URL or fixed timeout is insufficient.
In an additional cold-start reproduction, delaying only compiled
`/learning/js/main.js` exposed the legacy header at 210 ms and the real Home
headline at 6,046 ms while the URL remained `#/learn`. Releasing startup
mounted Learn. The old fallback timer must not reveal Home on a pending
deep route; widening the opacity selector alone does not satisfy this case.

### Current review and bounded Learn correction

The latest user instruction changes the current product reviewer to
`gemini-4-neon`. Prior Carbon findings remain prior evidence, not Neon
approval. The coordinator owns the targeted primary-canvas review; no
duplicate reviewer was launched here.

The coordinator personally confirmed the original Learn startup/navigation
defect fixed on isolated 4193. The actual guide header uses `../../#/learn`.
Cold guide entry and warm primary-to-Learn entry painted neither the old
six-tab header nor the Home hero. Holding the actual compiled script beyond
the old six-second threshold retained the neutral opening state; releasing
it entered Learn, and aborting it displayed an explicit error. Intentional
no-JS Home retained readable lesson access. Keyboard Start opened Copies and
quorums; Back retained the selected preview and quorum search. The served
Learning HTML was also verified identical on 4195.

This is a bounded browser-confirmed Learn fix only. 4195 adds an isolated
primary-session `workspace=resume` resolver, with 34 URL/resume tests and a
compiled build passing. Gemini Neon then confirmed the actual return
journey on 4195: TTL 5,000 to zero and the display name Policy Cache Neon
survived Practice to generic Experiment freely, returning to the primary
root with four nodes/four connections, 250 offered requests/s, Chaos lab
and a paused clock. Reload preserved the edits. The node remained
task-card-occluded, so the reviewer used the visible Select Policy Cache
control; this is not pointer-access approval. Root layout/first-fit,
pointer Fit, theme and Evaluate-area blockers remain open. Service host
options, the database inspector picker, queue retry and public release are
not approved by this Learn evidence.
