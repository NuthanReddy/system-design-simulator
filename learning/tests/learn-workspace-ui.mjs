// Bounded built-preview verification. Does not start or alter a shared server.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { lessons } from '../content/lessons/index.js';
import { transferFor } from '../content/transfers.js';

const base = process.env.LEARN_BASE || 'http://127.0.0.1:4191/system-design-simulator/learning/';
const output = process.env.LEARN_ARTIFACTS;
if (output) fs.mkdirSync(output, { recursive: true });
const browser = await chromium.launch({ headless: true });
const results = [];
const ready = async page => {
  await page.waitForSelector('.study-workspace');
  await page.waitForFunction(() => !document.querySelector('#sh-main')?.hasAttribute('aria-busy'));
};
try {
  for (const [name, width, height] of [['desktop', 1440, 960], ['mobile', 390, 844]].filter(([name]) => !process.env.LEARN_LAYOUT || process.env.LEARN_LAYOUT === name)) {
    const context = await browser.newContext({ viewport: { width, height }, serviceWorkers: 'block', reducedMotion: 'reduce', isMobile: name === 'mobile', hasTouch: name === 'mobile' });
    await context.addInitScript(() => localStorage.setItem('hotpath.v1.settings', JSON.stringify({ soundMuted: true, reducedMotion: 'reduce' })));
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(base + '#/learn');
    await ready(page);
    assert.equal(await page.locator('.study-lesson-row').count(), lessons.length);
    assert.equal(await page.locator('.study-enter').textContent(), 'Start: Your first system');
    assert.equal(await page.locator('.study-total').textContent(), `0 of ${lessons.length} lessons completed`);
    const geometry = await page.evaluate(() => ({
      overflow: document.documentElement.scrollWidth > innerWidth,
      mainOverflow: document.querySelector('#sh-main').scrollWidth > document.querySelector('#sh-main').clientWidth,
      canvas: getComputedStyle(document.querySelector('.sh-shell')).backgroundColor,
      font: getComputedStyle(document.querySelector('.study-workspace')).fontFamily,
      primary: getComputedStyle(document.querySelector('.study-enter')).backgroundColor,
      previewVisible: document.querySelector('.study-enter').getBoundingClientRect().bottom <= innerHeight,
    }));
    assert(!geometry.overflow && !geometry.mainOverflow, `${name}: no horizontal overflow`);
    assert(geometry.previewVisible, `${name}: named entry is in the first viewport`);
    if (output) await page.screenshot({ path: path.join(output, `after-${name}.png`) });

    await page.getByLabel('Search all lessons').fill('quorum');
    await page.waitForFunction(() => location.hash.includes('q=quorum') && document.querySelector('#study-count').textContent.includes('match'));
    if (name === 'mobile') await page.getByRole('button', { name: /Browse \d+ lessons/ }).click();
    await page.getByRole('link', { name: /Copies and quorums.*Not started/ }).click();
    await page.waitForFunction(() => document.querySelector('#study-lesson-title').textContent === 'Copies and quorums');
    assert.equal(await page.locator('.study-enter').textContent(), 'Start: Copies and quorums');
    assert(await page.locator('.study-outline').textContent().then(t => t.includes('What overlap proves')));
    assert.equal(await page.evaluate(() => localStorage.getItem('hotpath.v1.lessonPositions')), null, 'preview never starts a lesson');
    const selectionHash = await page.evaluate(() => location.hash);
    await page.reload(); await ready(page);
    assert.equal(await page.getByLabel('Search all lessons').inputValue(), 'quorum');
    assert.equal(await page.locator('#study-lesson-title').textContent(), 'Copies and quorums');
    await page.locator('.study-enter').click();
    await page.waitForSelector('.sh-lp-card');
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await page.waitForSelector('.fg-bench');
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('.sh-lp-card h2')?.textContent === 'Worked example: a zone goes dark');
    if (output && name === 'desktop') await page.screenshot({ path: path.join(output, 'lesson-desktop.png') });
    await page.getByRole('link', { name: 'Back to lessons', exact: true }).click();
    await ready(page);
    assert.equal(await page.getByLabel('Search all lessons').inputValue(), 'quorum');
    assert.equal(await page.locator('#study-lesson-title').textContent(), 'Copies and quorums');
    assert.equal(await page.locator('.study-enter').textContent(), 'Resume: Copies and quorums');
    assert((await page.locator('.study-enter').getAttribute('href')).includes('step=2'));
    await page.locator('.study-enter').click();
    await page.waitForFunction(() => document.querySelector('.sh-lp-card h2')?.textContent === 'Worked example: a zone goes dark');
    await page.goBack(); await ready(page);
    assert.equal(await page.locator('.study-enter').textContent(), 'Resume: Copies and quorums');
    await page.reload(); await ready(page);
    assert((await page.locator('.study-enter').getAttribute('href')).includes('step=2'));

    await page.getByLabel('Search all lessons').fill('nothing-matches-this-query');
    await page.waitForSelector('.study-empty', { state: 'attached' });
    assert.equal(await page.locator('#study-lesson-title').textContent(), 'No lessons match your search');
    assert.equal(await page.locator('.study-enter').count(), 0);
    await page.getByRole('button', { name: 'Clear search', exact: true }).click();
    await page.waitForFunction(n => document.querySelectorAll('.study-lesson-row').length === n, lessons.length);
    assert.equal(await page.getByLabel('Search all lessons').inputValue(), '');
    if (name === 'desktop') {
      const search = page.getByLabel('Search all lessons');
      await search.focus(); await search.press('Enter');
      assert.equal(await page.evaluate(() => document.activeElement.id), 'study-lesson-title');
      await page.locator('.study-lesson-row').first().focus();
      await page.keyboard.press('End');
      assert.equal(await page.evaluate(title => document.activeElement.textContent.includes(title), lessons.at(-1).title), true);
      const focus = await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle);
      assert.equal(focus, 'solid');
    }

    // Complete one real lesson through prediction, quiz and transfer controls.
    if (name === 'desktop') {
      await page.goto(base + selectionHash); await ready(page);
      await page.locator('.study-enter').click(); await page.waitForSelector('.sh-lp-card');
      const lesson = lessons.find(l => l.id === 'copies-quorums');
      const transfer = transferFor(lesson.id);
      for (let i = 2; i < lesson.steps.length; i++) {
        const step = lesson.steps[i];
        await page.waitForFunction(i => document.querySelector('.study-step-location')?.textContent.startsWith(`Step ${i + 1} `), i);
        if (step.kind === 'quiz') {
          await page.getByLabel('Your calculation or prediction').fill('I expect the required replica reply counts to determine whether the operation completes.');
          await page.getByRole('button', { name: 'Commit prediction and see choices' }).click();
          await page.locator('.sh-choice').filter({ hasText: step.choices[step.answer] }).click();
        }
        if (step.kind === 'defend') {
          await page.getByLabel('Your answer', { exact: true }).fill('A local acknowledgement reduces the communication wait but can lose acknowledged writes when that zone disappears. A durable remote copy preserves the zone-loss promise. Repair needs headroom.');
          await page.getByRole('button', { name: 'Reveal the model answer', exact: true }).click();
        }
        await page.getByRole('button', { name: 'Continue', exact: true }).click();
      }
      await page.getByLabel('Your calculation or prediction').fill('R must exceed N minus W, so three read replies intersect a completed write; the minimum overlap is one.');
      await page.getByRole('button', { name: 'Commit prediction and see choices' }).click();
      await page.locator('.sh-choice').filter({ hasText: transfer.choices[transfer.answer] }).click();
      await page.getByRole('spinbutton').fill(String(transfer.value));
      await page.getByRole('button', { name: 'Check my prediction', exact: true }).click();
      await page.getByRole('button', { name: 'Finish lesson', exact: true }).click();
      await page.waitForSelector('.sh-lp-done');
      await page.getByRole('link', { name: 'Back to lessons', exact: true }).click(); await ready(page);
      assert.equal(await page.locator('.study-enter').textContent(), 'Revisit: Copies and quorums');
      assert.equal(await page.locator('.study-total').textContent(), `1 of ${lessons.length} lessons completed`);
    }
    assert.deepEqual(errors, []);
    results.push({ layout: name, geometry, searchSelectionReload: 'passed', namedStart: 'passed', returnResumeStep: 2, historyReload: 'passed', emptyClear: 'passed', keyboard: name === 'desktop' ? 'passed' : 'mobile preview reachable', completion: name === 'desktop' ? 'real quiz and transfer completed' : 'bookmark retained', errors });
    await context.close();
  }
  if (output) fs.writeFileSync(path.join(output, 'functional-results.json'), JSON.stringify(results, null, 2));
  console.log(JSON.stringify(results, null, 2));
} finally {
  await browser.close();
}
