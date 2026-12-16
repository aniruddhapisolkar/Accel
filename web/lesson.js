import {
  api,
  applyProject,
  cancelStreamPaint,
  loadProjects,
  refreshProject,
  scheduleStreamPaint,
  streamPost,
} from './api.js';
import {
  attachControl,
  curriculumCopy,
  dockSetup,
  messageHTML,
  modelPill,
  questionLabel,
  sourceChips,
  webSearchToggle,
} from './components.js';
import { closeDialog, formDialog, modelSetup } from './dialogs.js';
import { markdown } from './markdown.js';
import {
  $,
  activeModel,
  button,
  e,
  errorMessage,
  area,
  field,
  handlers,
  ib,
  icon,
  lessons,
  nextLesson,
  purl,
  saveDraft,
  selectedLesson,
  state,
  statusDot,
  toast,
} from './state.js';

export function activeQuestion() {
  const message = state.session?.messages.at(-1);
  return message?.role === 'assistant' ? message.question : null;
}

function trailingHints() {
  let count = 0;
  const messages = state.session?.messages || [];
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role === 'user' && m.hint) count++;
    else if (m.role === 'assistant') continue;
    else break;
  }
  return Math.min(5, count);
}

export function renderPlanPanel() {
  if (!state.planVisible) return '';
  const lesson = selectedLesson(),
    module = state.project.curriculum.find((m) => m.id === lesson?.moduleId);
  if (!module) return '';
  return `<aside class="session-plan"><div class="between"><span class="caps truncate">${e(module.title)}</span>${ib('close', 'toggle-plan', 'Close lessons')}</div><div class="plan-nodes">${module.lessons.map((l) => `<button class="plan-node ${l.id === lesson.id ? 'active' : ''}" data-action="lesson" data-id="${e(l.id)}" data-mode="${state.mode}">${statusDot(state.project.progress[l.id])}<span class="grow truncate">${e(l.title)}</span></button>`).join('')}</div></aside>`;
}

