# System Design Simulator

Build a system, overload it, inject failures, and practise explaining the design.
This personal, account-free website combines two MIT-licensed workbenches without
replacing either simulation engine.

**Website:** https://nuthanreddy.github.io/system-design-simulator/

**Learning:** the working branch integrates Learn into the primary simulator
toolbar. Legacy lesson links and progress are retained. This correction is
not yet deployed.

## What is included

| Workbench         | Features                                                                                                                                                                                                                                                                                            |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Simulator         | 33 simulated component types, notes/sections, editable connections, individual-request discrete-event simulation, latency/goodput/error charts, seeded chaos experiments, 27 examples, 18 challenges, 6 incident stories, a 51-step learning path and 119 glossary entries.                         |
| Learning content  | 99 native building blocks, 82 practice problems across 15 industries, 41 lessons, 93 measured reference designs, traffic-day simulation, daily challenges, sandbox, timed Medium/Hard interviews and evidence-based defense. Imported study guides are intentionally retired on the working branch. |
| Personal workflow | Browser-local progress and saved designs, supported URL sharing and file backups, presentation mode, keyboard controls, accessibility/motion/sound settings, and navigation between the workbenches.                                                                                                |

**Working-branch status:** the added chaos workbench and 27th example are locally
verified but **not deployed**. The last verified public release contains cache
policies/geographic networking and 26 examples. Independent Carbon runtime/phase
reviews are historical evidence; the current product reviewer is Gemini Neon.
Gemini Neon confirmed the primary Learn-to-lesson-and-back journey on the pinned
4196 preview. Gemini Neon subsequently passed the exercised unified Learn,
Practice and primary Evaluate journeys on port 4200, but identified a blocking
mobile task/legend/drawer overlap and smaller question/label/action discrepancies.
Gemini Neon's port-4204 retest passed mobile Task/Key/Build access in both themes,
retained Evaluate-to-Learn-and-back state, paused rerun preparation and diagnostic
question continuity. Its sole hold was literal expression text in verdict cells.
The two-file port-4205 correction passed targeted validation and the same reviewer's
actual rendered/accessibility table check. These are bounded checks, not release approval.
The immutable local candidate on port 4200
integrates lessons, paths, incident walkthroughs and challenges into Learn,
including actual native practice, dated daily variants and diagnostic reviews.
Simulator stages are not mounted during Learn; returning preserves the primary
canvas. Evaluate shows retained logical-request rate, successful-window p99,
failure and unresolved-work graphs, with explicit evidence and sampling limits.
Native saved designs resume in a new branch at clock zero; a mounted native run
can pause/resume exactly. Native assessments and diagnostic progress are not
primary event-engine grades. Retired article paths now return 410 with
no application bootstrap in Vite development/preview; builds emit a script-free
`404.html` for static hosting, with native Learn and Simulator links. Public-host
upgrade behavior has not yet been verified.
See [IMPLEMENTATION-ROADMAP.md](IMPLEMENTATION-ROADMAP.md).

See [FEATURE-PARITY.md](FEATURE-PARITY.md) for the full feature audit,
component-specific controls, source locations, verification evidence and gaps.

## Unreleased primary-simulator transport controls

The navigation successor uses one responsive header with a passive Simulator/activity
context, numbered **Set requirements → Simulate → Evaluate** stages, and four peer
destinations: **Learn, Practice, Examples, Your designs**. Narrow screens use Browse
plus a second stage row; Share remains direct and Menu contains utilities only.
Learn owns Lessons, Learning paths and Event walkthroughs. Practice separates 18
graded challenges, 82 scenario briefs plus Daily, and 40 diagnostic knowledge checks.
Examples separates starter architectures from reveal-gated worked solutions;
search spans both collections and browsing never installs a graph.
Both worked collections show an explicit reveal-consent callout and explain why
Start is disabled before consent. Imported copies adapt request-path components
to the available Simulator models and attach autoscaling to connected compute.
Non-request-path operational tooling is omitted with its connections; named
omissions and modeling limits are disclosed in the preview. These are editable
experiments, not reproductions of business SLOs or graded native attempts.
Your designs remains a browser-local shelf with
confirmed deletion and undoable New blank design. Legacy catalog/activity links,
attempt identities and `stage=design` remain compatible. This is a local, unreleased
successor, not a new public deployment.

