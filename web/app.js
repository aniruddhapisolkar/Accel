import { marked } from '/vendor/marked.js';
import DOMPurify from '/vendor/purify.js';
import katex from '/vendor/katex.js';
import { graphMarkup, mountGraph } from '/graph.js';

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const root = $('#app'),
  dialog = $('#dialog');
const e = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ],
  );
const icons = {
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
const icon = (name) =>
  `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${icons[name] || icons.book}</svg>`;
const attrs = (object) =>
  Object.entries(object || {})
    .map(([k, v]) =>
      v === undefined || v === null || v === false
        ? ''
        : ` ${k}="${e(v === true ? '' : v)}"`,
    )
    .join('');
const button = (
  label,
  action,
  { style = '', i = '', data = {}, disabled = false, title = '' } = {},
) =>
  `<button type="button" class="button ${style}" data-action="${action}"${attrs(data)}${disabled ? ' disabled' : ''}${title ? ` title="${e(title)}"` : ''}>${i ? icon(i) : ''}${e(label)}</button>`;
const middleEllipsis = (value, max = 68) => {
  const s = String(value || '');
  if (s.length <= max) return s;
  const head = Math.max(12, Math.floor((max - 1) * 0.4));
  const tail = Math.max(16, max - 1 - head);
  return `${s.slice(0, head)}…${s.slice(-tail)}`;
};
const ib = (i, action, label, data = {}, extra = '', disabled = false) =>
  `<button type="button" class="icon-button ${extra}" data-action="${action}" aria-label="${e(label)}" title="${e(label)}"${attrs(data)}${disabled ? ' disabled' : ''}>${icon(i)}</button>`;
const brand = () =>
  `<button class="brand" data-action="home" title="Knowledge map"><span class="wordmark">Accel</span></button>`;

const state = {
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
  draft: '',
  plannerDraft: '',
  selectedMaterials: [],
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

const categoryInfo = {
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

const activeModel = () =>
  state.connections.connections.find(
    (c) => c.id === state.connections.activeConnection,
  );
const lessons = () =>
  state.project?.curriculum.flatMap((m) =>
    m.lessons.map((l) => ({ ...l, moduleId: m.id, moduleTitle: m.title })),
  ) || [];
const selectedLesson = () => lessons().find((l) => l.id === state.lessonId);
const nextLesson = (currentId) => {
  const list = lessons();
  const idx = list.findIndex((l) => l.id === currentId);
  if (idx < 0) return null;
  for (let i = idx + 1; i < list.length; i++) {
    if (state.project.progress[list[i].id] !== 'complete') return list[i];
  }
  return list[idx + 1] || null;
};
const purl = (suffix) =>
  `/api/projects/${encodeURIComponent(state.project.id)}${suffix || ''}`;
const sizeLabel = (n) =>
  n < 1024
    ? `${n} B`
    : n < 1024 ** 2
      ? `${(n / 1024).toFixed(1)} KB`
      : `${(n / 1024 ** 2).toFixed(1)} MB`;
const dateLabel = (date, includeYear = true) => {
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
const statusLabel = (status) =>
  status === 'complete'
    ? 'Complete'
    : status === 'started'
      ? 'In progress'
      : 'Not started';
const statusDot = (status) =>
  `<span class="lesson-status ${status === 'complete' ? 'complete' : status === 'started' ? 'started' : ''}" title="${statusLabel(status)}"></span>`;

const markdown = (raw, sources = [], { inline = false } = {}) => {
  const expressions = [];
  const safeRaw = String(raw).replace(
    /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\((.+?)\\\)|(?<!\\)\$([^$\n]+?)\$/g,
    (match, block, bracket, paren, inlineMath) => {
      const expression = block ?? bracket ?? paren ?? inlineMath;
      const token = `ACCELMATHTOKEN${expressions.length}END`;
      expressions.push({
        expression,
        display: !inline && Boolean(block ?? bracket),
        original: match,
      });
      return token;
    },
  );
  const parsed = inline
    ? marked.parseInline(safeRaw, { gfm: true })
    : marked.parse(safeRaw, { gfm: true, breaks: false });
  const html = DOMPurify.sanitize(parsed, {
      USE_PROFILES: { html: true },
      ALLOW_DATA_ATTR: false,
      FORBID_TAGS: [
        'form',
        'input',
        'button',
        'textarea',
        'select',
        'style',
        'iframe',
        'object',
        'embed',
        'video',
        'audio',
        'img',
      ],
      FORBID_ATTR: ['style', 'id', 'name', 'srcset'],
    },
  );
  const template = document.createElement('template');
  template.innerHTML = html;
  const walker = document.createTreeWalker(
    template.content,
    NodeFilter.SHOW_TEXT,
  );
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const node of nodes) {
    const matches = [...node.textContent.matchAll(/ACCELMATHTOKEN(\d+)END/g)];
    if (!matches.length) continue;
    const fragment = document.createDocumentFragment();
    let offset = 0;
    for (const match of matches) {
      const item = expressions[Number(match[1])];
      if (!item) continue;
      fragment.append(node.textContent.slice(offset, match.index));
      if (node.parentElement?.closest('pre,code'))
        fragment.append(item.original);
      else {
        const math = document.createElement('span');
        try {
          katex.render(item.expression, math, {
            displayMode: item.display,
            throwOnError: false,
            trust: false,
            strict: 'ignore',
          });
          fragment.append(math);
        } catch {
          fragment.append(item.original);
        }
      }
      offset = match.index + match[0].length;
    }
    fragment.append(node.textContent.slice(offset));
    node.replaceWith(fragment);
  }
  if (sources.length) {
    const citations = document.createTreeWalker(
      template.content,
      NodeFilter.SHOW_TEXT,
    );
    const textNodes = [];
    while (citations.nextNode()) textNodes.push(citations.currentNode);
    for (const node of textNodes) {
      if (node.parentElement?.closest('a,pre,code,.katex')) continue;
      const matches = [...node.textContent.matchAll(/\[([1-5])\]/g)];
      if (!matches.length) continue;
      const fragment = document.createDocumentFragment();
      let offset = 0;
      for (const match of matches) {
        fragment.append(node.textContent.slice(offset, match.index));
        const url = safeSourceURL(sources[Number(match[1]) - 1]?.url);
        if (url) {
          const link = document.createElement('a');
          link.className = 'web-citation';
          link.href = url;
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          link.textContent = match[0];
          fragment.append(link);
        } else fragment.append(match[0]);
        offset = match.index + match[0].length;
      }
      fragment.append(node.textContent.slice(offset));
      node.replaceWith(fragment);
    }
  }
  return template.innerHTML;
};

async function api(path, { method = 'GET', data, signal } = {}) {
  const res = await fetch(path, {
    method,
    headers: data === undefined ? {} : { 'Content-Type': 'application/json' },
    body: data === undefined ? undefined : JSON.stringify(data),
    signal,
    cache: 'no-store',
  });
  const value = await res.json().catch(() => ({}));
  if (!res.ok) {
    const error = new Error(value.error || `Request failed (${res.status}).`);
    error.status = res.status;
    throw error;
  }
  return value;
}

async function post(path, { data, signal } = {}) {
  try {
    return await api(path, { method: 'POST', data, signal });
  } catch (error) {
    if (error.status !== 409 || signal?.aborted) throw error;
    await new Promise((resolve) => setTimeout(resolve, 600));
    if (signal?.aborted) throw error;
    return api(path, { method: 'POST', data, signal });
  }
}

let toastTimer;
function toast(message, failure = false) {
  const node = $('#toast');
  node.textContent = message;
  node.className = `visible${failure ? ' failure' : ''}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (node.className = ''), 4200);
}

function errorMessage(error) {
  return error.name === 'AbortError'
    ? 'Request cancelled.'
    : error.message || 'Something went wrong.';
}

function modelPill() {
  const c = activeModel();
  return `<div class="model-control"><button class="model-pill" data-action="model-picker" title="${c ? e(c.model) : 'Select a model'}" aria-label="Select model"><span class="truncate">${c ? e(c.model) : 'Select model'}</span><span class="model-caret">▾</span></button></div>`;
}

const nativeDocuments = (c) =>
  Boolean(c) && ['openai', 'anthropic', 'google'].includes(c.provider);

function sourceChips() {
  if (!state.selectedMaterials.length) return '';
  const names = state.selectedMaterials
    .map((id) => state.project?.materials.find((m) => m.id === id)?.name)
    .filter(Boolean);
  if (!names.length) return '';
  return `<div class="dock-sources">${names
    .map(
      (name) =>
        `<span class="source-chip" title="${e(name)}">${icon('file')}${e(name.length > 26 ? `${name.slice(0, 25)}…` : name)}</span>`,
    )
    .join(
      '',
    )}<button type="button" class="source-link" data-action="choose-materials">Change</button><button type="button" class="source-link" data-action="clear-sources">Clear</button></div>`;
}

function empty(iconName, title, body, actions = '') {
  return `<div class="empty"><div class="empty-icon">${icon(iconName)}</div><h2>${e(title)}</h2><p>${e(body)}</p>${actions ? `<div class="row wrap" style="justify-content:center">${actions}</div>` : ''}</div>`;
}

function closeDialog() {
  if (dialog.open) dialog.close();
}

function showDialog(title, body, footer = '', wide = false) {
  dialog.className = wide ? 'wide-dialog' : '';
  dialog.innerHTML = `<div class="dialog-head"><h2 id="dialog-title">${e(title)}</h2>${ib('close', 'close-dialog', 'Close')}</div><div class="dialog-body">${body}</div>${footer ? `<div class="dialog-footer">${footer}</div>` : ''}`;
  if (!dialog.open) dialog.showModal();
}

function showSettings(section, body) {
  dialog.className = 'settings-dialog';
  dialog.innerHTML = `<div class="settings-heading"><h2 id="dialog-title">Settings</h2>${ib('close', 'close-dialog', 'Close settings')}</div><div class="settings-layout"><nav class="settings-rail" aria-label="Settings sections"><button class="settings-nav ${section === 'providers' ? 'active' : ''}" data-action="models">${icon('key')} Providers</button>${state.project ? `<button class="settings-nav ${section === 'data' ? 'active' : ''}" data-action="settings-data">${icon('data')} Data &amp; export</button>` : ''}</nav><section class="settings-content">${body}</section></div>`;
  if (!dialog.open) dialog.showModal();
}

function formDialog(
  title,
  fields,
  onSubmit,
  { submit = 'Save', danger = false, wide = false } = {},
) {
  showDialog(
    title,
    `<form id="modal-form">${fields}<div id="form-error" class="error hidden" role="alert"></div><div class="row" style="justify-content:flex-end;margin-top:20px">${button('Cancel', 'close-dialog', { style: 'ghost' })}<button type="submit" class="button ${danger ? 'danger' : 'primary'}">${e(submit)}</button></div></form>`,
    '',
    wide,
  );
  const form = $('#modal-form', dialog);
  const firstInput = $(
    'input:not([type=hidden]):not([disabled]),textarea:not([disabled]),select:not([disabled])',
    form,
  );
  firstInput?.focus();
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const submitButton = $('button[type=submit]', form),
      error = $('#form-error', form);
    submitButton.disabled = true;
    error.classList.add('hidden');
    try {
      await onSubmit(new FormData(form), form);
      if (dialog.open && dialog.contains(form)) closeDialog();
    } catch (err) {
      error.textContent = errorMessage(err);
      error.classList.remove('hidden');
    } finally {
      submitButton.disabled = false;
    }
  });
}

function confirmDialog(title, description, doIt, submit = 'Delete') {
  formDialog(title, `<p>${e(description)}</p>`, doIt, { submit, danger: true });
}

const field = (label, name, value = '', placeholder = '', extra = '') =>
  `<label class="field">${e(label)}<input class="input" name="${name}" value="${e(value)}" placeholder="${e(placeholder)}" ${extra}></label>`;
const area = (label, name, value = '', placeholder = '', extra = '') =>
  `<label class="field">${e(label)}<textarea name="${name}" placeholder="${e(placeholder)}" ${extra}>${e(value)}</textarea></label>`;

function canNavigate() {
  if (state.busy) {
    toast('Stop or finish the current generation first.', true);
    return false;
  }
  return true;
}

function hashLocation() {
  if (!state.project) {
    history.replaceState(null, '', location.pathname);
    return;
  }
  const pieces = [state.project.id, state.view];
  if (state.view === 'lesson' && state.lessonId) {
    pieces.push(state.lessonId, state.mode);
    if (state.session) pieces.push(state.session.id);
  }
  history.replaceState(
    null,
    '',
    `#${pieces.map(encodeURIComponent).join('/')}`,
  );
}

function go(view) {
  if (!canNavigate()) return;
  if (view === 'planner') {
    state.curriculumTab = 'plan';
    view = 'curriculum';
  }
  if (view === 'overview' || view === 'library') view = 'graph';
  if (view === 'data') {
    if (!state.project) {
      projectDialog();
      return;
    }
    state.view = 'graph';
    render();
    settingsData();
    return;
  }
  if (!state.project && view !== 'graph') {
    projectDialog();
    return;
  }
  state.view = view;
  state.session = null;
  state.planVisible = false;
  if (window.innerWidth < 680) state.collapsed = true;
  hashLocation();
  render();
  window.scrollTo(0, 0);
}

function applyProject(p) {
  state.project = p;
  if (state.lessonId && !selectedLesson() && state.view === 'lesson') {
    state.view = 'graph';
    state.lessonId = null;
    state.session = null;
  }
  if (state.session && !p.sessions.some((s) => s.id === state.session.id))
    state.session = null;
  state.selectedMaterials = state.selectedMaterials.filter((id) =>
    p.materials.some((m) => m.id === id),
  );
  state.practiceNodes = state.practiceNodes.filter((id) =>
    p.graph.nodes.some((n) => n.id === id),
  );
}

async function refreshProject() {
  applyProject(await api(purl()));
}
async function loadProjects() {
  state.projects = (await api('/api/projects')).projects;
}
async function loadConnections() {
  state.connections = await api('/api/connections');
}

async function openProject(
  id,
  view = 'graph',
  lessonId = null,
  mode = 'learn',
  sessionId = null,
) {
  if (!canNavigate()) return;
  state.project = await api(`/api/projects/${encodeURIComponent(id)}`);
  if (view === 'planner') {
    view = 'curriculum';
    state.curriculumTab = 'plan';
  } else {
    state.curriculumTab = 'outline';
  }
  if (['overview', 'library', 'draft'].includes(view)) view = 'graph';
  state.view = view;
  state.lessonId = lessonId;
  state.mode = mode === 'practice' ? 'practice' : 'learn';
  state.session = null;
  state.draft = '';
  state.homeDraft = '';
  state.homeMode = state.mode;
  state.answerChoice = '';
  state.confidence = 50;
  state.sidebarQuery = '';
  state.plannerDraft = '';
  state.selectedMaterials = [];
  state.practiceNodes = [];
  state.folded.clear();
  state.graph = {
    query: '',
    lesson: '',
    view: 'graph',
    selected: null,
    zoom: 1,
    x: 0,
    y: 0,
    fit: true,
  };
  if (
    view === 'lesson' &&
    sessionId &&
    state.project.sessions.some(
      (s) => s.id === sessionId && s.lessonId === lessonId,
    )
  ) {
    await openSession(sessionId);
    return;
  }
  if (view === 'lesson' && selectedLesson()) {
    await selectLesson(lessonId, state.mode);
    return;
  }
  if (!['graph', 'curriculum', 'materials'].includes(view)) {
    state.view = 'graph';
  }
  hashLocation();
  render();
  if (view === 'data') settingsData();
  window.scrollTo(0, 0);
}

async function selectLesson(id, mode = null) {
  if (!canNavigate()) return;
  state.lessonId = id;
  const lessonSessions = state.project.sessions.filter((s) => s.lessonId === id);
  const chosenMode = mode || lessonSessions[0]?.mode || 'learn';
  state.mode = chosenMode === 'practice' ? 'practice' : 'learn';
  state.view = 'lesson';
  state.session = null;
  state.draft = '';
  state.answerChoice = '';
  state.confidence = 50;
  state.planVisible = false;
  state.selectedMaterials = [];
  const l = selectedLesson();
  if (!l) {
    go('graph');
    return;
  }
  state.folded.delete(l.moduleId);
  if (window.innerWidth < 680) state.collapsed = true;
  const latest = state.project.sessions.find(
    (s) => s.lessonId === id && s.mode === state.mode,
  );
  if (latest) {
    state.session = await api(purl(`/sessions/${latest.id}`));
    state.selectedMaterials = state.session.materialIds.filter((mid) =>
      state.project.materials.some((m) => m.id === mid),
    );
  }
  hashLocation();
  render();
  window.scrollTo(0, 0);
  if (state.session?.messages.length) scrollMessages(false);
}

function sessionRows() {
  const p = state.project,
    q = state.sidebarQuery.trim().toLowerCase();
  if (!p)
    return `<div class="session-empty">${state.projects.length ? 'Choose a project above.' : 'Type a topic below or create a project.'}</div>`;
  const matches = (value) => !q || String(value).toLowerCase().includes(q);
  let count = 0;
  const modules = p.curriculum
    .map((m) => {
      const rows = m.lessons
        .filter((l) => matches(l.title) || matches(m.title))
        .map((l) => {
          count++;
          const active = state.view === 'lesson' && state.lessonId === l.id;
          const sessionCount = p.sessions.filter(
            (s) => s.lessonId === l.id,
          ).length;
          return `<button class="session-row lesson-link ${active ? 'active' : ''}" data-action="lesson" data-id="${e(l.id)}">${statusDot(p.progress[l.id])}<span class="session-name grow truncate">${e(l.title)}</span>${sessionCount ? `<span class="lesson-count" title="${sessionCount} saved session${sessionCount === 1 ? '' : 's'}">${sessionCount}</span>` : ''}</button>`;
        });
      if (q && !rows.length && !matches(m.title)) return '';
      const folded = state.folded.has(m.id) && !q;
      return `<div class="session-folder"><button class="session-folder-row" data-action="fold-module" data-id="${e(m.id)}" aria-expanded="${!folded}">${icon(folded ? 'right' : 'down')}<span class="grow truncate">${e(m.title)}</span></button>${folded ? '' : `<div class="session-folder-children">${rows.join('') || '<div class="session-empty-inline">No lessons yet</div>'}</div>`}</div>`;
    })
    .join('');
  const archived = p.sessions.filter(
    (s) => !lessons().some((l) => l.id === s.lessonId) && matches(s.lessonTitle),
  );
  const archivedRows = archived.length
    ? `<div class="session-folder"><div class="session-folder-label">Archived</div><div class="session-folder-children">${archived.map((s) => `<button class="session-row lesson-link" data-action="view-archived-session" data-id="${e(s.id)}">${icon('chat')}<span class="session-name grow truncate">${e(s.lessonTitle)}</span></button>`).join('')}</div></div>`
    : '';
  if (!count && !archived.length) {
    return q
      ? '<div class="session-empty">No lessons match.</div>'
      : '<div class="session-empty">No lessons yet. <button type="button" class="text-link" data-action="go" data-view="curriculum">Build curriculum</button></div>';
  }
  return modules + archivedRows;
}

function projectNav() {
  const rows = [
    ['graph', 'graph', 'Knowledge map', state.view === 'graph'],
    ['curriculum', 'book', 'Curriculum', state.view === 'curriculum'],
    ['materials', 'file', 'Materials', state.view === 'materials'],
  ];
  return `<nav class="project-nav" aria-label="Project pages">${rows
    .map(
      ([view, name, label, active]) =>
        `<button class="project-nav-row ${active ? 'active' : ''}" data-action="go" data-view="${view}" aria-current="${active ? 'page' : 'false'}">${icon(name)}<span class="grow">${label}</span></button>`,
    )
    .join('')}</nav>`;
}

function renderSidebar() {
  const p = state.project;
  return `<aside class="sidebar"><div class="side-top between">${brand()}${ib('panel', 'toggle-sidebar', 'Collapse sidebar')}</div><div class="workspace-picker"><button class="workspace-project" data-action="projects">${icon('folder')}<span class="grow truncate">${e(p?.name || 'Choose project')}</span>${icon('down')}</button><button class="workspace-new" data-action="new-project" title="New project" aria-label="New project">${icon('plus')}<span>New</span></button></div>${p ? `<div class="session-search-row"><div class="session-search-box">${icon('search')}<input id="session-search" aria-label="Search lessons" placeholder="Search lessons…" value="${e(state.sidebarQuery)}">${state.sidebarQuery ? ib('close', 'clear-sidebar-search', 'Clear search') : ''}</div></div>` : ''}<div class="session-list" id="sidebar-rows">${sessionRows()}</div><div class="sidebar-footer">${p ? projectNav() : ''}<button class="project-nav-row sidebar-settings" data-action="models">${icon('settings')}<span class="grow">Settings</span></button></div></aside>`;
}

function topbar() {
  if (state.view === 'lesson') {
    const lesson = selectedLesson();
    const complete = state.project.progress[state.lessonId] === 'complete';
    const modeSessions = state.project.sessions.filter(
      (s) => s.lessonId === state.lessonId && s.mode === state.mode,
    );
    const sessionPicker =
      modeSessions.length > 0
        ? `<select id="session-select" class="session-select" aria-label="Switch session">${modeSessions
            .map(
              (s, i) =>
                `<option value="${e(s.id)}" ${state.session?.id === s.id ? 'selected' : ''}>Session ${modeSessions.length - i} · ${e(dateLabel(s.updatedAt, false))}</option>`,
            )
            .join('')}</select>`
        : '';
    return `<header class="topbar">${state.collapsed ? ib('panel', 'toggle-sidebar', 'Open sidebar') : ''}<div class="window-heading grow">${lesson?.moduleTitle ? `<span class="window-kicker truncate">${e(lesson.moduleTitle)}</span>` : ''}<h1 class="window-title truncate" title="${e(lesson?.title || '')}">${e(lesson?.title || '')}</h1></div><div class="topbar-controls"><div class="topbar-mode" role="group" aria-label="Learning mode"><button type="button" class="${state.mode === 'learn' ? 'active' : ''}" data-action="mode" data-mode="learn">${icon('book')} Teaching</button><button type="button" class="${state.mode === 'practice' ? 'active' : ''}" data-action="mode" data-mode="practice">${icon('dumbbell')} Practice</button></div>${sessionPicker}${state.session ? `${button('New', 'new-session', { style: 'topbar-pill', i: 'plus', title: 'Start a fresh session' })}${ib('trash', 'delete-session', 'Delete current session', { 'data-id': state.session.id }, 'danger')}` : ''}<button type="button" class="topbar-pill ${complete ? 'complete' : ''}" data-action="toggle-complete" title="${complete ? 'Lesson complete (click to mark in progress)' : 'Mark lesson complete'}">${icon('check')} ${complete ? 'Completed' : 'Complete'}</button><button type="button" class="topbar-pill ${state.planVisible ? 'active' : ''}" data-action="toggle-plan" title="Switch lesson in this module">${icon('list')} Lessons</button></div></header>`;
  }
  const title = {
    curriculum: 'Curriculum',
    materials: 'Study materials',
  }[state.view];
  return `<header class="topbar">${state.collapsed ? ib('panel', 'toggle-sidebar', 'Open sidebar') : ''}<div class="window-heading grow"><h1 class="window-title truncate" title="${e(title || '')}">${e(title || '')}</h1></div><div class="topbar-controls">${state.view === 'curriculum' ? `<div class="topbar-mode" role="group" aria-label="Curriculum view"><button type="button" class="${state.curriculumTab === 'outline' ? 'active' : ''}" data-action="curriculum-tab" data-tab="outline">${icon('book')} Outline</button><button type="button" class="${state.curriculumTab === 'plan' ? 'active' : ''}" data-action="curriculum-tab" data-tab="plan">${icon('spark')} Plan with AI</button></div>` : ''}<button type="button" class="topbar-back" data-action="home">${icon('back')} Map</button></div></header>`;
}

function modeSwitch(mode, action = 'home-mode') {
  return `<div class="dock-mode-switch" role="group" aria-label="Learning mode"><button type="button" class="${mode === 'learn' ? 'active' : ''}" data-action="${action}" data-mode="learn">${icon('book')} Teaching</button><button type="button" class="${mode === 'practice' ? 'active' : ''}" data-action="${action}" data-mode="practice">${icon('dumbbell')} Practice</button></div>`;
}

function dockSetup() {
  return activeModel()
    ? ''
    : button('Add a provider key', 'add-model', { style: 'setup-key' });
}

function webSearchToggle() {
  return `<button type="button" class="web-search-toggle ${state.webSearch ? 'active' : ''}" data-action="toggle-web-search" aria-pressed="${state.webSearch}" title="Optional web search. Only model-generated search queries go to Exa or Purili; results go to your model. No search key needed." ${state.busy ? 'disabled' : ''}>${icon('globe')} Web search</button>`;
}

function homeDock() {
  const practice = state.homeMode === 'practice';
  const pick =
    practice && state.project?.graph.nodes.length
      ? button(
          state.practiceNodes.length
            ? `${state.practiceNodes.length} nodes`
            : 'Pick nodes',
          'practice-nodes',
          { style: 'pick-nodes', i: 'dumbbell' },
        )
      : '';
  return `<div class="home-dock"><div class="dock-inner">${sourceChips()}${dockSetup() ? `<div class="dock-actions">${dockSetup()}</div>` : ''}<form id="home-form" class="opening-composer" data-drop-composer><textarea name="topic" aria-label="${practice ? 'What do you want to practice?' : 'What do you want to learn?'}" placeholder="${practice ? 'What do you want to practice?' : 'What do you want to learn?'}" rows="1">${e(state.homeDraft)}</textarea>${ib('paperclip', 'choose-materials', 'Attach files', {}, 'composer-attach')}<button type="submit" class="send-square" aria-label="Start session" ${!state.homeDraft.trim() && !state.practiceNodes.length ? 'disabled' : ''}>${icon('enter')}</button></form><div class="dock-stats">${modeSwitch(state.homeMode)}${pick}<span class="spacer"></span>${webSearchToggle()}${modelPill()}</div></div></div>`;
}

const emptyGraphProject = { curriculum: [], graph: { nodes: [], edges: [] } };
function renderHome() {
  const p = state.project || emptyGraphProject;
  return `<main class="home-workspace">${graphMarkup(p, state.graph, { e, icon, button, ib, collapsed: state.collapsed })}${homeDock()}</main>`;
}

function renderCurriculum() {
  const p = state.project;
  if (state.curriculumTab === 'plan') {
    const planner = p.planner,
      working = state.busy?.kind === 'planner';
    return `<main class="page wide"><div class="planner-grid"><div class="planner-chat"><div class="planner-head between"><p class="muted small" style="margin:0">Changes stay separate until applied.</p><div class="row" style="gap:6px">${button('Paste outline', 'paste-outline', { style: 'ghost minor', i: 'file' })}${planner.messages.length ? button('Clear chat', 'clear-planner', { style: 'ghost minor', i: 'trash' }) : ''}</div></div><div class="planner-messages">${planner.messages.length ? planner.messages.map((m) => messageHTML(m)).join('') : `<div class="card"><h3>What would you like to learn?</h3><p class="muted">Paste a full syllabus, describe a subject and your goals, or ask for a specific edit — for example, “Add spectral decomposition after eigenvectors in Module 5.”</p></div>`}${working ? `<div class="thinking"><span class="spinner"></span>Working on your curriculum…</div>` : ''}</div><form id="planner-form" class="planner-composer"><textarea name="message" aria-label="Message to curriculum planner" placeholder="Describe your curriculum or a change…" rows="2" ${working ? 'disabled' : ''}>${e(state.plannerDraft)}</textarea><div class="planner-footer"><span class="small muted planner-hint">Enter submits · Shift+Enter newline</span><span class="spacer"></span>${working ? button('Stop', 'stop', { i: 'stop' }) : `${webSearchToggle()}<button class="button primary" type="submit" ${!state.plannerDraft.trim() ? 'disabled' : ''}>${icon('send')} Send</button>`}</div></form></div><aside class="card planner-preview"><div class="between"><h3>${planner.proposal ? 'Proposed curriculum' : 'Current curriculum'}</h3><span class="tag ${planner.proposal ? 'complete' : ''}">${planner.proposal ? 'Review' : 'Saved'}</span></div>${planner.proposal ? proposalChanges(planner.proposal, p.curriculum) : ''}${(planner.proposal || p.curriculum).length ? proposalList(planner.proposal || p.curriculum, planner.proposal ? p.curriculum : null) : '<p class="small muted">Your curriculum is empty.</p>'}${planner.proposal ? `<p class="small muted" style="margin:10px 0 0">Review before applying. Existing lesson sessions follow their stable IDs.</p><div class="row wrap" style="margin-top:12px">${button('Apply proposal', 'apply-proposal', { style: 'primary', i: 'check' })}${button('Discard', 'discard-proposal', { style: 'ghost' })}</div>` : ''}</aside></div></main>`;
  }
  const all = lessons(),
    complete = all.filter((l) => p.progress[l.id] === 'complete').length,
    pct = all.length ? Math.round((complete / all.length) * 100) : 0;
  return `<main class="page"><div class="page-head between"><div class="grow">${all.length ? `<div class="row wrap" style="gap:12px"><div class="progress-track" style="max-width:128px;height:5px;flex:0 0 128px"><div style="width:${pct}%"></div></div><p>${complete} of ${all.length} lessons complete. Click any lesson to open it.</p></div>` : '<p>Add modules yourself, paste an outline, or plan one with AI.</p>'}</div><div class="page-actions">${button('Add module', 'add-module', { style: 'primary', i: 'plus' })}${button('Paste outline', 'paste-outline', { i: 'file' })}</div></div>${p.curriculum.length ? p.curriculum.map((m, i) => `<section class="module-card"><div class="module-card-header"><span class="module-number">${String(i + 1).padStart(2, '0')}</span><div class="grow"><h3>${e(m.title)}</h3>${m.description ? `<div class="module-desc">${e(m.description)}</div>` : ''}</div><div class="controls">${ib('up', 'move-module', 'Move module up', { 'data-id': m.id, 'data-direction': '-1' }, '', i === 0)}${ib('down', 'move-module', 'Move module down', { 'data-id': m.id, 'data-direction': '1' }, '', i === p.curriculum.length - 1)}${ib('edit', 'edit-module', 'Edit module', { 'data-id': m.id })}${ib('trash', 'delete-module', 'Delete module', { 'data-id': m.id }, 'danger')}</div></div><div class="module-lessons">${m.lessons.map((l, j) => `<div class="edit-lesson">${statusDot(p.progress[l.id])}<button type="button" class="edit-lesson-open grow" data-action="lesson" data-id="${e(l.id)}"><span class="title">${e(l.title)}</span>${l.description ? `<small>${e(l.description)}</small>` : ''}</button><div class="controls">${ib('plus', 'add-lesson', 'Insert lesson after this one', { 'data-module': m.id, 'data-after': l.id })}${ib('up', 'move-lesson', 'Move lesson up', { 'data-module': m.id, 'data-id': l.id, 'data-direction': '-1' }, '', j === 0)}${ib('down', 'move-lesson', 'Move lesson down', { 'data-module': m.id, 'data-id': l.id, 'data-direction': '1' }, '', j === m.lessons.length - 1)}${ib('edit', 'edit-lesson', 'Edit or move lesson', { 'data-module': m.id, 'data-id': l.id })}${ib('trash', 'delete-lesson', 'Delete lesson', { 'data-module': m.id, 'data-id': l.id }, 'danger')}</div></div>`).join('')}<button class="add-inline" data-action="add-lesson" data-module="${e(m.id)}">${icon('plus')} Add lesson</button></div></section>`).join('') : empty('book', 'Start your curriculum', 'Add a module, paste an outline, or plan the curriculum with AI.', button('Add module', 'add-module', { style: 'primary', i: 'plus' }) + button('Plan with AI', 'curriculum-tab', { i: 'spark', data: { 'data-tab': 'plan' } }))}</main>`;
}

function safeSourceURL(value) {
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

function webSearchSources(search) {
  if (!search) return '';
  if (search.status !== 'ok')
    return `<div class="web-search-note">${icon('globe')} ${search.status === 'no-results' ? 'Web search found no results.' : 'Web search temporarily unavailable.'} No web verification.</div>`;
  const items = Array.isArray(search.sources) ? search.sources : [];
  return `<details class="web-sources"><summary>${icon('globe')} ${items.length} web source${items.length === 1 ? '' : 's'} · ${e(search.provider)}</summary><div class="web-search-query">${e(search.query)}</div><ol>${items
    .map((source) => {
      const url = safeSourceURL(source?.url);
      return url
        ? `<li><a href="${e(url)}" target="_blank" rel="noopener noreferrer">${e(source.title || url)}</a><span class="web-source-host">${e(new URL(url).hostname)}</span></li>`
        : '<li>Invalid source URL</li>';
    })
    .join('')}</ol></details>`;
}

function messageHTML(m, { save = false, showQuestion = true } = {}) {
  return m.role === 'user'
    ? `<article class="message user"><div class="user-bubble">${e(m.content)}</div></article>`
    : `<article class="message assistant">${m.content ? `<div class="markdown">${markdown(m.content, m.webSearch?.sources || [])}</div>` : ''}${webSearchSources(m.webSearch)}${showQuestion && m.question ? `<div class="past-question"><span class="caps">${e(questionLabel(m.question.kind))}</span><div class="markdown">${markdown(m.question.prompt)}</div>${m.question.options.length ? `<ol class="past-options">${m.question.options.map((option) => `<li>${markdown(option)}</li>`).join('')}</ol>` : ''}</div>` : ''}${save ? `<div class="message-actions">${m.content ? button('Save as study note', 'save-message', { i: 'note', style: 'minor', data: { 'data-id': m.id } }) : ''}${ib('trash', 'delete-exchange', 'Delete this exchange', { 'data-id': m.id }, 'danger')}</div>` : ''}</article>`;
}

function proposalList(curriculum, current = null) {
  const diff = current ? proposalDiffMap(curriculum, current) : null;
  const tag = (id) => {
    const kind = diff?.get(id);
    return kind
      ? ` <span class="proposal-diff">${kind === 'added' ? '+ new' : 'edited'}</span>`
      : '';
  };
  return `<ul class="proposal-list">${curriculum.map((m) => `<li><strong>${e(m.title)}</strong>${tag(m.id)}<ol>${m.lessons.map((l) => `<li>${e(l.title)}${tag(l.id)}</li>`).join('')}</ol></li>`).join('')}</ul>`;
}

function proposalDiffMap(proposal, current) {
  const old = new Map(
    current.flatMap((m) => [
      [m.id, { title: m.title, description: m.description, module: null }],
      ...m.lessons.map((l) => [l.id, { ...l, module: m.id }]),
    ]),
  );
  const map = new Map();
  for (const m of proposal) {
    const pm = old.get(m.id);
    if (!pm) map.set(m.id, 'added');
    else if (pm.title !== m.title || pm.description !== m.description)
      map.set(m.id, 'changed');
    for (const l of m.lessons) {
      const pl = old.get(l.id);
      if (!pl) map.set(l.id, 'added');
      else if (
        pl.title !== l.title ||
        pl.description !== l.description ||
        pl.module !== m.id
      )
        map.set(l.id, 'changed');
    }
  }
  return map;
}

function proposalChanges(proposal, current) {
  const flatten = (modules) =>
    new Map(
      modules.flatMap((m) => [
        [
          m.id,
          {
            title: m.title,
            description: m.description,
            kind: 'module',
            module: null,
          },
        ],
        ...m.lessons.map((l) => [
          l.id,
          { ...l, kind: 'lesson', module: m.id, moduleTitle: m.title },
        ]),
      ]),
    );
  const old = flatten(current),
    next = flatten(proposal),
    added = [],
    removed = [],
    changed = [];
  for (const [id, item] of next) {
    const previous = old.get(id);
    if (!previous) added.push(item);
    else if (
      previous.title !== item.title ||
      previous.description !== item.description ||
      previous.module !== item.module
    )
      changed.push(item);
  }
  for (const [id, item] of old) if (!next.has(id)) removed.push(item);
  const summary = [
    added.length ? `${added.length} added` : null,
    removed.length ? `${removed.length} removed` : null,
    changed.length ? `${changed.length} edited or moved` : null,
  ]
    .filter(Boolean)
    .join(' · ');
  return `<details class="proposal-changes" ${removed.length ? 'open' : ''}><summary>${e(summary || 'No items added or removed')}</summary>${[
    ['Added', added],
    ['Removed', removed],
    ['Edited or moved', changed],
  ]
    .filter(([, items]) => items.length)
    .map(
      ([label, items]) =>
        `<div class="small" style="margin-top:8px"><strong>${label}</strong><ul style="padding-left:19px;margin:4px 0">${items.map((item) => `<li>${e(item.title)}${item.moduleTitle ? ` <span class="muted">· ${e(item.moduleTitle)}</span>` : ''}</li>`).join('')}</ul></div>`,
    )
    .join('')}</details>`;
}

const questionLabel = (kind) =>
  ({
    prediction: 'Prediction',
    check: 'Check your understanding',
    practice: 'Practice',
  })[kind] || 'Question';

function activeQuestion() {
  const message = state.session?.messages.at(-1);
  return message?.role === 'assistant' ? message.question : null;
}

function renderPlanPanel() {
  if (!state.planVisible) return '';
  const lesson = selectedLesson(),
    module = state.project.curriculum.find((m) => m.id === lesson?.moduleId);
  if (!module) return '';
  return `<aside class="session-plan"><div class="between"><span class="caps truncate">${e(module.title)}</span>${ib('close', 'toggle-plan', 'Close lessons')}</div><div class="plan-nodes">${module.lessons.map((l) => `<button class="plan-node ${l.id === lesson.id ? 'active' : ''}" data-action="lesson" data-id="${e(l.id)}" data-mode="${state.mode}">${statusDot(state.project.progress[l.id])}<span class="grow truncate">${e(l.title)}</span></button>`).join('')}</div></aside>`;
}

function answerDock(working) {
  const question = activeQuestion();
  const footer = `<div class="dock-stats"><span class="spacer"></span>${webSearchToggle()}${modelPill()}</div>`;
  if (!question)
    return `<div class="session-dock"><div class="dock-inner">${sourceChips()}${dockSetup() ? `<div class="dock-actions">${dockSetup()}</div>` : ''}<form id="lesson-form" class="opening-composer" data-drop-composer><textarea name="message" id="lesson-message" aria-label="Your message" placeholder="${state.session?.messages.length ? 'Ask a question or explain your thinking…' : state.mode === 'learn' ? 'What do you want to learn?' : 'What do you want to practice?'}" rows="1" ${working ? 'disabled' : ''}>${e(state.draft)}</textarea>${ib('paperclip', 'choose-materials', 'Attach files', {}, 'composer-attach')}${working ? `<button type="button" class="send-square stop-square" data-action="stop" aria-label="Stop">${icon('stop')}</button>` : `<button class="send-square" type="submit" aria-label="Submit message" ${!state.draft.trim() ? 'disabled' : ''}>${icon('enter')}</button>`}</form>${footer}</div></div>`;
  const hasChoices = question.options.length > 0;
  const options = hasChoices
    ? `<div class="quiz-options">${question.options.map((option, i) => `<label class="quiz-option ${state.answerChoice === String(i) ? 'selected' : ''}"><input type="radio" name="choice" value="${i}" ${state.answerChoice === String(i) ? 'checked' : ''} ${working ? 'disabled' : ''}><span class="markdown">${markdown(option)}</span></label>`).join('')}<label class="quiz-option unknown ${state.answerChoice === 'unknown' ? 'selected' : ''}"><input type="radio" name="choice" value="unknown" ${state.answerChoice === 'unknown' ? 'checked' : ''} ${working ? 'disabled' : ''}><span>I don't know</span></label></div>`
    : '';
  return `<div class="session-dock question-dock-wrap"><div class="dock-inner">${sourceChips()}${dockSetup() ? `<div class="dock-actions">${dockSetup()}</div>` : ''}<form id="lesson-form" class="question-dock" data-drop-composer><section class="question-body"><div class="caps question-kind">${questionLabel(question.kind)}</div><div class="markdown question-prompt">${markdown(question.prompt)}</div>${options}</section><div class="confidence-row"><label class="caps" for="confidence">Confidence</label><input id="confidence" name="confidence" type="range" min="0" max="100" value="${state.confidence}" style="--confidence:${state.confidence}%" ${working ? 'disabled' : ''}><output id="confidence-value">${state.confidence}%</output></div><div class="thinking-wrap"><label class="caps" for="lesson-message">Your thinking</label><textarea id="lesson-message" name="message" aria-label="Your message" placeholder="${hasChoices ? 'Why this answer? Whatever comes to mind.' : 'Work through your answer. Whatever comes to mind.'}" rows="1" ${working ? 'disabled' : ''}>${e(state.draft)}</textarea><div class="thinking-footer"><span class="small muted">Enter submits · Shift+Enter newline</span><span class="spacer"></span>${ib('paperclip', 'choose-materials', 'Attach files', {}, 'composer-attach')}${working ? button('Stop', 'stop', { i: 'stop', style: 'danger' }) : `<button class="button primary submit-answer" type="submit" ${!state.draft.trim() && !state.answerChoice ? 'disabled' : ''}>Submit answer</button>`}</div></div></form>${footer}</div></div>`;
}

function renderLesson() {
  const l = selectedLesson();
  if (!l) return renderHome();
  const s = state.session,
    working = state.busy?.kind === 'session',
    last = s?.messages.at(-1),
    complete = state.project.progress[state.lessonId] === 'complete',
    next = complete && !working && !activeQuestion() ? nextLesson(state.lessonId) : null;
  const doneStrip =
    s?.messages.length && complete && !working && !activeQuestion()
      ? `<div class="lesson-next between"><span class="small muted row" style="gap:6px">${icon('check')} Lesson complete</span>${next ? button(`Next: ${next.title}`, 'lesson', { style: 'minor', i: 'arrow', data: { 'data-id': next.id } }) : button('Back to map', 'home', { style: 'minor', i: 'graph' })}</div>`
      : '';
  return `<main class="session-page"><div class="lesson-content" id="messages"><div class="lesson-messages">${s?.messages.length ? s.messages.map((m) => messageHTML(m, { save: true, showQuestion: m.id !== last?.id || !activeQuestion() })).join('') + doneStrip : `<div class="lesson-empty"><h2>${state.mode === 'learn' ? 'New teaching session' : 'New practice session'}</h2><p>${l.description ? e(l.description) : state.mode === 'learn' ? 'The teacher will open by probing what you already know.' : 'Describe what you want to practice or bring your own problem.'}</p>${!working ? button(state.mode === 'learn' ? 'Begin lesson' : 'Begin practice', 'begin-session', { style: 'primary minor', i: 'arrow' }) : ''}</div>`}${working ? `<div class="thinking"><span class="spinner"></span>Thinking…</div>` : ''}</div></div>${answerDock(working)}${renderPlanPanel()}</main>`;
}

function renderMaterials() {
  const p = state.project;
  return `<main class="page narrow"><div class="page-head"><p>Source files stay inside this project folder and can be attached to any session.</p></div><section class="section"><div class="section-heading between"><h2>Source files</h2>${button('Add files', 'upload-material', { i: 'plus' })}</div><div id="dropzone" class="dropzone" data-action="upload-material" role="button" tabindex="0" aria-label="Drop files here or browse to add source files">${icon('paperclip')}<span>Drop files here or <span class="text-link">browse</span></span><p>Text, PDFs, and images up to 20 MB.</p></div>${p.materials.length ? p.materials.map((m) => `<div class="file-row"><div class="file-icon">${icon('file')}</div><div class="grow"><strong class="truncate">${e(m.name)}</strong><small>${e(sizeLabel(m.size))} · ${e(dateLabel(m.createdAt))}</small></div><a class="icon-button" title="Download file" aria-label="Download ${e(m.name)}" href="${purl(`/materials/${m.id}`)}" download>${icon('download')}</a>${ib('trash', 'delete-material', 'Delete source file', { 'data-id': m.id }, 'danger')}</div>`).join('') : '<p class="small muted">No source files added.</p>'}</section><section class="section"><div class="section-heading between"><h2>Study notes</h2>${button('New note', 'new-note', { i: 'plus' })}</div>${p.generated.length ? p.generated.map((n) => `<div class="note-row"><div class="file-icon">${icon('note')}</div><button class="grow" style="text-align:left;padding:0" data-action="view-note" data-id="${e(n.id)}"><strong>${e(n.title)}</strong><small>${e(dateLabel(n.createdAt))}</small></button>${ib('edit', 'edit-note', 'Edit note', { 'data-id': n.id })}${ib('trash', 'delete-note', 'Delete note', { 'data-id': n.id }, 'danger')}</div>`).join('') : '<p class="small muted">Save an explanation from a lesson, or create a note of your own.</p>'}</section></main>`;
}

function render() {
  const viewKey = `${state.project?.id || ''}/${state.view}/${state.curriculumTab}/${state.lessonId || ''}/${state.session?.id || ''}`;
  const previousPanel = $('.main-panel');
  const sameView = previousPanel?.dataset.viewKey === viewKey;
  const transcriptScroll = sameView ? $('#messages')?.scrollTop : null;
  const pageScroll = sameView ? $('.main-panel > .page')?.scrollTop : null;
  const sidebarScroll = $('.session-list')?.scrollTop;
  const home = !state.project || state.view === 'graph';
  let content;
  if (home) content = renderHome();
  else
    switch (state.view) {
      case 'curriculum':
        content = renderCurriculum();
        break;
      case 'lesson':
        content = renderLesson();
        break;
      case 'materials':
        content = renderMaterials();
        break;
      default:
        content = renderHome();
    }
  root.innerHTML = `<div class="app-shell ${state.collapsed ? 'collapsed' : ''}">${renderSidebar()}<div class="main-panel ${home ? 'canvas-panel' : ''}">${home ? '' : topbar()}${content}</div></div>`;
  $('.main-panel').dataset.viewKey = viewKey;
  if (transcriptScroll != null && $('#messages'))
    $('#messages').scrollTop = transcriptScroll;
  if (pageScroll != null && $('.main-panel > .page'))
    $('.main-panel > .page').scrollTop = pageScroll;
  if (sidebarScroll != null && $('.session-list'))
    $('.session-list').scrollTop = sidebarScroll;
  if (home)
    mountGraph(state.project || emptyGraphProject, state.graph, {
      e,
      icon,
      button,
      ib,
      renderMath: (text, inline = false) => markdown(text, [], { inline }),
      onOpenLesson: (lessonId, mode = 'learn') => selectLesson(lessonId, mode),
      onDelete: deleteGraphNode,
      hasProject: Boolean(state.project),
      progress: state.project?.progress || {},
    });
}

function scrollMessages() {
  requestAnimationFrame(() => {
    const transcript = $('#messages');
    if (transcript) transcript.scrollTop = transcript.scrollHeight;
  });
}

async function saveCurriculum(curriculum) {
  applyProject(
    await api(purl('/curriculum'), { method: 'PUT', data: { curriculum } }),
  );
  render();
}
function curriculumCopy() {
  return structuredClone(state.project.curriculum);
}

function moduleDialog(moduleId) {
  const m = state.project.curriculum.find((m) => m.id === moduleId);
  formDialog(
    m ? 'Edit module' : 'Add module',
    field(
      'Module title',
      'title',
      m?.title || '',
      'e.g. Vector spaces',
      'required maxlength="300"',
    ) +
      area(
        'Description (optional)',
        'description',
        m?.description || '',
        'What should this module cover?',
      ),
    async (values) => {
      const c = curriculumCopy();
      const value = {
        title: values.get('title'),
        description: values.get('description'),
      };
      if (m)
        Object.assign(
          c.find((x) => x.id === m.id),
          value,
        );
      else c.push({ ...value, lessons: [] });
      await saveCurriculum(c);
    },
    { submit: m ? 'Save changes' : 'Add module' },
  );
}

function lessonDialog(moduleId, lessonId, after) {
  const m = state.project.curriculum.find((m) => m.id === moduleId),
    l = m.lessons.find((l) => l.id === lessonId);
  formDialog(
    l ? 'Edit lesson' : 'Add lesson',
    field(
      'Lesson title',
      'title',
      l?.title || '',
      'e.g. Linear independence',
      'required maxlength="300"',
    ) +
      area(
        'Description / learning objectives (optional)',
        'description',
        l?.description || '',
        'What should you understand after this lesson?',
      ) +
      (l
        ? `<label class="field">Module<select name="module">${state.project.curriculum.map((x) => `<option value="${e(x.id)}" ${x.id === m.id ? 'selected' : ''}>${e(x.title)}</option>`).join('')}</select></label>`
        : ''),
    async (values) => {
      const c = curriculumCopy(),
        source = c.find((x) => x.id === m.id);
      const value = {
        title: values.get('title'),
        description: values.get('description'),
      };
      if (l) {
        const index = source.lessons.findIndex((x) => x.id === l.id);
        const target = values.get('module');
        if (target && target !== m.id) {
          const [moved] = source.lessons.splice(index, 1);
          c.find((x) => x.id === target).lessons.push({ ...moved, ...value });
        } else Object.assign(source.lessons[index], value);
      } else {
        const ix = after
          ? source.lessons.findIndex((x) => x.id === after) + 1
          : source.lessons.length;
        source.lessons.splice(ix, 0, value);
      }
      await saveCurriculum(c);
    },
    { submit: l ? 'Save changes' : 'Add lesson' },
  );
}

function pasteOutline() {
  formDialog(
    'Paste curriculum',
    `<p class="small muted">Paste a course outline, with headings for modules and bullets for lessons.</p>${area('Outline', 'text', '', 'Module 1: Vector spaces\n- Vectors\n- Span\n- Linear independence\n\nModule 2: Linear transformations', 'required rows="9"')}`,
    async (values) => {
      const { curriculum } = await api(purl('/curriculum/parse'), {
        method: 'POST',
        data: { text: values.get('text') },
      });
      showDialog(
        'Review curriculum',
        `<p class="small muted">Review the parsed outline. You can edit it after adding it.</p>${proposalList(curriculum)}`,
        `<button type="button" class="button" id="append-outline">Append</button><button type="button" class="button primary" id="replace-outline">${state.project.curriculum.length ? 'Replace curriculum' : 'Use curriculum'}</button>`,
      );
      $('#append-outline', dialog).onclick = async () => {
        try {
          await saveCurriculum([...curriculumCopy(), ...curriculum]);
          state.curriculumTab = 'outline';
          closeDialog();
          go('curriculum');
        } catch (err) {
          toast(errorMessage(err), true);
        }
      };
      $('#replace-outline', dialog).onclick = async () => {
        try {
          const apply = async () => {
            await saveCurriculum(curriculum);
            state.curriculumTab = 'outline';
            closeDialog();
            go('curriculum');
          };
          if (state.project.curriculum.length) {
            confirmDialog(
              'Replace curriculum',
              'Replace the existing curriculum? Learning history will be kept.',
              apply,
              'Replace curriculum',
            );
            return;
          }
          await apply();
        } catch (err) {
          toast(errorMessage(err), true);
        }
      };
    },
    { submit: 'Preview outline', wide: true },
  );
}

function noteDialog(note = null, initialBody = '') {
  formDialog(
    note ? 'Edit study note' : 'Save study note',
    field(
      'Title',
      'title',
      note?.title || selectedLesson()?.title || '',
      'Name this note',
      'required maxlength="300"',
    ) +
      area(
        'Note (Markdown supported)',
        'body',
        note?.body || initialBody,
        'Write your notes…',
        'required rows="10"',
      ),
    async (values) => {
      applyProject(
        await api(purl(`/generated${note ? `/${note.id}` : ''}`), {
          method: note ? 'PUT' : 'POST',
          data: {
            title: values.get('title'),
            body: values.get('body'),
            lessonId: note?.lessonId || state.lessonId || null,
          },
        }),
      );
      render();
      toast('Study note saved.');
    },
    { submit: 'Save note', wide: true },
  );
}

function modelSetup(existing = null) {
  const provider = existing?.provider || 'openai';
  const keyHint = (value) =>
    value === 'custom'
      ? 'No key is needed for many local model servers.'
      : value === 'opencode-go'
        ? 'Use your OpenCode Go key. Go is designed for coding agents; general tutoring may be restricted.'
        : value === 'opencode'
          ? 'Use your OpenCode Console key. Requests are billed to your workspace credits.'
          : 'The key will be stored locally and never exported.';
  const options = [
    ['openai', 'OpenAI'],
    ['anthropic', 'Anthropic (Claude)'],
    ['google', 'Google Gemini'],
    ['opencode-go', 'OpenCode Go'],
    ['opencode', 'OpenCode (pay-as-you-go)'],
    ['custom', 'OpenAI-compatible / local model'],
  ]
    .map(
      ([id, name]) =>
        `<option value="${id}" ${provider === id ? 'selected' : ''}>${name}</option>`,
    )
    .join('');
  showSettings(
    'providers',
    `<h3 class="settings-section-title">Providers</h3><div class="settings-section-label">${existing ? 'Edit provider' : 'Add a provider'}</div><form id="connection-form"><label class="field">Provider<select name="provider" id="provider-select" ${existing ? 'disabled' : ''}>${options}</select></label><div id="custom-fields" class="${provider === 'custom' ? '' : 'hidden'}">${field('API base URL', 'baseUrl', existing?.baseUrl || 'http://localhost:11434/v1', 'http://localhost:11434/v1')}<div class="provider-presets" style="margin-top:-9px;margin-bottom:15px"><button type="button" data-preset="http://localhost:11434/v1">Ollama</button><button type="button" data-preset="http://localhost:1234/v1">LM Studio</button><button type="button" data-preset="http://localhost:8080/v1">llama.cpp</button><button type="button" data-preset="http://localhost:8000/v1">oMLX</button></div></div><label class="field"><span id="key-label">API key${provider === 'custom' ? ' (optional)' : ''}</span><input class="input" type="password" name="apiKey" autocomplete="off" placeholder="${existing?.hasKey ? 'Leave blank to keep existing key' : 'Paste your API key'}"><span class="hint" id="key-hint">${keyHint(provider)}</span></label><label class="field">Model<div class="row"><input class="input grow" name="model" list="model-options" value="${e(existing?.model || '')}" placeholder="Choose or type model ID" required><button class="button" type="button" id="discover-models">Find models</button></div><datalist id="model-options"></datalist><span id="discovery-hint" class="hint">Use Find models to list available models, or enter an ID manually.</span></label><label class="field">Connection name (optional)<input class="input" name="label" value="${e(existing?.label || '')}" placeholder="e.g. Local Ollama"></label><div id="connect-error" class="error hidden"></div><div class="row" style="justify-content:flex-end"><button type="button" class="button ghost" id="back-models">Back</button><button type="submit" class="button primary">${icon('check')} Test &amp; connect</button></div><p class="small muted" style="margin:9px 0 0;text-align:right">Tests with a tiny model request (your provider's normal billing applies).</p></form>`,
  );
  const form = $('#connection-form', dialog);
  const data = () => {
    const d = Object.fromEntries(new FormData(form));
    d.provider = existing?.provider || d.provider;
    if (existing) {
      d.id = existing.id;
      if (!d.apiKey) delete d.apiKey;
    }
    if (d.provider !== 'custom') delete d.baseUrl;
    return d;
  };
  $('#provider-select', dialog).addEventListener('change', (event) => {
    const custom = event.target.value === 'custom';
    $('#custom-fields', dialog).classList.toggle('hidden', !custom);
    $('#key-label', dialog).textContent =
      `API key${custom ? ' (optional)' : ''}`;
    $('#key-hint', dialog).textContent = keyHint(event.target.value);
    form.elements.model.value = '';
    $('#model-options', dialog).innerHTML = '';
    $('#discovered-models', dialog)?.remove();
    $('#discovery-hint', dialog).textContent =
      'Use Find models to list available models, or enter an ID manually.';
  });
  $$('[data-preset]', dialog).forEach(
    (b) =>
      (b.onclick = () => {
        form.elements.baseUrl.value = b.dataset.preset;
      }),
  );
  const error = $('#connect-error', dialog);
  const showError = (err) => {
    error.textContent = errorMessage(err);
    error.classList.remove('hidden');
  };
  $('#discover-models', dialog).onclick = async (event) => {
    const btn = event.currentTarget;
    btn.disabled = true;
    btn.textContent = 'Finding…';
    error.classList.add('hidden');
    try {
      const { models } = await api('/api/connections/discover', {
        method: 'POST',
        data: data(),
      });
      $('#model-options', dialog).innerHTML = models
        .map((m) => `<option value="${e(m.id)}">${e(m.name)}</option>`)
        .join('');
      $('#discovered-models', dialog)?.remove();
      if (!form.elements.model.value && models.length === 1)
        form.elements.model.value = models[0].id;
      const hint = $('#discovery-hint', dialog);
      hint.textContent = models.length
        ? `${models.length} ${models.length === 1 ? 'model' : 'models'} found. Select one below, or enter an ID.`
        : 'No models listed. You can enter the model ID manually.';
      if (models.length) {
        const choices = document.createElement('select');
        choices.id = 'discovered-models';
        choices.setAttribute('aria-label', 'Available models');
        choices.innerHTML =
          '<option value="">Select an available model</option>' +
          models
            .map(
              (m) =>
                `<option value="${e(m.id)}" ${form.elements.model.value === m.id ? 'selected' : ''}>${e(m.name === m.id ? m.id : `${m.name} · ${m.id}`)}</option>`,
            )
            .join('');
        choices.onchange = () => {
          if (choices.value) form.elements.model.value = choices.value;
        };
        hint.after(choices);
        if (models.length > 1) choices.focus();
        else form.elements.model.focus();
      }
    } catch (err) {
      showError(err);
      $('#discovery-hint', dialog).textContent =
        'If model discovery is not supported, type the model ID manually.';
    } finally {
      btn.disabled = false;
      btn.textContent = 'Find models';
    }
  };
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const btn = $('button[type=submit]', form);
    btn.disabled = true;
    btn.textContent = 'Testing…';
    error.classList.add('hidden');
    try {
      await api('/api/connections', { method: 'POST', data: data() });
      await loadConnections();
      closeDialog();
      render();
      toast('Model connected. You’re ready to learn.');
    } catch (err) {
      showError(err);
    } finally {
      btn.disabled = false;
      btn.innerHTML = `${icon('check')} Test & connect`;
    }
  });
  $('#back-models', dialog).onclick = () => modelDialog();
}

function modelDialog() {
  showSettings(
    'providers',
    `<h3 class="settings-section-title">Providers</h3>${state.connections.connections.map((c) => `<div class="settings-provider-row"><div class="grow"><div class="provider-name">${e(c.label)}</div><div class="small muted truncate">${e(c.model)}</div></div>${c.id === state.connections.activeConnection ? '<span class="provider-active small"><span class="dot"></span><span>Active</span></span>' : button('Use', 'activate-model', { style: 'minor', data: { 'data-id': c.id } })}${ib('edit', 'edit-model', 'Edit connection', { 'data-id': c.id })}${ib('trash', 'delete-model', 'Remove connection', { 'data-id': c.id }, 'danger')}</div>`).join('')}<button class="settings-add-provider" data-action="add-model">${icon('plus')} Add a provider</button><div class="settings-rule"></div><p class="settings-note">Model keys stay in this installation. They are never included in exported projects.</p>`,
  );
}

function settingsData(subview = 'main', detailId = null) {
  const p = state.project;
  if (!p) {
    modelDialog();
    return;
  }
  if (subview === 'export' || subview === 'clear') {
    const exporting = subview === 'export';
    showSettings(
      'data',
      `<div class="between" style="margin-bottom:14px"><h3 class="settings-section-title" style="margin:0">${exporting ? 'Export project' : 'Clear selected data'}</h3>${button('Back', 'settings-data', { style: 'ghost minor', i: 'back' })}</div><p class="small muted">${exporting ? 'Choose which categories to include in the portable .learn file.' : 'Choose what to remove from this project. This cannot be undone.'}</p><form id="settings-data-form">${Object.entries(
        categoryInfo,
      )
        .map(
          ([key, [title, description]]) =>
            `<label class="check"><input type="checkbox" name="category" value="${key}" ${exporting ? 'checked' : ''}><span><strong>${title}</strong><small>${description}</small></span></label>`,
        )
        .join(
          '',
        )}${exporting ? '<p class="notice small">Credentials are never included.</p>' : ''}<div id="form-error" class="error hidden" role="alert"></div><div class="row" style="justify-content:flex-end;margin-top:16px">${button('Cancel', 'settings-data', { style: 'ghost' })}<button type="submit" class="button ${exporting ? 'primary' : 'danger'}">${exporting ? 'Export .learn' : 'Clear selected data'}</button></div></form>`,
    );
    $('#settings-data-form', dialog).addEventListener(
      'submit',
      async (event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const categories = new FormData(form).getAll('category');
        const error = $('#form-error', form);
        const btn = $('button[type=submit]', form);
        error.classList.add('hidden');
        if (!categories.length) {
          error.textContent = 'Select at least one category.';
          error.classList.remove('hidden');
          return;
        }
        btn.disabled = true;
        try {
          if (exporting) {
            const exportUrl = purl(
              `/export?include=${encodeURIComponent(categories.join(','))}`,
            );
            if (window.__ACCEL_DESKTOP__) {
              const head = await fetch(exportUrl, { method: 'HEAD' });
              if (!head.ok) {
                const res = await fetch(exportUrl);
                const err = await res.json().catch(() => ({}));
                throw new Error(err.error || 'Export failed.');
              }
              const link = document.createElement('a');
              link.href = exportUrl;
              link.download = `${state.project.name}.learn`;
              link.hidden = true;
              dialog.appendChild(link);
              link.click();
              link.remove();
            } else {
              const res = await fetch(exportUrl);
              if (!res.ok) {
                const err = await res.json();
                throw new Error(err.error || 'Export failed.');
              }
              const blob = await res.blob();
              const link = document.createElement('a');
              link.href = URL.createObjectURL(blob);
              link.download = `${state.project.name}.learn`;
              link.click();
              setTimeout(() => URL.revokeObjectURL(link.href), 1000);
            }
            settingsData('main');
            toast('Project exported.');
          } else {
            applyProject(
              await api(purl('/data'), {
                method: 'POST',
                data: { categories },
              }),
            );
            render();
            settingsData('main');
            toast('Selected data cleared.');
          }
        } catch (err) {
          error.textContent = errorMessage(err);
          error.classList.remove('hidden');
        } finally {
          btn.disabled = false;
        }
      },
    );
    return;
  }

  if (subview === 'sessions') {
    const curriculumIds = new Set(lessons().map((l) => l.id));
    showSettings(
      'data',
      `<div class="between" style="margin-bottom:14px"><h3 class="settings-section-title" style="margin:0">Learning sessions</h3>${button('Back', 'settings-data', { style: 'ghost minor', i: 'back' })}</div><p class="small muted">Review or delete any session, including archived lessons removed from the curriculum.</p>${p.sessions.length ? p.sessions.map((s) => `<div class="file-row"><span class="file-icon">${icon('chat')}</span><button class="grow" data-action="view-session" data-id="${e(s.id)}" style="text-align:left;padding:0"><strong>${e(s.lessonTitle)}</strong><small>${s.mode === 'learn' ? 'Teaching' : 'Practice'} · ${e(dateLabel(s.updatedAt))}${curriculumIds.has(s.lessonId) ? '' : ' · Archived'}</small></button>${ib('trash', 'delete-session', 'Delete session', { 'data-id': s.id }, 'danger')}</div>`).join('') : '<p class="muted small">No learning sessions saved.</p>'}`,
    );
    return;
  }

  if (subview === 'view-session' && detailId) {
    api(purl(`/sessions/${detailId}`))
      .then((s) => {
        showSettings(
          'data',
          `<div class="between" style="margin-bottom:14px"><h3 class="settings-section-title" style="margin:0">${e(s.lessonTitle)}</h3>${button('Back to sessions', 'manage-history', { style: 'ghost minor', i: 'back' })}</div>${s.messages.length ? s.messages.map((m) => messageHTML(m)).join('') : '<p class="muted small">This session is empty.</p>'}`,
        );
      })
      .catch((err) => toast(errorMessage(err), true));
    return;
  }

  if (subview === 'rename') {
    showSettings(
      'data',
      `<div class="between" style="margin-bottom:14px"><h3 class="settings-section-title" style="margin:0">Rename project</h3>${button('Back', 'settings-data', { style: 'ghost minor', i: 'back' })}</div><form id="settings-rename-form">${field('Name', 'name', p.name, '', 'required maxlength="120"')}<div id="form-error" class="error hidden" role="alert"></div><div class="row" style="justify-content:flex-end;margin-top:16px">${button('Cancel', 'settings-data', { style: 'ghost' })}<button type="submit" class="button primary">Save</button></div></form>`,
    );
    $('#settings-rename-form input[name=name]', dialog)?.focus();
    $('#settings-rename-form', dialog).addEventListener(
      'submit',
      async (event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const name = new FormData(form).get('name');
        try {
          applyProject(
            await api(purl(), { method: 'PATCH', data: { name } }),
          );
          await loadProjects();
          render();
          settingsData('main');
          toast('Project renamed.');
        } catch (err) {
          $('#form-error', form).textContent = errorMessage(err);
          $('#form-error', form).classList.remove('hidden');
        }
      },
    );
    return;
  }

  if (subview === 'delete-project') {
    showSettings(
      'data',
      `<div class="between" style="margin-bottom:14px"><h3 class="settings-section-title" style="margin:0">Delete project</h3>${button('Back', 'settings-data', { style: 'ghost minor', i: 'back' })}</div><p class="small">Permanently delete “${e(p.name)}” and all its local data? Export a .learn file first if you want a backup.</p><div class="row" style="justify-content:flex-end;margin-top:20px">${button('Cancel', 'settings-data', { style: 'ghost' })}${button('Delete project', 'confirm-delete-project', { style: 'danger', i: 'trash' })}</div>`,
    );
    return;
  }

  showSettings(
    'data',
    `<div class="between" style="margin-bottom:10px"><h3 class="settings-section-title" style="margin:0">Data &amp; export</h3><div class="row">${button('Export .learn', 'export', { style: 'primary minor', i: 'export' })}${button('Clear data', 'clear-data', { style: 'minor', i: 'trash' })}</div></div><p class="settings-note" style="margin-bottom:10px">You own what Accel keeps. Export, reset, or remove any category of data.</p><div class="settings-data-list">${Object.entries(
      categoryInfo,
    )
      .map(
        ([key, [name, description, i]]) =>
          `<div class="data-category">${icon(i)}<div class="grow"><h3>${name}</h3><p>${description}</p>${key === 'history' && p.sessions.length ? `<div style="margin-top:6px">${button('Manage sessions', 'manage-history', { style: 'minor', i: 'chat' })}</div>` : ''}</div><span class="small muted">${p.storage[key].files} ${p.storage[key].files === 1 ? 'file' : 'files'} · ${e(sizeLabel(p.storage[key].bytes))}</span></div>`,
      )
      .join(
        '',
      )}</div><div class="settings-rule" style="margin:14px 0"></div><div class="between" style="margin-bottom:8px"><div><strong class="small">${e(p.name)}</strong><div class="small muted">Created ${e(dateLabel(p.createdAt))}</div></div>${button('Rename', 'rename-project', { style: 'minor', i: 'edit' })}</div><div class="between" style="margin-top:10px"><span class="caps">Local folder</span>${button('Copy path', 'copy-folder', { style: 'minor' })}</div><p class="mono small muted truncate" title="${e(p.folder)}" style="margin:4px 0 12px">${e(middleEllipsis(p.folder, 68))}</p><div class="between" style="padding-top:12px;border-top:1px solid var(--line-subtle)"><div><strong class="small">Delete project</strong><div class="small muted">Remove this project and all files inside it.</div></div>${button('Delete project', 'delete-project', { style: 'danger minor', i: 'trash' })}</div>`,
  );
}

function openModelPicker(target) {
  const control = target.closest('.model-control');
  const wasOpen = Boolean($('.model-popover', control));
  $$('.model-popover').forEach((p) => p.remove());
  if (wasOpen) return;
  const pop = document.createElement('div');
  pop.className = 'model-popover';
  pop.innerHTML = `<input class="model-search" aria-label="Search models" placeholder="Search models…"><div class="model-picker-list"></div><button class="model-picker-footer" data-action="add-model">${state.connections.connections.length ? '+ Add a provider' : 'No models — add a provider key in Settings'}</button>`;
  control.append(pop);
  const input = $('input', pop),
    list = $('.model-picker-list', pop);
  let activeIndex = 0;
  const highlight = () => {
    const rows = $$('.model-picker-row', list);
    activeIndex = Math.max(0, Math.min(activeIndex, rows.length - 1));
    rows.forEach((row, idx) =>
      row.classList.toggle('active', idx === activeIndex),
    );
  };
  const update = () => {
    const query = input.value.toLowerCase().trim();
    const models = state.connections.connections.filter((c) =>
      `${c.label} ${c.model}`.toLowerCase().includes(query),
    );
    activeIndex = Math.max(
      0,
      models.findIndex((c) => c.id === state.connections.activeConnection),
    );
    list.innerHTML = models.length
      ? models
          .map(
            (c) =>
              `<button class="model-picker-row" data-action="pick-model" data-id="${e(c.id)}"><span class="grow truncate">${e(c.model)}</span>${c.id === state.connections.activeConnection ? icon('check') : ''}</button>`,
          )
          .join('')
      : '<div class="model-picker-empty">No models match.</div>';
    highlight();
  };
  input.addEventListener('input', update);
  input.addEventListener('keydown', (event) => {
    const rows = $$('.model-picker-row', list);
    if (!rows.length) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      activeIndex = (activeIndex + 1) % rows.length;
      highlight();
      rows[activeIndex]?.scrollIntoView?.({ block: 'nearest' });
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      activeIndex = (activeIndex - 1 + rows.length) % rows.length;
      highlight();
      rows[activeIndex]?.scrollIntoView?.({ block: 'nearest' });
    } else if (event.key === 'Enter') {
      event.preventDefault();
      rows[activeIndex]?.click();
    }
  });
  update();
  input.focus();
}

