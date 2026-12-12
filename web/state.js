export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [
  ...root.querySelectorAll(selector),
];
export const root = $('#app');
export const dialog = $('#dialog');

export const e = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ],
  );

export const icons = {
  book: '<path d="M12 6c-3-2-6-2-9-1v13c3-1 6-1 9 1 3-2 6-2 9-1V5c-3-1-6-1-9 1v13"/>',
  folder: '<path d="M3 7V5a2 2 0 0 1 2-2h4l3 3h7a2 2 0 0 1 2 2v11H3Z"/>',
  folderPlus:
    '<path d="M3 7V5a2 2 0 0 1 2-2h4l3 3h7a2 2 0 0 1 2 2v11H3Z M12 10v6M9 13h6"/>',
  dumbbell:
    '<path d="m6.5 6.5 11 11M3 8l5-5 4 4-5 5Zm9 9 5-5 4 4-5 5ZM2 6l4-4M18 22l4-4"/>',
  enter: '<path d="M20 4v7a5 5 0 0 1-5 5H4m5-5-5 5 5 5"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9m-4 4 3 3m-6 0 3 3"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  settings:
    '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.88l.06.06-1.9 1.9-.06-.06A1.7 1.7 0 0 0 15.96 18a1.7 1.7 0 0 0-1.05 1.55v.09h-2.7v-.09A1.7 1.7 0 0 0 11.16 18a1.7 1.7 0 0 0-1.88.34l-.06.06-1.9-1.9.06-.06A1.7 1.7 0 0 0 7.72 14.56a1.7 1.7 0 0 0-1.55-1.05h-.09v-2.7h.09a1.7 1.7 0 0 0 1.55-1.05 1.7 1.7 0 0 0-.34-1.88l-.06-.06 1.9-1.9.06.06a1.7 1.7 0 0 0 1.88.34 1.7 1.7 0 0 0 1.05-1.55V4.7h2.7v.09a1.7 1.7 0 0 0 1.05 1.55 1.7 1.7 0 0 0 1.88-.34l.06-.06 1.9 1.9-.06.06A1.7 1.7 0 0 0 19.4 9.76a1.7 1.7 0 0 0 1.55 1.05h.09v2.7h-.09A1.7 1.7 0 0 0 19.4 15Z" transform="translate(-1.5 -.2)"/>',
  back: '<path d="m12 19-7-7 7-7M5 12h14"/>',
  right: '<path d="m9 18 6-6-6-6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  up: '<path d="m6 15 6-6 6 6"/>',
  file: '<path d="M6 3h8l4 4v14H6Z M14 3v5h4M9 12h6M9 16h6"/>',
  graph:
    '<circle cx="3.5" cy="12" r="2.5"/><circle cx="12" cy="3.5" r="2.5"/><circle cx="20.5" cy="12" r="2.5"/><circle cx="12" cy="20.5" r="2.5"/><path d="m5.3 10.2 4.9-4.9M6 12h12m-7.8 6.7 8.5-4.9"/>',
  data: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v7c0 4 16 4 16 0V5M4 12v7c0 4 16 4 16 0v-7"/>',
  panel: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>',
  edit: '<path d="m4 16 11-11 4 4L8 20H4Zm9-9 4 4M15 5l2-2 4 4-2 2"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13M10 11v5M14 11v5"/>',
  spark:
    '<path d="m12 3 2.3 6.7L21 12l-6.7 2.3L12 21l-2.3-6.7L3 12l6.7-2.3L12 3Z"/>',
  import: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>',
  export: '<path d="M12 16V3m-5 5 5-5 5 5M4 16v5h16v-5"/>',
  check: '<path d="m4 12 5 5L20 6"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  send: '<path d="m3 11 18-8-8 18-2-8-8-2Zm8 2L21 3"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="1"/>',
  paperclip:
    '<path d="M8 12 15 5a4 4 0 0 1 6 6L10 22a6 6 0 0 1-8-8L13 3M6 16l9-9a2 2 0 0 1 3 3l-9 9"/>',
  note: '<path d="M4 3h16v12l-6 6H4Z M14 21v-6h6M8 8h8M8 12h6"/>',
  minus: '<path d="M5 12h14"/>',
  fit: '<path d="M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5"/>',
  list: '<path d="M8 5h12M8 12h12M8 19h12M4 5h.1M4 12h.1M4 19h.1"/>',
  search: '<circle cx="10" cy="10" r="6"/><path d="m15 15 6 6"/>',
  globe:
    '<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7h.01"/>',
  arrow: '<path d="M4 12h16m-6-6 6 6-6 6"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  chat: '<path d="M4 4h16v12H9l-5 5Z"/>',
};