function answerDock(working) {
  const question = activeQuestion();
  const usage = state.session?.usage;
  const meter = usage ? `<span title="${e(usage.inputTokens)} input · ${e(usage.outputTokens)} output tokens reported across ${e(usage.calls)} calls. Cost unavailable.">Context ≈ ${e(usage.contextTokens)} tokens</span>` : '';
  const footer = `<div class="dock-stats">${meter}<span class="spacer"></span>${webSearchToggle()}${modelPill()}</div>`;
  if (state.busy?.kind === 'session') {
    return `<div class="session-dock"><div class="dock-inner">
      ${state.queued.map(item => `<div class="queued-steer row"><span class="truncate grow">Queued: ${e(item.message)}</span>${ib('close','unqueue','Remove follow-up',{'data-id':item.id})}</div>`).join('')}
      <form id="lesson-form" class="opening-composer"><textarea name="message" id="lesson-message" rows="1" placeholder="Send after this reply…">${e(state.draft)}</textarea>
      <button type="submit" class="send-square" title="Send after this reply" ${state.draft.trim() ? '' : 'disabled'}>${icon('enter')}</button>
      ${button('Stop','stop',{ i:'stop', style:'danger' })}</form>${footer}</div></div>`;
  }
  if (!question)
    return `<div class="session-dock"><div class="dock-inner">${sourceChips()}${dockSetup() ? `<div class="dock-actions">${dockSetup()}</div>` : ''}<form id="lesson-form" class="opening-composer" data-drop-composer><textarea name="message" id="lesson-message" aria-label="Your message" placeholder="${state.session?.messages.length ? 'Ask a question or explain your thinking…' : state.mode === 'learn' ? 'What do you want to learn?' : 'What do you want to practice?'}" rows="1" ${working ? 'disabled' : ''}>${e(state.draft)}</textarea>${attachControl()}${working ? `<button type="button" class="send-square stop-square" data-action="stop" aria-label="Stop">${icon('stop')}</button>` : `<button class="send-square" type="submit" aria-label="Submit message" ${!state.draft.trim() ? 'disabled' : ''}>${icon('enter')}</button>`}</form>${footer}</div></div>`;
  const drawn = state.drawing?.question === question;
  const pad = drawn ? `<img class="sketch" alt="Attached drawing" src="${state.drawing.png}">${button('Remove drawing', 'remove-drawing')}`
    : button('Draw', 'draw', { disabled: working, style: 'minor' });
  const coding = question.kind === 'coding' && !working;
  if (coding && state.codeQuestion !== question) {
    state.codeQuestion = question;
    state.solution = question.starterCode || '';
    state.runResult = '';
  }
  const editor = coding ? `<div class="exercise"><label>${e(question.language)}<textarea id="solution" maxlength="40000" spellcheck="false" rows="6">${e(state.solution)}</textarea></label>
    ${question.tests ? `<details><summary>Review tests</summary><pre>${e(question.tests)}</pre></details>` : ''}
    <span class="small">Runs code and tests locally with your permissions. Review both first.</span>
    ${button('Run locally', 'run-code')}<pre role="status" id="run-result">${e(state.runResult)}</pre></div>` : '';
  const hasChoices = question.options.length > 0;
  const options = hasChoices
    ? `<div class="quiz-options">${question.options.map((option, i) => `<label class="quiz-option ${state.answerChoice === String(i) ? 'selected' : ''}"><input type="radio" name="choice" value="${i}" ${state.answerChoice === String(i) ? 'checked' : ''} ${working ? 'disabled' : ''}><span class="markdown">${markdown(option)}</span></label>`).join('')}<label class="quiz-option unknown ${state.answerChoice === 'unknown' ? 'selected' : ''}"><input type="radio" name="choice" value="unknown" ${state.answerChoice === 'unknown' ? 'checked' : ''} ${working ? 'disabled' : ''}><span>I don't know</span></label></div>`
    : '';
  return `<div class="session-dock question-dock-wrap"><div class="dock-inner">${sourceChips()}${dockSetup() ? `<div class="dock-actions">${dockSetup()}</div>` : ''}<form id="lesson-form" class="question-dock" data-drop-composer><section class="question-body"><div class="caps question-kind">${questionLabel(question.kind)}</div><div class="markdown question-prompt">${markdown(question.prompt)}</div>${options}${editor}${pad}</section><div class="confidence-row"><label class="caps" for="confidence">Confidence</label><input id="confidence" name="confidence" type="range" min="0" max="100" value="${state.confidence}" style="--confidence:${state.confidence}%" ${working ? 'disabled' : ''}><output id="confidence-value">${state.confidence}%</output></div><div class="thinking-wrap"><label class="caps" for="lesson-message">Your thinking</label><textarea id="lesson-message" name="message" aria-label="Your message" placeholder="${hasChoices ? 'Why this answer? Whatever comes to mind.' : 'Work through your answer. Whatever comes to mind.'}" rows="1" ${working ? 'disabled' : ''}>${e(state.draft)}</textarea><div class="thinking-footer"><span class="small muted">Enter submits · Shift+Enter newline</span><span class="spacer"></span>${button(trailingHints() ? 'One more hint step' : 'Give me a hint', 'hint-request', { style: 'minor', i: 'spark', disabled: working || trailingHints() >= 5, title: trailingHints() >= 5 ? 'That was the biggest hint step' : 'Get the smallest useful hint for this question' })}${attachControl()}${working ? button('Stop', 'stop', { i: 'stop', style: 'danger' }) : `<button class="button primary submit-answer" type="submit" ${!state.draft.trim() && !state.answerChoice && !drawn && !(coding && state.solution.trim()) ? 'disabled' : ''}>Submit answer</button>`}</div></div></form>${footer}</div></div>`;
}

export function renderLesson() {
  const l = selectedLesson();
  if (!l) return '';
  const s = state.session,
    working = ['session', 'code'].includes(state.busy?.kind),
    stream =
      state.streaming?.kind === 'session' &&
      state.streaming.targetId === s?.id
        ? state.streaming
        : null,
    last = s?.messages.at(-1),
    complete = state.project.progress[state.lessonId] === 'complete',
    next = complete && !working && !activeQuestion() ? nextLesson(state.lessonId) : null;
  const doneStrip =
    s?.messages.length && complete && !working && !activeQuestion()
      ? `<div class="lesson-next between"><span class="small muted row" style="gap:6px">${icon('check')} Lesson complete</span>${next ? button(`Next: ${next.title}`, 'lesson', { style: 'minor', i: 'arrow', data: { 'data-id': next.id } }) : button('Back to map', 'home', { style: 'minor', i: 'graph' })}</div>`
      : '';
  const streamMarkup = stream
    ? `<article class="message user"><div class="user-bubble">${e(stream.userContent)}</div></article><article class="message assistant" id="stream-message"${stream.reply ? '' : ' hidden'}>${stream.reply ? `<div class="markdown">${markdown(stream.reply)}</div>` : ''}</article>`
    : '';
  return `<main class="session-page"><div class="lesson-content" id="messages"><div class="lesson-messages">${s?.messages.length ? s.messages.map((m) => messageHTML(m, { save: true, showQuestion: m.id !== last?.id || !activeQuestion() })).join('') + doneStrip : stream ? '' : `<div class="lesson-empty"><h2>${state.mode === 'learn' ? 'New teaching session' : 'New practice session'}</h2><p>${l.description ? e(l.description) : state.mode === 'learn' ? 'The teacher will open by probing what you already know.' : 'Describe what you want to practice or bring your own problem.'}</p>${!working ? button(state.mode === 'learn' ? 'Begin lesson' : 'Begin practice', 'begin-session', { style: 'primary minor', i: 'arrow' }) : ''}${!working && state.mode === 'practice' ? button('Bring a problem', 'bring-problem', { style: 'minor', i: 'spark' }) : ''}</div>`}${streamMarkup}${working ? `<div class="thinking" role="status" aria-live="polite"><span class="spinner"></span><span id="stream-status-text">${e(stream?.status || 'Thinking…')}</span></div>` : ''}</div></div>${answerDock(working)}${renderPlanPanel()}</main>`;
}

