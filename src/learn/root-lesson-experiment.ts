import { createSim } from '../../learning/sim/engine.js';
import { createCatalog } from '../../learning/sim/catalog.js';
import { checkLessonGoal } from '../../learning/ui/play/lesson-goal-check.js';
import { introPathHolds } from '../../learning/ui/play/intro-path.js';
import type { LessonStep, RootLesson } from './root-learn';

const documents = import.meta.glob('../../learning/catalog/*.json', {
  eager: true,
  import: 'default',
});
const catalog = createCatalog(
  Object.fromEntries(
    ['elements', 'requests', 'events', 'world'].map((name) => [
      name,
      documents[`../../learning/catalog/${name}.json`],
    ]),
  ),
);

export function createRootLessonExperiment(
  lesson: RootLesson,
  step: LessonStep,
  savedGraph?: unknown,
) {
  const setup = step.setup || {};
  const problem = {
    id: lesson.id,
    title: lesson.title,
    difficulty: 'Easy',
    concepts: [],
    brief: step.prompt || '',
    clarify: [],
    numbers: [],
    hints: step.hint ? [step.hint] : [],
    eventPool: [],
    requirements: {
      monthlyUsers: 0,
      peakRps: 1000,
      mix: { read: 0.8, write: 0.2 },
      latencyP99Ms: { default: 300 },
      availability: 0.99,
      dataSafety: 'best-effort',
      readYourWrites: false,
      compliance: [],
      budgetPerMonth: 5000,
      storageTb: 1,
      userRegions: { us: 1 },
      homeRegion: 'us',
      ...((setup.requirements as object) || {}),
    },
    traffic: setup.traffic || { curve: 'flat', sources: { 'mobile-app': 1 } },
    starter: setup.starter || { nodes: [], edges: [] },
    events: setup.events || [],
    palette: setup.palette || null,
    goal: step.goal,
  };
  const sim = createSim({
    catalog,
    problem,
    seed: `learn:${lesson.id}`,
    mode: 'lesson',
  });
  if (savedGraph) sim.loadGraph(savedGraph);
  const ledger = { dupSeen: 0, staleSeen: 0 };
  let observation = sim.state();
  let cancelled = false,
    running = false;
  return {
    sim,
    catalog,
    get observation() {
      return observation;
    },
    get running() {
      return running;
    },
    nodeName(id: string) {
      const node = sim.getGraph().nodes.find((node) => node.id === id);
      return node?.label || catalog.elementById.get(node?.type || '')?.name || id;
    },
    goal() {
      return checkLessonGoal({
        sim,
        catalog,
        lessonId: lesson.id,
        ledger,
        goal: step.goal,
        state: observation,
      });
    },
    introReady(index: number) {
      const beat = step.beats?.[index];
      if (!beat) return false;
      if (beat.waitFor) return introPathHolds(sim.getGraph(), beat.waitFor);
      if (beat.at === 'trigger:event-start')
        return sim.state().events.some((event) => event.active || event.done);
      if (beat.at === 'trigger:day-end') return sim.phase === 'done';
      return true;
    },
    stop() {
      cancelled = true;
    },
    async run(milliseconds: number, notify: () => void) {
      if (running) return;
      running = true;
      cancelled = false;
      const ticks = Math.ceil(milliseconds / catalog.world.sim.tickMs);
      try {
        if (sim.phase === 'build') sim.start();
        else if (sim.phase === 'paused') sim.resume();
        for (let tick = 0; tick < ticks && !cancelled && sim.phase !== 'done'; tick++) {
          sim.advance(catalog.world.sim.tickMs);
          observation = sim.state();
          if (step.kind === 'demo') this.goal();
          if (tick % 100 === 99) {
            notify();
            await new Promise((resolve) => setTimeout(resolve, 0));
          }
        }
      } finally {
        running = false;
        notify();
      }
    },
    insert(type: string, edgeId: string) {
      const graph = sim.getGraph(),
        edge = graph.edges.find((edge) => edge.id === edgeId);
      if (!edge) throw new Error('Choose a current connection.');
      const from = graph.nodes.find((node) => node.id === edge.from),
        to = graph.nodes.find((node) => node.id === edge.to);
      if (!from || !to) throw new Error('The connection has a missing endpoint.');
      const id = sim.addNode(type, (from.x + to.x) / 2, (from.y + to.y) / 2);
      try {
        sim.disconnect(edge.id);
        sim.connect(edge.from, id);
        sim.connect(id, edge.to);
      } catch (error) {
        sim.removeNode(id);
        if (!sim.getGraph().edges.some((current) => current.id === edge.id))
          sim.connect(edge.from, edge.to);
        throw error;
      }
      return id;
    },
  };
}
export type RootLessonExperiment = ReturnType<typeof createRootLessonExperiment>;