export const icon = (name) =>
  `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${icons[name] || icons.book}</svg>`;

export const attrs = (map = {}) =>
  Object.entries(map)
    .map(([k, v]) => ` ${k}="${e(v)}"`)
    .join('');

export const button = (
  label,
  action,
  { style = '', i = '', data = {}, disabled = false, title = '' } = {},
) =>
  `<button type="button" class="button ${style}" data-action="${action}"${attrs(data)}${disabled ? ' disabled' : ''}${title ? ` title="${e(title)}"` : ''}>${i ? icon(i) : ''}${e(label)}</button>`;

export const middleEllipsis = (value, max = 68) => {
  const s = String(value || '');
  if (s.length <= max) return s;
  const head = Math.max(12, Math.floor((max - 1) * 0.4));
  const tail = Math.max(16, max - 1 - head);
  return `${s.slice(0, head)}…${s.slice(-tail)}`;
};

export const ib = (i, action, label, data = {}, extra = '', disabled = false) =>
  `<button type="button" class="icon-button ${extra}" data-action="${action}" aria-label="${e(label)}" title="${e(label)}"${attrs(data)}${disabled ? ' disabled' : ''}>${icon(i)}</button>`;

export const brand = () =>
  `<button class="brand" data-action="home" title="Knowledge map"><span class="wordmark">Accel</span></button>`;

export const state = {
  projects: [],
  project: null,
  view: 'graph',
  curriculumTab: 'outline',
  lessonId: null,
  mode: 'learn',
  session: null,
  connections: { connections: [], activeConnection: null },
  collapsed: window.innerWidth < 680,
  folded: new Set(),
  sidebarQuery: '',
  homeDraft: '',
  homeMode: 'learn',
  webSearch: false,
  planVisible: false,
  answerChoice: '',
  confidence: 50,
  practiceNodes: [],
  attachUpload: false,
  busy: null,
  streaming: null,
  draft: '',
  plannerDraft: '',
  selectedMaterials: [],
  sourcesOpen: false,
  settingsSection: 'providers',
  settingsBody: '',
  graph: {
    query: '',
    lesson: '',
    view: 'graph',
    selected: null,
    zoom: 1,
    x: 0,
    y: 0,
    fit: true,
  },
};

export const categoryInfo = {
  content: [
    'Curriculum & source materials',
    'Your course outline and imported reference files.',
    'book',
  ],
  generated: [
    'Generated study materials',
    'Saved explanations, notes, and other study content.',
    'note',
  ],
  history: [
    'Learning history & progress',
    'Sessions, curriculum conversations, progress, and knowledge map.',
    'clock',
  ],
  cache: [
    'Caches & temporary data',
    'Rebuildable local data, not your learning materials.',
    'data',
  ],
};

export const activeModel = () =>
  state.connections.connections.find(
    (c) => c.id === state.connections.activeConnection,
  );

export const nativeDocuments = (c) =>
  Boolean(c) && ['openai', 'anthropic', 'google'].includes(c.provider);

export const lessons = () =>
  state.project?.curriculum.flatMap((m) =>
    m.lessons.map((l) => ({ ...l, moduleId: m.id, moduleTitle: m.title })),
  ) || [];