Offered load and transport float in a tightly sized canvas bar with direct
Start/Stop icons (play/square, preserving pause/resume), speed, Step/Reset icons and Experiment; there is no More/Less drawer.
Offered load uses exact numeric editing, not a range slider. Speed changes and
stage switching do not start the clock.
Simulate combines the full editor, Build/Components, Inspector, Charts and Chaos
lab with ordinary live Run/Pause. **Run experiment** explicitly starts a new
seeded measured window; **Finish & evaluate** captures it. Pausing/resuming
continues that window without resetting its clock. The unified **Experiment**
panel configures duration and up to five summed traffic functions: constant,
linear ramp, sudden surge (one-minute default), daily bell and periodic wave.
Its net-rate chart shows individual curves, peak/average rate and estimated
request volume. Duration is shared with Set requirements (1–86400 seconds).
The local payload-aware candidate adds optional full-duplex connection limits
from 100 Mbps through 1 Tbps and custom Gbps, plus fixed, uniform, log-normal and
bimodal request/reply payload distributions in Experiment. Payload sizes feed
directional link throughput and Service/Worker resident-memory reservations,
including work queued locally or parked awaiting downstream replies. Connection
serialization uses exact bits/bandwidth and a modeled 250 ms transmit-buffer ceiling;
overflow is a distinct bandwidth refusal, not CPU overload. Service/Worker memory
limits, baseline footprints, working-set multipliers and per-request overhead
support CPU, memory or highest-of-both autoscaling. Memory refusals are labeled OOM.
Sizes and memory use binary KB/MB (KiB/MiB); network rates use decimal Gbps.
Forecast data volumes are workload estimates, not successful observed transfers;
Evaluate retains observed byte/rate totals separately. This is illustrative fleet
memory admission, not a kernel OOM killer, packet fragmentation, TCP congestion
control or a per-pod placement model. Unset options preserve legacy RNG streams,
unlimited links and CPU-only scaling. Copying a whole design carries its global
payload model; copying a subset preserves the receiving workspace's workload.
Wire compression is a separate optional model: request/reply inflation ratios
expand compressed wire bytes only inside Service/Worker compute, before the
parsed working-set multiplier. Codec scratch retains compressed input buffers;
optional codec CPU cost applies per decompressed MiB. Presets illustrate zstd,
gzip, Brotli replies, ingest batches and dense-payload stress, not measured codec
benchmarks. Links and brokers carry wire bytes, and downstream hops inherit the
root payload. A per-compute maximum decompressed payload rejects oversized calls
as HTTP 413 before RAM reservation. Failed replies use at most a 512-byte error
envelope. Pull workers preserve queue backpressure while RAM or link capacity is
unavailable. Evaluate separates legitimate-user SLOs from attack mitigation and
reports observed wire data separately from bytes expanded in compute.
Whole-run successful-request p99 is exact through 100,000 samples; larger runs
use a bounded histogram, visibly marked approximate with conservative rounding
of at most 1% above 1 ns resolution. Interval percentiles are never averaged.
Authored client defaults and stored version-1 profiles remain available.
The next local successor adds **Anycast** to Traffic and keeps one **Load balancer**
tile with opt-in **L4**, **L7**, and **DNS / GSLB** categories. Existing unclassified
load balancers retain their original model. Client attack-mix percentages and
Experiment function traffic classes demonstrate cheap L4/Anycast Bad IP scrubbing
versus higher-cost L7 Bad Header inspection. DNS models cached-target failover lag;
Anycast models active-active edge routing and delayed route withdrawal. These are
illustrative costs and tagged requests, not packet parsers, real IP/CIDR lists,
security guarantees, vendor pricing or full internet BGP routing tables.
**Find the problem** and **Chaos lab** stack vertically at the canvas bottom-right,
above zoom controls and clear of open rails. Crowded phone states suppress the
stack instead of covering Key, Fit, task or sheet controls. Chaos lab is absent
from the top-right Menu; use the canvas launcher or contextual Inspector action.
Experiment remains separate from Build, and preparing a rerun pauses Simulate while retaining the
previous result. Legacy `stage=design` links and saved native stages resolve to
Simulate without replacing their graphs or results.
Canvas actions and guided cards follow the measured transport height, including
expanded mobile controls. Compact Chaos replay/fix strips reserve room above
mobile sheets so their final editing actions remain reachable.
Panel toggles sit at the top of the canvas alongside one compact floating
transport; there is no second full-width actions row. Phone
stages fill three equal columns, and Build, Inspector and Experiment are exclusive
sheets. In compact Chaos editing, the short Inspector's header scrolls away so
all footer controls remain reachable at the list's bottom.
On phones, Key remains available when there is room, but hides when lifted bottom
overlays would collide with the transport or experiment actions.
Docking transitions refresh this clearance after settling; mobile Fit cues
reserve a separate lane above the visible legend when it clears the top controls.
Measured upper clearance keeps mobile Fit cues below the experiment controls.
The expanded mobile Key is a dismissible, scrollable popover bounded below the
app bar, so guided tasks do not collapse its legend into an unreadable slit.
Challenge goals label the seeded three-run check separately from Live now.
When their verdicts disagree, the card explains the warm-up/test window or the
live rolling window; only the seeded check decides pass/fail.

