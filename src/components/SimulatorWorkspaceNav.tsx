import type { MouseEvent } from 'react';
import { workspaceLinks } from '../../learning/ui/shell/workspace-navigation.js';
import '../../learning/ui/shell/workspace-theme.css';
import './SimulatorWorkspaceNav.css';

interface SimulatorWorkspaceNavProps {
  saving?: boolean;
  legacyChallenge?: string;
  onExperiment: () => void;
  onExamples: () => void;
  onLegacyChallenges: () => void;
}

export function SimulatorWorkspaceNav({
  saving = false,
  legacyChallenge,
  onExperiment,
  onExamples,
  onLegacyChallenges,
}: SimulatorWorkspaceNavProps) {
  const links = workspaceLinks(import.meta.env.BASE_URL);
  const safeNavigation = {
    'aria-disabled': saving || undefined,
    title: saving ? 'Saving your work. Navigation is available once saved.' : undefined,
    onClick: (event: MouseEvent<HTMLAnchorElement>) => {
      if (saving) event.preventDefault();
    },
  };
  return (
    <div className="simulator-workspace-nav">
      <div className="simulator-global-nav">
        <strong className="simulator-product">System Design Simulator</strong>
        <nav aria-label="Main navigation">
          <a href={links.learn} {...safeNavigation}>
            Learn
          </a>
          <a
            href={window.location.href}
            aria-current="page"
            onClick={(event) => event.preventDefault()}
          >
            Simulator
          </a>
        </nav>
      </div>
      <section className="workspace-modebar" aria-label="Simulator workspace">
        <div className="workspace-modebar-main">
          <strong>Simulator</strong>
          <nav aria-label="Simulator mode">
            <a className="workspace-mode" href={links.practice} {...safeNavigation}>
              Practice a scenario
            </a>
            <button
              type="button"
              className="workspace-mode"
              aria-current={!legacyChallenge ? 'page' : undefined}
              onClick={onExperiment}
            >
              Experiment freely
            </button>
          </nav>
          <details className="workspace-more">
            <summary>Workspace tools</summary>
            <div>
              <button type="button" onClick={onExamples}>
                Examples
              </button>
              <button type="button" onClick={onLegacyChallenges}>
                Legacy event challenges · graded
              </button>
            </div>
          </details>
        </div>
        <p className="workspace-purpose">
          {legacyChallenge ? (
            <>
              <strong>Legacy event challenge · graded: {legacyChallenge}.</strong> Uses
              event-simulator goals and request percentiles, not native scenario Days.
              Monetary budgets are not assessed; resource slot limits still apply.
            </>
          ) : (
            <>
              Your topology, traffic and faults. Run, inspect diagnostics and compare
              results without a grade. Scenario practice uses fixed goals, workload and
              a graded debrief.
            </>
          )}
        </p>
      </section>
    </div>
  );
}
