import { api, applyProject, loadConnections, loadProjects } from './api.js';
import {
  curriculumCopy,
  messageHTML,
  proposalList,
  saveCurriculum,
} from './components.js';
import {
  $,
  $$,
  area,
  button,
  categoryInfo,
  dateLabel,
  dialog,
  e,
  errorMessage,
  field,
  handlers,
  ib,
  icon,
  lessons,
  middleEllipsis,
  purl,
  selectedLesson,
  sizeLabel,
  state,
  toast,
} from './state.js';

export function closeDialog() {
  if (dialog.open) dialog.close();
}

export function showDialog(title, body, footer = '', wide = false) {
  dialog.className = wide ? 'wide-dialog' : '';
  dialog.innerHTML = `<div class="dialog-head"><h2 id="dialog-title">${e(title)}</h2>${ib('close', 'close-dialog', 'Close')}</div><div class="dialog-body">${body}</div>${footer ? `<div class="dialog-footer">${footer}</div>` : ''}`;
  if (!dialog.open) dialog.showModal();
}

export function showSettings(section, body) {
  state.settingsSection = section;
  state.settingsBody = body;
  state.view = 'settings';
  state.session = null;
  closeDialog();
  handlers.hashLocation();
  handlers.render();
}

export function settingsPage() {
  const section = state.settingsSection;
  return `<main class="page"><div class="settings-layout"><nav class="settings-rail" aria-label="Settings sections"><button class="settings-nav ${section === 'providers' ? 'active' : ''}" data-action="models">${icon('key')} Providers</button><button class="settings-nav ${section === 'subscriptions' ? 'active' : ''}" data-action="subscriptions">Subscriptions</button><button class="settings-nav ${section === 'prompts' ? 'active' : ''}" data-action="settings-prompts">Prompts</button><button class="settings-nav ${section === 'search' ? 'active' : ''}" data-action="search-settings">Web search</button>${state.project ? `<button class="settings-nav ${section === 'data' ? 'active' : ''}" data-action="settings-data">${icon('data')} Data &amp; export</button>` : ''}</nav><section class="settings-content">${state.settingsBody || providersBody()}</section></div></main>`;
}

export function formDialog(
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

export function confirmDialog(title, description, doIt, submit = 'Delete') {
  formDialog(title, `<p>${e(description)}</p>`, doIt, { submit, danger: true });
}

export function moduleDialog(moduleId) {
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

export function lessonDialog(moduleId, lessonId, after) {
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
      if (l) {
        const idx = source.lessons.findIndex((x) => x.id === l.id);
        const item = Object.assign(source.lessons[idx], {
          title: values.get('title'),
          description: values.get('description'),
        });
        const target = c.find((x) => x.id === values.get('module'));
        if (target && target.id !== source.id) {
          source.lessons.splice(idx, 1);
          target.lessons.push(item);
        }
      } else {
        const at = after ? source.lessons.findIndex((x) => x.id === after) : -1;
        source.lessons.splice(at >= 0 ? at + 1 : source.lessons.length, 0, {
          title: values.get('title'),
          description: values.get('description'),
        });
      }
      await saveCurriculum(c);
    },
    { submit: l ? 'Save changes' : 'Add lesson' },
  );
}

export function pasteOutline() {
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
          handlers.go('curriculum');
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
            handlers.go('curriculum');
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

export function noteDialog(note = null, initialBody = '') {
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
      handlers.render();
      toast('Study note saved.');
    },
    { submit: 'Save note', wide: true },
  );
}

