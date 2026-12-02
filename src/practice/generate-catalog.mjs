import fs from 'node:fs';
import { createCatalog } from '../../learning/sim/catalog.js';
import { nativeRequirementFacts } from '../../learning/ui/shell/native-requirements.js';

const json = url => JSON.parse(fs.readFileSync(url, 'utf8'));
const content = new URL('../../learning/content/data/', import.meta.url);
const assets = new URL('../../learning/catalog/', import.meta.url);
const lite = json(new URL('lite.json', content));
const catalog = createCatalog(Object.fromEntries(['elements', 'requests', 'events', 'world']
  .map(name => [name, json(new URL(`${name}.json`, assets))])));
const scenarios = lite.problems.map(entry => {
  const problem = json(new URL(`p/${entry.id}.json`, content));
  const { facts, goals } = nativeRequirementFacts(problem, catalog);
  return {
    id: entry.id, title: entry.title, difficulty: entry.difficulty, topics: entry.concepts,
    groupId: entry.group, groupTitle: lite.groups.find(group => group.id === entry.group)?.title || entry.group,
    prompt: entry.brief, workload: facts, goals, goalSummary: goals.join(' · '),
  };
});
fs.writeFileSync(new URL('catalog-data.json', import.meta.url), JSON.stringify(scenarios, null, 2) + '\n');