function toggleSidebar(force) {
  state.collapsed = force ?? !state.collapsed;
  const shell = $('.app-shell');
  if (!shell) {
    render();
    return;
  }
  shell.classList.toggle('collapsed', state.collapsed);
  const host = $('.topbar') || $('.graph-toolbar');
  if (!host) return;
  const existing = $('[data-action="toggle-sidebar"]', host);
  if (state.collapsed && !existing) {
    host.insertAdjacentHTML(
      'afterbegin',
      ib('panel', 'toggle-sidebar', 'Open sidebar'),
    );
  } else if (!state.collapsed && existing) {
    existing.remove();
  }
}

function newProjectDialog() {
  formDialog(
    'New learning project',
    field(
      'Project name',
      'name',
      '',
      'e.g. Linear Algebra',
      'required maxlength="120"',
    ),
    async (values) => {
      const p = await api('/api/projects', {
        method: 'POST',
        data: { name: values.get('name') },
      });
      await loadProjects();
      await openProject(p.id);
    },
    { submit: 'Create project' },
  );
}

function projectDialog() {
  showDialog(
    'Projects',
    `${state.projects.map((p) => `<button class="project-menu-row" data-action="open-project" data-id="${e(p.id)}">${icon('folder')}<span class="grow truncate">${e(p.name)}</span>${p.id === state.project?.id ? icon('check') : ''}</button>`).join('') || '<p class="muted small">No projects yet.</p>'}`,
    `${button('Import .learn', 'import', { i: 'import' })}${button('New project', 'new-project', { i: 'folderPlus', style: 'primary' })}`,
  );
}

