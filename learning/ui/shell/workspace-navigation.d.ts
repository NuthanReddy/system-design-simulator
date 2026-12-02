export const WORKSPACE_BOOKMARK: string;
export type WorkspaceMode = 'practice' | 'experiment';
export interface WorkspaceLinks {
  learn: string;
  simulator: string;
  practice: string;
  experiment: string;
  designs: string;
  guides: string;
}
export function workspaceLinks(baseHref?: string): WorkspaceLinks;
export function rememberWorkspace(mode: WorkspaceMode, relativeHref: string): boolean;
