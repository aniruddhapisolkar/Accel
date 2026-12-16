import { api, applyProject, loadConnections, loadProjects, refreshProject } from './api.js';
import {
  attachControl,
  curriculumCopy,
  dockSetup,
  modelPill,
  modeSwitch,
  saveCurriculum,
  sourceChips,
  webSearchToggle,
} from './components.js';
import { plan, renderCurriculum, renderMaterials } from './curriculum.js';
import {
  choosePracticeNodes,
  closeDialog,
  formDialog,
  confirmDialog,
  lessonDialog,
  modelDialog,
  modelSetup,
  moduleDialog,
  newProjectDialog,
  noteDialog,
  openModelPicker,
  pasteOutline,
  projectDialog,
  settingsData,
  settingsPage,
  showDialog,
  showSettings,
} from './dialogs.js';
import { graphMarkup, mountGraph } from './graph.js';
import {
  activeQuestion,
  bringProblemDialog,
  makeSession,
  renderLesson,
  requestHint,
  renderPlanPanel,
  startLessonSession,
  startTopic,
  turn,
} from './lesson.js';
import { markdown } from './markdown.js';
import {
  $,
  $$,
  brand,
  button,
  dateLabel,
  dialog,
  e,
  errorMessage,
  handlers,
  ib,
  icon,
  lessons,
  masteryLabel,
  nodeMastery,
  practiceQueue,
  purl,
  restoreDraft,
  root,
  safeSourceURL,
  saveDraft,
  selectedLesson,
  state,
  statusDot,
  toast,
  toastUndo,
} from './state.js';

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
    settingsData('main');
    return;
  }
  if (!state.project && view !== 'graph' && view !== 'settings') {
    projectDialog();
    return;
  }
  state.view = view;
  state.session = null;
  state.planVisible = false;
  state.sourcesOpen = false;
  if (view === 'curriculum' && state.curriculumTab === 'plan' && !state.plannerDraft) {
    state.plannerDraft = restoreDraft('planner');
  }
  if (window.innerWidth < 680) state.collapsed = true;
  hashLocation();
  render();
  window.scrollTo(0, 0);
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
  if (view === 'data') view = 'settings';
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
  state.homeDraft = restoreDraft('home');
  state.homeMode = state.mode;
  state.answerChoice = '';
  state.confidence = 50;
  state.sidebarQuery = '';
  state.plannerDraft = restoreDraft('planner');
  state.selectedMaterials = [];
  state.sourcesOpen = false;
  state.settingsBody = '';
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
  if (!['graph', 'curriculum', 'materials', 'settings'].includes(view)) {
    state.view = 'graph';
  }
  hashLocation();
  render();
  if (view === 'settings') settingsData('main');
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
  state.draft = restoreDraft('lesson');
  state.answerChoice = '';
  state.confidence = 50;
  state.planVisible = false;
  state.selectedMaterials = [];
  state.sourcesOpen = false;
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
  if (state.session?.messages.length) scrollMessages();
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
  state.draft = restoreDraft('lesson');
  state.answerChoice = '';
  state.confidence = 50;
  state.planVisible = false;
  if (window.innerWidth < 680) state.collapsed = true;
  hashLocation();
  render();
  scrollMessages();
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
  return `<aside class="sidebar"><div class="side-top between">${brand()}${ib('panel', 'toggle-sidebar', 'Collapse sidebar')}</div><div class="workspace-picker"><button class="workspace-project" data-action="projects">${icon('folder')}<span class="grow truncate">${e(p?.name || 'Choose project')}</span>${icon('down')}</button><button class="workspace-new" data-action="new-project" title="New project" aria-label="New project">${icon('plus')}<span>New</span></button></div>${p ? `<div class="session-search-row"><div class="session-search-box">${icon('search')}<input id="session-search" aria-label="Search lessons" placeholder="Search lessons…" value="${e(state.sidebarQuery)}">${state.sidebarQuery ? ib('close', 'clear-sidebar-search', 'Clear search') : ''}</div></div>` : ''}<div class="session-list" id="sidebar-rows">${sessionRows()}</div><div class="sidebar-footer">${p ? projectNav() : ''}<button class="project-nav-row sidebar-settings ${state.view === 'settings' ? 'active' : ''}" data-action="models" aria-current="${state.view === 'settings' ? 'page' : 'false'}">${icon('settings')}<span class="grow">Settings</span></button></div></aside>`;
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
    return `<header class="topbar">${state.collapsed ? ib('panel', 'toggle-sidebar', 'Open sidebar') : ''}<div class="window-heading grow">${lesson?.moduleTitle ? `<span class="window-kicker truncate">${e(lesson.moduleTitle)}</span>` : ''}<h1 class="window-title truncate" title="${e(lesson?.title || '')}">${e(lesson?.title || '')}</h1></div><div class="topbar-controls"><div class="topbar-mode" role="group" aria-label="Learning mode"><button type="button" class="${state.mode === 'learn' ? 'active' : ''}" data-action="mode" data-mode="learn">${icon('book')} Teaching</button><button type="button" class="${state.mode === 'practice' ? 'active' : ''}" data-action="mode" data-mode="practice">${icon('dumbbell')} Practice</button></div>${state.session ? button('Ask','ask-side',{style:'topbar-pill'}) : ''}${button('Find', 'find-session', {style:'topbar-pill'})}${sessionPicker}${state.session ? `${button('New', 'new-session', { style: 'topbar-pill', i: 'plus', title: 'Start a fresh session' })}${ib('trash', 'delete-session', 'Delete current session', { 'data-id': state.session.id }, 'danger')}` : ''}<button type="button" class="topbar-pill ${complete ? 'complete' : ''}" data-action="toggle-complete" title="${complete ? 'Lesson complete (click to mark in progress)' : 'Mark lesson complete'}">${icon('check')} ${complete ? 'Completed' : 'Complete'}</button><button type="button" class="topbar-pill ${state.planVisible ? 'active' : ''}" data-action="toggle-plan" aria-expanded="${state.planVisible}" title="Switch lesson in this module">${icon('list')} Lessons</button></div></header>`;
  }
  const title = {
    curriculum: 'Curriculum',
    materials: 'Study materials',
    settings: 'Settings',
  }[state.view];
  return `<header class="topbar">${state.collapsed ? ib('panel', 'toggle-sidebar', 'Open sidebar') : ''}<div class="window-heading grow"><h1 class="window-title truncate" title="${e(title || '')}">${e(title || '')}</h1></div><div class="topbar-controls">${state.view === 'curriculum' ? `<div class="topbar-mode" role="group" aria-label="Curriculum view"><button type="button" class="${state.curriculumTab === 'outline' ? 'active' : ''}" data-action="curriculum-tab" data-tab="outline">${icon('book')} Outline</button><button type="button" class="${state.curriculumTab === 'plan' ? 'active' : ''}" data-action="curriculum-tab" data-tab="plan">${icon('spark')} Plan with AI</button></div>` : ''}<button type="button" class="topbar-back" data-action="home">${icon('back')} Map</button></div></header>`;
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
  const bringProblem =
    practice && state.project
      ? button('Bring a problem', 'bring-problem', {
          style: 'pick-nodes',
          i: 'spark',
          title: 'Paste an outside problem and practice only the parts you are missing',
        })
      : '';
  const practiceTen =
    practice && state.project?.graph.nodes.length
      ? button('Practice 10', 'practice-ten', {
          style: 'pick-nodes',
          i: 'dumbbell',
          title:
            'About ten minutes: a short mixed set picked automatically from what is due, weak, or load-bearing',
        })
      : '';
  return `<div class="home-dock"><div class="dock-inner">${sourceChips()}${dockSetup() ? `<div class="dock-actions">${dockSetup()}</div>` : ''}<form id="home-form" class="opening-composer" data-drop-composer><textarea name="topic" aria-label="${practice ? 'What do you want to practice?' : 'What do you want to learn?'}" placeholder="${practice ? 'What do you want to practice?' : 'What do you want to learn?'}" rows="1">${e(state.homeDraft)}</textarea>${attachControl()}<button type="submit" class="send-square" aria-label="Start session" ${!state.homeDraft.trim() && !state.practiceNodes.length ? 'disabled' : ''}>${icon('enter')}</button></form><div class="dock-stats">${modeSwitch(state.homeMode)}${pick}${practiceTen}${bringProblem}<span class="spacer"></span>${webSearchToggle()}${modelPill()}</div></div></div>`;
}

