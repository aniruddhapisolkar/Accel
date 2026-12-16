import { api, applyProject } from './api.js';
import { markdown } from './markdown.js';
import {
  activeModel,
  button,
  e,
  handlers,
  ib,
  icon,
  nativeDocuments,
  purl,
  safeSourceURL,
  sizeLabel,
  state,
} from './state.js';

export const questionLabel = (kind) =>
  ({
    coding: 'Coding exercise',
    prediction: 'Prediction',
    check: 'Check your understanding',
    practice: 'Practice',
  })[kind] || 'Question';

export function modelPill() {
  const c = activeModel();
  return `<div class="model-control"><button class="model-pill" data-action="model-picker" title="${c ? e(c.model) : 'Select a model'}" aria-label="Select model"><span class="truncate">${c ? e(c.model) : 'Select model'}</span><span class="model-caret">▾</span></button></div>`;
}

export function sourceChips() {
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

function sourcesPopover() {
  const p = state.project;
  if (!p) return '';
  const model = activeModel();
  const hint = model
    ? `<span class="sources-hint">${icon('info')}<span>${
        nativeDocuments(model)
          ? 'This model receives PDFs and images directly.'
          : 'This model receives images directly and PDFs as extracted text.'
      }</span></span>`
    : '';
  return `<div class="sources-popover" role="group" aria-label="Session sources"><div class="sources-popover-head"><span class="caps">Session sources</span>${hint}</div><div class="sources-list">${p.materials.length ? p.materials.map((m) => `<label class="check"><input type="checkbox" name="source" value="${e(m.id)}" ${state.selectedMaterials.includes(m.id) ? 'checked' : ''}><span><strong>${e(m.name)}</strong><small>${e(sizeLabel(m.size))}</small></span></label>`).join('') : '<p class="muted small sources-empty">No source files in this project yet.</p>'}</div><div class="sources-popover-foot">${button('Add local path', 'attach-path', {style:'ghost'})}${button('Add files', 'upload-material', { style: 'ghost', i: 'plus' })}</div></div>`;
}

export function attachControl() {
  return `<span class="attach-control">${ib('paperclip', 'choose-materials', 'Attach files', { 'aria-expanded': String(state.sourcesOpen), 'aria-haspopup': 'true' }, `composer-attach${state.sourcesOpen ? ' open' : ''}`)}${state.sourcesOpen ? sourcesPopover() : ''}</span>`;
}

export function modeSwitch(mode, action = 'home-mode') {
  return `<div class="dock-mode-switch" role="group" aria-label="Learning mode"><button type="button" class="${mode === 'learn' ? 'active' : ''}" data-action="${action}" data-mode="learn">${icon('book')} Teaching</button><button type="button" class="${mode === 'practice' ? 'active' : ''}" data-action="${action}" data-mode="practice">${icon('dumbbell')} Practice</button></div>`;
}

export function dockSetup() {
  return activeModel()
    ? ''
    : button('Add a provider key', 'add-model', { style: 'setup-key' });
}

export function webSearchToggle() {
  return `<button type="button" class="web-search-toggle ${state.webSearch ? 'active' : ''}" data-action="toggle-web-search" aria-pressed="${state.webSearch}" title="Optional web search. Only model-generated search queries go to Exa or Purili; results go to your model. No search key needed." ${state.busy ? 'disabled' : ''}>${icon('globe')} Web search</button>`;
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

function sourceReceipts(message) {
  const items = Array.isArray(message.citations) ? message.citations : [];
  if (!items.length) return '';
  return `<details class="source-receipts"><summary>${icon('file')} Sources from your files (${items.length})</summary><ol>${items
    .map((c, i) => {
      const where = [
        c.page ? `p. ${c.page}` : '',
        c.heading || '',
      ]
        .filter(Boolean)
        .join(' · ');
      return `<li><div class="source-receipt-head"><strong>${e(c.name)}</strong>${where ? `<span class="muted">${e(where)}</span>` : ''}</div>${c.snippet ? `<p class="source-receipt-snippet">${e(c.snippet)}</p>` : ''}${button('Ask about this passage', 'ask-passage', { style: 'minor', i: 'chat', data: { 'data-id': message.id, 'data-index': String(i) } })}</li>`;
    })
    .join('')}</ol></details>`;
}

export function messageHTML(m, { save = false, showQuestion = true } = {}) {
  return m.role === 'user'
    ? `<article class="message user"><div class="user-bubble">${e(m.content)}${m.drawing?.startsWith('data:image/png;base64,') ? `<img class="sketch" alt="Your drawing" src="${e(m.drawing)}">` : ''}</div></article>`
    : `<article class="message assistant">${m.content ? `<div class="markdown">${markdown(m.content, m.webSearch?.sources || [])}</div>` : ''}${webSearchSources(m.webSearch)}${sourceReceipts(m)}${showQuestion && m.question ? `<div class="past-question"><span class="caps">${e(questionLabel(m.question.kind))}</span><div class="markdown">${markdown(m.question.prompt)}</div>${m.question.options.length ? `<ol class="past-options">${m.question.options.map((option) => `<li>${markdown(option)}</li>`).join('')}</ol>` : ''}</div>` : ''}${save ? `<div class="message-actions">${m.content ? button('Save as study note', 'save-message', { i: 'note', style: 'minor', data: { 'data-id': m.id } }) : ''}${ib('trash', 'delete-exchange', 'Delete this exchange', { 'data-id': m.id }, 'danger')}</div>` : ''}</article>`;
}

export async function saveCurriculum(curriculum) {
  applyProject(
    await api(purl('/curriculum'), { method: 'PUT', data: { curriculum } }),
  );
  handlers.render();
}

export function curriculumCopy() {
  return structuredClone(state.project.curriculum);
}

function proposalDiffMap(proposal, current) {
  const flatten = (modules) =>
    new Map(
      modules.flatMap((m) => [
        [m.id, m],
        ...m.lessons.map((l) => [l.id, { ...l, module: m.id }]),
      ]),
    );
  const old = flatten(current),
    map = new Map();
  for (const m of proposal) {
    const previous = old.get(m.id);
    if (!previous) map.set(m.id, 'added');
    else if (
      previous.title !== m.title ||
      previous.description !== m.description
    )
      map.set(m.id, 'changed');
    for (const l of m.lessons) {
      const oldLesson = old.get(l.id);
      if (!oldLesson) map.set(l.id, 'added');
      else if (
        oldLesson.title !== l.title ||
        oldLesson.description !== l.description ||
        oldLesson.module !== m.id
      )
        map.set(l.id, 'changed');
    }
  }
  return map;
}

export function proposalList(curriculum, current = null) {
  const diff = current ? proposalDiffMap(curriculum, current) : null;
  const tag = (id) => {
    const kind = diff?.get(id);
    return kind
      ? ` <span class="proposal-diff">${kind === 'added' ? '+ new' : 'edited'}</span>`
      : '';
  };
  return `<ul class="proposal-list">${curriculum.map((m) => `<li><strong>${e(m.title)}</strong>${tag(m.id)}<ol>${m.lessons.map((l) => `<li>${e(l.title)}${tag(l.id)}</li>`).join('')}</ol></li>`).join('')}</ul>`;
}

export function proposalChanges(proposal, current) {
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