async function openSession(sessionId) {
  if (!canNavigate()) return;
  const s = state.project.sessions.find((v) => v.id === sessionId);
  if (!s) return;
  state.lessonId = s.lessonId;
  state.mode = s.mode;
  state.view = 'lesson';
  state.session = await api(purl(`/sessions/${s.id}`));
  state.selectedMaterials = state.session.materialIds.filter((id) =>
    state.project.materials.some((m) => m.id === id),
  );
  state.draft = '';
  state.answerChoice = '';
  state.confidence = 50;
  state.planVisible = false;
  if (window.innerWidth < 680) state.collapsed = true;
  hashLocation();
  render();
  scrollMessages();
}

function choosePracticeNodes() {
  if (!state.project) {
    projectDialog();
    return;
  }
  const nodes = state.project.graph.nodes;
  showDialog(
    'Pick concepts to practice',
    nodes.length
      ? nodes
          .map(
            (n) =>
              `<label class="check"><input type="checkbox" name="practice-node" value="${e(n.id)}" ${state.practiceNodes.includes(n.id) ? 'checked' : ''}><span><strong>${e(n.title)}</strong><small>${e(n.statement)}</small></span></label>`,
          )
          .join('')
      : '<p class="muted">No concepts in your knowledge map yet.</p>',
    `<button class="button primary" type="button" id="apply-practice-nodes">Done</button>`,
    true,
  );
  $('#apply-practice-nodes', dialog).onclick = () => {
    state.practiceNodes = $$('input[name=practice-node]:checked', dialog).map(
      (el) => el.value,
    );
    closeDialog();
    render();
  };
}