export function modelSetup(existing = null) {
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
    ['claude-code', 'Claude Code (local CLI)'],
    ['chatgpt', 'ChatGPT subscription'],
    ['copilot', 'GitHub Copilot'],
    ['grok', 'Grok subscription'],
    ['antigravity', 'Antigravity (local CLI)'],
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
  const form = $('#connection-form');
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
  function updateLocal(value) {
    const local = ['antigravity','claude-code','chatgpt','copilot','grok'].includes(value);
    form.elements.apiKey.disabled = local;
    form.elements.apiKey.classList.toggle('hidden',local);
    $('#key-label').classList.toggle('hidden',local);
    if (['chatgpt','copilot','grok'].includes(value)) {
      $('#key-hint').textContent = 'Sign in under Subscriptions first. This connection uses your subscription only.';
      return;
    }
    if (local) {
      $('#key-hint').textContent = value === 'claude-code' ? 'Uses your Claude Code sign-in. Run claude first. Text only.' : 'Uses the installed agy CLI. Sign in there first. Text only.';
      if (!existing) form.elements.model.value = value === 'claude-code' ? 'sonnet' : 'default';
    }
  }
  updateLocal(provider);
  $('#provider-select').addEventListener('change', (event) => {
    const custom = event.target.value === 'custom';
    $('#custom-fields').classList.toggle('hidden', !custom);
    $('#key-label').textContent =
      `API key${custom ? ' (optional)' : ''}`;
    $('#key-hint').textContent = keyHint(event.target.value);
    form.elements.model.value = '';
    updateLocal(event.target.value);
    $('#model-options').innerHTML = '';
    $('#discovered-models')?.remove();
    $('#discovery-hint').textContent =
      'Use Find models to list available models, or enter an ID manually.';
  });
  $$('[data-preset]').forEach(
    (b) =>
      (b.onclick = () => {
        form.elements.baseUrl.value = b.dataset.preset;
      }),
  );
  const error = $('#connect-error');
  const showError = (err) => {
    error.textContent = errorMessage(err);
    error.classList.remove('hidden');
  };
  $('#discover-models').onclick = async (event) => {
    const btn = event.currentTarget;
    btn.disabled = true;
    btn.textContent = 'Finding…';
    error.classList.add('hidden');
    try {
      const { models } = await api('/api/connections/discover', {
        method: 'POST',
        data: data(),
      });
      $('#model-options').innerHTML = models
        .map((m) => `<option value="${e(m.id)}">${e(m.name)}</option>`)
        .join('');
      $('#discovered-models')?.remove();
      if (!form.elements.model.value && models.length === 1)
        form.elements.model.value = models[0].id;
      const hint = $('#discovery-hint');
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
      $('#discovery-hint').textContent =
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
      modelDialog();
      toast('Model connected. You’re ready to learn.');
    } catch (err) {
      showError(err);
    } finally {
      btn.disabled = false;
      btn.innerHTML = `${icon('check')} Test & connect`;
    }
  });
  $('#back-models').onclick = () => modelDialog();
}

function providersBody() {
  return `<h3 class="settings-section-title">Providers</h3>${state.connections.connections.map((c) => `<div class="settings-provider-row"><div class="grow"><div class="provider-name">${e(c.label)}</div><div class="small muted truncate">${e(c.model)}</div></div>${c.id === state.connections.activeConnection ? '<span class="provider-active small"><span class="dot"></span><span>Active</span></span>' : button('Use', 'activate-model', { style: 'minor', data: { 'data-id': c.id } })}${ib('edit', 'edit-model', 'Edit connection', { 'data-id': c.id })}${ib('trash', 'delete-model', 'Remove connection', { 'data-id': c.id }, 'danger')}</div>`).join('')}<button class="settings-add-provider" data-action="add-model">${icon('plus')} Add a provider</button><div class="settings-rule"></div><p class="settings-note">Model keys stay in this installation. They are never included in exported projects.</p>`;
}

export function modelDialog() {
  showSettings('providers', providersBody());
}

export function settingsData(subview = 'main', detailId = null) {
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
    $('#settings-data-form').addEventListener(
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
              document.body.appendChild(link);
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
            handlers.render();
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
    $('#settings-rename-form input[name=name]')?.focus();
    $('#settings-rename-form').addEventListener(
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
          handlers.render();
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

export function openModelPicker(target) {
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

export function newProjectDialog() {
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
      await handlers.openProject(p.id);
    },
    { submit: 'Create project' },
  );
}

export function projectDialog() {
  showDialog(
    'Projects',
    `${state.projects.map((p) => `<button class="project-menu-row" data-action="open-project" data-id="${e(p.id)}">${icon('folder')}<span class="grow truncate">${e(p.name)}</span>${p.id === state.project?.id ? icon('check') : ''}</button>`).join('') || '<p class="muted small">No projects yet.</p>'}`,
    `${button('Import .learn', 'import', { i: 'import' })}${button('New project', 'new-project', { i: 'folderPlus', style: 'primary' })}`,
  );
}

export function choosePracticeNodes() {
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
    handlers.render();
  };
}