Learn discovery and reading use the same adaptive dialog shell as Examples over
the preserved Simulator. Examples selection shows its brief and next steps;
only **Start in Simulator** loads it, paused.
Preview and Back transitions retain focus inside Examples; Escape dismisses the
open picker even if the previously focused control was removed.
Worked native variants retain their explicit spoiler consent and are adapted to ungraded primary copies, not native
fixed-day results. The Challenges date selector is removed; dated deep links and
saved daily identities remain supported. Completed lesson reading offers the
next authored lesson without completing it or skipping unfinished lesson checks.

Offered load supports **1,000,000 simulated requests/second**, shared across the
design's clients, with exact entry, logarithmic ticks and keyboard Home/End.
Enter validates the exact amount, closes the editor and returns focus to its
trigger; invalid amounts stay uncommitted with an explanation.
Relative-load jumps cannot exceed that configured ceiling. Versioned demand
profiles reserve room for their authored surges instead of silently clipping
them; legacy saved client patterns retain their existing semantics.

The separate playback dropdown offers **0.5x and powers of two from 1x to 1024x**.
Changing it does not start or reset a run or multiply offered load. Event work
stays bounded; CPU-limited playback can be slower than requested. The clock and
achieved-speed meter use actual simulated progress, not requested progress.
Current achieved-speed readings clear on pause/reset and rebaseline on resume.
High demand generates individual simulated requests, never network traffic.
Finite queues can reject them; ungenerated work or memory-limit stops are
coverage gaps, not application failures. Latency sample limits are disclosed.
Bottom live Charts remain separate from the retained Evaluate report and Key.
Plots lead the live dock; data-safety diagnostics and their check action remain
available below the plots rather than obscuring them at the default height.

Autosave is debounced: allow the edited design to save before reloading. These
transport changes are local-only and are not public-release approval.

**Experiment freely** has no assigned task, collapsed task chip, task highlights
or automatic first-visit walkthrough. This includes Examples started explicitly
and reopened personal designs. Tasks remain in learning-path example activities,
lesson exercises and Practice/Daily challenges; graded challenge briefs remain
separate from free experimentation.

## Unreleased component ownership

Built-in event presets now use Service/Worker-owned controls, retry-enabled
Queues, managed write-back Caches and sharded Databases instead of retired
standalone boxes. Circuit breaker is **Client -> API Server -> Payments API**;
the API owns its breaker. Old saved/shared kinds remain playable. Multi-region
deliberately retains its Region Router because placement is not failover.
The inspector exposes measured owned-control states and rates. Sidecar's
dependency retry budget is explicitly configured, not an observed retry count:
the current engine has no separate sidecar retry-attempt telemetry counter.

Learn/Practice exercise actions now import authored starters into the real primary
Simulator canvas, rather than the separate native part/dropdown editor. Starts are
distinct editable copies; Resume restores the saved edited topology and task
position. The personal free-design canvas stays mounted and is not overwritten.
`breakscale.primary-exercise.v1.*` stores these attempts separately from native
fixed-seed grades and lesson work. Explicit design/run checks—not opening a
checklist—advance Your task, and expected edits never switch it to “not checking”.