async function startLessonSession(lessonId, mode, message, materialIds = []) {
  state.lessonId = lessonId;
  state.mode = mode;
  state.view = 'lesson';
  state.session = null;
  state.selectedMaterials = materialIds;
  state.draft = '';
  state.answerChoice = '';
  state.confidence = 50;
  state.planVisible = false;
  state.homeDraft = '';
  state.practiceNodes = [];
  const lesson = selectedLesson();
  if (lesson) state.folded.delete(lesson.moduleId);
  if (window.innerWidth < 680) state.collapsed = true;
  closeDialog();
  hashLocation();
  render();
  await turn(message);
}

async function startTopic(raw) {
  if (state.busy) {
    toast('Still working on the last reply. Wait for it or press Stop.', true);
    return;
  }
  const chosen =
    state.project?.graph.nodes.filter((n) =>
      state.practiceNodes.includes(n.id),
    ) || [];
  const topic =
    String(raw || '').trim() ||
    (chosen.length ? chosen.map((n) => n.title).join(', ') : '');
  if (!topic) return;
  state.homeDraft = topic;
  if (!activeModel()) {
    modelSetup();
    return;
  }
  const mode = state.homeMode,
    materials = [...state.selectedMaterials];
  const message =
    topic +
    (mode === 'practice' && chosen.length
      ? `\n\nPractice these knowledge concepts:\n${chosen.map((n) => `- ${n.title}: ${n.statement}`).join('\n')}`
      : '');
  const existing = lessons().find(
    (l) => l.title.trim().toLowerCase() === topic.toLowerCase(),
  );
  if (existing) {
    await startLessonSession(existing.id, mode, message, materials);
    return;
  }
  if (!state.project) {
    formDialog(
      'Create a learning project',
      `<p class="small muted">Every session belongs to a project.</p>${field('Project name', 'name', topic.slice(0, 120), 'e.g. Linear Algebra', 'required maxlength="120"')}${field('First lesson', 'title', topic.slice(0, 300), 'Topic', 'required maxlength="300"')}`,
      async (values) => {
        const p = await api('/api/projects', {
          method: 'POST',
          data: { name: values.get('name') },
        });
        await loadProjects();
        await openProject(p.id);
        const saved = await api(purl('/curriculum'), {
          method: 'PUT',
          data: {
            curriculum: [
              { title: 'Topics', lessons: [{ title: values.get('title') }] },
            ],
          },
        });
        applyProject(saved);
        await startLessonSession(
          saved.curriculum[0].lessons[0].id,
          mode,
          message,
        );
      },
      { submit: 'Create & start' },
    );
    return;
  }
  const modules = state.project.curriculum;
  formDialog(
    'Start new topic',
    `${field('Lesson title', 'title', topic.slice(0, 300), 'Topic', 'required maxlength="300"')}<label class="field">Module<select name="module">${modules.map((m, i) => `<option value="${e(m.id)}" ${i === modules.length - 1 ? 'selected' : ''}>${e(m.title)}</option>`).join('')}<option value="new">New module</option></select></label><div id="new-module-field" ${modules.length ? 'class="hidden"' : ''}>${field('New module name', 'moduleName', 'Topics', 'Module name', 'maxlength="300"')}</div>`,
    async (values) => {
      const curriculum = curriculumCopy();
      let target = curriculum.find((m) => m.id === values.get('module'));
      if (!target) {
        const title = String(values.get('moduleName') || '').trim();
        if (!title) throw Error('Enter a module name.');
        target = { title, lessons: [] };
        curriculum.push(target);
      }
      target.lessons.push({ title: values.get('title') });
      const moduleIdx = curriculum.indexOf(target);
      const lessonIdx = target.lessons.length - 1;
      const saved = await api(purl('/curriculum'), {
        method: 'PUT',
        data: { curriculum },
      });
      applyProject(saved);
      await startLessonSession(
        saved.curriculum[moduleIdx].lessons[lessonIdx].id,
        mode,
        message,
        materials,
      );
    },
    { submit: 'Start' },
  );
  const form = $('#modal-form', dialog);
  const toggleModuleField = () => {
    const isNew = !modules.some((m) => m.id === form.elements.module.value);
    $('#new-module-field', dialog).classList.toggle('hidden', !isNew);
  };
  form.elements.module.addEventListener('change', toggleModuleField);
  toggleModuleField();
}