export const selectedLesson = () =>
  lessons().find((l) => l.id === state.lessonId);

export const nextLesson = (currentId) => {
  const list = lessons();
  const idx = list.findIndex((l) => l.id === currentId);
  if (idx < 0) return null;
  for (let i = idx + 1; i < list.length; i++) {
    if (state.project.progress[list[i].id] !== 'complete') return list[i];
  }
  return list[idx + 1] || null;
};

export const purl = (suffix) =>
  `/api/projects/${encodeURIComponent(state.project.id)}${suffix || ''}`;

export const sizeLabel = (n) =>
  n < 1024
    ? `${n} B`
    : n < 1024 ** 2
      ? `${(n / 1024).toFixed(1)} KB`
      : `${(n / 1024 ** 2).toFixed(1)} MB`;

export const dateLabel = (date, includeYear = true) => {
  try {
    return new Intl.DateTimeFormat(undefined, {
      month: 'short',
      day: 'numeric',
      ...(includeYear ? { year: 'numeric' } : {}),
    }).format(new Date(date));
  } catch {
    return '';
  }
};

export const statusLabel = (status) =>
  status === 'complete'
    ? 'Complete'
    : status === 'started'
      ? 'In progress'
      : 'Not started';

export const statusDot = (status) =>
  `<span class="lesson-status ${status === 'complete' ? 'complete' : status === 'started' ? 'started' : ''}" title="${statusLabel(status)}"></span>`;

export const masteryLabel = (state) =>
  ({
    taught: 'Taught, not yet known cold',
    cold: 'Known cold',
    discriminated: 'Can tell cases apart',
    composed: 'Can use in a full chain',
  })[state] || 'Taught, not yet known cold';

export function nodeMastery(nodeId, attempts = state.project?.attempts || []) {
  let level = 0;
  let lastAttemptAt = null;
  let lastColdAt = null;
  for (const a of attempts) {
    if (a.nodeId !== nodeId) continue;
    if (!lastAttemptAt || a.at > lastAttemptAt) lastAttemptAt = a.at;
    if (a.verdict === 'correct' && a.hintRung === 0 && a.fresh) {
      level = Math.max(level, 1);
      if (!lastColdAt || a.at > lastColdAt) lastColdAt = a.at;
      if (a.demand === 'discrimination') level = Math.max(level, 2);
      if (a.demand === 'composition') level = Math.max(level, 3);
    }
  }
  return {
    state: ['taught', 'cold', 'discriminated', 'composed'][level],
    level,
    lastAttemptAt,
    lastColdAt,
  };
}

export function practiceQueue(
  project = state.project,
  limit = 6,
  now = Date.now(),
) {
  const nodes = project?.graph?.nodes || [];
  if (!nodes.length) return [];
  const attempts = project.attempts || [];
  const dependents = new Map();
  for (const edge of project.graph.edges || [])
    dependents.set(edge.from, (dependents.get(edge.from) || 0) + 1);
  const day = 86400000;
  const scored = nodes.map((node) => {
    const mine = attempts.filter((a) => a.nodeId === node.id);
    const mastery = nodeMastery(node.id, attempts);
    const last = mine.at(-1);
    let score = [50, 20, 10, 5][mastery.level] ?? 50;
    const reasons = [];
    if (mastery.level === 0) reasons.push('not known cold yet');
    if (mastery.lastColdAt) {
      const days = Math.floor((now - Date.parse(mastery.lastColdAt)) / day);
      if (days >= 14) {
        score += 30;
        reasons.push('due for a cold recheck');
      } else if (days >= 7) {
        score += 18;
        reasons.push('due for a cold recheck');
      } else if (days >= 3) {
        score += 8;
        reasons.push('recently used cold');
      }
    }
    if (last && (last.verdict === 'wrong' || last.verdict === 'partial')) {
      score += 25;
      reasons.push('last try was not right yet');
    }
    const structural = mine.filter(
      (a) => a.breakType === 'structural' && a.verdict !== 'correct',
    ).length;
    if (structural) {
      score += Math.min(20, structural * 10);
      reasons.push('a wrong belief showed up here');
    }
    if (
      mine.some(
        (a) =>
          a.confidence !== null &&
          a.confidence !== undefined &&
          a.confidence >= 80 &&
          a.verdict !== 'correct',
      )
    ) {
      score += 15;
      reasons.push('was sure but wrong here');
    }
    const deps = dependents.get(node.id) || 0;
    if (deps >= 3) {
      score += 10;
      reasons.push('many ideas depend on it');
    } else if (deps >= 1) {
      score += 4;
      reasons.push('ideas depend on it');
    }
    if (!mine.length) reasons.push('not practised cold yet');
    return {
      node,
      score,
      reasons,
      lastAttemptAt: mastery.lastAttemptAt,
    };
  });
  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const at = a.lastAttemptAt || '';
    const bt = b.lastAttemptAt || '';
    if (at !== bt) return at < bt ? -1 : 1;
    return a.node.title.localeCompare(b.node.title);
  });
  return scored.slice(0, Math.max(1, limit));
}

