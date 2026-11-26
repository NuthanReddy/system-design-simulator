import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { problems, problemById } from '../learning/content/problems/index.js';
import { designHash, variantId } from '../learning/ui/shell/native-designs.js';

// SITE_URL points to the integrated compiled preview. SMOKE_OUT never defaults to a temp directory.
const base = process.env.SITE_URL || 'http://127.0.0.1:4173/system-design-simulator/';
const out = resolve(
  process.env.SMOKE_OUT || resolve('test-results', 'native-designs-smoke'),
);
mkdirSync(out, { recursive: true });
const nativeUrl = new URL('learning/', base).href;
const key = 'system-design-lab.native-personal.v1';
const expected = problems
  .flatMap((problem) =>
    problem.editorial.designs.map((design) =>
      designHash({ caseId: problem.id, variantId: variantId(design) }),
    ),
  )
  .sort();
const report = {
  base,
  nativeUrl,
  compiled: true,
  startedAt: new Date().toISOString(),
  viewports: {},
};
const browser = await chromium.launch({
  channel: 'msedge',
  headless: true,
  args: ['--enable-unsafe-swiftshader'],
});

async function round(name, viewport) {
  const result = (report.viewports[name] = {
    viewport,
    checks: {},
    errors: [],
    failedAssets: [],
    limitations: [],
  });
  const context = await browser.newContext({ viewport, reducedMotion: 'reduce' });
  await context.addInitScript(
    ({ origin }) => {
      if (location.origin !== origin) return;
      const seeded = {
        'hotpath.v1.seenIntro': 'true',
        'hotpath.v1.progress': JSON.stringify({
          'login-sso': { attempts: 2, bestScore: 444 },
        }),
        'hotpath.v1.gates': JSON.stringify({ 'url-shortener': { checkpoint: true } }),
        'hotpath.v1.draft.sandbox.sandbox': JSON.stringify({
          graph: { nodes: [{ id: 'retained-native-sandbox' }], edges: [] },
        }),
        'hotpath.v1.draft.practice.url-shortener': JSON.stringify({
          graph: { nodes: [{ id: 'retained-official-practice' }], edges: [] },
        }),
      };
      for (const [name, value] of Object.entries(seeded))
        if (localStorage.getItem(name) == null) localStorage.setItem(name, value);
    },
    { origin: new URL(base).origin },
  );
  const root = await context.newPage();
  let page = root;
  const watch = (p) => {
    p.on('pageerror', (e) => result.errors.push(e.message));
    p.on('response', (r) => {
      if (r.url().startsWith(base) && r.status() >= 400)
        result.failedAssets.push(`${r.status()} ${r.url()}`);
    });
  };
  watch(root);
  async function check(label, work) {
    if (
      process.env.SMOKE_CHECK &&
      label !== process.env.SMOKE_CHECK &&
      label !== 'rootFrontDoor'
    )
      return true;
    try {
      const observed = await work();
      result.checks[label] = { passed: true, observed };
      return true;
    } catch (e) {
      result.checks[label] = { passed: false, error: e.message };
      return false;
    }
  }
  async function photo(label) {
    if (process.env.SMOKE_NO_SCREENSHOTS === '1') return;
    await page.screenshot({
      path: resolve(out, `${name}-${label}.png`),
      fullPage: false,
    });
  }
  const entry = (id) => {
    const problem = problemById.get(id);
    return { caseId: id, variantId: variantId(problem.editorial.designs[0]) };
  };
  async function inspect(id) {
    await page.goto(nativeUrl + designHash(entry(id)));
    const problem = problemById.get(id);
    await page
      .getByRole('heading', {
        name: `${problem.title} · ${problem.editorial.designs[0].name}`,
        exact: true,
      })
      .waitFor();
    const ack = page.getByRole('button', {
      name: 'I acknowledge the spoiler — inspect solution',
      exact: true,
    });
    if (await ack.count()) await ack.click();
    const card = page.locator('.native-requirements .pl-req');
    if ((await card.locator('.pl-req-head').getAttribute('aria-expanded')) === 'false')
      await card.locator('.pl-req-head').click();
    return card.innerText();
  }
  async function readyCopy() {
    await page.waitForFunction(
      () =>
        window.__game?.getState().mode === 'personal' &&
        window.__game.getState().nodes.length > 0,
    );
  }
  const personal = () => page.evaluate((k) => JSON.parse(localStorage.getItem(k)), key);
  let rootGraph, rootStorage, official, copyRoute;
  try {
    if (
      !(await check('rootFrontDoor', async () => {
        await root.goto(base + '?example=single-server');
        await root.locator('[data-hit="node"]').first().waitFor();
        rootGraph = await root
          .locator('[data-hit="node"]')
          .evaluateAll((nodes) => nodes.map((n) => n.getAttribute('data-kind')).sort());
        await root.getByRole('button', { name: 'Menu', exact: true }).click();
        await root
          .getByRole('menuitem', { name: 'Use-case designs', exact: true })
          .click();
        const link = root.getByRole('link', {
          name: 'Browse all native worked designs',
          exact: true,
        });
        assert.equal(
          await link.getAttribute('href'),
          new URL('learning/#/designs', base).pathname + '#/designs',
        );
        assert.equal(await link.getAttribute('target'), '_blank');
        rootStorage = await root.evaluate(() =>
          Object.fromEntries(
            Object.keys(localStorage)
              .filter((k) => !/hotpath|native-personal/.test(k))
              .map((k) => [k, localStorage.getItem(k)]),
          ),
        );
        const popup = root.waitForEvent('popup');
        await link.click();
        page = await popup;
        watch(page);
        await page.locator('.native-design-card').first().waitFor();
        assert.equal(new URL(page.url()).hash, '#/designs');
        return { popup: page.url(), root: root.url(), initialGraph: rootGraph };
      }))
    )
      return;

    await check('index82Cases93Variants', async () => {
      const links = await page
        .locator('.native-design-card a')
        .evaluateAll((a) => a.map((x) => x.getAttribute('href')).sort());
      assert.equal(links.length, 93);
      assert.deepEqual(links, expected);
      assert.equal(
        new Set(links.map((h) => new URLSearchParams(h.split('?')[1]).get('case')))
          .size,
        82,
      );
      assert.equal(new Set(links).size, 93);
      assert.equal(await page.evaluate((k) => localStorage.getItem(k), key), null);
      official = await page.evaluate(() =>
        Object.fromEntries(
          Object.keys(localStorage)
            .filter((k) => k.startsWith('hotpath.v1.'))
            .map((k) => [k, localStorage.getItem(k)]),
        ),
      );
      await photo('gallery');
      return { cases: 82, variants: links.length, links };
    });
    await check('directReloadBackSpoilerNoAutomaticCopy', async () => {
      await page.locator(`a[href="${designHash(entry('payments-checkout'))}"]`).click();
      assert.equal(await page.locator('.native-requirements').count(), 0);
      assert.equal(
        await page.locator('.native-reference').count(),
        0,
        'architecture stays hidden until acknowledgement',
      );
      assert.equal(
        await page
          .getByRole('button', { name: 'Create editable personal copy', exact: true })
          .count(),
        0,
      );
      await page.reload();
      await page
        .getByRole('button', {
          name: 'I acknowledge the spoiler — inspect solution',
          exact: true,
        })
        .waitFor();
      assert.equal(await page.locator('.native-requirements').count(), 0);
      await page
        .getByRole('button', {
          name: 'I acknowledge the spoiler — inspect solution',
          exact: true,
        })
        .click();
      await page.locator('.native-reference svg').first().waitFor();
      assert.equal(
        await page.locator('.native-reference .pl-table caption').textContent(),
        'Reference settings',
      );
      await page.getByRole('link', { name: 'All native designs', exact: true }).click();
      await page.goBack();
      await page.locator('.native-requirements').waitFor();
      assert.equal(await page.evaluate((k) => localStorage.getItem(k), key), null);
      return { direct: page.url(), noCopy: true };
    });
    await check('syntheticNonpassingReferenceNotice', async () => {
      const originalPage = page;
      const fixtureContext = await browser.newContext({
        viewport,
        reducedMotion: 'reduce',
        serviceWorkers: 'block',
      });
      page = await fixtureContext.newPage();
      watch(page);
      const fixture = structuredClone(problemById.get('url-shortener'));
      fixture.editorial.designs[0].expect.passed = false;
      let compiledFixtureApplied = false;
      await page.route('**/content/data/p/url-shortener.json', (route) => {
        compiledFixtureApplied = true;
        return route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify(fixture),
        });
      });
      await page.route('**/js/problems-*.js', async (route) => {
        const response = await route.fetch(),
          body = await response.text();
        const binding = body.match(/\b([A-Za-z_$][\w$]*)\s+as\s+problems\b/)?.[1];
        assert.ok(
          binding,
          'The production content module must expose its problems binding for this synthetic fixture.',
        );
        compiledFixtureApplied = true;
        await route.fulfill({
          response,
          body:
            body +
            `\n${binding}.find(p=>p.id==="url-shortener").editorial.designs[0].expect.passed=false;\n`,
        });
      });
      try {
        await inspect('url-shortener');
        assert.ok(
          compiledFixtureApplied,
          'Synthetic metadata must reach the actual bundled production content.',
        );
        assert.match(
          await page.locator('.native-reference').innerText(),
          /reference expect is nonpassing/,
        );
      } finally {
        await fixtureContext.close();
        page = originalPage;
      }
      assert.notEqual(
        problemById.get('url-shortener').editorial.designs[0].expect.passed,
        false,
      );
      return { syntheticReferenceOnly: true, canonicalUnchanged: true };
    });
    await check('checkoutOperationContracts', async () => {
      const text = await inspect('payments-checkout');
      assert.match(text, /300 ms/);
      assert.match(text, /sign-ins 1k ms|1,000 ms/);
      assert.match(text, /payments 3\.5k ms|3,500 ms/);
      assert.match(text, /80%/);
      assert.match(text, /separate from the interactive p99 target/);
      await photo('checkout-contract');
      return text;
    });
    await check('health2555DayRetention', async () => {
      const text = await inspect('health-records');
      assert.match(text, /2555 days/);
      assert.match(text, /Fresh reads/);
      assert.match(text, /95%/);
      return text;
    });
    await check('positiveVideoUploadMix', async () => {
      const text = await inspect('video-upload-pipeline');
      assert.match(text, /0\.2%/);
      assert.match(text, /600 seconds/);
      assert.ok(problemById.get('video-upload-pipeline').requirements.mix.upload > 0);
      return text;
    });
    await check('observabilityPlatform80_12_8RawFifteenDayContract', async () => {
      const text = await inspect('observability-platform');
      assert.match(text, /80%/);
      assert.match(text, /12%/);
      assert.match(text, /8%/);
      const disclosure = page.locator('.native-case-clarifications');
      await disclosure.locator('summary').focus();
      await disclosure.locator('summary').press('Enter');
      const reference = await disclosure.innerText();
      assert.match(
        reference,
        /Fifteen days at full detail\. Older data is summarised elsewhere\./,
      );
      assert.match(reference, /Limit new series per team/);
      assert.match(reference, /Canonical scored retention minimum: not specified/);
      const canonical = await page.evaluate(async () =>
        fetch('content/data/p/observability-platform.json').then((r) => r.json()),
      );
      assert.equal(Object.hasOwn(canonical.requirements, 'retentionDays'), false);
      assert.equal(
        canonical.editorial.designs[0].graph.nodes.find(
          (n) => n.type === 'timeseries-db',
        ).knobs.retentionDays,
        15,
      );
      return {
        reference,
        mix: canonical.requirements.mix,
        graphKnobDays: 15,
        canonicalScoredMinimumSpecified: false,
      };
    });
    await check('tenantMetricsCanonical14AuthoredPersonal15DayRetention', async () => {
      const canonical = await inspect('tenant-metrics');
      assert.match(canonical, /14 days/);
      await page
        .getByRole('button', { name: 'Create editable personal copy', exact: true })
        .click();
      await readyCopy();
      await page
        .getByText(
          'Edit full native case context (requirements, operation mix/goals, traffic, events)',
          { exact: true },
        )
        .click();
      const field = page.getByRole('textbox', {
        name: 'Personal native requirements traffic and events JSON',
        exact: true,
      });
      const data = JSON.parse(await field.inputValue());
      data.requirements.retentionDays = 15;
      await field.fill(JSON.stringify(data));
      await page
        .getByRole('button', {
          name: 'Apply personal brief / budget / case context',
          exact: true,
        })
        .click();
      await readyCopy();
      const card = page.locator('.native-editor .pl-req');
      if (
        (await card.locator('.pl-req-head').getAttribute('aria-expanded')) === 'false'
      )
        await card.locator('.pl-req-head').click();
      assert.match(await card.innerText(), /15 days/);
      assert.equal(problemById.get('tenant-metrics').requirements.retentionDays, 14);
      result.limitations.push(
        'tenant-metrics is the distinct 90/5/5 case with a scored 14-day minimum. Its authored 15-day personal copy is not observability-platform (Metrics platform), whose raw full-detail contract and graph knob are 15 days without a canonical scored minimum. No metrics day was run.',
      );
      return { canonicalDays: 14, authoredPersonalDays: 15 };
    });

    if (
      !(await check('editableCopySaveReloadActualNativeDay', async () => {
        await inspect('payments-checkout');
        await page
          .getByRole('button', { name: 'Create editable personal copy', exact: true })
          .click();
        await readyCopy();
        copyRoute = new URL(page.url()).hash;
        assert.match(copyRoute, /^#\/designs\?copy=/);
        await page
          .getByRole('textbox', { name: 'Personal case brief', exact: true })
          .fill(`${name}: personally authored checkout`);
        await page
          .getByRole('spinbutton', {
            name: 'Personal illustrative monthly budget',
            exact: true,
          })
          .fill('12000');
        await page
          .getByText(
            'Edit full native case context (requirements, operation mix/goals, traffic, events)',
            { exact: true },
          )
          .click();
        const contextInput = page.getByRole('textbox', {
          name: 'Personal native requirements traffic and events JSON',
          exact: true,
        });
        const authored = JSON.parse(await contextInput.inputValue());
        authored.requirements.untouchedContractMetadata = { evidence: 'not measured' };
        authored.personalContextNote = 'Preserve unknown context metadata';
        await contextInput.fill(JSON.stringify(authored));
        await page
          .getByText(
            'Edit full native case context (requirements, operation mix/goals, traffic, events)',
            { exact: true },
          )
          .click();
        await page
          .getByRole('spinbutton', {
            name: 'Personal peak requests per second',
            exact: true,
          })
          .fill('123');
        await page
          .getByRole('spinbutton', { name: 'Personal read share', exact: true })
          .fill('0.549999');
        await page
          .getByRole('spinbutton', {
            name: 'Personal read p99 target (ms)',
            exact: true,
          })
          .fill('333');
        await page
          .getByRole('spinbutton', {
            name: 'Personal read queued-work deadline (s)',
            exact: true,
          })
          .fill('17');
        await page
          .getByRole('spinbutton', {
            name: 'Personal payment queued-work deadline (s)',
            exact: true,
          })
          .fill('42');
        await page
          .getByRole('button', {
            name: 'Apply personal brief / budget / case context',
            exact: true,
          })
          .click();
        await readyCopy();
        const applied = (await personal()).copies[copyRoute.split('=')[1]].problem;
        assert.equal(applied.requirements.peakRps, 123);
        assert.equal(applied.requirements.latencyP99Ms.read, 333);
        assert.equal(applied.requirements.queueDeadlineSec.read, 17);
        assert.equal(applied.requirements.queueDeadlineSec.payment, 42);
        assert.equal(applied.requirements.latencyP99Ms.payment, 3500);
        assert.equal(
          await page
            .getByRole('spinbutton', {
              name: 'Personal login p99 target (ms)',
              exact: true,
            })
            .inputValue(),
          '1000',
        );
        assert.deepEqual(applied.requirements.untouchedContractMetadata, {
          evidence: 'not measured',
        });
        assert.equal(applied.personalContextNote, 'Preserve unknown context metadata');
        assert.ok(
          Math.abs(
            Object.values(applied.requirements.mix).reduce((a, b) => a + b, 0) - 1,
          ) < 1e-12,
        );
        const graph = await page.evaluate(() => {
          __game.placeComponent('vm-fleet', 1100, 600);
          const node = __game
            .getState()
            .nodes.filter((n) => n.type === 'vm-fleet')
            .at(-1);
          __game.setKnob(node.id, 'units', 3);
          return __game
            .getState()
            .nodes.map((n) => ({ id: n.id, type: n.type, units: n.units }));
        });
        await page
          .getByRole('link', { name: 'All native designs / backups', exact: true })
          .click();
        await page.locator(`a[href="${copyRoute}"]`).click();
        await readyCopy();
        await page.reload();
        await readyCopy();
        assert.equal(
          await page
            .getByRole('textbox', { name: 'Personal case brief', exact: true })
            .inputValue(),
          `${name}: personally authored checkout`,
        );
        assert.deepEqual(
          await page.evaluate(() =>
            __game
              .getState()
              .nodes.map((n) => ({ id: n.id, type: n.type, units: n.units })),
          ),
          graph,
        );
        await page
          .getByRole('button', {
            name: 'Show/export current editable graph',
            exact: true,
          })
          .click();
        await page.getByRole('button', { name: 'Start day', exact: true }).click();
        assert.equal(
          await page
            .getByRole('heading', { name: 'Your native personal trial', exact: true })
            .count(),
          0,
        );
        assert.match(await page.locator('.native-result').innerText(), /new run/);
        const state = await page.evaluate(() => __game.step(86400000));
        assert.equal(state.mode, 'personal');
        assert.equal(state.phase, 'done');
        await page
          .getByRole('heading', { name: 'Your native personal trial', exact: true })
          .waitFor();
        const output = await page.locator('.native-result').innerText();
        assert.match(output, /Not an official graded attempt/);
        assert.match(
          output,
          /unsupported\/unexercised|unsupported as end-to-end proofs/,
        );
        assert.match(
          output,
          /Actual native run output \(separate from canonical expect\)/,
        );
        assert.match(output, /weighted mean of lane interval p99s/);
        assert.match(output, /not a daywide request percentile/);
        assert.match(output, /of served-successful volume/);
        assert.doesNotMatch(output, /of measured time/);
        assert.equal(
          await page.locator('.native-graph-export pre').count(),
          1,
          'run output leaves the separate graph export intact',
        );
        assert.equal(
          await page.locator('.pl-overlay--debrief:not([hidden])').count(),
          0,
        );
        await photo('personal-native-day');
        await page
          .getByRole('button', { name: 'Back to drawing', exact: true })
          .click();
        assert.equal(
          await page
            .getByRole('heading', { name: 'Your native personal trial', exact: true })
            .count(),
          0,
        );
        assert.match(
          await page.locator('.native-result').innerText(),
          /earlier results are stale/,
        );
        assert.equal(await page.locator('.native-graph-export pre').count(), 1);
        await page.evaluate(() => {
          const node = __game.getState().nodes.find((n) => n.type === 'vm-fleet');
          __game.setKnob(node.id, 'units', 4);
          __game.placeComponent('vm-fleet', 1250, 650);
          const added = __game
            .getState()
            .nodes.filter((n) => n.type === 'vm-fleet')
            .at(-1);
          __game.connect(added.id, node.id);
        });
        assert.match(await page.locator('.native-result').innerText(), /graph edited/);
        return {
          copyRoute,
          graph,
          mode: state.mode,
          phase: state.phase,
          output,
          authoredCommonControls: applied.requirements,
          resetAndEditInvalidate: true,
        };
      }))
    )
      return;

    await check('strictContextDraftsAndNoServedSamples', async () => {
      await page
        .getByText(
          'Edit full native case context (requirements, operation mix/goals, traffic, events)',
          { exact: true },
        )
        .click();
      const field = page.getByRole('textbox', {
        name: 'Personal native requirements traffic and events JSON',
        exact: true,
      });
      const valid = JSON.parse(await field.inputValue());
      const applied = (await personal()).copies[copyRoute.split('=')[1]].problem;
      const malformed = [
        [],
        { ...valid, requirements: [] },
        { ...valid, events: [null] },
        { ...valid, events: [{ id: 'unknown-native-event', at: '10:00' }] },
        ...[
          { mix: { read: 1, attack: 1 } },
          { notes: 'not an array' },
          { userRegions: [] },
          { latencyP99Ms: { invented: 30 } },
          { queueDeadlineSec: { invented: 60 } },
        ].map((requirements) => ({
          ...valid,
          requirements: { ...valid.requirements, ...requirements },
        })),
      ];
      for (const invalid of malformed) {
        await field.fill(JSON.stringify(invalid));
        await page
          .getByRole('button', {
            name: 'Apply personal brief / budget / case context',
            exact: true,
          })
          .click();
        await page
          .getByRole('alert')
          .filter({ hasText: 'Personal case context not applied' })
          .waitFor();
        assert.deepEqual(
          (await personal()).copies[copyRoute.split('=')[1]].problem,
          applied,
        );
      }
      await field.fill(JSON.stringify(valid));
      await page
        .getByRole('spinbutton', {
          name: 'Personal peak requests per second',
          exact: true,
        })
        .fill('0');
      await page
        .getByRole('button', {
          name: 'Apply personal brief / budget / case context',
          exact: true,
        })
        .click();
      await readyCopy();
      await page.getByRole('button', { name: 'Start day', exact: true }).click();
      await page.evaluate(() => __game.step(86400000));
      await page
        .getByRole('heading', { name: 'Your native personal trial', exact: true })
        .waitFor();
      const text = await page.locator('.native-result').innerText();
      assert.match(text, /Inconclusive: no served interactive latency samples/);
      assert.doesNotMatch(text, /weighted mean of lane interval p99s/);
      await page.getByRole('button', { name: 'Back to drawing', exact: true }).click();
      return {
        malformedDraftsRejected: malformed.length,
        appliedContextNeverReplacedByInvalidDraft: true,
        zeroSampleReport: text,
      };
    });
    await check('manualSixVmPartialRetailQuote', async () => {
      await page
        .getByText('Optional authored physical hosts · partial retail estimates', {
          exact: true,
        })
        .click();
      const button = page.getByRole('button', {
        name: 'Estimate authored hosts — partial three-cloud quote',
        exact: true,
      });
      const quantities = [
        ['Billable VM hosts', '6'],
        ['Billable hours per host / month', '730'],
        ['Disk GiB per host', '128'],
        ['Authored retail budget (USD/month)', '12000'],
      ];
      for (const [label, value] of quantities) {
        const field = page.getByRole('spinbutton', { name: label, exact: true });
        assert.equal(
          await field.inputValue(),
          '',
          'physical billing controls start blank',
        );
        await field.fill(value);
      }
      assert.equal(await button.isDisabled(), true);
      await page
        .getByRole('textbox', { name: 'Authored billable VM host scope', exact: true })
        .fill(
          'Six manually authored billable app VM hosts only; no DB/cache/control hosts',
        );
      assert.equal(await button.isDisabled(), true);
      await page
        .getByRole('checkbox', {
          name: 'I explicitly authored these physical billing assumptions',
          exact: true,
        })
        .check();
      await button.click();
      await page.locator('.native-cloud-provider').first().waitFor();
      const providers = await page.locator('.native-cloud-provider').allTextContents();
      assert.equal(providers.length, 3);
      for (const [i, amount] of ['538.74', '481.92', '563.56'].entries()) {
        assert.ok(providers[i].includes(`Priced subtotal $${amount}`), providers[i]);
        assert.match(providers[i], /always partial/);
        assert.match(providers[i], /Unpriced \/ excluded coverage/);
        assert.match(providers[i], /does not establish full-budget fit/);
      }
      await photo('authored-partial-quote');
      await page
        .getByText('Advanced provider usage and billing JSON', { exact: true })
        .click();
      const input = page.getByRole('textbox', {
        name: 'Authored physical host and monthly usage JSON',
        exact: true,
      });
      for (const invalid of [
        '{',
        '{"instances":6}',
        '{"instances":1.5,"instanceHoursPerMonth":730,"diskGiBPerInstance":128,"budgetUsd":12000}',
      ]) {
        await input.fill(invalid);
        assert.equal(await page.locator('.native-cloud-provider').count(), 0);
        assert.equal(
          await button.isDisabled(),
          true,
          'invalid billing draft must block quotation',
        );
        assert.equal(await page.locator('.native-cloud-provider').count(), 0);
      }
      return {
        authored: { instances: 6, hours: 730, diskGiB: 128, budget: 12000 },
        providers,
        invalidDraftsSuppressed: 3,
      };
    });
    await check('normalizationNoticeAndExportSurviveActualRun', async () => {
      await inspect('ad-serving');
      await page
        .getByRole('button', { name: 'Create editable personal copy', exact: true })
        .click();
      await readyCopy();
      copyRoute = new URL(page.url()).hash;
      await page
        .locator('.native-import-notice')
        .getByText(/Native import normalized/)
        .waitFor();
      const notice = await page.locator('.native-import-notice').innerText();
      await page
        .getByRole('button', {
          name: 'Show/export current editable graph',
          exact: true,
        })
        .click();
      await page.getByRole('button', { name: 'Start day', exact: true }).click();
      await page.evaluate(() => __game.step(86400000));
      await page
        .getByRole('heading', { name: 'Your native personal trial', exact: true })
        .waitFor();
      assert.equal(await page.locator('.native-import-notice').innerText(), notice);
      assert.equal(await page.locator('.native-graph-export pre').count(), 1);
      await page.getByRole('button', { name: 'Back to drawing', exact: true }).click();
      assert.equal(await page.locator('.native-import-notice').innerText(), notice);
      return { notice, separateExportRetained: true };
    });
    await check('backupAndQuotaRefusesWorkspaceReplacement', async () => {
      const data = await personal();
      assert.ok(data.backups.some((b) => b.copy?.caseId === 'tenant-metrics'));
      assert.ok(data.backups.some((b) => b.copy?.caseId === 'payments-checkout'));
      assert.ok(data.backups.length <= 20);
      const before = await page.evaluate((k) => localStorage.getItem(k), key);
      const unsaved = await page.evaluate((k) => {
        globalThis.__nativeSmokeSetItem = Storage.prototype.setItem;
        Storage.prototype.setItem = function (name, value) {
          if (name === k)
            throw new DOMException(
              'Native acceptance quota fixture',
              'QuotaExceededError',
            );
          return globalThis.__nativeSmokeSetItem.call(this, name, value);
        };
        __game.placeComponent('vm-fleet', 1300, 800);
        const graph = __game.getState().nodes.map((n) => n.id);
        location.hash = '#/designs';
        return graph;
      }, key);
      await page
        .getByRole('alert')
        .filter({ hasText: 'Personal workspace not replaced' })
        .waitFor();
      assert.equal(new URL(page.url()).hash, copyRoute);
      assert.deepEqual(
        await page.evaluate(() => __game.getState().nodes.map((n) => n.id)),
        unsaved,
      );
      assert.equal(await page.evaluate((k) => localStorage.getItem(k), key), before);
      await photo('quota-retains-unsaved');
      await page.evaluate(() => {
        Storage.prototype.setItem = globalThis.__nativeSmokeSetItem;
      });
      return { backups: data.backups.length, retainedUnsavedNodeCount: unsaved.length };
    });
    await check('canonicalPracticeRecordsUntouched', async () => {
      const after = await page.evaluate(() =>
        Object.fromEntries(
          Object.keys(localStorage)
            .filter((k) => k.startsWith('hotpath.v1.'))
            .map((k) => [k, localStorage.getItem(k)]),
        ),
      );
      assert.deepEqual(after, official);
      return { keys: Object.keys(after), byteForByteUnchanged: true };
    });
    await check('desktopMobileLayout', async () => {
      const size = await page.evaluate(() => ({
        innerWidth,
        scrollWidth: document.documentElement.scrollWidth,
        editorWidth: document.querySelector('.native-editor').getBoundingClientRect()
          .width,
      }));
      assert.ok(size.scrollWidth <= size.innerWidth + 2, JSON.stringify(size));
      assert.ok(size.editorWidth > 250);
      return size;
    });
    await check('rootCanvasAndStorageStayIntact', async () => {
      assert.equal(root.isClosed(), false);
      assert.equal(
        await root
          .getByRole('heading', { name: 'Use-case designs', exact: true })
          .count(),
        1,
      );
      const now = await root.evaluate(
        (keys) => Object.fromEntries(keys.map((k) => [k, localStorage.getItem(k)])),
        Object.keys(rootStorage),
      );
      assert.deepEqual(now, rootStorage);
      await root
        .getByRole('button', { name: 'Back to simulator', exact: true })
        .click();
      assert.deepEqual(
        await root
          .locator('[data-hit="node"]')
          .evaluateAll((nodes) => nodes.map((n) => n.getAttribute('data-kind')).sort()),
        rootGraph,
      );
      return {
        rootStillOpen: true,
        rootKeys: Object.keys(rootStorage),
        restoredGraph: rootGraph,
      };
    });
  } finally {
    if (page !== root) await photo('final').catch(() => {});
    await context.close();
  }
}

try {
  await Promise.all([
    round('desktop', { width: 1600, height: 1000 }),
    round('mobile', { width: 390, height: 844 }),
  ]);
} finally {
  await browser.close();
  report.finishedAt = new Date().toISOString();
  report.passed = Object.values(report.viewports).every(
    (v) =>
      !v.errors.length &&
      !v.failedAssets.length &&
      Object.values(v.checks).every((c) => c.passed),
  );
  writeFileSync(resolve(out, 'acceptance.json'), JSON.stringify(report, null, 2));
  console.log(
    JSON.stringify(
      {
        passed: report.passed,
        evidence: out,
        viewports: Object.fromEntries(
          Object.entries(report.viewports).map(([name, v]) => [
            name,
            {
              checks: Object.fromEntries(
                Object.entries(v.checks).map(([label, c]) => [
                  label,
                  c.passed ? 'pass' : c.error,
                ]),
              ),
              errors: v.errors,
              failedAssets: v.failedAssets,
            },
          ]),
        ),
      },
      null,
      2,
    ),
  );
  if (!report.passed) process.exitCode = 1;
}