function chooseMaterials() {
  const p = state.project;
  if (!p) {
    projectDialog();
    return;
  }
  const model = activeModel();
  const hint = model
    ? `<p class="source-hint">${icon('info')} ${
        nativeDocuments(model)
          ? 'This model receives PDFs and images directly.'
          : 'This model receives images directly and PDFs as extracted text.'
      }</p>`
    : '';
  showDialog(
    'Session sources',
    `<p class="small muted">Select files the tutor should receive with your messages. Only selected files are sent to your AI provider.</p>${hint}${p.materials.length ? p.materials.map((m) => `<label class="check"><input type="checkbox" name="source" value="${e(m.id)}" ${state.selectedMaterials.includes(m.id) ? 'checked' : ''}><span><strong>${e(m.name)}</strong><small>${e(sizeLabel(m.size))}</small></span></label>`).join('') : '<p class="muted">No source files in this project yet.</p>'}`,
    `${button('Add files', 'upload-material', { style: 'ghost', i: 'plus' })}<button type="button" class="button primary" id="apply-sources">Done</button>`,
  );
  $('#apply-sources', dialog).onclick = () => {
    state.selectedMaterials = $$('input[name=source]:checked', dialog).map(
      (x) => x.value,
    );
    closeDialog();
    render();
  };
}

