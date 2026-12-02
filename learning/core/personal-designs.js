export const PERSONAL_KEY = 'system-design-lab.native-personal.v1';
export const MAX_PERSONAL_BACKUPS = 20;
const clone = value => JSON.parse(JSON.stringify(value));
const record = value => value && typeof value === 'object' && !Array.isArray(value);

function backupContent(snapshot) {
  const content = snapshot.copy ? { copy: clone(snapshot.copy) } : { workspace: snapshot.workspace };
  if (content.copy) delete content.copy.savedAt;
  return JSON.stringify(content);
}

function boundedBackups(backups) {
  const distinct = [];
  let previous;
  for (const snapshot of backups) {
    const content = backupContent(snapshot);
    if (content !== previous) {
      distinct.push(snapshot);
      if (distinct.length > MAX_PERSONAL_BACKUPS) distinct.shift();
    }
    previous = content;
  }
  return distinct;
}

// One atomic localStorage write contains both the new workspace and its backup.
// Unlike the general game store, memory fallback is not sufficient to open a copy.
export function createPersonalDesigns(storage = globalThis.localStorage, makeId = () => globalThis.crypto.randomUUID()) {
  function read() {
    const raw = storage.getItem(PERSONAL_KEY);
    const data = raw == null ? { version: 1, active: null, copies: {}, backups: [], preferences: {} } : JSON.parse(raw);
    if (!record(data) || data.version !== 1 || !record(data.copies) ||
        !Array.isArray(data.backups) ||
        data.backups.some(snapshot => !record(snapshot) || (!record(snapshot.copy) && !record(snapshot.workspace))) ||
        !record(data.preferences)) {
      throw new Error('Personal storage is unreadable; existing work was not replaced.');
    }
    return data;
  }
  function write(data) {
    data.backups = boundedBackups(data.backups);
    const raw = JSON.stringify(data);
    storage.setItem(PERSONAL_KEY, raw);
    if (storage.getItem(PERSONAL_KEY) !== raw) throw new Error('Personal storage did not retain the workspace.');
  }
  function transact(change) {
    const data = read();
    const result = change(data);
    write(data);
    return clone(result);
  }
  function appendBackup(data, snapshot) {
    const last = data.backups.at(-1);
    if (!last || backupContent(last) !== backupContent(snapshot)) {
      data.backups.push({ savedAt: Date.now(), ...clone(snapshot) });
    }
  }
  function backup(data) {
    if (data.active && data.copies[data.active]) {
      appendBackup(data, { copy: data.copies[data.active] });
    }
  }
  return {
    list: () => Object.values(read().copies).map(clone),
    get: id => { const c = read().copies[id]; return c ? clone(c) : null; },
    backups: () => clone(read().backups),
    backupWorkspace(workspace) {
      return transact(data => {
        appendBackup(data, { workspace });
        return true;
      });
    },
    create(entry, problem) {
      return transact(data => {
        backup(data);
        const id = makeId();
        if (!id || data.copies[id]) throw new Error('Personal copy ID collision.');
        const graph = clone(entry.design.graph);
        for (const node of graph.nodes) delete node.locked;
        const copy = { id, caseId: entry.caseId, variantId: entry.variantId, name: entry.design.name,
          problem: clone(problem), graph, savedAt: Date.now() };
        data.copies[id] = copy;
        data.active = id;
        return copy;
      });
    },
    createFromAttempt(graph, problem, origin) {
      if (!record(graph) || !Array.isArray(graph.nodes) || !Array.isArray(graph.edges) ||
          !record(problem) || !record(origin) || origin.kind !== 'practice-attempt' ||
          typeof origin.key !== 'string' || typeof origin.href !== 'string' ||
          !/^#\/simulator\/(?:practice|daily)(?:\/[a-zA-Z0-9_.%-]+)*(?:\?[^#]*)?$/.test(origin.href) ||
          /%(?:2f|5c)/i.test(origin.href.split('?')[0])) {
        throw new Error('Unsupported practice copy or return route; existing work was not replaced.');
      }
      return transact(data => {
        backup(data);
        const id = makeId();
        if (!id || data.copies[id]) throw new Error('Personal copy ID collision.');
        const copy = { id, caseId: problem.id, name: 'Your practice graph', problem: clone(problem),
          graph: clone(graph), origin: clone(origin), savedAt: Date.now() };
        data.copies[id] = copy;
        data.active = id;
        return copy;
      });
    },
    activate(id) {
      return transact(data => {
        if (!data.copies[id]) throw new Error('This personal copy is not on this browser.');
        if (data.active !== id) backup(data);
        data.active = id;
        return data.copies[id];
      });
    },
    save(id, graph, problem, fieldDraft) {
      return transact(data => {
        const copy = data.copies[id];
        if (!copy) throw new Error('Personal copy is missing.');
        copy.graph = clone(graph);
        if (problem) copy.problem = clone(problem);
        if (fieldDraft) copy.fieldDraft = clone(fieldDraft);
        copy.savedAt = Date.now();
        return copy;
      });
    },
    revise(id, graph, problem, { preserveOpaqueFields = false } = {}) {
      return transact(data => {
        if (!data.copies[id]) throw new Error('Personal copy is missing.');
        appendBackup(data, { copy: data.copies[id] });
        Object.assign(data.copies[id], { graph: clone(graph), problem: clone(problem), savedAt: Date.now() });
        if (preserveOpaqueFields && data.copies[id].fieldDraft) {
          const draft = data.copies[id].fieldDraft;
          const opaque = Object.fromEntries(Object.entries(draft).filter(([key]) => !['brief', 'context'].includes(key)));
          if (draft.context) opaque.previousContext ||= draft.context;
          data.copies[id].fieldDraft = opaque;
        } else delete data.copies[id].fieldDraft;
        return data.copies[id];
      });
    },
    scopedStore: {
      get(key, fallback) { try { return read().preferences[key] ?? fallback; } catch { return fallback; } },
      set(key, value) { try { transact(data => { data.preferences[key] = value; return true; }); return true; } catch { return false; } },
      remove(key) { transact(data => { delete data.preferences[key]; return true; }); },
    },
  };
}