const emptyGraphProject = { curriculum: [], graph: { nodes: [], edges: [] } };
function renderHome() {
  const p = state.project || emptyGraphProject;
  return `<main class="home-workspace">${graphMarkup(p, state.graph, { e, icon, button, ib, collapsed: state.collapsed })}${homeDock()}</main>`;
}

function render() {
  const viewKey = `${state.project?.id || ''}/${state.view}/${state.curriculumTab}/${state.lessonId || ''}/${state.session?.id || ''}`;
  const previousPanel = $('.main-panel');
  const sameView = previousPanel?.dataset.viewKey === viewKey;
  const transcriptScroll = sameView ? $('#messages')?.scrollTop : null;
  const pageScroll = sameView ? $('.main-panel > .page')?.scrollTop : null;
  const sidebarScroll = $('.session-list')?.scrollTop;
  const home =
    state.view === 'graph' || (!state.project && state.view !== 'settings');
  let content;
  if (home) content = renderHome();
  else
    switch (state.view) {
      case 'curriculum':
        content = renderCurriculum();
        break;
      case 'lesson':
        content = renderLesson() || renderHome();
        break;
      case 'materials':
        content = renderMaterials();
        break;
      case 'settings':
        content = settingsPage();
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
      onPracticeConcept: async (node) => {
        const prereqs = (state.project?.graph.edges || [])
          .filter((x) => x.to === node.id)
          .map((x) => state.project.graph.nodes.find((n) => n.id === x.from)?.title)
          .filter(Boolean);
        const prompt = prereqs.length
          ? `Give me a targeted practice problem on "${node.title}" (also checking prerequisites: ${prereqs.join(', ')}).`
          : `Give me a targeted practice problem on "${node.title}".`;
        if (node.lessonId && lessons().some((l) => l.id === node.lessonId)) {
          await selectLesson(node.lessonId, 'practice');
          if (!state.draft.trim()) {
            state.draft = prompt;
            saveDraft('lesson', prompt);
            render();
          }
          $('#lesson-form textarea')?.focus();
        } else {
          state.homeMode = 'practice';
          state.practiceNodes = [node.id];
          state.homeDraft = prompt;
          saveDraft('home', prompt);
          state.graph.selected = null;
          render();
          $('#home-form textarea')?.focus();
        }
      },
      onDelete: deleteGraphNode,
      nodeMastery,
      masteryLabel,
      hasProject: Boolean(state.project),
      progress: state.project?.progress || {},
    });
}

