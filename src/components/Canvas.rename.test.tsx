// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import Canvas from './Canvas';
import { makeNode } from '../sim/presets';

it('F2 renames the focused identity, including repeated labels, without editing graph settings', () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
    true;
  const first = makeNode('service', 0, 0, 'Same label');
  const second = { ...makeNode('worker', 200, 0, 'Same label'), id: 'second' };
  const topology = {
    nodes: [first, second],
    edges: [{ id: 'edge', from: first.id, to: second.id, weight: 1 }],
  };
  const original = JSON.stringify(topology);
  const rename = vi.fn(),
    move = vi.fn(),
    connect = vi.fn();
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  act(() =>
    root.render(
      <Canvas
        topology={topology}
        snapshot={null}
        selectedIds={new Set()}
        onSelectionChange={() => {}}
        onMoveNode={move}
        onConnect={connect}
        onDeleteSelection={() => {}}
        onDropNode={() => {}}
        onRename={rename}
      />,
    ),
  );
  const target = host.querySelector('[data-hit="node"][data-id="second"]')!;
  expect(target.getAttribute('aria-keyshortcuts')).toBe('F2');
  act(() =>
    target.dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', bubbles: true })),
  );
  const editor = host.querySelector<HTMLInputElement>('.cv-rename')!;
  expect(editor.value).toBe('Same label');
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
      editor,
      'Consumer',
    );
    editor.dispatchEvent(new Event('input', { bubbles: true }));
  });
  act(() =>
    editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })),
  );
  expect(rename).toHaveBeenCalledExactlyOnceWith('second', 'Consumer');
  expect(move).not.toHaveBeenCalled();
  expect(connect).not.toHaveBeenCalled();
  expect(JSON.stringify(topology)).toBe(original);
  act(() =>
    target.dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', bubbles: true })),
  );
  act(() =>
    host
      .querySelector('.cv-rename')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })),
  );
  expect(rename).toHaveBeenCalledTimes(1);
  act(() => root.unmount());
  host.remove();
});
