declare module '*learning/content/lessons/index.js' {
  export const lessons: unknown[];
}
declare module '*learning/content/transfers.js' {
  export function transferFor(id: string): unknown;
  export function transferCorrect(
    step: unknown,
    choice?: number,
    calculation?: number,
  ): boolean;
}
declare module '*learning/core/store.js' {
  export function createStore(prefix?: string): {
    get(key: string, fallback?: unknown): unknown;
    set(key: string, value: unknown): boolean;
    remove(key: string): void;
  };
}
declare module '*learning/ui/shell/progress.js' {
  export function createProgress(
    store: {
      get(key: string, fallback?: unknown): unknown;
      set(key: string, value: unknown): boolean;
    },
    bus: { emit(...args: unknown[]): void },
  ): { lessonDone(id: string): void };
}
declare module '*learning/sim/catalog.js' {
  export interface NativeElement {
    id: string;
    name: string;
    kind: string;
    knobs: string[];
    units: { min: number; max: number; default: number };
    capacity?: { rps?: number };
    latencyMs?: { p50?: number };
  }
  export interface NativeCatalog {
    elements: NativeElement[];
    elementById: Map<string, NativeElement>;
    knobs: Record<
      string,
      {
        type: string;
        label: string;
        default?: unknown;
        options?: (string | number)[];
        min?: number;
        max?: number;
      }
    >;
    world: { regions: { id: string }[]; sim: { tickMs: number; dayMs: number } };
  }
  export function createCatalog(parts: Record<string, unknown>): NativeCatalog;
}
declare module '*learning/sim/engine.js' {
  export interface NativeNode {
    id: string;
    type: string;
    label?: string;
    locked?: boolean;
    x: number;
    y: number;
    units: number;
    zones: number;
    region: string;
    tier: string;
    knobs: Record<string, unknown>;
    [key: string]: unknown;
  }
  export interface NativeGraph {
    nodes: NativeNode[];
    edges: { id: string; from: string; to: string; kind: string }[];
  }
  export interface NativeState {
    clockMs: number;
    traffic: { offeredRps: number; successRps: number; failRps: number };
    nodes: {
      id: string;
      type: string;
      util: number;
      incomingRps: number;
      queueDepth: number;
    }[];
    slo: { latency: { p99Ms: number }; safety: Record<string, unknown> };
    events: {
      id: string;
      atMs: number;
      endMs: number;
      active: boolean;
      done: boolean;
    }[];
    cost: { perMonth: number };
  }
  export interface NativeLessonEngine {
    readonly phase: string;
    readonly clockMs: number;
    readonly problem: {
      palette?: string[];
      goal?: Record<string, unknown>;
      requirements: Record<string, unknown>;
      events: unknown[];
    };
    getGraph(): NativeGraph;
    loadGraph(graph: unknown): void;
    state(): NativeState;
    estimate(): { nodes: { id: string; util: number }[] };
    setKnob(id: string, knob: string, value: unknown): unknown;
    addNode(type: string, x: number, y: number): string;
    removeNode(id: string): void;
    connect(from: string, to: string): string;
    disconnect(id: string): void;
    start(): void;
    resume(): void;
    pause(): void;
    advance(milliseconds: number): number;
  }
  export function createSim(options: {
    catalog: import('*learning/sim/catalog.js').NativeCatalog;
    problem: unknown;
    mode?: string;
    seed?: string;
  }): NativeLessonEngine;
}
declare module '*learning/ui/play/lesson-goal-check.js' {
  export function checkLessonGoal(options: {
    sim: import('*learning/sim/engine.js').NativeLessonEngine;
    catalog: import('*learning/sim/catalog.js').NativeCatalog;
    lessonId: string;
    ledger: Record<string, unknown>;
    goal?: Record<string, unknown>;
    state?: import('*learning/sim/engine.js').NativeState;
  }): { passed: boolean; reason: string; value?: number };
}
declare module '*learning/ui/play/intro-path.js' {
  export function introPathHolds(graph: unknown, specification: unknown): boolean;
}