function scrollMessages() {
  const scrollNow = () => {
    const transcript = $('#messages');
    if (transcript) transcript.scrollTop = transcript.scrollHeight;
  };
  if (typeof requestAnimationFrame === 'function')
    requestAnimationFrame(scrollNow);
  else scrollNow();
}

function togglePlan(next) {
  state.planVisible = next ?? !state.planVisible;
  const page = $('.session-page');
  const pill = $('[data-action="toggle-plan"]');
  if (!page || !pill) {
    render();
    return;
  }
  pill.classList.toggle('active', state.planVisible);
  pill.setAttribute('aria-expanded', String(state.planVisible));
  $('.session-plan', page)?.remove();
  if (state.planVisible) {
    const markup = renderPlanPanel();
    if (markup) page.insertAdjacentHTML('beforeend', markup);
  }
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

async function stopActiveGeneration() {
  if (!state.busy) return;
  const operation = state.busy;
  if (state.queued.length) {
    state.queued = [];
    toast('Queued follow-ups cleared.');
  }
  operation.controller.abort();
  await api(purl('/cancel'), { method: 'POST' }).catch(() => {});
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
  if (state.sourcesOpen)
    $('.sources-popover input[name=source]')?.focus();
  toast('Source files added.');
}

handlers.render = render;
handlers.go = go;
handlers.openProject = openProject;
handlers.scrollMessages = scrollMessages;
handlers.hashLocation = hashLocation;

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
    if (state.busy?.kind === 'session') {
      if (draft.trim()) void turn(draft);
      return;
    }
    let message = draft || (state.drawing?.question === activeQuestion() ? 'See my drawing.' : '');
    const q = activeQuestion();
    if (q?.kind === 'coding' && $('#solution')) {
      message = `My ${q.language} solution:\n${state.solution}\nConfidence: ${state.confidence}%\n${draft}`;
    } else if (q && state.answerChoice) {
      const choice =
        state.answerChoice === 'unknown'
          ? "I don't know"
          : q.options[Number(state.answerChoice)];
      if (choice)
        message = `Answer: ${choice}\nConfidence: ${state.confidence}%${draft.trim() ? `\nMy thinking: ${draft}` : ''}`;
    } else if (q && draft.trim() && !q.options.length)
      message = `My answer: ${draft}\nConfidence: ${state.confidence}%`;
    turn(message, draft, q ? { confidence: state.confidence } : {}).catch(
      (err) => toast(errorMessage(err), true),
    );
  }
  if (event.target.id === 'planner-form') {
    event.preventDefault();
    plan(event.target.elements.message.value).catch((err) =>
      toast(errorMessage(err), true),
    );
  }
});

