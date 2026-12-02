// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { RootLearnWorkspace } from './RootLearnWorkspace';
import { lessonSteps, rootLessonById, rootLessons } from '../learn/root-learn';

let root: Root, host: HTMLDivElement;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
    true;
  localStorage.clear();
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => {
    fn(0);
    return 1;
  });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});
function button(text: string) {
  const found = [...host.querySelectorAll('button')].find(
    (button) => button.textContent === text,
  );
  if (!found) throw new Error(`Missing button: ${text}`);
  return found;
}
function click(element: HTMLElement) {
  act(() => element.click());
}
function input(element: HTMLInputElement | HTMLTextAreaElement, value: string) {
  act(() => {
    const prototype =
      element instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(element, value);
    element.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
it('offers the next authored lesson only for completed reading, retaining the same popup navigation', () => {
  const onNavigate = vi.fn();
  localStorage.setItem('hotpath.v1.lessons', JSON.stringify({ intro: true }));
  act(() =>
    root.render(
      <RootLearnWorkspace
        active
        onReturn={() => {}}
        initialLessonId="intro"
        initialView="library"
        onNavigate={onNavigate}
      />,
    ),
  );
  const next = rootLessons[1]!;
  click(button(`Next lesson: ${next.title}`));
  expect(onNavigate).toHaveBeenLastCalledWith({
    view: 'lesson',
    lessonId: next.id,
    query: '',
    step: 0,
  });
  expect(localStorage.getItem('hotpath.v1.lessons')).toBe(
    JSON.stringify({ intro: true }),
  );
});
it('never wraps the last completed curriculum item back to the first lesson', () => {
  const last = rootLessons.at(-1)!;
  const onReturn = vi.fn();
  localStorage.setItem('hotpath.v1.lessons', JSON.stringify({ [last.id]: true }));
  act(() =>
    root.render(
      <RootLearnWorkspace
        active
        onReturn={onReturn}
        initialLessonId={last.id}
        initialView="library"
      />,
    ),
  );
  expect(host.textContent).toContain('End of curriculum');
  expect(host.textContent).not.toContain('Next lesson:');
  click(button('Return to my simulator'));
  expect(onReturn).toHaveBeenCalledOnce();
});
it('keeps paths and ungraded walkthroughs in Learn with typed launches and no Practice tab', async () => {
  const onOpenItem = vi.fn(),
    onOpenStep = vi.fn();
  act(() =>
    root.render(
      <RootLearnWorkspace
        active
        onReturn={() => {}}
        initialView="library"
        onOpenItem={onOpenItem}
        onOpenStep={onOpenStep}
      />,
    ),
  );
  click(button('Learning paths'));
  expect(host.querySelectorAll('#root-learn-topics li')).toHaveLength(10);
  const path = host.querySelector<HTMLButtonElement>(
    '[data-lesson="path:bottlenecks"]',
  )!;
  click(path);
  expect(host.querySelector('.catalog-detail-title')!.textContent).toBe(
    'First bottlenecks',
  );
  expect(onOpenStep).not.toHaveBeenCalled();
  click(button('Start path'));
  expect(onOpenStep).toHaveBeenCalledWith(
    expect.objectContaining({ id: 'single-server', kind: 'example' }),
  );
  click(button('Event walkthroughs'));
  expect(host.querySelectorAll('#root-learn-topics li')).toHaveLength(6);
  click(
    host.querySelector<HTMLButtonElement>('[data-lesson="incident:incident-s3-2017"]')!,
  );
  expect(onOpenItem).not.toHaveBeenCalled();
  click(button('Open event walkthrough'));
  expect(onOpenItem).toHaveBeenCalledWith(
    expect.objectContaining({ kind: 'incident' }),
  );
  expect(host.querySelectorAll('[data-lesson^="practice:"]')).toHaveLength(0);
  expect(
    [...host.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent),
  ).toEqual(['Lessons', 'Learning paths', 'Event walkthroughs']);
  expect(host.querySelector('.root-learn-detail')!.textContent).not.toContain(
    'Passed current brief',
  );
  click(button('Start fix challenge'));
  expect(onOpenItem).toHaveBeenLastCalledWith(
    expect.objectContaining({
      kind: 'challenge',
      action: expect.objectContaining({ kind: 'challenge' }),
    }),
  );
});
it('keeps a newly requested collection while immediately searching after reopening the picker', () => {
  const onNavigate = vi.fn();
  const onOpenItem = vi.fn();
  act(() =>
    root.render(
      <RootLearnWorkspace
        active
        initialCollection="paths"
        onReturn={() => {}}
        onNavigate={onNavigate}
        onOpenItem={onOpenItem}
      />,
    ),
  );
  act(() =>
    root.render(
      <RootLearnWorkspace
        active
        initialCollection="walkthroughs"
        onReturn={() => {}}
        onNavigate={onNavigate}
        onOpenItem={onOpenItem}
      />,
    ),
  );
  input(host.querySelector<HTMLInputElement>('#root-learn-search')!, 'S3');
  expect(host.querySelector('.catalog-detail-title')?.textContent).toBe(
    'S3 goes down in one region',
  );
  expect(onNavigate).toHaveBeenLastCalledWith(
    expect.objectContaining({
      collection: 'walkthroughs',
      query: 'S3',
    }),
  );
  expect(onOpenItem).not.toHaveBeenCalled();
});
it('searches all lessons, selects a named preview without starting, and returns/resumes with the query intact', () => {
  const onNavigate = vi.fn(),
    onReturn = vi.fn();
  act(() =>
    root.render(
      <RootLearnWorkspace
        active
        onReturn={onReturn}
        onNavigate={onNavigate}
        initialView="library"
      />,
    ),
  );
  expect(host.querySelectorAll('#root-learn-topics li')).toHaveLength(41);
  input(host.querySelector('input[type=search]')!, 'quorum');
  const lesson = rootLessonById.get('copies-quorums')!;
  const row = [
    ...host.querySelectorAll<HTMLButtonElement>('#root-learn-topics button'),
  ].find((button) => button.textContent?.startsWith(lesson.title))!;
  click(row);
  expect(host.querySelector('.catalog-detail-title')!.textContent).toBe(lesson.title);
  expect(host.querySelectorAll('.root-learn-step-nav')).toHaveLength(0);
  expect(onNavigate).toHaveBeenLastCalledWith({
    view: 'library',
    lessonId: lesson.id,
    query: 'quorum',
  });
  click(button('Start lesson'));
  expect(host.querySelector('.root-learn-step-nav')).not.toBeNull();
  click(button('Back to lessons'));
  expect(host.querySelector<HTMLInputElement>('input[type=search]')!.value).toBe(
    'quorum',
  );
  expect(button('Continue reading')).toBeTruthy();
  click(button('Return to my simulator'));
  expect(onReturn).toHaveBeenCalledOnce();
});
it('commits predictions and checks real quiz choices before advancing, preserving work while inactive', () => {
  const lesson = rootLessonById.get('copies-quorums')!,
    steps = lessonSteps(lesson);
  const index = steps.findIndex((step) => step.kind === 'quiz'),
    step = steps[index];
  const props = {
    active: true,
    onReturn() {},
    initialLessonId: lesson.id,
    initialStep: index,
    initialView: 'lesson' as const,
  };
  act(() => root.render(<RootLearnWorkspace {...props} />));
  expect(button('Next step').disabled).toBe(true);
  input(
    host.querySelector('textarea')!,
    'A fixed quorum must intersect the acknowledged write.',
  );
  click(button('Commit prediction'));
  const answers = host.querySelectorAll<HTMLInputElement>('input[type=radio]');
  click(answers[(step.answer! + 1) % answers.length]);
  click(button('Check answer'));
  expect(host.textContent).toContain('Not yet.');
  expect(button('Next step').disabled).toBe(true);
  click(answers[step.answer!]);
  click(button('Check answer'));
  expect(host.textContent).toContain('Correct.');
  expect(button('Next step').disabled).toBe(false);
  act(() => root.render(<RootLearnWorkspace {...props} active={false} />));
  expect(host.querySelector('section')!.hidden).toBe(true);
  act(() => root.render(<RootLearnWorkspace {...props} active />));
  expect(host.querySelector<HTMLTextAreaElement>('textarea')!.value).toContain(
    'fixed quorum',
  );
  expect(button('Next step').disabled).toBe(false);
});
it('refuses deep-linked takeaway completion and keeps primary saved data unchanged', () => {
  const lesson = rootLessonById.get('copies-quorums')!;
  const primary = '{"nodes":[{"id":"mine","ttlMs":0}],"rps":250}';
  localStorage.setItem('breakscale.session.v1', primary);
  act(() =>
    root.render(
      <RootLearnWorkspace
        active
        onReturn={() => {}}
        initialView="lesson"
        initialLessonId={lesson.id}
        initialStep={lessonSteps(lesson).length - 1}
      />,
    ),
  );
  expect(host.textContent).toContain('Complete the lesson’s checks');
  expect(localStorage.getItem('hotpath.v1.lessons')).toBeNull();
  expect(localStorage.getItem('breakscale.session.v1')).toBe(primary);
  click(button('Go to the next unfinished check'));
  expect(host.querySelector('textarea')).not.toBeNull();
});
it('provides an empty state and keyboard-native clear/search controls', () => {
  act(() =>
    root.render(
      <RootLearnWorkspace active onReturn={() => {}} initialView="library" />,
    ),
  );
  input(host.querySelector('input[type=search]')!, 'unknown-topic-398');
  expect(host.textContent).toContain('No matching lessons');
  expect(host.querySelectorAll('#root-learn-topics li')).toHaveLength(0);
  click(button('Clear search'));
  expect(host.querySelectorAll('#root-learn-topics li')).toHaveLength(41);
});
it('keeps URL-controlled query-only search and empty previews consistent', () => {
  const props = { active: true, onReturn() {}, initialView: 'library' as const };
  act(() => root.render(<RootLearnWorkspace {...props} initialQuery="quorum" />));
  expect(host.querySelector('.catalog-detail-title')!.textContent).not.toBe(
    'Your first system',
  );
  act(() =>
    root.render(<RootLearnWorkspace {...props} initialQuery="unmatched-983" />),
  );
  expect(host.querySelector('.catalog-detail-title')!.textContent).toBe(
    'Choose a lesson',
  );
  expect(host.textContent).toContain('No lesson matches this search.');
});
it('supports arrow-key topic navigation with one tab stop and no automatic lesson start', () => {
  const onNavigate = vi.fn();
  act(() =>
    root.render(
      <RootLearnWorkspace
        active
        onReturn={() => {}}
        initialView="library"
        onNavigate={onNavigate}
      />,
    ),
  );
  const first = host.querySelector<HTMLButtonElement>(
    '#root-learn-topics button[tabindex="0"]',
  )!;
  first.focus();
  act(() =>
    first.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }),
    ),
  );
  expect(document.activeElement).not.toBe(first);
  expect(host.querySelectorAll('#root-learn-topics button[tabindex="0"]')).toHaveLength(
    1,
  );
  expect(host.querySelectorAll('.root-learn-step-nav')).toHaveLength(0);
  expect(onNavigate.mock.lastCall![0].view).toBe('library');
  expect(host.querySelector('.root-learn-attribution pre')!.textContent).toContain(
    'Permission is hereby granted',
  );
});
