import { describe, expect, it } from 'vitest';
import { makeNode, defaultConfig } from '../sim/presets';
import { isTopology } from '../clipboard';
import { changeStorageType, STORAGE_TYPES } from './storageType';

describe('storage type conversion', () => {
  it('uses valid distinct defaults and preserves identity, geometry, edges and source for undo', () => {
    const source = makeNode('db', 96, 144, 'Orders');
    source.config.capacity = 999;
    source.config.placementRegion = 2;
    const caller = makeNode('service', 0, 0);
    const topology = {
      nodes: [caller, source],
      edges: [{ id: 'existing', from: caller.id, to: source.id, weight: 1 }],
    };
    const original = JSON.stringify(topology);
    for (const [kind] of STORAGE_TYPES) {
      const next = changeStorageType(topology, source.id, kind)!;
      const converted = next.nodes[1]!;
      expect(converted).toMatchObject({
        id: source.id,
        label: 'Orders',
        x: 96,
        y: 144,
        kind,
      });
      expect(next.edges).toBe(topology.edges);
      if (kind !== 'db')
        expect(converted.config).toEqual({
          ...defaultConfig(kind),
          placementRegion: 2,
        });
      expect(isTopology(JSON.parse(JSON.stringify(next)))).toBe(true);
    }
    expect(JSON.stringify(topology)).toBe(original);
  });

  it('refuses incompatible policies without mutation and leaves specialized same-kind settings intact', () => {
    const source = makeNode('vectordb', 0, 0);
    source.config.recallTarget = 0.99;
    const topology = { nodes: [source], edges: [] };
    expect(changeStorageType(topology, source.id, 'vectordb')).toBe(topology);
    source.config.deliveryRetry = {
      version: 1,
      enabled: false,
      config: { retries: 3 },
    };
    expect(changeStorageType(topology, source.id, 'db')).toBeNull();
    expect(source.kind).toBe('vectordb');
  });

  it('refuses a managed storage type that cannot honor an existing autoscaler wire', () => {
    const source = makeNode('db', 0, 0);
    const controller = makeNode('autoscaler', 200, 0);
    const topology = {
      nodes: [source, controller],
      edges: [
        { id: 'scale', from: controller.id, to: source.id, weight: 1, control: true },
      ],
    };
    const before = JSON.stringify(topology);
    expect(changeStorageType(topology, source.id, 'objectstore')).toBeNull();
    expect(changeStorageType(topology, source.id, 'coldstorage')).toBeNull();
    const compatible = changeStorageType(topology, source.id, 'searchindex');
    expect(compatible?.edges).toBe(topology.edges);
    expect(JSON.stringify(topology)).toBe(before);
  });
});