export async function makeSession(signal) {
  const session = await api(purl('/sessions'), {
    method: 'POST',
    data: { lessonId: state.lessonId, mode: state.mode },
    signal,
  });
  await refreshProject();
  state.session = session;
  handlers.hashLocation();
  state.selectedMaterials = [];
  handlers.render();
  return session;
}

export async function turn(message, draftText = message, opts = {}) {
  if (state.busy?.kind === 'session' && activeModel() && message.trim()) {
    state.queued.push({ id: crypto.randomUUID(), message, draftText, opts });
    state.draft = '';
    saveDraft('lesson', '');
    handlers.render();
    $('#lesson-message')?.focus();
    return;
  }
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
  const drawing = state.drawing?.question === activeQuestion() ? state.drawing?.png : null;
  const controller = new AbortController();
  state.busy = { kind: 'session', controller };
  if (!opts.queued) {
    state.draft = '';
    saveDraft('lesson', '');
  }
  const selected = [...state.selectedMaterials];
  const createdSession = !state.session;
  const clientTurnId =
    globalThis.crypto?.randomUUID?.() ||
    `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  let sessionId = state.session?.id || null;
  try {
    if (!state.session) {
      await makeSession(controller.signal);
      state.selectedMaterials = selected;
      sessionId = state.session.id;
    }
    if (controller.signal.aborted) {
      const err = new Error('Stopped.');
      err.name = 'AbortError';
      throw err;
    }
    state.streaming = {
      kind: 'session',
      targetId: sessionId,
      userContent: message,
      status: 'Thinking…',
      reply: '',
    };
    handlers.render();
    handlers.scrollMessages();
    const res = await streamPost(purl(`/sessions/${sessionId}/turn`), {
      data: {
        message,
        materialIds: state.selectedMaterials,
        webSearch: state.webSearch,
        ...(drawing ? { drawing } : {}),
        clientTurnId,
        ...(Number.isInteger(opts.confidence)
          ? { confidence: opts.confidence }
          : {}),
        ...(opts.hint ? { hint: true } : {}),
        ...(opts.bringProblem ? { bringProblem: true } : {}),
      },
      signal: controller.signal,
      onStatus: (status) => {
        if (!state.streaming) return;
        state.streaming.status = status || 'Thinking…';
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
      state.session = res.fallback;
      await refreshProject();
    } else {
      state.session = res.session;
      if (res.project) applyProject(res.project);
      else await refreshProject();
    }
    state.drawing = null;
    state.answerChoice = '';
    state.confidence = 50;
  } catch (err) {
    let adoptedSaved = false;
    if (createdSession && sessionId && !state.session?.messages?.length) {
      // The server saves the exchange before the stream finishes, so a
      // dropped stream can land here after the reply was already stored.
      // Only delete the new session once the server copy is confirmed empty.
      const saved = await api(purl(`/sessions/${sessionId}`)).catch(() => null);
      if (saved?.messages?.length) {
        state.session = saved;
        adoptedSaved = true;
      } else if (saved) {
        await api(purl(`/sessions/${sessionId}`), { method: 'DELETE' }).catch(
          () => {},
        );
        state.session = null;
        await refreshProject().catch(() => {});
        handlers.hashLocation();
      }
    }
    if (!adoptedSaved && state.queued.length) {
      draftText = [draftText, ...state.queued.map(item => item.draftText), state.draft].filter(Boolean).join('\n');
      state.queued = [];
    }
    if (!adoptedSaved) {
      state.draft = draftText;
      saveDraft('lesson', draftText);
    }
    toast(errorMessage(err), err.name !== 'AbortError');
  } finally {
    cancelStreamPaint();
    state.streaming = null;
    state.busy = null;
    handlers.render();
    handlers.scrollMessages();
    const next = !controller.signal.aborted && state.queued.shift();
    if (next) void turn(next.message, next.draftText, { ...next.opts, queued: true });
    $('#lesson-form textarea')?.focus();
  }
}

export async function requestHint() {
  if (!activeQuestion()) return;
  const draft = state.draft.trim();
  const message = draft
    ? `Please give me the smallest hint. My thinking so far: ${draft}`
    : 'Please give me the smallest hint.';
  await turn(message, draft, { hint: true });
}

export async function startLessonSession(
  lessonId,
  mode,
  message,
  materialIds = [],
  opts = {},
) {
  state.lessonId = lessonId;
  state.mode = mode;
  state.view = 'lesson';
  state.session = null;
  state.selectedMaterials = materialIds;
  state.draft = '';
  saveDraft('lesson', '');
  state.answerChoice = '';
  state.confidence = 50;
  state.planVisible = false;
  state.homeDraft = '';
  saveDraft('home', '');
  state.practiceNodes = [];
  const lesson = selectedLesson();
  if (lesson) state.folded.delete(lesson.moduleId);
  if (window.innerWidth < 680) state.collapsed = true;
  closeDialog();
  handlers.hashLocation();
  handlers.render();
  await turn(message, message, opts);
}

function bringProblemLessonId(problem) {
  const words = new Set(problem.toLowerCase().match(/[a-z0-9]{4,}/g) || []);
  let best = null;
  let bestScore = 0;
  for (const n of state.project?.graph.nodes || []) {
    if (!n.lessonId) continue;
    const text = `${n.title} ${n.statement}`.toLowerCase();
    const score = [...words].filter((w) => text.includes(w)).length;
    if (score > bestScore) {
      bestScore = score;
      best = n.lessonId;
    }
  }
  if (best) return best;
  return (
    lessons().find((l) => state.project?.progress?.[l.id] !== 'complete')?.id ||
    lessons()[0]?.id ||
    null
  );
}

export function bringProblemDialog() {
  const inLesson = state.view === 'lesson' && Boolean(state.lessonId);
  formDialog(
    'Bring a problem',
    `<p class="small muted">Paste a homework, exam, or outside problem. Accel will map its steps to your knowledge map and practice only the parts you are missing.</p>${area('Problem', 'bringProblem', '', 'Paste the problem here', 'required rows="5"')}${area('What you have tried (optional)', 'bringTried', '', 'Anything you have worked out so far', 'rows="3"')}`,
    async (values) => {
      const problem = String(values.get('bringProblem') || '').trim();
      if (!problem) throw Error('Paste a problem first.');
      const tried = String(values.get('bringTried') || '').trim();
      const message = `BRING THIS PROBLEM:\n${problem}${
        tried ? `\n\nWhat I tried:\n${tried}` : ''
      }`;
      if (inLesson) {
        await turn(message, message, { bringProblem: true });
        return;
      }
      const lessonId = bringProblemLessonId(problem);
      if (!lessonId)
        throw Error(
          'Add a lesson in Curriculum first, then bring a problem there.',
        );
      await startLessonSession(
        lessonId,
        'practice',
        message,
        [...state.selectedMaterials],
        { bringProblem: true },
      );
    },
    { submit: 'Map and practice' },
  );
}

export async function startTopic(raw) {
  if (state.busy?.kind === 'session' && activeModel() && message.trim()) {
    state.queued.push({ id: crypto.randomUUID(), message, draftText, opts });
    state.draft = '';
    saveDraft('lesson', '');
    handlers.render();
    $('#lesson-message')?.focus();
    return;
  }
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
  saveDraft('home', topic);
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
        await handlers.openProject(p.id);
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
  const dialog = $('#dialog');
  const form = $('#modal-form', dialog);
  const toggleModuleField = () => {
    const isNew = !modules.some((m) => m.id === form.elements.module.value);
    $('#new-module-field', dialog).classList.toggle('hidden', !isNew);
  };
  form.elements.module.addEventListener('change', toggleModuleField);
  toggleModuleField();
}
