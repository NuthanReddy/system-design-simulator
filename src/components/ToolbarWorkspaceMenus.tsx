import { RUN_STAGES, normalizeRunStage, type RunStage, type SavedRunStage } from '../run-stage';

export function WorkspaceContext({
  title,
  returnLabel,
  onReturn,
}: {
  title: string;
  returnLabel?: string;
  onReturn?: () => void;
}) {
  return (
    <div className="workspace-context">
      <div className="workspace-context-text" title={`Simulator / ${title}`}>
        <span className="workspace-product">Simulator</span>
        <span className="workspace-mode">/ {title}</span>
      </div>
      {onReturn && returnLabel && (
        <button type="button" className="btn workspace-return" onClick={onReturn} aria-label={returnLabel}>
          <span aria-hidden="true">←</span>
          <span className="workspace-return-text">{returnLabel}</span>
        </button>
      )}
    </div>
  );
}

export function ToolbarWorkspaceMenus({
  stage,
  onStage,
  hidden = false,
}: {
  stage: SavedRunStage;
  onStage: (stage: RunStage) => void;
  hidden?: boolean;
}) {
  const current = normalizeRunStage(stage);
  return (
    <nav className="toolbar-stages" aria-label="Simulator stages" hidden={hidden}>
      {RUN_STAGES.map(([key, label], index) => (
        <button key={key} type="button" className="btn"
          aria-current={current === key ? 'step' : undefined}
          onClick={() => onStage(key)}>
          {index + 1}. {label}
        </button>
      ))}
    </nav>
  );
}
