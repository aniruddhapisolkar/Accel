import {
  applyProject,
  cancelStreamPaint,
  refreshProject,
  scheduleStreamPaint,
  streamPost,
} from './api.js';
import {
  messageHTML,
  proposalChanges,
  proposalList,
  webSearchToggle,
} from './components.js';
import { modelSetup } from './dialogs.js';
import { markdown } from './markdown.js';
import {
  $,
  activeModel,
  button,
  dateLabel,
  e,
  empty,
  errorMessage,
  handlers,
  ib,
  icon,
  lessons,
  purl,
  saveDraft,
  sizeLabel,
  state,
  statusDot,
  toast,
} from './state.js';

export function renderCurriculum() {
  const p = state.project;
  if (state.curriculumTab === 'plan') {
    const planner = p.planner,
      working = state.busy?.kind === 'planner';
    const stream =
      state.streaming?.kind === 'planner' ? state.streaming : null;
    const streamMarkup = stream
      ? `<article class="message user"><div class="user-bubble">${e(stream.userContent)}</div></article><article class="message assistant" id="stream-message"${stream.reply ? '' : ' hidden'}>${stream.reply ? `<div class="markdown">${markdown(stream.reply)}</div>` : ''}</article>`
      : '';
    return `<main class="page wide"><div class="planner-grid"><div class="planner-chat"><div class="planner-head between"><p class="muted small" style="margin:0">Changes stay separate until applied. The planner can see your knowledge map and books.</p><div class="row" style="gap:6px">${button('Paste outline', 'paste-outline', { style: 'ghost minor', i: 'file' })}${planner.messages.length ? button('Clear chat', 'clear-planner', { style: 'ghost minor', i: 'trash' }) : ''}</div></div><div class="planner-messages">${planner.messages.length ? planner.messages.map((m) => messageHTML(m)).join('') : stream ? '' : `<div class="card"><h3>What would you like to learn?</h3><p class="muted">Paste a full syllabus, describe a subject and your goals, or ask for a specific edit — for example, “Add spectral decomposition after eigenvectors in Module 5.”</p></div>`}${streamMarkup}${working ? `<div class="thinking" role="status" aria-live="polite"><span class="spinner"></span><span id="stream-status-text">${e(stream?.status || 'Working on your curriculum…')}</span></div>` : ''}</div><form id="planner-form" class="planner-composer"><textarea name="message" aria-label="Message to curriculum planner" placeholder="Describe your curriculum or a change…" rows="2" ${working ? 'disabled' : ''}>${e(state.plannerDraft)}</textarea><div class="planner-footer"><span class="small muted planner-hint">Enter submits · Shift+Enter newline</span><span class="spacer"></span>${working ? button('Stop', 'stop', { i: 'stop' }) : `${webSearchToggle()}<button class="button primary" type="submit" ${!state.plannerDraft.trim() ? 'disabled' : ''}>${icon('send')} Send</button>`}</div></form></div><aside class="card planner-preview"><div class="between"><h3>${planner.proposal ? 'Proposed curriculum' : 'Current curriculum'}</h3><span class="tag ${planner.proposal ? 'complete' : ''}">${planner.proposal ? 'Review' : 'Saved'}</span></div>${planner.proposal ? proposalChanges(planner.proposal, p.curriculum) : ''}${(planner.proposal || p.curriculum).length ? proposalList(planner.proposal || p.curriculum, planner.proposal ? p.curriculum : null) : '<p class="small muted">Your curriculum is empty.</p>'}${planner.proposal ? `<p class="small muted" style="margin:10px 0 0">Review before applying. Existing lesson sessions follow their stable IDs.</p><div class="row wrap" style="margin-top:12px">${button('Apply proposal', 'apply-proposal', { style: 'primary', i: 'check' })}${button('Discard', 'discard-proposal', { style: 'ghost' })}</div>` : ''}</aside></div></main>`;
  }
  const all = lessons(),
    complete = all.filter((l) => p.progress[l.id] === 'complete').length,
    pct = all.length ? Math.round((complete / all.length) * 100) : 0;
  return `<main class="page"><div class="page-head between"><div class="grow">${all.length ? `<div class="row wrap" style="gap:12px"><div class="progress-track" style="max-width:128px;height:5px;flex:0 0 128px"><div style="width:${pct}%"></div></div><p>${complete} of ${all.length} lessons complete. Click any lesson to open it.</p></div>` : '<p>Add modules yourself, paste an outline, or plan one with AI.</p>'}</div><div class="page-actions">${button('Add module', 'add-module', { style: 'primary', i: 'plus' })}${button('Paste outline', 'paste-outline', { i: 'file' })}</div></div>${p.curriculum.length ? p.curriculum.map((m, i) => `<section class="module-card"><div class="module-card-header"><span class="module-number">${String(i + 1).padStart(2, '0')}</span><div class="grow"><h3>${e(m.title)}</h3>${m.description ? `<div class="module-desc">${e(m.description)}</div>` : ''}</div><div class="controls">${ib('up', 'move-module', 'Move module up', { 'data-id': m.id, 'data-direction': '-1' }, '', i === 0)}${ib('down', 'move-module', 'Move module down', { 'data-id': m.id, 'data-direction': '1' }, '', i === p.curriculum.length - 1)}${ib('edit', 'edit-module', 'Edit module', { 'data-id': m.id })}${ib('trash', 'delete-module', 'Delete module', { 'data-id': m.id }, 'danger')}</div></div><div class="module-lessons">${m.lessons.map((l, j) => `<div class="edit-lesson">${statusDot(p.progress[l.id])}<button type="button" class="edit-lesson-open grow" data-action="lesson" data-id="${e(l.id)}"><span class="title">${e(l.title)}</span>${l.description ? `<small>${e(l.description)}</small>` : ''}</button><div class="controls">${ib('plus', 'add-lesson', 'Insert lesson after this one', { 'data-module': m.id, 'data-after': l.id })}${ib('up', 'move-lesson', 'Move lesson up', { 'data-module': m.id, 'data-id': l.id, 'data-direction': '-1' }, '', j === 0)}${ib('down', 'move-lesson', 'Move lesson down', { 'data-module': m.id, 'data-id': l.id, 'data-direction': '1' }, '', j === m.lessons.length - 1)}${ib('edit', 'edit-lesson', 'Edit or move lesson', { 'data-module': m.id, 'data-id': l.id })}${ib('trash', 'delete-lesson', 'Delete lesson', { 'data-module': m.id, 'data-id': l.id }, 'danger')}</div></div>`).join('')}<button class="add-inline" data-action="add-lesson" data-module="${e(m.id)}">${icon('plus')} Add lesson</button></div></section>`).join('') : empty('book', 'Start your curriculum', 'Add a module, paste an outline, or plan the curriculum with AI.', button('Add module', 'add-module', { style: 'primary', i: 'plus' }) + button('Plan with AI', 'curriculum-tab', { i: 'spark', data: { 'data-tab': 'plan' } }))}</main>`;
}