async function makeSession() {
  const session = await api(purl('/sessions'), {
    method: 'POST',
    data: { lessonId: state.lessonId, mode: state.mode },
  });
  await refreshProject();
  state.session = session;
  hashLocation();
  state.selectedMaterials = [];
  render();
  return session;
}

async function turn(message, draftText = message) {
  if (state.busy) {
    toast('Still working on the last reply. Wait for it or press Stop.', true);
    return;
  }
  if (!activeModel()) {
    state.draft = draftText;
    modelSetup();
    return;
  }
  if (!message.trim()) return;
  state.draft = draftText;
  const selected = [...state.selectedMaterials];
  if (!state.session) {
    await makeSession();
    state.selectedMaterials = selected;
  }
  const controller = new AbortController();
  state.busy = { kind: 'session', controller };
  state.draft = '';
  render();
  scrollMessages();
  try {
    state.session = await post(purl(`/sessions/${state.session.id}/turn`), {
      data: {
        message,
        materialIds: state.selectedMaterials,
        webSearch: state.webSearch,
      },
      signal: controller.signal,
    });
    await refreshProject();
    state.answerChoice = '';
    state.confidence = 50;
  } catch (err) {
    state.draft = draftText;
    toast(errorMessage(err), err.name !== 'AbortError');
  } finally {
    state.busy = null;
    render();
    scrollMessages();
    $('#lesson-form textarea')?.focus();
  }
}

