import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { chromium } from '@playwright/test';
import { expect, it } from 'vitest';
import { DemandProfileEditor, type DemandSettings } from './DemandProfile';
import { makeNode } from '../sim/presets';
import type { PacketSizeDistribution } from '../sim/packet-size';

it('fits payload inputs and complete unit labels at desktop and touch widths', async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    const page = await context.newPage();
    const legacyCss = [
      '../index.css',
      './Inspector.css',
      './RunReview.css',
      '../primary-workspace.css',
    ]
      .map((path) => readFileSync(new URL(path, import.meta.url), 'utf8'))
      .join('\n');
    const payloadCss = readFileSync(
      new URL('./DemandProfile.css', import.meta.url),
      'utf8',
    );
    const client = makeNode('client', 0, 0);
    const shapes: PacketSizeDistribution[] = [
      { kind: 'fixed', requestBytes: 2097152, responseBytes: 10485760 },
      {
        kind: 'uniform',
        minRequestBytes: 64,
        maxRequestBytes: 104857600,
        minResponseBytes: 64,
        maxResponseBytes: 104857600,
      },
      {
        kind: 'lognormal',
        medianRequestBytes: 16384,
        medianResponseBytes: 16384,
        sigma: 1.2,
        maxRequestBytes: 104857600,
        maxResponseBytes: 104857600,
      },
      {
        kind: 'bimodal',
        smallShare: 0.9,
        smallRequestBytes: 4096,
        smallResponseBytes: 16384,
        largeRequestBytes: 4194304,
        largeResponseBytes: 4194304,
      },
    ];
    const html = (packetSize: PacketSizeDistribution, panelWidth = 360) => {
      const settings: DemandSettings = {
        enabled: false,
        profile: { version: 2, functions: [], packetSize },
        seed: 1,
        dayStartS: 0,
        clients: null,
      };
      return `<style>${legacyCss}</style><aside class="primary-traffic-panel" style="width:${panelWidth}px;top:0;bottom:auto">${renderToStaticMarkup(
        <DemandProfileEditor
          settings={settings}
          onChange={() => {}}
          clients={[client]}
          durationS={60}
          onDuration={() => {}}
          locked={false}
          running={false}
          onRun={() => {}}
          onFinish={() => {}}
        />,
      )}</aside>`;
    };
    await page.setContent(html(shapes[0]));
    const selectHeights = () =>
      page
        .locator('.packet-size-controls select')
        .evaluateAll((selects) =>
          selects.map((select) => select.getBoundingClientRect().height),
        );
    const desktopHeights = await selectHeights();
    await page.addStyleTag({ content: payloadCss });
    expect(await selectHeights()).toEqual(desktopHeights);
    for (const viewport of [
      { width: 1440, height: 900 },
      { width: 1280, height: 800 },
      { width: 320, height: 844 },
    ]) {
      await page.setViewportSize(viewport);
      for (const shape of shapes) {
        await page.setContent(
          `${html(shape, viewport.width === 320 ? 304 : 360)}<style>${payloadCss}</style>`,
        );
        for (const name of [
          'Payload preset',
          'Distribution shape',
          'Payload size units',
          'Wire compression',
        ])
          expect(await page.getByRole('combobox', { name, exact: true }).count()).toBe(
            1,
          );
        const heights = await selectHeights();
        if (viewport.width === 320)
          expect(
            heights.every((height) => height >= 44),
            shape.kind,
          ).toBe(true);
        else expect(heights, shape.kind).toEqual(desktopHeights);
        const rows = await page
          .locator(
            '.packet-size-controls .ins-field-row, .packet-size-controls .ins-number-wrap',
          )
          .evaluateAll((elements) =>
            elements.map((element) => ({
              client: element.clientWidth,
              scroll: element.scrollWidth,
            })),
          );
        for (const row of rows)
          expect(row.scroll, `${shape.kind}: numeric/unit row`).toBeLessThanOrEqual(
            row.client,
          );
        const units = await page
          .locator('.packet-size-controls .ins-unit')
          .evaluateAll((elements) =>
            elements.map((element) => {
              const box = element.getBoundingClientRect();
              const parent = element.parentElement!.getBoundingClientRect();
              const range = document.createRange();
              range.selectNodeContents(element);
              const text = range.getBoundingClientRect();
              return {
                label: element.textContent,
                contained: box.left >= parent.left && box.right <= parent.right + 0.5,
                textFits: text.left >= box.left - 0.5 && text.right <= box.right + 0.5,
              };
            }),
          );
        for (const unit of units) {
          expect(unit.contained, `${viewport.width} ${shape.kind}: ${unit.label}`).toBe(
            true,
          );
          expect(unit.textFits, `${viewport.width} ${shape.kind}: ${unit.label}`).toBe(
            true,
          );
        }
        const widths = await page
          .locator('.primary-traffic-panel')
          .evaluate((panel) => ({
            client: panel.clientWidth,
            scroll: panel.scrollWidth,
            overflow: [...panel.querySelectorAll('*')]
              .filter(
                (el) =>
                  el.getBoundingClientRect().right >
                  panel.getBoundingClientRect().right,
              )
              .map((el) => `${el.tagName}.${el.className}`),
          }));
        expect(
          widths.scroll,
          `${shape.kind}: ${widths.overflow.join(', ')}`,
        ).toBeLessThanOrEqual(widths.client);
      }
    }
  } finally {
    await browser.close();
  }
}, 30000);