Manual **Instances** edits update the live fleet and canvas badge immediately,
including while paused and after Undo/Redo. With autoscaling enabled the editable
field becomes **Starting instances**, with the actual running count beside it.
Unrelated topology edits preserve an autoscaled fleet; intentional count edits
restart scaling from the new count. Disabling autoscaling or Reset restores the
saved count.

Task policy v2 derives the introductory script from its authored changes:
five App instances, a no-bypass load balancer, a configured managed cache, and
host autoscaling, followed by a fresh paused observation. Versioned primary
completion unlocks **Continue reading** without setting the independent native
experiment's `goalReached` flag or awarding a fixed-day grade. Old attempts keep
their edited design and original records when revised checks start a new copy.
Specialized business responsibilities without faithful primary behavior use
explicit, saved self-review rather than generic-node “proof”. Other cases use
their brief, workload and targets for a design decision and sampled comparison;
an investigation can finish while its target is visibly missed. On phones, the
current step has a full-checklist reader, and guided framing follows closing
drawers and advancing tasks without hiding source ports under task or toolbar.

The public-API limiter imports the two unwired authored sources at 14,000/6,000
offered requests/s. Admission lives on Service/Worker-owned controls and must
cover real traffic paths; bypasses and detached/named-only limiters do not pass.
The rate-limiting lesson instead imports its Users → four-unit App → Database
starter and checks insertion of a new admission host. Its native ≥99% availability
held for 120 seconds is not certified by the primary exercise. Per-key quotas,
tenant fairness, native daily curves/events, product-specific replication and
business-operation grades remain explicitly non-equivalent. Unsupported component
imports fail visibly without a partial graph or changes to the original record.
Connection drags resolve both visible input-port discs and node bodies, using
the same target for preview/release and rejecting drops obscured by other panels.
Imports expand tight authored row/column spacing to leave usable primary ports;
saved primary edits keep their own coordinates. Palette placement searches at
card-sized offsets rather than stacking a new workload over the existing app.
On phones the canvas and Fit control clear the measured task card and active
drawer together. Exercise shortcuts cannot undo/delete the hidden personal draft.
Other native scripted beats and held metric goals are not awarded by these
primary design/run checks.

New primary-simulator designs no longer offer Transcoder, standalone Write-Behind
Cache or standalone Sharded Store in the palette, search or placement actions.
Transcoder has no replacement. Cache already owns write-behind: choose a managed
Read policy, then **Write-back / write-behind** under **Cache write policy**.
It acknowledges writes in memory before delayed flush; write-through waits for
the Database. Reads do not become buffered writes.

The same named, wired Database can opt into **Sharding (generic key partitions)**.
Apply explicitly pauses and resets the run; Undo uses the same reset lifecycle.
Each partition has its own slots and queue. The original logical key is preserved
through cache flushes, queued jobs and retries; Client **Key spread** produces
actual hot-key pressure rather than rerolling a synthetic hot partition per attempt.
Partition count and slots are editable, and the inspector shows busiest/quietest
partition pressure. Its nominal balanced capacity and capacity/arrival ratio use
the active partition count, slots per partition and service time, not the hidden
ordinary pool settings. They are theoretical balanced bounds, not measured
completions or a hot key's capacity. This is a generic illustrative service model, not distributed
PostgreSQL: it cannot be enabled alongside the single-node PostgreSQL profile.
Row locks, cross-partition transactions, replication and data migration are not
modeled. Changing partition count remaps queued keys, not stored data.
The partition-pressure section names configured and last-snapshot counts separately.
Paused edits retain the snapshot's utilization and key readings, explicitly marked
as belonging to the earlier count until a new snapshot arrives.

Existing saved/shared graphs, replays and historical examples retain their original
runtime kinds without lossy conversion. The gallery labels affected examples
**Legacy playback**, including command search and variant shortcuts; the primary
canvas keeps a corresponding notice visible.
In particular, legacy Write-Behind Cache still buffers all arrivals, and legacy
Sharded Store retains its historical synthetic hotspot/RNG behavior. These are
compatibility paths, not independently creatable components; duplicate actions
also refuse retired components. Imports preserve existing work and show the notice.
These changes are local/unreleased, not a public-site deployment.

