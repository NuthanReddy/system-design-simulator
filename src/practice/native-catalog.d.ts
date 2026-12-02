declare module '*learning/compete/daily.js' {
  export function todayLocal(date?: Date): string;
  export function isDateStr(date: unknown): boolean;
  export function applyVariant(problem: Record<string, unknown>, variant: Record<string, unknown>, catalog?: unknown): Record<string, unknown>;
  export function dailyFor(date: string, problems: Record<string, unknown>[]): {
    date: string; seed: string; problemId: string | null;
    variant: { shiftMin: number; magnitude: number; extraEventId: string | null; extraAt: string };
  };
}
declare module '*learning/content/drills.js' {
  export function drillCase(id: string): import('../learn/root-learn').LessonStep | null;
}
declare module '*learning/ui/shell/drill.js' {
  export interface NativeDrillQuestion {
    lessonId: string; template: string; kind: 'quiz' | 'num'; lesson: string; q: string;
    choices: string[]; answer: number; why: string; calculation?: string; measures?: string;
    correct?: string; others?: string[];
  }
  export function buildPool(lessons: unknown[], rnd?: () => number): { quiz: NativeDrillQuestion[]; num: NativeDrillQuestion[] };
  export function pickRound(pool: ReturnType<typeof buildPool>, n?: number, rnd?: () => number): NativeDrillQuestion[];
  export function drillStreak(days: Record<string, unknown>, today: string): number;
}
declare module '*learning/sim/rng.js' {
  export function hashSeed(seed: string): number;
  export function mulberry32(seed: number): () => number;
}
declare module '*learning/sim/engine.js' {
  export interface NativeLessonEngine {
    result(): unknown;
    validate(): { level?: string; severity?: string; code: string; message?: string; text?: string }[];
    reset(): void;
    moveNode(id: string, x: number, y: number): void;
  }
}
declare module '*learning/ui/shell/native-assessment.js' {
  export interface NativeAssessment {
    policyVersion: 'native-goals-v1';
    verdict: 'met' | 'missed' | 'inconclusive';
    checks: Record<'availability' | 'latency' | 'safety', boolean | null>;
    excluded: string[];
    legacyScoreRecorded: false;
  }
  export function assessNativeGoals(result: unknown): NativeAssessment;
  export function recordNativeAssessment(store: {
    get(key: string, fallback?: unknown): unknown;
    set(key: string, value: unknown): boolean;
  }, mode: string, caseId: string, seed: string, assessment: NativeAssessment): boolean;
}
declare module '*learning/ui/shell/native-designs.js' {
  export function variantId(design: { name: string }): string;
}