export function renderMaterials() {
  const p = state.project;
  return `<main class="page narrow"><div class="page-head"><p>Source files stay inside this project folder and can be attached to any session.</p></div><section class="section"><div class="section-heading between"><h2>Source files</h2>${button('Add files', 'upload-material', { i: 'plus' })}</div><div id="dropzone" class="dropzone" data-action="upload-material" role="button" tabindex="0" aria-label="Drop files here or browse to add source files">${icon('paperclip')}<span>Drop files here or <span class="text-link">browse</span></span><p>Text, PDFs, and images up to 20 MB.</p></div>${p.materials.length ? p.materials.map((m) => `<div class="file-row"><div class="file-icon">${icon('file')}</div><div class="grow"><strong class="truncate">${e(m.name)}</strong><small>${e(sizeLabel(m.size))} · ${e(dateLabel(m.createdAt))}</small></div><a class="icon-button" title="Download file" aria-label="Download ${e(m.name)}" href="${purl(`/materials/${m.id}`)}" download>${icon('download')}</a>${ib('trash', 'delete-material', 'Delete source file', { 'data-id': m.id }, 'danger')}</div>`).join('') : '<p class="small muted">No source files added.</p>'}</section><section class="section"><div class="section-heading between"><h2>Study notes</h2>${button('New note', 'new-note', { i: 'plus' })}</div>${p.generated.length ? p.generated.map((n) => `<div class="note-row"><div class="file-icon">${icon('note')}</div><button class="grow" style="text-align:left;padding:0" data-action="view-note" data-id="${e(n.id)}"><strong>${e(n.title)}</strong><small>${e(dateLabel(n.createdAt))}</small></button>${ib('edit', 'edit-note', 'Edit note', { 'data-id': n.id })}${ib('trash', 'delete-note', 'Delete note', { 'data-id': n.id }, 'danger')}</div>`).join('') : '<p class="small muted">Save an explanation from a lesson, or create a note of your own.</p>'}</section></main>`;
}

export async function plan(message) {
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
  saveDraft('planner', '');
  state.streaming = {
    kind: 'planner',
    targetId: 'planner',
    userContent: message,
    status: 'Working on your curriculum…',
    reply: '',
  };
  const clientTurnId =
    globalThis.crypto?.randomUUID?.() ||
    `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  handlers.render();
  const list = $('.planner-messages');
  if (list) list.scrollTop = list.scrollHeight;
  try {
    const res = await streamPost(purl('/planner'), {
      data: { message, webSearch: state.webSearch, clientTurnId },
      signal: controller.signal,
      onStatus: (status) => {
        if (!state.streaming) return;
        state.streaming.status = status || 'Working on your curriculum…';
        scheduleStreamPaint();
      },
      onDelta: (text) => {
        if (!state.streaming || !text) return;
        state.streaming.reply += text;
        scheduleStreamPaint();
      },
      onReset: () => {
        if (!state.streaming) return;
        state.streaming.reply = '';
        scheduleStreamPaint();
      },
    });
    if (res.fallback) {
      state.project.planner = res.fallback;
      await refreshProject();
    } else {
      state.project.planner = res.planner;
      if (res.project) applyProject(res.project);
      else await refreshProject();
    }
  } catch (err) {
    state.plannerDraft = message;
    saveDraft('planner', message);
    toast(errorMessage(err), err.name !== 'AbortError');
  } finally {
    cancelStreamPaint();
    state.streaming = null;
    state.busy = null;
    handlers.render();
    $('#planner-form textarea')?.focus();
  }
}
