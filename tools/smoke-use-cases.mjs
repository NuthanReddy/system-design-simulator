import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium, expect } from '@playwright/test';

// Run against the compiled preview; never rebuild or reuse a browser profile.
// SITE_URL and SMOKE_OUT may override the defaults. The entire run is bounded.
const base = new URL(
  process.env.SITE_URL ?? 'http://127.0.0.1:4173/system-design-simulator/',
);
const out = resolve(process.env.SMOKE_OUT ?? resolve('test-results', 'use-case-smoke'));
mkdirSync(out, { recursive: true });
const report = {
  base: base.href,
  startedAt: new Date().toISOString(),
  browser: 'fresh headless msedge context',
  status: 'running',
  stage: 'launch',
  errors: [],
  failedAssets: [],
  checks: {},
  screenshots: [],
  limitations:
    'Successful goodput and p99 are simulated observations, not proof of URL correctness, durable storage, recovery, or no lost acknowledged writes.',
};
let browser;
let page;
const watchdog = setTimeout(() => {
  report.status = 'failed';
  report.failure = { message: 'Whole regression exceeded its 150-second bound' };
  writeFileSync(
    resolve(out, 'use-case-smoke-results.json'),
    JSON.stringify(report, null, 2),
  );
  void browser?.close();
}, 150_000);
const stage = (name) => {
  report.stage = name;
  console.log(`Checking: ${name}`);
};
const button = (name) => page.getByRole('button', { name, exact: true });
const input = (name) => page.getByRole('spinbutton', { name, exact: true });
const catalog = () => page.locator('.uc-root');
const costs = () => page.getByRole('region', { name: 'Three-cloud retail estimate' });
const query = () => {
  const url = new URL(page.url());
  assert.equal(url.pathname, base.pathname, 'Pages base path changed');
  return url.searchParams;
};
const graph = (target = page) =>
  target.evaluate(() => ({
    nodes: [...document.querySelectorAll('.cv-node[data-id]')]
      .map((node) => ({
        id: node.dataset.id,
        kind: node.dataset.kind,
        transform: node.getAttribute('transform'),
      }))
      .sort((a, b) => a.id.localeCompare(b.id)),
    edges: [...document.querySelectorAll('[data-hit="edge"]')]
      .map((edge) => edge.dataset.id)
      .sort(),
  }));
const screenshot = async (name) => {
  const path = resolve(out, name);
  await page.screenshot({ path, fullPage: false });
  report.screenshots.push({ path, viewport: page.viewportSize(), url: page.url() });
};
const menu = async (name) => {
  await button('Menu').click();
  await page.getByRole('menuitem', { name, exact: true }).click();
};
const setDraft = async (name, value) => {
  await input(name).fill(value);
  await input(name).press('Tab');
};
const metricValues = async () => {
  const values = {};
  for (const row of await page.locator('.traffic-metric').all()) {
    const label = (await row.locator('.label').textContent()).trim();
    values[label] = (
      await row.locator('.num, .traffic-no-replies').textContent()
    ).trim();
  }
  return values;
};
const parseRate = (text) => {
  assert.match(text, /^[\d.,]+[km]?\/s$/, `Unrecognized observed rate: ${text}`);
  return (
    Number.parseFloat(text.replaceAll(',', '')) *
    (text.includes('k') ? 1000 : text.includes('m') ? 1_000_000 : 1)
  );
};
const parseMs = (text) => {
  assert.match(text, /^[\d.]+(?:ms|s)$/, `No successful observed latency: ${text}`);
  return Number.parseFloat(text) * (text.endsWith('ms') ? 1 : 1000);
};
const mobileGeometry = () =>
  page.evaluate(() => {
    const root = document.querySelector('.uc-root');
    const controls = [...root.querySelectorAll('button, input, summary, a')]
      .filter((element) => element.checkVisibility())
      .filter((element) => !element.closest('.uc-cost-scroll'))
      .map((element) => {
        const box = element.getBoundingClientRect();
        return {
          text: element.textContent.trim() || element.labels?.[0]?.textContent.trim(),
          left: box.left,
          right: box.right,
          width: box.width,
          height: box.height,
          fontPx: Number.parseFloat(getComputedStyle(element).fontSize),
          clientWidth: element.clientWidth,
          scrollWidth: element.scrollWidth,
        };
      });
    return {
      viewportWidth: innerWidth,
      documentWidth: document.documentElement.scrollWidth,
      controls,
    };
  });