At clock zero a managed Cache reports eligible backing Database routes separately
from runtime observations. Eligibility uses the runtime's actual caller/own-edge
resolver, including generic partitioned Databases; a not-yet-observed origin is
not diagnosed as a missing or ambiguous connection.

## Unreleased PostgreSQL teaching profile

The primary Database inspector can explicitly opt into the versioned PostgreSQL
17 heap/B-tree profile. Applying or undoing this change resets and pauses the
run without replacing the node, name or connections. Generic legacy databases
retain their original timing and random-number sequence.

This is an illustrative single-statement subset, **not PostgreSQL performance
measurements**: indexed equality reads use four 1 ms page-work units, forced
heap scans use 128, and updates use 8 ms heap/WAL plus 4 ms B-tree maintenance.
Updates acquire one exclusive key lock through own work; disjoint keys do not
share that row lock, and readers do not wait on it. Capacity admission queue,
key-lock wait and actual own work have separate evidence. Read/write mix is
authored once on each Client; caches and retries preserve its source operation
and logical request ID while counting physical store attempts separately.

Live and retained Evaluate evidence disclose since-reset scope, incomplete
phases and the first-128-attempt journal limit. No generic service-time/lock-time
knob or unused archive queue control is exposed in these paths. Product-size
presets only affect abstract capacity, not measured query performance.

Not implemented: SQL planning, page residency, MVCC visibility, multi-statement
transactions, deadlocks, durability/fsync and replication ACK/apply/read-visible
milestones, or profiles for the other database products. Existing replication
edges remain legacy illustrative feeds, not modeled PostgreSQL replication.
The profile is local/unreleased; it is not public-deployment or product approval.

## Worked designs and cloud estimates

**Unreleased Phase 1:** on this branch, open **Menu > Use-case designs**, or
`?view=use-case-designs&case=url-shortener` under the configured site base.
URL shortener, store-and-forward chat, social-feed fan-out and rate-limited API
are runnable worked topologies, separate from the unspoiled Practice exercises.
These four event-engine / chaos mappings are not the full learning catalog.
The Phase-1 native gallery extension indexes all 82 canonical learning cases /
93 named editorial variants in `learning/#/designs`, with inspectable contracts
and safe personal copies using the native day runtime. It is implemented locally;
compiled desktop/mobile behavior and Carbon's Phase-1 gate pass. It is not yet
deployed. Reference `expect` records are not
user-run evidence or retail cloud quotes; Practice spoilers, attempts and scores
remain separate.

Open `learning/#/designs?case=<case-id>&variant=<slugged-design-name>` to inspect
a named solution after acknowledging spoilers. Only **Create editable personal
copy** creates `?copy=<UUID>`; it is browser-local, not a portable share link.
Compact labeled controls edit peak traffic, operation weights, per-operation
p99 targets and independent queued-work deadlines; Advanced retains the full
requirements/traffic/events JSON. Native component knobs change sizing, and
inspection reuses the readonly reference diagram/settings after spoiler consent.
Personal runs, backups and drafts never count as official Practice attempts.
Automatic backups retain the latest 20 distinct snapshots. Failed storage writes
block replacement rather than discard work. Edited/reset designs clear stale
trial results while preserving import-normalization notices.
An optional native retail comparison requires explicit physical VM host scope,
count, hours, disk and budget inputs; logical native blocks are not VM bills.
It reuses the same snapshot and stays partial. No monthly use is inferred.
Native latency results are served-successful-volume weighted means of lane
interval p99s, not day-wide request percentiles. Target compliance weights the
served volume in those intervals, not elapsed time; no served interactive
samples are inconclusive, and non-interactive latency remains unsupported.

Opening an event-engine editable copy first saves the actual own canvas
(including the design behind a shared/preset/challenge view) and adds one Undo step;
a full shelf or failed save blocks replacement.