document.addEventListener('input', (event) => {
  if (event.target.id === 'solution') {
    state.solution = event.target.value;
    $('#lesson-form button[type=submit]').disabled = !state.solution.trim() && !state.draft.trim();
    $('#run-result').textContent = state.runResult = '';
    return;
  }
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
    saveDraft('home', state.homeDraft);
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
    saveDraft('lesson', state.draft);
    const btn = $('#lesson-form button[type=submit]');
    if (btn) btn.disabled = !state.draft.trim() && !state.answerChoice && !$('#solution')?.value.trim() && !$('.question-body .sketch');
  }
  if (event.target.closest('#planner-form') && event.target.name === 'message') {
    state.plannerDraft = event.target.value;
    saveDraft('planner', state.plannerDraft);
    const btn = $('#planner-form button[type=submit]');
    if (btn) btn.disabled = !state.plannerDraft.trim();
  }
});

document.addEventListener('keydown', event => {
  if (state.view === 'lesson' && !dialog.open && (event.metaKey || event.ctrlKey) &&
      event.key.toLowerCase() === 'f' && !event.target.closest?.('textarea,input,[contenteditable]')) {
    event.preventDefault();
    openFind();
  }
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    if ($('.model-popover')) {
      $$('.model-popover').forEach((p) => p.remove());
      return;
    }
    if (state.sourcesOpen) {
      state.sourcesOpen = false;
      $$('.sources-popover').forEach((p) => p.remove());
      const attach = $('.attach-control [data-action="choose-materials"]');
      attach?.setAttribute('aria-expanded', 'false');
      attach?.focus();
      return;
    }
    if (state.planVisible) {
      togglePlan(false);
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
    if (!dialog.open && state.busy) {
      stopActiveGeneration().catch(() => {});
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
    if (event.target.id === 'solution') return;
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
    if (event.target.name === 'source') {
      const id = event.target.value;
      state.selectedMaterials = event.target.checked
        ? [...new Set([...state.selectedMaterials, id])]
        : state.selectedMaterials.filter((v) => v !== id);
      render();
      $$('.sources-popover input[name=source]')
        .find((el) => el.value === id)
        ?.focus();
    }
    if (
      event.target.name === 'choice' &&
      event.target.closest('#lesson-form')
    ) {
      state.answerChoice = event.target.value;
      $$('.quiz-option').forEach((row) =>
        row.classList.toggle('selected', $('input', row).checked),
      );
      const btn = $('#lesson-form button[type=submit]');
      if (btn) btn.disabled = !state.draft.trim() && !state.answerChoice && !$('#solution')?.value.trim() && !$('.question-body .sketch');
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
      state.draft = restoreDraft('lesson');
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
    state.sourcesOpen &&
    !event.target.closest('.attach-control') &&
    !event.target.closest('[data-action="choose-materials"]') &&
    !event.target.closest('#material-file')
  ) {
    state.sourcesOpen = false;
    $$('.sources-popover').forEach((p) => p.remove());
    $('.attach-control [data-action="choose-materials"]')?.setAttribute(
      'aria-expanded',
      'false',
    );
  }
  if (
    state.planVisible &&
    !event.target.closest('.session-plan') &&
    !event.target.closest('[data-action="toggle-plan"]')
  ) {
    togglePlan(false);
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
          if (state.curriculumTab === 'plan' && !state.plannerDraft) {
            state.plannerDraft = restoreDraft('planner');
          }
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
        togglePlan();
        break;
      case 'mode':
        await selectLesson(state.lessonId, mode);
        break;
      case 'toggle-sidebar':
        toggleSidebar();
        break;
      case 'fold-module': {
        if (state.folded.has(id)) state.folded.delete(id);
        else state.folded.add(id);
        const rows = $('#sidebar-rows');
        if (rows) rows.innerHTML = sessionRows();
        else render();
        break;
      }
      case 'models':
        modelDialog();
        break;
      case 'subscriptions':
        await subscriptionPage();
        break;
      case 'login-subscription':
        await startSignIn(id);
        break;
      case 'cancel-subscription':
      case 'disconnect-subscription':
        await api('/api/subscriptions/' + id + (action === 'cancel-subscription' ? '/cancel' : ''),
          {method:action === 'cancel-subscription' ? 'POST' : 'DELETE'});
        await subscriptionPage();
        break;
      case 'save-search':
      case 'remove-search':
      case 'search-settings': {
        const saved = await api('/api/search-settings', action === 'save-search' ?
          {method:'PUT',data:{provider:$('#search-engine').value,key:$('#search-key').value}} :
          {method:action === 'remove-search' ? 'DELETE' : 'GET'});
        showSettings('search', `<h2>Web search</h2><p>Search is optional. Choose a provider for lessons and planning.</p>
          <div class="settings-search-form"><label class="field">Engine <select id="search-engine">${['keyless','tavily','brave','exa','firecrawl','ollama'].map(p =>
            `<option value="${p}" ${p === saved.provider ? 'selected' : ''}>${p === 'keyless' ? 'Keyless (Exa / Purili)' : p === 'ollama' ? 'Ollama hosted' : p}</option>`).join('')}</select></label>
          <label class="field">API key <input class="input" type="password" id="search-key" autocomplete="off" placeholder="${saved.hasKey ? 'Key saved' : 'Optional for keyless'}"></label>
          <div class="row settings-search-actions">${button('Save','save-search')}${saved.hasKey ? button('Remove current key','remove-search') : ''}</div></div>`);
        break;
      }
      case 'settings-prompts':
        await promptSettings();
        break;
      case 'edit-prompt':
        await promptSettings(id);
        break;
      case 'save-prompt':
      case 'reset-prompt':
        await api('/api/prompts/' + encodeURIComponent(id), action === 'reset-prompt'
          ? {method:'DELETE'} : {method:'PUT', data:{text: $('#prompt-text').value}});
        await promptSettings();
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
          saveDraft('lesson', '');
          state.answerChoice = '';
          state.confidence = 50;
          render();
        }
        break;
      case 'ask-passage': {
        const message = state.session?.messages.find((m) => m.id === id);
        const citation =
          message?.citations?.[Number(target.dataset.index)];
        if (citation) sidePanel(citation.snippet || citation.name);
        break;
      }
      case 'ask-side': {
        sidePanel();
        break;
      }
      case 'bring-problem':
        bringProblemDialog();
        break;
      case 'practice-ten': {
        const queue = practiceQueue();
        if (!queue.length) {
          toast('Learn a concept first, then Practice 10 will pick a short set for you.');
          break;
        }
        const picked = queue.map((q) => q.node);
        const lessonId =
          picked.find(
            (n) => n.lessonId && lessons().some((l) => l.id === n.lessonId),
          )?.lessonId ||
          lessons().find((l) => state.project.progress[l.id] !== 'complete')
            ?.id ||
          lessons()[0]?.id;
        if (!lessonId) {
          toast('Create a lesson first, then Practice 10 will pick a short set for you.');
          break;
        }
        await startLessonSession(
          lessonId,
          'practice',
          `Practice these ideas in a mixed session, weakest first, each in a fresh kind of situation. Do not announce which idea each problem targets.\n${picked.map((n) => `- ${n.title}: ${n.statement}`).join('\n')}`,
          [...state.selectedMaterials],
        );
        break;
      }
      case 'draw':
        openPad();
        break;
      case 'remove-drawing':
        state.drawing = null;
        render();
        break;
      case 'run-code': {
        const q = activeQuestion();
        if (state.busy || q?.kind !== 'coding' || !window.confirm('Run this code and its tests with full local permissions? Only run code you trust.')) break;
        const controller = new AbortController();
        state.busy = { kind: 'code', controller };
        render();
        try {
          const r = await api(purl(`/sessions/${state.session.id}/run`), {
            method: 'POST', signal: controller.signal, headers: { 'X-Accel-Run': 'local' },
            data: { language: q.language, code: state.solution, tests: q.tests || '' },
          });
          state.runResult = [r.timedOut ? 'Timed out' : r.truncated ? 'Output limit reached' : r.ok ? 'Passed' : 'Failed', r.stdout, r.stderr].join('\n').trim();
        } finally {
          state.busy = null;
          render();
        }
        break;
      }
      case 'hint-request':
        await requestHint();
        break;
      case 'begin-session':
        await turn(
          state.mode === 'learn'
            ? 'Teach me this lesson, starting from my current understanding.'
            : 'Begin a practice session. Give me the first problem.',
        );
        break;
      case 'find-session':
        openFind();
        break;
      case 'unqueue':
        state.queued = state.queued.filter(item => item.id !== id);
        render();
        break;
      case 'stop':
        await stopActiveGeneration();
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
        const inSettings = state.view === 'settings';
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
        if (!state.project) {
          projectDialog();
          break;
        }
        state.sourcesOpen = !state.sourcesOpen;
        render();
        if (state.sourcesOpen)
          $('.sources-popover input[name=source], .sources-popover [data-action="upload-material"]')?.focus();
        break;
      case 'clear-sources':
        state.selectedMaterials = [];
        render();
        break;
      case 'attach-path':
        formDialog('Add local path', '<p>Files stay on this computer. When selected, current file contents or folder listings may be sent to the model. Links are excluded from exports.</p><label>Absolute path<input required name="path" placeholder="~/Documents/notes.md"></label>', async form => {
          const project = await api(purl('/materials/path'), {method:'POST', data:{path:form.get('path')}});
          applyProject(project);
          state.selectedMaterials.push(project.materials.at(-1).id);
          state.sourcesOpen = true;
          render();
        });
        break;
      case 'upload-material':
        state.attachUpload = state.sourcesOpen;
        $('#material-file').click();
        break;
      case 'delete-material': {
        const m = state.project.materials.find((v) => v.id === id);
        confirmDialog(
          m.sourcePath ? 'Remove reference and keep original' : 'Delete source file',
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
      case 'delete-note': {
        const existing = state.project.generated.find((v) => v.id === id);
        const backup = existing
          ? {
              title: existing.title,
              body: existing.body,
              lessonId: existing.lessonId || null,
            }
          : null;
        confirmDialog(
          'Delete study note',
          'Permanently remove this saved study note?',
          async () => {
            applyProject(
              await api(purl(`/generated/${id}`), { method: 'DELETE' }),
            );
            render();
            if (backup) {
              toastUndo('Study note deleted.', 'Undo', async () => {
                applyProject(
                  await api(purl('/generated'), {
                    method: 'POST',
                    data: backup,
                  }),
                );
                render();
                toast('Study note restored.');
              });
            }
          },
        );
        break;
      }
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
    else {
      state.homeDraft = restoreDraft('home');
      render();
    }
  } catch (err) {
    root.innerHTML = `<div class="boot"><span class="wordmark">Accel</span><p>${e(errorMessage(err))}</p><button class="button" id="retry-boot">Try again</button></div>`;
    $('#retry-boot').onclick = boot;
  }
}
boot();

function openPad() {
  const question = activeQuestion();
  showDialog(
    'Show your work',
    `<canvas id="pad" aria-label="Drawing pad"></canvas>`,
    ['Pen', 'Eraser', 'Undo', 'Clear', 'Insert']
      .map(
        (name) =>
          `<button type="button" class="button" id="pad-${name}">${name}</button>`,
      )
      .join(''),
    true,
  );
  const canvas = $('#pad');
  const scale = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.min(
    1600,
    Math.round((canvas.clientWidth || 640) * scale),
  );
  canvas.height = Math.round(canvas.width * 0.55);
  let erasing = false,
    pointer = null;
  const history = [];
  const save = (ctx) => {
    if (history.length >= 20) history.shift();
    history.push(ctx.getImageData(0, 0, canvas.width, canvas.height));
  };
  const point = (event) => {
    const rect = canvas.getBoundingClientRect();
    return [
      ((event.clientX - rect.left) * canvas.width) / rect.width,
      ((event.clientY - rect.top) * canvas.height) / rect.height,
    ];
  };
  canvas.onpointerdown = (event) => {
    if (pointer !== null) return;
    const ctx = canvas.getContext('2d');
    save(ctx);
    pointer = event.pointerId;
    canvas.setPointerCapture(pointer);
    ctx.globalCompositeOperation = erasing ? 'destination-out' : 'source-over';
    ctx.lineWidth = (erasing ? 18 : 2) * scale;
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(...point(event));
    canvas.onpointermove(event);
  };
  canvas.onpointermove = (event) => {
    if (event.pointerId !== pointer) return;
    const ctx = canvas.getContext('2d');
    ctx.lineTo(...point(event));
    ctx.stroke();
  };
  canvas.onlostpointercapture = () => {
    pointer = null;
  };
  $('#pad-Pen').onclick = () => {
    erasing = false;
  };
  $('#pad-Eraser').onclick = () => {
    erasing = true;
  };
  $('#pad-Undo').onclick = () => {
    if (history.length)
      canvas.getContext('2d').putImageData(history.pop(), 0, 0);
  };
  $('#pad-Clear').onclick = () => {
    const ctx = canvas.getContext('2d');
    save(ctx);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  };
  $('#pad-Insert').onclick = () => {
    const png = canvas.toDataURL('image/png');
    if (png.length > 2796226) return toast('Drawing exceeds 2 MB.', true);
    state.drawing = { question, png };
    closeDialog();
    render();
  };
}

function openFind() {
  if ($('#session-find')) return $('#session-find').select();
  const bar = document.createElement('div');
  bar.className = 'session-find row';
  bar.innerHTML = `<input type="search" id="session-find" aria-label="Find in session"><output>0/0</output>
    <button aria-label="Previous match">↑</button><button aria-label="Next match">↓</button><button aria-label="Close find">×</button>`;
  $('.session-page').append(bar);
  const input = bar.querySelector('input');
  const [prev, next, close] = bar.querySelectorAll('button');
  let hits = [],
    index = -1;
  function clear() {
    for (const hit of hits) {
      const parent = hit.parentNode;
      hit.replaceWith(document.createTextNode(hit.textContent));
      parent?.normalize();
    }
    hits = [];
    index = -1;
  }
  function move(step) {
    hits[index]?.classList.remove('current');
    index = hits.length ? (index + step + hits.length) % hits.length : -1;
    hits[index]?.classList.add('current');
    hits[index]?.scrollIntoView?.({ block: 'center' });
    bar.querySelector('output').textContent = `${index + 1}/${hits.length}`;
  }
  input.oninput = () => {
    clear();
    const term = input.value.toLowerCase();
    if (term)
      for (const message of $$('#messages .message')) {
        const walker = document.createTreeWalker(message, NodeFilter.SHOW_TEXT);
        const nodes = [];
        while (walker.nextNode()) nodes.push(walker.currentNode);
        for (const node of nodes) {
          if (
            node.parentElement.closest(
              '.message-actions,button,script,style,iframe,svg,math',
            )
          )
            continue;
          const text = node.data.toLowerCase();
          const fragment = document.createDocumentFragment();
          let from = 0;
          for (
            let at = text.indexOf(term);
            at >= 0;
            at = text.indexOf(term, from)
          ) {
            const mark = document.createElement('mark');
            mark.className = 'find-hit';
            mark.textContent = node.data.slice(at, at + term.length);
            fragment.append(node.data.slice(from, at), mark);
            from = at + term.length;
            hits.push(mark);
          }
          if (from) {
            fragment.append(node.data.slice(from));
            node.replaceWith(fragment);
          }
        }
      }
    move(1);
  };
  prev.onclick = () => move(-1);
  next.onclick = () => move(1);
  close.onclick = () => {
    clear();
    bar.remove();
  };
  bar.onkeydown = (event) => {
    event.stopPropagation();
    if (event.key === 'Escape') close.click();
    if (event.key === 'Enter') {
      event.preventDefault();
      move(event.shiftKey ? -1 : 1);
    }
  };
  input.focus();
}

async function promptSettings(id) {
  const { segments } = await api('/api/prompts');
  const segment = segments.find((s) => s.id === id);
  const data = { 'data-id': id };
  showSettings(
    'prompts',
    segment
      ? `<h2>${e(id)}</h2>
    <p>Changes apply to future turns. Preserve JSON formats and the {{adaptive}} placeholder where used.</p>
    <textarea id="prompt-text" rows="20" maxlength="100000" style="width:100%">${e(segment.text)}</textarea>
    <div class="row">${button('Save', 'save-prompt', { data, style: 'primary' })}${button('Reset to default', 'reset-prompt', { data })}${button('Cancel', 'settings-prompts')}</div>`
      : `<h2>Prompts</h2><p>These instructions apply across projects on this device.</p>
      ${segments.map((s) => `<p>${button(s.label, 'edit-prompt', { data: { 'data-id': s.id } })} ${s.isCustomized ? 'Customized' : ''}</p>`).join('')}`,
  );
}

function sidePanel(selection = '', threadId) {
  if (state.busy || !state.session) return;
  $('#side-panel')?.remove();
  const chats = state.session.sideChats || [];
  const thread = chats.find((t) => t.id === threadId);
  const panel = document.createElement('aside');
  panel.id = 'side-panel';
  panel.innerHTML = `<div class="row"><strong class="grow">Side question</strong>
    <button type="button" aria-label="Close side question">×</button></div>
    <select aria-label="Side conversations"><option value="">New thread</option>
    ${chats.map((t) => `<option value="${e(t.id)}" ${t === thread ? 'selected' : ''}>${e(t.messages[0]?.content.slice(0, 60))}</option>`).join('')}</select>
    <div class="side-history">${(thread?.messages || [])
      .map(
        (m) => `<p class="caps">${m.role === 'user' ? 'You' : 'Tutor'}</p>
      ${m.selection ? `<blockquote>${e(m.selection)}</blockquote>` : ''}<div class="markdown">${markdown(m.content)}</div>`,
      )
      .join('')}
    ${selection ? `<blockquote>${e(selection)}</blockquote>` : ''}</div>
    <textarea rows="3" maxlength="4000" aria-label="Side question" placeholder="Ask without advancing the lesson"></textarea>
    <button class="button primary" id="side-send">Ask</button>`;
  $('.session-page').append(panel);
  const input = panel.querySelector('textarea');
  input.focus();
  const history = panel.querySelector('.side-history');
  history.scrollTop = history.scrollHeight;
  const select = panel.querySelector('select');
  select.onchange = () => sidePanel('', select.value || undefined);
  panel.querySelector('button').onclick = () => {
    if (state.busy?.kind === 'side') void stopActiveGeneration();
    panel.remove();
  };
  const send = $('#side-send');
  send.onclick = async () => {
    if (state.busy || !input.value.trim()) return;
    const controller = new AbortController();
    state.busy = { kind: 'side', controller };
    send.disabled = input.disabled = select.disabled = true;
    send.textContent = 'Thinking…';
    try {
      const saved = await api(purl(`/sessions/${state.session.id}/side`), {
        method: 'POST',
        signal: controller.signal,
        data: { selection, threadId, message: input.value },
      });
      state.session.sideChats = saved.sideChats;
      state.busy = null;
      if (panel.isConnected) sidePanel('', saved.sideChats.at(-1).id);
    } catch (err) {
      if (!controller.signal.aborted) toast(errorMessage(err), true);
    } finally {
      state.busy = null;
      send.disabled = input.disabled = select.disabled = false;
      send.textContent = 'Ask';
    }
  };
}

function selectionTools() {
  $('#selection-toolbar')?.remove();
  const selected = window.getSelection();
  if (!state.session || !selected?.rangeCount || selected.isCollapsed) return;
  const range = selected.getRangeAt(0);
  const root = range.commonAncestorContainer;
  if (
    !(
      root.parentElement?.closest('#messages .message') ||
      root.closest?.('#messages .message')
    )
  )
    return;
  const quote = selected.toString().trim().slice(0, 4000);
  if (!quote) return;
  const rect = range.getBoundingClientRect?.();
  const bar = document.createElement('div');
  bar.id = 'selection-toolbar';
  bar.style.left =
    Math.max(4, Math.min(rect?.left || 0, window.innerWidth - 150)) + 'px';
  bar.style.top = Math.max(4, (rect?.top || 48) - 44) + 'px';
  bar.innerHTML =
    '<button class="button">Ask</button><button class="button">Cite</button>';
  bar.onmousedown = (event) => event.preventDefault();
  bar.onmouseup = (event) => event.stopPropagation();
  bar.onclick = (event) => {
    bar.remove();
    selected.removeAllRanges();
    if (event.target.textContent === 'Ask') return sidePanel(quote);
    const composer = $('#lesson-message');
    if (!composer) return;
    composer.value +=
      (composer.value ? '\n\n' : '') +
      quote
        .split('\n')
        .map((line) => '> ' + line)
        .join('\n') +
      '\n\n';
    composer.dispatchEvent(new window.Event('input', { bubbles: true }));
    composer.focus();
  };
  $('.session-page')?.append(bar);
}
document.addEventListener('mouseup', selectionTools);
document.addEventListener('keyup', (event) => {
  if (event.shiftKey && event.key.startsWith('Arrow')) selectionTools();
});

const subscriptionNames = {
  chatgpt: 'ChatGPT',
  copilot: 'GitHub Copilot',
  grok: 'Grok',
};
async function subscriptionPage() {
  const rows = await Promise.all(
    Object.entries(subscriptionNames).map(async ([id, name]) => {
      const { connected } = await api('/api/subscriptions/' + id + '/status');
      return `<div class="row subscription-row"><h3 class="grow">${name}</h3>${connected ? 'Connected' : ''}
      ${button(connected ? 'Disconnect' : 'Sign in', connected ? 'disconnect-subscription' : 'login-subscription', { data: { 'data-id': id } })}</div>`;
    }),
  );
  showSettings(
    'subscriptions',
    `<h2>Subscriptions</h2><p>Sign in here, then choose the matching subscription under Providers. These connections never switch to an API key.</p><div class="subscription-list">${rows.join('')}</div>${button('Providers', 'models')}`,
  );
}

async function startSignIn(id) {
  const path = '/api/subscriptions/' + id;
  const login = await api(path + '/login', { method: 'POST' });
  showSettings(
    'subscriptions',
    `<h2>Sign in to ${e(subscriptionNames[id])}</h2>
    <p>Enter this code in your browser. Keep this page open while you sign in.</p>
    <h3 id="device-code">${e(login.userCode)}</h3>
    <p><a href="${e(login.verificationUri)}" target="_blank" rel="noopener noreferrer">Open sign-in page</a></p>
    ${button('Cancel', 'cancel-subscription', { data: { 'data-id': id } })}`,
  );
  const code = $('#device-code');
  while (code?.isConnected) {
    await new Promise((resolve) => setTimeout(resolve, login.interval * 1000));
    if (!code.isConnected) return;
    const status = await api(
      path + '/status?attemptId=' + encodeURIComponent(login.attemptId),
    );
    if (status.connected && code.isConnected) return subscriptionPage();
  }
}