try {
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const context = await browser.newContext({
    viewport: { width: 1700, height: 1100 },
    reducedMotion: 'reduce',
  });
  page = await context.newPage();
  page.setDefaultTimeout(10_000);
  page.setDefaultNavigationTimeout(15_000);
  page.on('pageerror', (error) => report.errors.push(error.message));
  page.on('response', (response) => {
    if (response.url().startsWith(base.href) && response.status() >= 400)
      report.failedAssets.push(`${response.status()} ${response.url()}`);
  });
  page.on('requestfailed', (request) => {
    if (request.url().startsWith(base.href))
      report.failedAssets.push(`${request.failure()?.errorText} ${request.url()}`);
  });

  stage('direct Pages query survives reload');
  const direct = new URL(base);
  direct.search = '?view=use-case-designs&case=url-shortener';
  await page.goto(direct.href);
  await page.getByRole('heading', { name: 'URL shortener', exact: true }).waitFor();
  report.checks.compiledAssets = await page
    .locator('script[src]')
    .evaluateAll((scripts) => scripts.map((script) => script.src));
  await page.reload();
  await catalog().waitFor();
  assert.equal(query().get('view'), 'use-case-designs');
  assert.equal(query().get('case'), 'url-shortener');
  report.checks.directReload = page.url();

  stage('four genuine catalog cases and separate Practice URL');
  const entries = [
    ['url-shortener', 'URL shortener'],
    ['chat', 'Store-and-forward chat'],
    ['social-feed', 'Social feed fan-out'],
    ['rate-limiter', 'Rate-limited API'],
  ];
  const nav = page.getByRole('navigation', { name: 'Use-case designs', exact: true });
  assert.equal(await nav.getByRole('button').count(), 4);
  report.checks.catalogCases = [];
  for (const [id, title] of entries) {
    await nav.getByRole('button', { name: title, exact: true }).click();
    await page.getByRole('heading', { name: title, exact: true }).waitFor();
    assert.equal(query().get('case'), id);
    assert.ok((await catalog().getByRole('spinbutton').count()) > 0);
    assert.ok(await button('Open editable copy').isEnabled());
    report.checks.catalogCases.push({ id, title });
  }
  await nav.getByRole('button', { name: 'URL shortener', exact: true }).click();
  const practice = new URL(
    await page
      .getByRole('link', { name: 'Practice this use case', exact: true })
      .getAttribute('href'),
    page.url(),
  );
  assert.equal(practice.pathname, `${base.pathname}learning/`);
  assert.equal(practice.hash, '#/practice/url-shortener');
  assert.equal(practice.searchParams.get('view'), null);
  report.checks.practiceHref = practice.href;

  stage('previous real sample graph');
  await page.goto(new URL('?example=cache-policies', base).href);
  await page.locator('.cv-node[data-kind="cache"]').waitFor();
  if (await button('Skip tour').isVisible()) await button('Skip tour').click();
  // Make the sample genuinely owned through the UI, not a protected URL preset.
  await page.locator('.cv-node[data-id="api"]').click();
  await page
    .getByRole('textbox', { name: 'Node name', exact: true })
    .fill('Phase1 own cache API');
  await page.getByRole('textbox', { name: 'Node name', exact: true }).press('Tab');
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const raw = localStorage.getItem('breakscale.session.v1');
          return (
            raw &&
            JSON.parse(raw).topology.nodes.some(
              (node) => node.id === 'api' && node.label === 'Phase1 own cache API',
            )
          );
        }),
      { timeout: 5000 },
    )
    .toBe(true);
  const previous = await graph();
  assert.ok(previous.nodes.length > 0 && previous.edges.length > 0);
  report.checks.previousSample = previous;
  await menu('Use-case designs');
  await catalog().waitFor();

  stage('required empty peak draft blocks Open');
  await input('Peak requests').fill('');
  assert.equal(await input('Peak requests').getAttribute('aria-invalid'), 'true');
  await expect(button('Open editable copy')).toBeDisabled({ timeout: 3000 });
  report.checks.emptyRequiredDraftBlocked = true;
  await input('Peak requests').press('Escape');
  await setDraft('Peak requests', '100');
  await setDraft('Read share', '57');
  await expect(input('Create a short link (writes)')).toHaveValue('43');
  await expect(input('Resolve a short link (reads)')).toHaveValue('57');
  report.checks.cleanPercentageRates = {
    peak: 100,
    readShare: 57,
    creators: 43,
    redirects: 57,
  };
  await setDraft('Peak requests', '1000');
  await setDraft('Read share', '99');
  assert.equal(await input('Create a short link (writes)').inputValue(), '10');
  assert.equal(await input('Resolve a short link (reads)').inputValue(), '990');
  report.checks.editedBriefClientRates = { creators: 10, redirects: 990 };

  stage('seven-host actual partial subtotals and dated official sources');
  assert.match(await costs().innerText(), /7 authored app instances/);
  const subtotalRows = await costs()
    .locator('.uc-cost-scroll')
    .first()
    .locator('tbody tr')
    .allTextContents();
  for (const [index, provider, price] of [
    [0, 'Azure', '$628.53'],
    [1, 'AWS', '$562.24'],
    [2, 'Google Cloud', '$657.48'],
  ]) {
    assert.ok(subtotalRows[index].includes(provider));
    assert.ok(subtotalRows[index].includes(price));
    assert.match(subtotalRows[index], /Partial; not a full-design budget verdict/);
  }
  assert.match(await costs().locator('caption').innerText(), /2026-11-26/);
  report.checks.actualSevenHostSubtotals = subtotalRows;
  report.checks.sources = [];
  for (const provider of ['Azure', 'AWS', 'Google Cloud']) {
    const summary = costs()
      .locator('summary')
      .filter({
        hasText: `${provider} rate calculation and unpriced items`,
      });
    await summary.click();
    const details = summary.locator('..');
    const sources = await details
      .getByRole('link', { name: 'Source (2026-11-26)', exact: true })
      .evaluateAll((links) => links.map((link) => link.href));
    assert.ok(sources.length >= 2);
    for (const source of sources)
      assert.match(
        new URL(source).hostname,
        /^(prices\.azure\.com|pricing\.us-east-1\.amazonaws\.com|cloud\.google\.com)$/,
      );
    assert.match(await details.innerText(), /Unpriced or excluded/);
    report.checks.sources.push({ provider, sources });
    await summary.click();
  }

  stage('invalid billing numeric draft never presents budget pass');
  await costs()
    .locator('summary')
    .filter({ hasText: 'Billable usage assumptions and optional meters' })
    .click();
  await input('Active hours per app instance').fill('-1');
  assert.equal(
    await input('Active hours per app instance').getAttribute('aria-invalid'),
    'true',
  );
  const billingAlert = costs()
    .getByRole('alert')
    .filter({ hasText: 'Correct the invalid billing draft' });
  await billingAlert.waitFor();
  assert.match(await billingAlert.innerText(), /Correct the invalid billing draft/);
  assert.equal(await costs().locator('table').count(), 0);
  assert.doesNotMatch(
    await costs().innerText(),
    /budget (?:passed|pass|met)|within budget/i,
  );
  report.checks.invalidBilling = await billingAlert.innerText();
  await input('Active hours per app instance').press('Escape');
  assert.equal(await input('Active hours per app instance').inputValue(), '730');
  await expect(costs().locator('table')).toHaveCount(4, { timeout: 3000 });

  stage('fractional database operation draft is rejected without pageerror');
  const databaseToggle = costs().getByRole('checkbox', {
    name: 'Price explicitly authored database operations/throughput',
    exact: true,
  });
  await databaseToggle.check();
  await expect(input('DynamoDB item size')).toHaveValue('0.5');
  await expect(input('DynamoDB item size')).not.toHaveAttribute('aria-invalid', 'true');
  const readsDraft = input('Monthly database reads after cache and retries');
  await readsDraft.fill('1.5');
  await expect(readsDraft).toHaveAttribute('aria-invalid', 'true');
  await billingAlert.waitFor();
  assert.deepEqual(report.errors, []);
  report.checks.fractionalDatabaseDraft = {
    value: await readsDraft.inputValue(),
    alert: await billingAlert.innerText(),
    pageerrors: [...report.errors],
  };
  await readsDraft.press('Escape');
  await expect(readsDraft).toHaveValue('0');
  await databaseToggle.uncheck();
  await expect(costs().locator('table')).toHaveCount(4, { timeout: 3000 });

  stage('desktop and 390x844 mobile cost reachability');
  await catalog().evaluate((element) => element.scrollTo(0, 0));
  await screenshot('use-case-desktop-brief.png');
  await costs().locator('h3').scrollIntoViewIfNeeded();
  await screenshot('use-case-desktop-cost.png');
  await page.setViewportSize({ width: 390, height: 844 });
  await catalog().evaluate((element) => element.scrollTo(0, 0));
  await screenshot('use-case-mobile-brief.png');
  const geometry = await mobileGeometry();
  report.checks.mobileGeometry = geometry;
  assert.ok(
    geometry.documentWidth <= 390,
    `Document overflow: ${geometry.documentWidth}px`,
  );
  for (const control of geometry.controls) {
    assert.ok(
      control.left >= -1 && control.right <= 391,
      `Clipped control: ${JSON.stringify(control)}`,
    );
    assert.ok(
      control.fontPx >= 12 && control.height >= 16,
      `Illegible control: ${JSON.stringify(control)}`,
    );
    assert.ok(
      control.scrollWidth <= control.clientWidth + 1,
      `Control content clipped: ${JSON.stringify(control)}`,
    );
  }
  report.checks.mobileTables = [];
  for (const provider of ['Azure', 'AWS', 'Google Cloud']) {
    const summary = costs()
      .locator('summary')
      .filter({
        hasText: `${provider} rate calculation and unpriced items`,
      });
    await summary.scrollIntoViewIfNeeded();
    await summary.click();
    const wrap = summary.locator('..').locator('.uc-cost-scroll');
    await wrap.scrollIntoViewIfNeeded();
    const scroll = await wrap.evaluate((element) => {
      const lastCell = element.querySelector('tr:last-child td:last-child');
      element.scrollLeft = element.scrollWidth;
      const box = element.getBoundingClientRect();
      const cell = lastCell.getBoundingClientRect();
      return {
        clientWidth: element.clientWidth,
        scrollWidth: element.scrollWidth,
        scrollLeft: element.scrollLeft,
        overflowX: getComputedStyle(element).overflowX,
        rightmostCellReached: cell.right <= box.right + 1 && cell.left >= box.left - 1,
      };
    });
    report.checks.mobileTables.push({ provider, ...scroll });
    assert.ok(scroll.rightmostCellReached, `${provider} last cost column unreachable`);
    if (scroll.scrollWidth > scroll.clientWidth)
      assert.ok(['auto', 'scroll'].includes(scroll.overflowX) && scroll.scrollLeft > 0);
    if (provider === 'Azure') await screenshot('use-case-mobile-cost.png');
    await summary.scrollIntoViewIfNeeded();
    await summary.click();
  }
  assert.ok((await mobileGeometry()).documentWidth <= 390);

  stage('editable copy has actual six-node graph and 10/990 client configuration');
  await page.setViewportSize({ width: 1700, height: 1100 });
  await button('Open editable copy').click();
  await page.locator('.cv-node[data-id="creators"]').waitFor();
  const opened = await graph();
  assert.deepEqual(
    opened.nodes.map((node) => node.id).sort(),
    [
      'creators',
      'create-api',
      'redirects',
      'resolve-api',
      'redirect-cache',
      'links-db',
    ].sort(),
  );
  assert.deepEqual(
    opened.edges,
    [
      'creators>create-api',
      'create-api>links-db',
      'redirects>resolve-api',
      'resolve-api>redirect-cache',
      'resolve-api>links-db',
      'redirect-cache>links-db',
    ].sort(),
  );
  assert.equal(query().get('view'), null);
  report.checks.openedGraph = opened;
  if (await button('Skip tour').isVisible()) await button('Skip tour').click();
  if (await button('Hide components').isVisible())
    await button('Hide components').click();
  await button('Fit the diagram on screen').click();
  report.checks.actualClientRates = {};
  for (const [id, rate] of [
    ['creators', '10'],
    ['redirects', '990'],
  ]) {
    await page.locator(`.cv-node[data-id="${id}"]`).click();
    const rateControl = page.locator('.ins input[type="range"]').first();
    assert.equal(await rateControl.inputValue(), rate, `${id} actual graph rate`);
    assert.ok(
      await rateControl.isEnabled(),
      'Opened graph configuration is not editable',
    );
    report.checks.actualClientRates[id] = await rateControl.inputValue();
  }

  stage('successful goodput and observed p99 after sufficient simulation');
  await button('Pause').waitFor();
  await page.waitForFunction(
    () => {
      const text = document.body.innerText.match(/Time ([\d.]+)s/);
      return text && Number(text[1]) >= 10;
    },
    null,
    { timeout: 25_000 },
  );
  report.checks.observedRuntime = await metricValues();
  report.checks.observedRuntime.simulationTime = (
    await page.locator('body').innerText()
  ).match(/Time ([\d.]+)s/)?.[1];
  assert.ok(parseRate(report.checks.observedRuntime.Goodput) > 0);
  const p99 = parseMs(report.checks.observedRuntime['System p99']);
  assert.ok(
    p99 > 0 && p99 < 200,
    `Observed successful p99 ${p99}ms is not below 200ms`,
  );
  if (await button('Show charts').isVisible()) await button('Show charts').click();
  await screenshot('use-case-running-copy.png');

  stage('browser Back and Forward are non-destructive');
  await page.goBack();
  await catalog().waitFor();
  assert.equal(query().get('view'), 'use-case-designs');
  await page.goForward();
  await page.locator('.cv-node[data-id="creators"]').waitFor();
  assert.deepEqual(await graph(), opened);
  report.checks.browserHistoryPreservedGraph = true;

  stage('fresh own document and plain reload preserve copied topology and rates');
  const ownReload = await context.newPage();
  ownReload.setDefaultTimeout(10_000);
  ownReload.on('pageerror', (error) => report.errors.push(error.message));
  ownReload.on('response', (response) => {
    if (response.url().startsWith(base.href) && response.status() >= 400)
      report.failedAssets.push(`${response.status()} ${response.url()}`);
  });
  ownReload.on('requestfailed', (request) => {
    if (request.url().startsWith(base.href))
      report.failedAssets.push(`${request.failure()?.errorText} ${request.url()}`);
  });
  await ownReload.goto(base.href);
  await ownReload.locator('.cv-node[data-id="creators"]').waitFor();
  await ownReload.reload();
  await ownReload.locator('.cv-node[data-id="creators"]').waitFor();
  assert.deepEqual(await graph(ownReload), opened);
  const plainUrl = new URL(ownReload.url());
  assert.equal(plainUrl.hash, '');
  for (const key of ['view', 'example', 'challenge', 'design'])
    assert.equal(plainUrl.searchParams.get(key), null);
  for (const [id, rate] of [
    ['creators', '10'],
    ['redirects', '990'],
  ]) {
    await ownReload.locator(`.cv-node[data-id="${id}"]`).click();
    await expect(ownReload.locator('.ins input[type="range"]').first()).toHaveValue(
      rate,
    );
  }
  report.checks.freshOwnReload = {
    url: ownReload.url(),
    graph: await graph(ownReload),
    creators: 10,
    redirects: 990,
  };
  await ownReload.close();
  await page.bringToFront();

  stage('Undo and Your designs retain previous sample graph');
  await button('Undo').click();
  await page.locator(`.cv-node[data-id="${previous.nodes[0].id}"]`).waitFor();
  assert.deepEqual(await graph(), previous);
  report.checks.undoRestoredPreviousSample = true;
  await menu('Your designs');
  const shelf = page.getByRole('dialog', { name: 'Your designs', exact: true });
  await shelf.waitFor();
  assert.equal(await shelf.locator('.dz-item').count(), 1);
  report.checks.savedPreviousSampleName = await shelf
    .locator('.dz-item')
    .first()
    .innerText();
  await shelf.locator('.dz-item button').first().click();
  await page.locator(`.cv-node[data-id="${previous.nodes[0].id}"]`).waitFor();
  assert.deepEqual(await graph(), previous);
  report.checks.yourDesignsRestoredPreviousSample = true;
  assert.deepEqual(report.errors, []);
  assert.deepEqual(report.failedAssets, []);
  report.status = 'passed';
} catch (error) {
  report.status = 'failed';
  report.failure = { stage: report.stage, message: error.message, stack: error.stack };
  if (page && !page.isClosed()) {
    report.failure.url = page.url();
    report.failure.visibleText = (
      await page
        .locator('body')
        .innerText()
        .catch(() => '')
    ).slice(0, 16_000);
    await screenshot('use-case-defect.png').catch(() => {});
  }
  process.exitCode = 1;
} finally {
  clearTimeout(watchdog);
  report.finishedAt = new Date().toISOString();
  writeFileSync(
    resolve(out, 'use-case-smoke-results.json'),
    JSON.stringify(report, null, 2),
  );
  await browser?.close();
  console.log(JSON.stringify(report, null, 2));
}