Edit client traffic and fleet counts before opening the copy. Record audience,
home, latency/success/safety/queue-age goals, monthly budget and sizing assumptions
without changing canonical Practice requirements or scoring. Briefs are local to
the open catalog view; only the copied graph follows normal autosave/export.
Audience/home and sizing notes are not deployments, billing usage or automatically
enforced constraints. The URL design separates creation writes from cached
resolution reads, but simulates 64 reused keys, not unique immutable short links.

The three-cloud comparison uses an offline **2026-11-26 USD list-price snapshot**
with named Azure East US, AWS us-east-1 and Google Cloud us-east4 meters and source
links. The default URL proposal has **seven** app instances; its compute/app-disk
subtotals are Azure **$628.53**, AWS **$562.24**, Google Cloud **$657.48** for
730 hours and one 128-GiB disk per VM. One service/worker instance is explicitly
mapped to one 2-vCPU/8-GiB Linux VM; that is a hosting assumption, not measured
cloud performance. Optional database operations/throughput, transfer and verified
load-balancer usage must be supplied independently. MAU, peak RPS and audience
shares never generate monthly usage.

Every result remains a **partial priced subtotal**, never a full-design budget
pass. DB/cache capacity, backups, unspecified network routes, telemetry and other
listed exclusions remain unpriced; services and tiers are not interchangeable.
The catalog quote describes the proposed copy, not an unrelated current canvas.
Linux/Kubernetes physical host budgeting and actual autoscaling instance-hour
integration are later phases.

The palette always lists every supported creation kind when search is empty;
clearing a search restores the full grouped list, with its count derived from
the current catalog. There is no Common/All filter. Note and Section remain
separate annotations and do not count as simulated components. Specialized
storage choices and host-owned policies live on their existing inspectors;
retired standalone kinds remain legacy-playback compatibility only. Inspectors keep
essential controls and safety/placement/diagnostics visible, with secondary
controls in **Advanced**. Hidden defaults still run; nondefault and locked settings
are summarized rather than silently reset.

Guided managed-cache checks use the same effective TTL as the runtime and
inspector: an omitted TTL means 5,000ms, not zero or an unconfigured cache.
Applied read-through wiring to the original Database can pass while paused
without retyping that default; zero/invalid TTLs and real alternate-path
bypasses still fail. A disabled cache task names its unmet policy or wiring
condition.

## Design and test cache policies

