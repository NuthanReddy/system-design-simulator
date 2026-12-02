export function renderNotFoundPage(base: string): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Page not found | System Design Simulator</title>
<style>
:root{color-scheme:light dark;background:#fffdfa;color:#211d20;font:16px/1.6 system-ui}
body{margin:40px auto;padding:0 20px;max-width:720px}
h1{font-size:34px;line-height:1.2}
nav{display:flex;flex-wrap:wrap;gap:12px}
a{display:inline-flex;align-items:center;min-height:44px;padding:0 16px;color:#325cbd;border:1px solid currentColor;border-radius:6px}
a:focus-visible{outline:2px solid currentColor;outline-offset:4px}
@media(prefers-color-scheme:dark){:root{background:#1d1c22;color:#edeaf3}a{color:#85a8f8}}
</style></head><body><main>
<h1>This page is not available</h1>
<p>Imported guide pages have been retired. No experiment was started for this address.</p>
<nav aria-label="Continue"><a href="${base}?workspace=learn">Open Learn</a><a href="${base}?paused=1&amp;workspace=resume">Return to Simulator</a></nav>
</main></body></html>`;
}
