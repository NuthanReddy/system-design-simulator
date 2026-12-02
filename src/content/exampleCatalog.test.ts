import { describe, expect, it } from 'vitest';
import { PRESETS } from '../sim/presets';
import { createUseCaseDesign } from './useCaseDesigns';
import {
  eventExampleVariants,
  rootExampleEntries,
  rootExampleHref,
  workedReferenceForPreset,
} from './exampleCatalog';

describe('shared event Examples metadata', () => {
  it('preserves every starter and folds exact worked-reference overlaps into their existing cards', () => {
    const entries = rootExampleEntries();
    for (const preset of PRESETS)
      expect(entries.filter((entry) => entry.id === `event:${preset.id}`)).toHaveLength(
        1,
      );
    for (const presetId of ['whatsapp', 'twitter', 'rate-limited-api']) {
      const reference = workedReferenceForPreset(presetId)!;
      expect(createUseCaseDesign(reference.id).topology).toEqual(
        PRESETS.find((preset) => preset.id === presetId)!.topology,
      );
      expect(
        entries.some(
          (entry) => entry.id === `event:${reference.id}` && reference.id !== presetId,
        ),
      ).toBe(false);
    }
    expect(entries.filter((entry) => entry.protectedSolution)).toHaveLength(1);
    expect(entries.find((entry) => entry.id === 'event:url-shortener')).toBeDefined();
  });

  it('creates only allowlisted picker preselection links, never automatic graph-load links', () => {
    const url = new URL(
      rootExampleHref(
        'event:single-server',
        'load-balanced',
        '/system-design-simulator/',
      )!,
      'https://local.invalid',
    );
    expect(url.searchParams.get('view')).toBe('examples');
    expect(url.searchParams.get('starter')).toBe('single-server');
    expect(url.searchParams.get('variant')).toBe('load-balanced');
    expect(url.searchParams.has('example')).toBe(false);
    expect(url.searchParams.get('paused')).toBe('1');
    expect(rootExampleHref('event:single-server', 'whatsapp')).toBeNull();
    expect(rootExampleHref('event:unknown')).toBeNull();
    expect(
      new URL(
        rootExampleHref('event:url-shortener')!,
        'https://local.invalid',
      ).searchParams.get('case'),
    ).toBe('url-shortener');
  });

  it('compares actual preset behavior and never invents a missing variant', () => {
    const single = PRESETS.find((preset) => preset.id === 'single-server')!;
    const variants = eventExampleVariants(single, PRESETS);
    const balanced = variants.choices.find((preset) => preset.id === 'load-balanced')!;
    expect(balanced.topology).not.toEqual(single.topology);
    expect(variants.question).toContain('database bottleneck');
    expect(balanced.description).toContain('same database');
    expect(eventExampleVariants(single, [single]).choices).toEqual([single]);
  });
  it('labels only the retained failover exception, not converted event entries and variants', () => {
    const entries = rootExampleEntries();
    for (const id of ['sharded-database', 'resilient-delivery']) {
      expect(entries.find((entry) => entry.id === `event:${id}`)?.title).not.toContain(
        'Legacy playback',
      );
    }
    const single = entries.find((entry) => entry.id === 'event:single-server')!;
    expect(
      single.variants.find((variant) => variant.id === 'sharded-database')?.name,
    ).not.toContain('Legacy playback');
    expect(entries.find((entry) => entry.id === 'event:multi-region')?.title).toContain('Legacy playback');
    expect(single.title).toBe('Single server');
  });
});
