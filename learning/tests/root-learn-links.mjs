import assert from 'node:assert/strict';
import path from 'node:path';
import vm from 'node:vm';
import test from 'node:test';
import { buildSitePages } from '../tools/gen-site-pages.mjs';
import { navigation, SITE } from '../tools/site-template.mjs';

const pages = buildSitePages(path.resolve(import.meta.dirname, '..'));
const primary = new URL('../', SITE);
const forward = (file, suffix) => {
  const html = pages.get(file);
  const script = /<script data-root-learn-bridge>([\s\S]*?)<\/script>/.exec(html)?.[1];
  assert.ok(script && html.indexOf(script) < html.indexOf('</head>'));
  let destination;
  let masked = false;
  vm.runInNewContext(script, {
    URL, URLSearchParams,
    location: { href: new URL(file.replace(/index\.html$/, '') + suffix, SITE).href, replace: value => { destination = value; } },
    document: { documentElement: { setAttribute: name => { masked = name === 'data-root-learn-forward'; } } },
  });
  assert.equal(masked, true, 'legacy reading chrome is masked before navigation');
  const result = new URL(destination);
  assert.equal(result.origin, primary.origin);
  assert.equal(result.pathname, primary.pathname);
  return Object.fromEntries(result.searchParams);
};

test('reading headers point directly into the primary Learn and preserved canvas', () => {
  for (const file of ['index.html', 'p/url-shortener/index.html', 'learn/caching/index.html']) {
    const html = navigation(file);
    for (const [tab, expected] of [['learn', { workspace: 'learn' }], ['simulator', { paused: '1', workspace: 'resume' }]]) {
      const href = new RegExp(`data-tab="${tab}" href="([^"]+)"`).exec(html)?.[1].replaceAll('&amp;', '&');
      const url = new URL(href, new URL(file.replace(/index\.html$/, ''), SITE));
      assert.equal(url.pathname, primary.pathname);
      assert.deepEqual(Object.fromEntries(url.searchParams), expected);
    }
  }
});

test('static lesson path wins; q and explicit step zero survive without unrelated selectors', () => {
  assert.deepEqual(forward('learn/caching/index.html', '?lesson=other&topic=other&q=cold%20cache&step=0&share=secret&challenge=old#/learn/intro'), {
    workspace: 'learn', lesson: 'caching', q: 'cold cache', step: '0',
  });
  assert.deepEqual(forward('learn/caching/index.html', '?q=ignored&step=2#/learn/other?q=quorum&step=0'), {
    workspace: 'learn', lesson: 'caching', q: 'quorum', step: '0',
  });
});

test('legacy list preview, opened lesson, intro and unknown IDs preserve their semantics', () => {
  assert.deepEqual(forward('learn/index.html', '#/learn?lesson=copies-quorums&q=quorum'), { workspace: 'learn', topic: 'copies-quorums', q: 'quorum' });
  assert.deepEqual(forward('learn/index.html', '#/learn/not-a-lesson?step=-1'), { workspace: 'learn', lesson: 'not-a-lesson' });
  assert.deepEqual(forward('learn/index.html', '?q=resume&step=#/intro'), { workspace: 'learn', lesson: 'intro', q: 'resume' });
});