Open [Cache policies and freshness](https://nuthanreddy.github.io/system-design-simulator/?example=cache-policies).
The API connects to both cache and database, but the managed cache owns that
database branch: hits skip the database and misses make one backing call, not a
second parallel API call. Other API dependencies still fan out.

Select **Policy Cache** to choose cache-aside/lazy loading, read-through
("cache-through"), or stale-while-revalidate, independently of write-through,
write-around or write-back/write-behind. TTL, invalidation lag, stale window,
read fraction and flush residence change actual routing, version visibility
and acknowledgments. The legacy probabilistic cache and original Write-behind
component remain compatible with existing designs.

Compare measured hits/misses, stale committed versions, freshness among clean
hits, background refreshes, dirty writes, flush failures and lag in milliseconds.
**Find the problem** and the cache Inspector explain observed freshness/write
failures separately from static durability risks, with explicit, user-applied
remedies and their tradeoffs. Replaying a remedy is necessary; a suggestion is
not proof that an arbitrary architecture is correct.

This is a 64-key educational version model, not a payload store or distributed
coherence protocol. Cache-aside uses the API-to-database link; read-through and
background refresh use the cache-to-database link. Connect one cache to one
ordinary Database; a separate cache-population network round trip, cache
eviction/capacity in bytes, coalescing ordinary cold misses, and replicated
write buffers are not modeled. Invalidation notification is an idealized
configured lag; network faults affect actual database/refresh calls, not that
notification. Dirty reads are shown separately, not called fresh durable data.

## Regions, zones and network paths

Open [Zones, regions and network faults](https://nuthanreddy.github.io/system-design-simulator/?example=network-geography).
Select a component's **Region and zone** section to opt into placement and tune
outgoing same-zone/inter-zone/cross-region propagation. Both endpoints must be
placed. The starting **0.5 / 2 / 80 ms one-way** profiles are illustrative, not
cloud benchmarks; requests and replies each pay their crossing.

Select a connection to override request/reply delay or jitter, inject asymmetric
reply loss, and read measured crossing/complete-call means. Existing cable cuts,
request loss, reply cuts, timeouts and retries remain available. A lost reply
does not undo a committed write. Unplaced legacy links retain their original
request-only delay. Placement is not data migration or automatic geographic
replication; bandwidth queues and TCP congestion are not modeled.

## Design, experiment, diagnose and improve

**Unreleased local workflow:** run this working branch, select **Examples >
Design for failure: spare capacity**, then the flask **Chaos lab** action on the
canvas (also available in Menu). This example is not available on the public Pages release yet.
The lab has **Manual faults**, **Scheduled experiment**, and **Can you break it?**
tabs. Switching tabs preserves drafts and never starts or stops faults.
Manual Crash, Restart, Slow, Glitch and connection faults now live in that same
lab. The inspector retains design settings, current fault status and **Open in
Chaos lab**, which targets that exact component or connection. Selecting a lab
target does not change canvas selection, inject a fault or reset the workload.
Use **Fix** or the connection's restore action to clear the selected manual fault.
**F** or the command palette's **Can you break it?** opens the search tab.
Scheduled experiments and Break search/replay cannot run over each other.
On phones the lab is the active modal surface above Build, Inspect and Charts,
except **Watch it break** and **Try to fix it**, which release the canvas into a
compact nonmodal strip with **Stop replay**, **Test the fix**, and **Reopen Chaos lab**.
Stopping or closing a replay restores the pre-replay design; closing the lab
aborts only an active scheduled experiment and retains manual faults.
Its Close button or Escape returns focus to the opener without dismissing or
remounting the sheet underneath.

Define a steady-state p99/error
hypothesis, targets, failure seed, probability, interval, duration, recovery window
and bounded blast radius. Presets cover instance crashes, entire placed
zones/regions and network partitions. The inspiration is
[Chaos Monkey's instance-failure discipline](https://netflix.github.io/chaosmonkey/);
this is an educational simulator, not Netflix software or a real chaos agent.

**Reset and run experiment** explicitly restarts the seeded workload and saved
manual fault schedule. A failing/no-sample baseline blocks injection. The actual
event-clock timeline and completed-call phase measurements show fault effects
and recovery, rather than declaring a pass from configured probabilities.
Stop or closing an active scheduled experiment aborts it and restores only
still-owned injected faults; manual replacements remain. Closing a manual-only
lab does not finish, pause or reset a measured workload.

Observed instance-failure violations expose a reviewed **Add a spare instance**
remedy. Apply it, rerun and compare the retained previous phase observations
with the current ones. The example fixes its hypothesis at 2% completion errors
and 200 ms successful-call p99 before either run; killed in-flight calls can
still fail. Spare capacity is neither zero-loss recovery nor zone redundancy.
Equal seeds/settings are reproducible for a fixed design, but topology changes
can alter subsequent shared RNG draws, so this is not an identical packet-trace
causal comparison. Phase boundaries count calls where they finish, not isolated
arrival cohorts. Skipped rounds and phases without successful samples are never
called resilience passes.

Versioned experiment settings survive local designs, file exports, undo and
encoded shares; importing never starts an experiment. Runtime reports and
previous-run comparisons are session-local, not a durable benchmark history.
Both workbenches remain available, but this experiment engine runs in the
individual-request simulator only. Linux resource budgets and Kubernetes
lifecycle simulation are subsequent stages, not implemented in this checkpoint.
The current lab verdict covers completion errors and successful-call p99 only,
not payment correctness, data safety or message delivery guarantees.

**Hosted-service limitations:** GitHub Pages serves static files, not APIs.
Cross-device account sync, OAuth sign-in, public leaderboards and encrypted short
links are not configured. Browser-local progress, fragment links and file
exports remain available. Backend source is retained, but no upstream private
service, credentials, analytics or paid infrastructure is used.

## Run locally

Install [Bun](https://bun.sh/) and Node.js. CI pins Bun 1.3.11 and Node 24.

```powershell
bun install --frozen-lockfile
bun run dev
```

Vite uses the deployment base `/system-design-simulator/`. Its development server
serves the simulator; the learning workbench is included in the production build:

```powershell
bun run build
bun run preview -- --host 127.0.0.1 --port 4173
```

Open http://127.0.0.1:4173/system-design-simulator/?example=single-server
or http://127.0.0.1:4173/system-design-simulator/learning/.

The build uses the learning project's supported esbuild release pipeline and
retains its bundled preview images. It publishes both compiled applications to
`dist/`, including generated lesson/problem/guide pages. It does not publish the
repository itself as the website.

The requested hosted features are also implemented using the retained Node API
and encrypted Worker store. They are **not live** until provider/domain/OAuth
setup is completed. See [HOSTED-FEATURES-PLAN.md](HOSTED-FEATURES-PLAN.md)
for architecture, configuration, costs, tests and deployment gates.

## Checks

Install the browser once for the responsive layout tests. On Linux, add
`--with-deps` to install Chromium's system libraries, as the deployment workflow does.

```powershell
bunx playwright install chromium
bun run test
bun run typecheck
bun run lint
node learning\sim\selftest.mjs
node --test learning/api/test/*.test.js
bunx tsc -p worker\tsconfig.json
Push-Location learning
node tests\content-run.mjs
Pop-Location
```

With the production preview running and Microsoft Edge installed:

```powershell
bun run smoke:site
bun run smoke:cache
bun run smoke:network
bun run smoke:chaos
bun run smoke:use-cases
bun run smoke:native-designs
```

The smoke harness uses existing Playwright tooling and an isolated browser
context. It checks overload/crash behavior, share/reload, presentation,
navigation, catalogs, repeated workload score/cost equality, a complete
interview with committed replay predictions, settings and static routes. Set
`SITE_URL` to check the deployed site and `SMOKE_OUT` to choose where screenshots
and the JSON report are saved. The use-case and native-design checks default to
their own ignored `test-results` subdirectories; the earlier smoke checks use
the OS temporary directory.

## GitHub Pages

[The Pages workflow](.github/workflows/pages.yml) tests and builds on pushes to
`main`, uploads only `dist`, and deploys using GitHub's Pages actions. The
repository's **Settings > Pages > Source** must be **GitHub Actions**.
The workflow can also be started manually. No deployment token is committed.

The default base, generated URLs and navigation target this repository.
For a custom domain, configure `SITE_BASE`, `SITE_ORIGIN` and `SD_SITE_URL`
together; for optional hosted features also configure `SD_API_URL`,
`SD_API_LIVE=1` and/or `VITE_SHARE_API`. These are public GitHub Actions variables,
not secrets. Backend credentials belong only in the backend provider.

## Models and privacy

The simulator measures individual synthetic requests, including finite slots,
queues, retries, downstream waiting and injected faults. System Design Lab uses
an approximate deterministic flow/capacity model with 10-second ticks and
illustrative public pricing. Their latency and scoring definitions are different;
neither is a production benchmark, cloud bill quote or guarantee of correctness.

The two workbenches intentionally retain separate design formats and progress
stores. Designs cannot be directly imported from one engine into the other.
Clearing site data loses local progress unless it was exported. Share fragments
are encoded, **not encrypted**; do not put secrets or private production
information into diagrams or shared links. See the site's privacy page.

## Source and licenses

Adapted from:

- [Breakscale](https://github.com/workersio/breakscale), MIT, Copyright 2026
  Breakscale contributors; source revision
  `a75b3f31859ce86750ef33f2252773d1f1ae312b`.
- [System Designer](https://github.com/adityareddy-dev/system-designer), MIT,
  Copyright 2026 Aditya Reddy; source revision
  `9eccaa31d35c162d72836b396d52a2c2a295193a`.

Original [LICENSE](LICENSE), [learning/LICENSE](learning/LICENSE) and bundled
font licenses are retained. [.github/UPSTREAM.json](.github/UPSTREAM.json)
records the exact provenance. Branding, repository links, static hosting,
privacy notices and navigation were adapted; original authored learning content
and MIT attribution are preserved. Optional backend, extension and MCP source
is included for completeness, not represented as a deployed service.