export function safeSourceURL(value) {
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) &&
      !url.username &&
      !url.password
      ? url.href
      : '';
  } catch {
    return '';
  }
}

export function empty(iconName, title, body, actions = '') {
  return `<div class="empty"><div class="empty-icon">${icon(iconName)}</div><h2>${e(title)}</h2><p>${e(body)}</p>${actions ? `<div class="row wrap" style="justify-content:center">${actions}</div>` : ''}</div>`;
}

export const field = (label, name, value = '', placeholder = '', extra = '') =>
  `<label class="field">${e(label)}<input class="input" name="${name}" value="${e(value)}" placeholder="${e(placeholder)}" ${extra}></label>`;

export const area = (label, name, value = '', placeholder = '', extra = '') =>
  `<label class="field">${e(label)}<textarea name="${name}" placeholder="${e(placeholder)}" ${extra}>${e(value)}</textarea></label>`;

export function errorMessage(error) {
  return error.name === 'AbortError'
    ? 'Request cancelled.'
    : error.message || 'Something went wrong.';
}

let toastTimer;
export function toast(message, failure = false) {
  const node = $('#toast');
  if (!node) return;
  node.textContent = message;
  node.className = `visible${failure ? ' failure' : ''}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (node.className = ''), 4200);
}

export function toastUndo(message, undoLabel, onUndo) {
  const node = $('#toast');
  if (!node) return;
  node.innerHTML = `${e(message)} <button type="button" class="text-link" id="toast-undo">${e(undoLabel)}</button>`;
  node.className = 'visible';
  clearTimeout(toastTimer);
  $('#toast-undo', node).onclick = async () => {
    clearTimeout(toastTimer);
    node.className = '';
    try {
      await onUndo();
    } catch (err) {
      toast(errorMessage(err), true);
    }
  };
  toastTimer = setTimeout(() => (node.className = ''), 6500);
}

function draftKey(kind) {
  const pid = state.project?.id || 'none';
  if (kind === 'lesson')
    return `accel:draft:${pid}:lesson:${state.lessonId || ''}:${state.mode}`;
  return `accel:draft:${pid}:${kind}`;
}

export function saveDraft(kind, value) {
  try {
    const key = draftKey(kind);
    if (value) window.sessionStorage?.setItem(key, value);
    else window.sessionStorage?.removeItem(key);
  } catch {}
}

export function restoreDraft(kind) {
  try {
    return window.sessionStorage?.getItem(draftKey(kind)) || '';
  } catch {
    return '';
  }
}

export const handlers = {
  render: () => {},
  go: () => {},
  openProject: async () => {},
  selectLesson: async () => {},
  startLessonSession: async () => {},
  scrollMessages: () => {},
  hashLocation: () => {},
};