async function plan(message) {
  if (state.busy) {
    toast('Still working on the last reply. Wait for it or press Stop.', true);
    return;
  }
  if (!activeModel()) {
    modelSetup();
    return;
  }
  if (!message.trim()) return;
  const controller = new AbortController();
  state.busy = { kind: 'planner', controller };
  state.plannerDraft = '';
  render();
  try {
    state.project.planner = await post(purl('/planner'), {
      data: { message, webSearch: state.webSearch },
      signal: controller.signal,
    });
    await refreshProject();
  } catch (err) {
    state.plannerDraft = message;
    toast(errorMessage(err), err.name !== 'AbortError');
  } finally {
    state.busy = null;
    render();
    $('#planner-form textarea')?.focus();
  }
}

async function deleteGraphNode(id) {
  const node = state.project.graph.nodes.find((n) => n.id === id);
  if (!node) return;
  confirmDialog(
    'Delete concept',
    `Remove “${node.title}” and its connections from the knowledge map?`,
    async () => {
      applyProject(await api(purl(`/graph/${id}`), { method: 'DELETE' }));
      state.graph.selected = null;
      state.graph.fit = true;
      render();
    },
  );
}

async function uploadFiles(files, attach = false) {
  if (!state.project) {
    projectDialog();
    return;
  }
  if (!canNavigate()) return;
  for (const file of files) {
    if (file.size > 20 * 1024 * 1024) {
      toast(`${file.name} exceeds the 20 MB limit.`, true);
      continue;
    }
    const data = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(',')[1]);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
    const oldIds = new Set(state.project.materials.map((m) => m.id));
    applyProject(
      await api(purl('/materials'), {
        method: 'POST',
        data: { name: file.name, mime: file.type, data },
      }),
    );
    if (attach)
      state.selectedMaterials.push(
        ...state.project.materials
          .filter((m) => !oldIds.has(m.id))
          .map((m) => m.id),
      );
  }
  closeDialog();
  render();
  toast('Source files added.');
}

document.addEventListener('submit', (event) => {
  if (event.target.id === 'home-form') {
    event.preventDefault();
    startTopic(event.target.elements.topic.value).catch((err) =>
      toast(errorMessage(err), true),
    );
  }
  if (event.target.id === 'lesson-form') {
    event.preventDefault();
    const draft = event.target.elements.message.value;
    let message = draft;
    const q = activeQuestion();
    if (q && state.answerChoice) {
      const choice =
        state.answerChoice === 'unknown'
          ? "I don't know"
          : q.options[Number(state.answerChoice)];
      if (choice)
        message = `Answer: ${choice}\nConfidence: ${state.confidence}%${draft.trim() ? `\nMy thinking: ${draft}` : ''}`;
    } else if (q && draft.trim() && !q.options.length)
      message = `My answer: ${draft}\nConfidence: ${state.confidence}%`;
    turn(message, draft).catch((err) => toast(errorMessage(err), true));
  }
  if (event.target.id === 'planner-form') {
    event.preventDefault();
    plan(event.target.elements.message.value).catch((err) =>
      toast(errorMessage(err), true),
    );
  }
});

document.addEventListener('input', (event) => {
  if (event.target.id === 'session-search') {
    state.sidebarQuery = event.target.value;
    $('#sidebar-rows').innerHTML = sessionRows();
    const box = event.target.closest('.session-search-box');
    const clear = box?.querySelector('[data-action="clear-sidebar-search"]');
    if (state.sidebarQuery && !clear) {
      box.insertAdjacentHTML(
        'beforeend',
        ib('close', 'clear-sidebar-search', 'Clear search'),
      );
    } else if (!state.sidebarQuery && clear) {
      clear.remove();
    }
  }
  if (event.target.closest('#home-form') && event.target.name === 'topic') {
    state.homeDraft = event.target.value;
    const btn = $('#home-form button[type=submit]');
    if (btn)
      btn.disabled = !state.homeDraft.trim() && !state.practiceNodes.length;
  }
  if (event.target.id === 'confidence') {
    state.confidence = Number(event.target.value);
    event.target.style.setProperty('--confidence', `${state.confidence}%`);
    $('#confidence-value').textContent = `${state.confidence}%`;
  }
  if (event.target.closest('#lesson-form') && event.target.name === 'message') {
    state.draft = event.target.value;
    const btn = $('#lesson-form button[type=submit]');
    if (btn) btn.disabled = !state.draft.trim() && !state.answerChoice;
  }
  if (event.target.closest('#planner-form') && event.target.name === 'message') {
    state.plannerDraft = event.target.value;
    const btn = $('#planner-form button[type=submit]');
    if (btn) btn.disabled = !state.plannerDraft.trim();
  }
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    if ($('.model-popover')) {
      $$('.model-popover').forEach((p) => p.remove());
      return;
    }
    if (state.planVisible) {
      state.planVisible = false;
      render();
      return;
    }
    if (event.target.id === 'session-search') {
      if (state.sidebarQuery) {
        state.sidebarQuery = '';
        event.target.value = '';
        $('#sidebar-rows').innerHTML = sessionRows();
        event.target
          .closest('.session-search-box')
          ?.querySelector('[data-action="clear-sidebar-search"]')
          ?.remove();
      } else {
        event.target.blur();
      }
      return;
    }
    if (!dialog.open && state.view === 'graph' && state.graph.selected) {
      $('#graph-close-detail')?.click();
      return;
    }
  }
  if ((event.metaKey || event.ctrlKey) && event.key === '\\' && !dialog.open) {
    event.preventDefault();
    toggleSidebar();
    return;
  }
  const editing = Boolean(
    event.target.closest('input,textarea,select,[contenteditable]'),
  );
  if (!editing && !dialog.open && !event.metaKey && !event.ctrlKey && !event.altKey) {
    if (event.key === '/' && state.project) {
      event.preventDefault();
      if (state.collapsed) toggleSidebar(false);
      $('#session-search')?.focus();
      return;
    }
    if (event.key === '[') {
      event.preventDefault();
      toggleSidebar();
      return;
    }
    if (
      state.view === 'lesson' &&
      !state.busy &&
      activeQuestion()?.options.length &&
      /^[0-5]$/.test(event.key)
    ) {
      const value = event.key === '0' ? 'unknown' : String(Number(event.key) - 1);
      const radio = $(`#lesson-form input[name="choice"][value="${value}"]`);
      if (radio) {
        event.preventDefault();
        radio.checked = true;
        radio.dispatchEvent(new Event('change', { bubbles: true }));
        $('#lesson-message')?.focus();
        return;
      }
    }
  }
  if (
    event.key === 'Enter' &&
    !event.isComposing &&
    event.target.closest('#lesson-form') &&
    event.target.name === 'choice'
  ) {
    event.preventDefault();
    event.target.closest('form').requestSubmit();
    return;
  }
  if (
    event.key === 'Enter' &&
    !event.isComposing &&
    event.target.tagName === 'TEXTAREA'
  ) {
    const form = event.target.closest('form');
    if (
      (['home-form', 'lesson-form', 'planner-form'].includes(form?.id) &&
        !event.shiftKey) ||
      (form?.id === 'planner-form' && (event.metaKey || event.ctrlKey))
    ) {
      event.preventDefault();
      form.requestSubmit();
    }
  }
  if (
    (event.key === 'Enter' || event.key === ' ') &&
    event.target.id === 'dropzone'
  ) {
    event.preventDefault();
    event.target.click();
  }
});

document.addEventListener('change', async (event) => {
  try {
    if (
      event.target.name === 'choice' &&
      event.target.closest('#lesson-form')
    ) {
      state.answerChoice = event.target.value;
      $$('.quiz-option').forEach((row) =>
        row.classList.toggle('selected', $('input', row).checked),
      );
      const btn = $('#lesson-form button[type=submit]');
      if (btn) btn.disabled = !state.draft.trim() && !state.answerChoice;
    }
    if (event.target.id === 'session-select' && event.target.value) {
      if (!canNavigate()) {
        render();
        return;
      }
      state.session = await api(purl(`/sessions/${event.target.value}`));
      state.selectedMaterials = state.session.materialIds.filter((id) =>
        state.project.materials.some((m) => m.id === id),
      );
      state.draft = '';
      render();
      scrollMessages();
    }
  } catch (err) {
    toast(errorMessage(err), true);
  }
});

$('#import-file').addEventListener('change', async (event) => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  try {
    if (file.size > 140 * 1024 * 1024)
      throw new Error('This .learn file is too large.');
    const data = JSON.parse(await file.text());
    const p = await api('/api/projects/import', { method: 'POST', data });
    await loadProjects();
    await openProject(p.id);
    toast('Project imported.');
  } catch (err) {
    toast(errorMessage(err), true);
  }
});

$('#material-file').addEventListener('change', (event) => {
  const files = [...event.target.files];
  event.target.value = '';
  const attach = state.attachUpload;
  state.attachUpload = false;
  if (files.length)
    uploadFiles(files, attach).catch((err) => toast(errorMessage(err), true));
});

document.addEventListener('dragover', (event) => {
  const zone = event.target.closest(
    '#dropzone,[data-drop-composer],.home-workspace',
  );
  if (zone && event.dataTransfer?.types?.includes('Files')) {
    event.preventDefault();
    zone.classList.add('dragging');
  }
});
document.addEventListener('dragleave', (event) =>
  event.target
    .closest('#dropzone,[data-drop-composer],.home-workspace')
    ?.classList.remove('dragging'),
);
document.addEventListener('drop', (event) => {
  const zone = event.target.closest(
    '#dropzone,[data-drop-composer],.home-workspace',
  );
  if (zone && event.dataTransfer?.files?.length) {
    event.preventDefault();
    zone.classList.remove('dragging');
    uploadFiles([...event.dataTransfer.files], zone.id !== 'dropzone').catch(
      (err) => toast(errorMessage(err), true),
    );
  }
});

