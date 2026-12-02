import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';
import vm from 'node:vm';
import { integratedLearnTarget } from '../core/learn-route.js';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
function boot(hash) {
  const page = new JSDOM(html, { url: `http://localhost/learning/${hash}`, runScripts: 'outside-only' });
  const script = [...page.window.document.head.querySelectorAll('script')]
    .find(script => script.textContent.includes("d.classList.add('sd-booting')"));
  let timers = 0;
  page.window.setTimeout = () => { timers++; };
  page.window.eval(script.textContent);
  return { page, timers };
}
test('slow nonhome startup masks the entire old shell without a timed wrong-home fallback', () => {
  const { page, timers } = boot('#/simulator/practice/url-shortener');
  assert.equal(timers, 0);
  assert.ok(page.window.document.documentElement.classList.contains('sd-booting'));
  assert.equal(page.window.getComputedStyle(page.window.document.querySelector('#app')).visibility, 'hidden');
  assert.match(page.window.location.hash, /^#\/simulator\/practice\/url-shortener$/);
  page.window.close();
});
test('an actual module startup failure replaces hidden chrome with a visible explicit error', () => {
  const { page } = boot('#/learn');
  page.window.dispatchEvent(new page.window.Event('sd:boot-failed'));
  const app = page.window.document.querySelector('#app');
  assert.match(app.textContent, /workspace could not open/);
  assert.equal(app.querySelectorAll('.sh-nav').length, 0);
  assert.equal(app.querySelector('[role=alert] a').getAttribute('href'), '../?workspace=learn');
  assert.equal(app.querySelector('[role=alert] button').textContent, 'Reload workspace');
  assert.notEqual(page.window.getComputedStyle(app).visibility, 'hidden');
  page.window.close();
});
test('legacy Learn forwards in the head before native startup, preserving preview vs opened lesson and zero-based steps', () => {
  const page = new JSDOM(html);
  const script = page.window.document.querySelector('script[data-learn-forward]').textContent;
  for (const [hash, search] of [
    ['#/learn', '?workspace=learn'],
    ['#/learn/', '?workspace=learn'],
    ['#/learn?lesson=copies-quorums&q=quorum', '?workspace=learn&topic=copies-quorums&q=quorum'],
    ['#/learn/copies-quorums?q=quorum&step=0', '?workspace=learn&lesson=copies-quorums&q=quorum&step=0'],
    ['#/learn/not-a-lesson?step=3', '?workspace=learn&lesson=not-a-lesson&step=3'],
    ['#/intro?step=2', '?workspace=learn&lesson=intro&step=2'],
  ]) {
    const href = `https://example.test/system-design-simulator/learning/${hash}`;
    let forwarded, masked = false;
    vm.runInNewContext(script, { URL, URLSearchParams,
      location: { href, replace(target) { forwarded = target; } },
      document: { documentElement: { classList: { add() { masked = true; } } } },
    });
    assert.equal(forwarded, `https://example.test/system-design-simulator/${search}`);
    assert.equal(forwarded, integratedLearnTarget(href));
    assert.equal(masked, true);
  }
  assert.equal(integratedLearnTarget('https://example.test/system-design-simulator/learning/learn/caching/?q=cache&step=4'),
    'https://example.test/system-design-simulator/?workspace=learn&lesson=caching&q=cache&step=4');
  assert.equal(integratedLearnTarget('https://example.test/system-design-simulator/learning/#/simulator/practice'),
    'https://example.test/system-design-simulator/?workspace=learn&collection=challenges&kind=practice');
  page.window.close();
});
test('intentional home boot and no-JavaScript readable markup are not masked', () => {
  const { page } = boot('#/');
  assert.equal(page.window.document.documentElement.classList.contains('sd-booting'), false);
  assert.ok(page.window.document.querySelector('#content'));
  const noScript = new JSDOM(html, { url: 'http://localhost/learning/#/learn' });
  assert.equal(noScript.window.document.documentElement.classList.contains('sd-booting'), false);
  assert.ok(noScript.window.document.querySelector('#content'));
  page.window.close(); noScript.window.close();
});

test('legacy practice, daily and diagnostic links open unified Learn before native chrome, with a clean allowlist', () => {
  const page = new JSDOM(html), script = page.window.document.querySelector('script[data-learn-forward]').textContent;
  const origin = 'https://example.test/system-design-simulator/';
  const attempt = 'native.attempt.practice.payments-checkout.practice';
  for (const [hash, query] of [
    ['#/practice', 'collection=challenges&kind=practice'],
    ['#/simulator/practice/payments-checkout?q=payment', 'collection=challenges&kind=practice&scenario=payments-checkout&q=payment'],
    [`#/practice/payments-checkout?attempt=${attempt}&share=bad&challenge=bad&preset=bad&guide=bad`, `collection=challenges&kind=practice&scenario=payments-checkout&attempt=${attempt}`],
    ['#/practice/url-shortener?attempt=native.attempt.practice.payments-checkout.practice', 'collection=challenges&kind=practice&scenario=url-shortener'],
    ['#/practice/unknown', 'collection=challenges&kind=practice&scenario=unknown'],
    ['#/challenge', 'collection=challenges&kind=daily'],
    ['#/beat?date=2026-11-26', 'collection=challenges&kind=daily&item=daily%3A2026-11-26'],
    ['#/drill?lesson=copies-quorums', 'collection=challenges&kind=diagnostic&item=diagnostic%3Acopies-quorums'],
  ]) {
    const href = `${origin}learning/${hash}`;
    let forwarded;
    vm.runInNewContext(script, { URL, URLSearchParams, location: { href, replace(target) { forwarded = target; } },
      document: { documentElement: { classList: { add() {} } } } });
    assert.equal(forwarded, `${origin}?workspace=learn&${query}`);
    assert.equal(integratedLearnTarget(href), forwarded);
  }
  assert.equal(integratedLearnTarget(`${origin}learning/practice/payments-checkout/`),
    `${origin}?workspace=learn&collection=challenges&kind=practice&scenario=payments-checkout`);
  page.window.close();
});
