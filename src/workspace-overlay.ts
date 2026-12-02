import { useCallback, type Dispatch, type SetStateAction } from 'react';

export type WorkspaceOverlay =
  | 'browse'
  | 'menu'
  | 'learn'
  | 'practice'
  | 'examples'
  | 'designs'
  | 'share'
  | 'search'
  | 'settings'
  | 'glossary'
  | 'shortcuts'
  | null;

export function useOverlayFlag(
  overlay: WorkspaceOverlay,
  setOverlay: Dispatch<SetStateAction<WorkspaceOverlay>>,
  key: Exclude<WorkspaceOverlay, null>,
): [boolean, Dispatch<SetStateAction<boolean>>] {
  const setOpen = useCallback(
    (next: SetStateAction<boolean>) => {
      setOverlay((current) => {
        const open = typeof next === 'function' ? next(current === key) : next;
        return open ? key : current === key ? null : current;
      });
    },
    [key, setOverlay],
  );
  return [overlay === key, setOpen];
}