document.addEventListener('click', async (event) => {
  if (!event.target.closest('.model-control'))
    $$('.model-popover').forEach((p) => p.remove());
  if (
    state.planVisible &&
    !event.target.closest('.session-plan') &&
    !event.target.closest('[data-action="toggle-plan"]')
  ) {
    state.planVisible = false;
    render();
  }
  if (
    event.detail > 0 &&
    event.target.closest('#lesson-form .quiz-option') &&
    !state.busy
  ) {
    requestAnimationFrame(() => $('#lesson-message')?.focus());
  }
  const target = event.target.closest('[data-action]');
  if (!target) return;
  const { action, id, view, module: moduleId, after, direction, mode, tab } =
    target.dataset;
  try {
    switch (action) {
      case 'close-dialog':
        closeDialog();
        break;
      case 'toggle-web-search':
        if (!state.busy) {
          state.webSearch = !state.webSearch;
          for (const toggle of $$('[data-action="toggle-web-search"]')) {
            toggle.classList.toggle('active', state.webSearch);
            toggle.setAttribute('aria-pressed', String(state.webSearch));
          }
        }
        break;
      case 'library':
      case 'projects':
        if (canNavigate()) projectDialog();
        break;
      case 'home':
        if (canNavigate()) {
          state.graph.view = 'graph';
          state.graph.fit = true;
          go('graph');
        }
        break;
      case 'new-project':
        newProjectDialog();
        break;
      case 'open-project':
        closeDialog();
        await openProject(id);
        break;
      case 'import':
        if (canNavigate()) $('#import-file').click();
        break;
      case 'go':
        closeDialog();
        go(view);
        break;
      case 'curriculum-tab':
        if (canNavigate()) {
          state.curriculumTab = tab === 'plan' ? 'plan' : 'outline';
          render();
        }
        break;
      case 'lesson':
        closeDialog();
        await selectLesson(id, mode || null);
        break;
      case 'clear-sidebar-search': {
        state.sidebarQuery = '';
        const searchInput = $('#session-search');
        if (searchInput) {
          searchInput.value = '';
          $('#sidebar-rows').innerHTML = sessionRows();
          target.remove();
          searchInput.focus();
        } else render();
        break;
      }
      case 'home-mode': {
        state.homeMode = mode;
        const dock = $('.home-dock');
        if (dock) {
          dock.outerHTML = homeDock();
          $('#home-form textarea')?.focus();
        } else render();
        break;
      }
      case 'practice-nodes':
        choosePracticeNodes();
        break;
      case 'toggle-plan':
        state.planVisible = !state.planVisible;
        render();
        break;
      case 'mode':
        await selectLesson(state.lessonId, mode);
        break;
      case 'toggle-sidebar':
        toggleSidebar();
        break;
      case 'fold-module':
        if (state.folded.has(id)) state.folded.delete(id);
        else state.folded.add(id);
        render();
        break;
      case 'models':
        modelDialog();
        break;
      case 'settings-data':
        settingsData('main');
        break;
      case 'model-picker':
        openModelPicker(target);
        break;
      case 'pick-model':
        state.connections = await api(`/api/connections/${id}/activate`, {
          method: 'POST',
        });
        render();
        toast('Model switched.');
        break;
      case 'add-model':
        modelSetup();
        break;
      case 'edit-model':
        modelSetup(state.connections.connections.find((c) => c.id === id));
        break;
      case 'activate-model':
        state.connections = await api(`/api/connections/${id}/activate`, {
          method: 'POST',
        });
        modelDialog();
        render();
        toast('Model switched.');
        break;
      case 'delete-model': {
        const c = state.connections.connections.find((x) => x.id === id);
        if (!c) break;
        showSettings(
          'providers',
          `<div class="between" style="margin-bottom:14px"><h3 class="settings-section-title" style="margin:0">Remove connection</h3>${button('Back', 'models', { style: 'ghost minor', i: 'back' })}</div><p class="small">Remove “${e(c.label)}” (${e(c.model)}) and its locally stored API key?</p><div class="row" style="justify-content:flex-end;margin-top:20px">${button('Cancel', 'models', { style: 'ghost' })}${button('Remove', 'confirm-delete-model', { style: 'danger', i: 'trash', data: { 'data-id': c.id } })}</div>`,
        );
        break;
      }
      case 'confirm-delete-model':
        state.connections = await api(`/api/connections/${id}`, {
          method: 'DELETE',
        });
        render();
        modelDialog();
        toast('Connection removed.');
        break;
      case 'add-module':
        moduleDialog();
        break;
      case 'edit-module':
        moduleDialog(id);
        break;
      case 'add-lesson':
        lessonDialog(moduleId, null, after);
        break;
      case 'edit-lesson':
        lessonDialog(moduleId, id);
        break;
      case 'move-module': {
        const c = curriculumCopy(),
          i = c.findIndex((m) => m.id === id),
          n = i + Number(direction);
        if (n >= 0 && n < c.length) {
          [c[i], c[n]] = [c[n], c[i]];
          await saveCurriculum(c);
        }
        break;
      }
      case 'move-lesson': {
        const c = curriculumCopy(),
          m = c.find((m) => m.id === moduleId),
          i = m.lessons.findIndex((l) => l.id === id),
          n = i + Number(direction);
        if (n >= 0 && n < m.lessons.length) {
          [m.lessons[i], m.lessons[n]] = [m.lessons[n], m.lessons[i]];
          await saveCurriculum(c);
        }
        break;
      }
      case 'delete-module': {
        const m = state.project.curriculum.find((m) => m.id === id);
        confirmDialog(
          'Delete module',
          `Remove “${m.title}” and its lessons from the curriculum? Existing learning sessions are retained.`,
          () => saveCurriculum(curriculumCopy().filter((x) => x.id !== id)),
        );
        break;
      }
      case 'delete-lesson': {
        const l = lessons().find((x) => x.id === id);
        confirmDialog(
          'Delete lesson',
          `Remove “${l.title}” from the curriculum? Existing sessions remain in project history.`,
          () => {
            const c = curriculumCopy();
            c.find((x) => x.id === moduleId).lessons = c
              .find((x) => x.id === moduleId)
              .lessons.filter((x) => x.id !== id);
            return saveCurriculum(c);
          },
        );
        break;
      }
      case 'paste-outline':
        pasteOutline();
        break;
      case 'apply-proposal':
        applyProject(await api(purl('/planner/apply'), { method: 'POST' }));
        state.curriculumTab = 'outline';
        render();
        toast('Curriculum updated.');
        break;
      case 'discard-proposal':
        applyProject(
          await api(purl('/planner/proposal'), { method: 'DELETE' }),
        );
        render();
        break;
      case 'clear-planner':
        confirmDialog(
          'Clear curriculum conversation',
          'Delete the planning conversation and any unapplied proposal? Your saved curriculum is unchanged.',
          async () => {
            applyProject(await api(purl('/planner'), { method: 'DELETE' }));
            render();
          },
        );
        break;
      case 'new-session':
        if (canNavigate()) {
          await makeSession();
          state.draft = '';
          state.answerChoice = '';
          state.confidence = 50;
          render();
        }
        break;
      case 'begin-session':
        await turn(
          state.mode === 'learn'
            ? 'Teach me this lesson, starting from my current understanding.'
            : 'Begin a practice session. Give me the first problem.',
        );
        break;
      case 'stop':
        if (state.busy) {
          const operation = state.busy;
          await api(purl('/cancel'), { method: 'POST' }).catch(() => {});
          operation.controller.abort();
        }
        break;
      case 'toggle-complete': {
        const current = state.project.progress[state.lessonId];
        const nextStatus =
          current === 'complete'
            ? state.session?.messages.length
              ? 'started'
              : null
            : 'complete';
        applyProject(
          await api(purl(`/progress/${state.lessonId}`), {
            method: 'PUT',
            data: { status: nextStatus },
          }),
        );
        render();
        break;
      }
      case 'delete-session': {
        const inSettings = dialog.open;
        const doDelete = async () => {
          applyProject(await api(purl(`/sessions/${id}`), { method: 'DELETE' }));
          if (inSettings) {
            render();
            settingsData('sessions');
            toast('Session deleted.');
          } else if (state.view === 'lesson') {
            state.session = null;
            await selectLesson(state.lessonId, state.mode);
            toast('Session deleted.');
          } else {
            render();
            toast('Session deleted.');
          }
        };
        if (inSettings) {
          await doDelete();
        } else {
          confirmDialog(
            'Delete learning session',
            'Delete this conversation and knowledge claims derived exclusively from it? Saved study notes are kept.',
            doDelete,
          );
        }
        break;
      }
      case 'manage-history':
        settingsData('sessions');
        break;
      case 'view-archived-session':
      case 'view-session':
        settingsData('view-session', id);
        break;
      case 'delete-exchange':
        confirmDialog(
          'Delete exchange',
          'Remove this reply, its preceding message, and knowledge claims derived exclusively from the exchange? Saved notes are kept.',
          async () => {
            state.session = await api(
              purl(`/sessions/${state.session.id}/exchanges/${id}`),
              { method: 'DELETE' },
            );
            await refreshProject();
            render();
          },
        );
        break;
      case 'copy-folder':
        await navigator.clipboard.writeText(state.project.folder);
        toast('Folder path copied.');
        break;
      case 'choose-materials':
        chooseMaterials();
        break;
      case 'clear-sources':
        state.selectedMaterials = [];
        render();
        break;
      case 'upload-material':
        state.attachUpload =
          dialog.open &&
          $('#dialog-title', dialog)?.textContent === 'Session sources';
        $('#material-file').click();
        break;
      case 'delete-material': {
        const m = state.project.materials.find((v) => v.id === id);
        confirmDialog(
          'Delete source file',
          `Permanently remove “${m.name}” from this project?`,
          async () => {
            applyProject(
              await api(purl(`/materials/${id}`), { method: 'DELETE' }),
            );
            render();
          },
        );
        break;
      }
      case 'new-note':
        noteDialog();
        break;
      case 'save-message': {
        const m = state.session?.messages.find((v) => v.id === id);
        if (m) {
          const links = (m.webSearch?.sources || [])
            .map((source, i) => {
              const url = safeSourceURL(source?.url);
              return url ? `${i + 1}. <${url}>` : '';
            })
            .filter(Boolean);
          noteDialog(
            null,
            m.content +
              (links.length ? '\n\nSources:\n' + links.join('\n') : ''),
          );
        }
        break;
      }
      case 'view-note': {
        const n = state.project.generated.find((v) => v.id === id);
        showDialog(
          n.title,
          `<div class="markdown">${markdown(n.body)}</div>`,
          button('Edit note', 'edit-note', {
            i: 'edit',
            data: { 'data-id': n.id },
          }),
          true,
        );
        break;
      }
      case 'edit-note':
        noteDialog(state.project.generated.find((v) => v.id === id));
        break;
      case 'delete-note':
        confirmDialog(
          'Delete study note',
          'Permanently remove this saved study note?',
          async () => {
            applyProject(
              await api(purl(`/generated/${id}`), { method: 'DELETE' }),
            );
            render();
          },
        );
        break;
      case 'export':
        settingsData('export');
        break;
      case 'clear-data':
        settingsData('clear');
        break;
      case 'rename-project':
        settingsData('rename');
        break;
      case 'delete-project':
        settingsData('delete-project');
        break;
      case 'confirm-delete-project':
        await api(purl(), { method: 'DELETE' });
        closeDialog();
        state.project = null;
        state.view = 'graph';
        state.session = null;
        state.lessonId = null;
        state.selectedMaterials = [];
        state.practiceNodes = [];
        state.homeDraft = '';
        state.sidebarQuery = '';
        state.graph = {
          query: '',
          lesson: '',
          view: 'graph',
          selected: null,
          zoom: 1,
          x: 0,
          y: 0,
          fit: true,
        };
        await loadProjects();
        if (state.projects.length) await openProject(state.projects[0].id);
        else {
          hashLocation();
          render();
        }
        toast('Project deleted.');
        break;
      case 'clear-graph':
        confirmDialog(
          'Clear knowledge map',
          'Delete all concepts and connections in the knowledge map? Learning sessions and your curriculum are kept.',
          async () => {
            applyProject(await api(purl('/graph'), { method: 'DELETE' }));
            state.graph.selected = null;
            state.graph.fit = true;
            render();
          },
        );
        break;
    }
  } catch (err) {
    toast(errorMessage(err), true);
  }
});

async function boot() {
  try {
    await Promise.all([loadProjects(), loadConnections()]);
    const parts = location.hash.slice(1).split('/').map(decodeURIComponent);
    if (parts[0] && state.projects.some((p) => p.id === parts[0]))
      await openProject(
        parts[0],
        parts[1] || 'graph',
        parts[2],
        parts[3],
        parts[4],
      );
    else if (state.projects.length) await openProject(state.projects[0].id);
    else render();
  } catch (err) {
    root.innerHTML = `<div class="boot"><span class="wordmark">Accel</span><p>${e(errorMessage(err))}</p><button class="button" id="retry-boot">Try again</button></div>`;
    $('#retry-boot').onclick = boot;
  }
}
boot();
