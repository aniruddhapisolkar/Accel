import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import http from 'node:http';
import { createApp } from '../server/index.mjs';
import { Storage } from '../server/storage.mjs';

test('all interface typography uses the bundled monospaced font', () => {
  const css = ['styles.css', 'workspace.css']
    .map((name) =>
      fs.readFileSync(new URL(`../web/${name}`, import.meta.url), 'utf8'),
    )
    .join('\n');
  assert.match(css, /--font-ui:\s*'JetBrains Mono'/);
  const families = [...css.matchAll(/font-family:\s*([^;]+);/g)].map(
    (m) => m[1],
  );
  assert.ok(families.length > 2);
  assert.ok(
    families.every(
      (family) => family === "'JetBrains Mono'" || family === 'var(--font-ui)',
    ),
  );
  assert.ok(
    [...css.matchAll(/\bfont:\s*([^;]+);/g)].every(
      (m) => m[1] === 'inherit' || m[1].endsWith('var(--font-ui)'),
    ),
  );
});

test('curriculum topic controls stay hidden until their row is hovered or focused', () => {
  const css = fs.readFileSync(
    new URL('../web/styles.css', import.meta.url),
    'utf8',
  );
  assert.match(
    css,
    /\.edit-lesson \.controls,\s*\.module-card-header \.controls \{\s*opacity: 0;/,
  );
  assert.match(css, /\.edit-lesson:hover \.controls,/);
  assert.match(css, /\.module-card-header:hover \.controls,/);
  assert.match(
    css,
    /\.module-card-header:focus-within \.controls \{\s*opacity: 1;/,
  );
});

test('pages in the main panel are centered instead of anchored left', () => {
  const css = fs.readFileSync(
    new URL('../web/workspace.css', import.meta.url),
    'utf8',
  );
  assert.match(
    css,
    /\.main-panel > \.page \{[^}]*margin-inline: auto;/s,
  );
});

// Exercise the real browser module against the real local API in a DOM.
test('browser workflow: simplified navigation, curriculum + AI planner, lesson controls, map, and settings data', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'accel-ui-'));
  let holdReply = false, releaseReply;
  const model = http.createServer(async (req, res) => {
    res.setHeader('content-type', 'application/json');
    if (req.url === '/v1/models') {
      res.end(JSON.stringify({ data: [{ id: 'local-test' }] }));
      return;
    }
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const data = JSON.parse(Buffer.concat(chunks));
    const system = data.messages[0].content,
      last = data.messages.at(-1).content;
    let answer;
    if (system.includes('testing a connection')) answer = 'OK';
    else if (system.includes('WEB SEARCH (enabled'))
      answer = JSON.stringify({ web_search: 'vector spaces textbook' });
    else if (system.includes('author a curriculum'))
      answer = JSON.stringify({
        reply: 'I added a topic.',
        curriculum: [
          {
            title: 'Module 1: Vector spaces',
            lessons: [
              { title: 'Span' },
              { title: 'Linear independence' },
              { title: 'Basis' },
            ],
          },
          {
            title: 'Module 2: Transformations',
            lessons: [{ title: 'Linear maps' }],
          },
        ],
      });
    else if (last.includes('Every combination of the basis vectors.'))
      answer = JSON.stringify({
        reply:
          'Exactly. The **span** contains all $a\\mathbf{v}+b\\mathbf{w}$.',
        knowledge: [
          {
            title: 'Linear combination',
            statement: 'A linear combination is a weighted sum.',
            premises: [],
          },
          {
            title: 'Span',
            statement: 'The span is the set of all linear combinations.',
            premises: ['Linear combination'],
          },
        ],
        complete: true,
      });
    else
      answer = JSON.stringify({
        reply:
          'Let’s begin with the vectors you already know.\n\n$$a\\mathbf{v}+b\\mathbf{w}$$' +
          (system.includes('WEB SEARCH RESULT') ? '\n\nSee [1].' : ''),
        question: {
          kind: 'prediction',
          prompt: 'What does it mean to span a vector space?',
          options: [
            'A single vector.',
            'Every combination of the basis vectors.',
            'Only the basis itself.',
          ],
        },
        knowledge: [],
        complete: false,
      });
    if (holdReply && answer.includes('What does it mean')) {
      holdReply = false;
      await new Promise(resolve => { releaseReply = resolve; });
    }
    res.end(JSON.stringify({ choices: [{ message: { content: answer } }] }));
  });
  const listen = (server) =>
    new Promise((resolve) =>
      server.listen(0, '127.0.0.1', () =>
        resolve(`http://127.0.0.1:${server.address().port}`),
      ),
    );
  const modelUrl = await listen(model),
    app = createApp({ storage: new Storage(dir) }),
    url = await listen(app);
  const repo = fileURLToPath(new URL('../', import.meta.url));
  const nativeFetch = globalThis.fetch;
  const dom = new JSDOM(
    fs.readFileSync(path.join(repo, 'web/index.html'), 'utf8'),
    { url, pretendToBeVisual: true },
  );
  const w = dom.window;
  t.after(async () => {
    globalThis.fetch = nativeFetch;
    dom.window.close();
    app.closeAllConnections();
    model.closeAllConnections();
    await Promise.all([
      new Promise((r) => app.close(r)),
      new Promise((r) => model.close(r)),
    ]);
    fs.rmSync(dir, { recursive: true, force: true });
  });
  for (const key of [
    'window',
    'document',
    'navigator',
    'location',
    'history',
    'NodeFilter',
    'FormData',
    'FileReader',
    'HTMLElement',
    'Element',
    'Node',
    'requestAnimationFrame',
  ])
    Object.defineProperty(globalThis, key, {
      value:
        key === 'window'
          ? w
          : key === 'requestAnimationFrame'
            ? w.requestAnimationFrame.bind(w)
            : w[key],
      configurable: true,
      writable: true,
    });
  w.scrollTo = () => {};
  w.confirm = () => true;
  if (!w.HTMLDialogElement.prototype.showModal)
    w.HTMLDialogElement.prototype.showModal = function () {
      this.setAttribute('open', '');
    };
  if (!w.HTMLDialogElement.prototype.close)
    w.HTMLDialogElement.prototype.close = function () {
      this.removeAttribute('open');
    };
  let searches = 0;
  globalThis.fetch = async (target, options) => {
    if (target === 'https://mcp.exa.ai/mcp') {
      const rpc = JSON.parse(options.body);
      if (rpc.method === 'initialize')
        return Response.json({
          id: rpc.id,
          result: { protocolVersion: '2025-11-25' },
        });
      if (rpc.method === 'notifications/initialized')
        return new Response(null, { status: 202 });
      assert.equal(rpc.method, 'tools/call');
      searches++;
      return Response.json({
        id: rpc.id,
        result: {
          structuredContent: {
            results: [
              {
                title: 'Vector spaces',
                url: 'https://example.org/textbook',
                highlights: ['A study resource'],
              },
            ],
          },
        },
      });
    }
    return nativeFetch(
      typeof target === 'string' && target.startsWith('/')
        ? url + target
        : target,
      options,
    );
  };
  const $ = (s) => document.querySelector(s),
    $$ = (s) => [...document.querySelectorAll(s)];
  const click = (selector) => {
    const target = $(selector);
    assert.ok(target, `Missing ${selector}`);
    target.click();
  };
  const fill = (selector, value) => {
    const target = $(selector);
    assert.ok(target, `Missing ${selector}`);
    target.value = value;
    target.dispatchEvent(new w.Event('input', { bubbles: true }));
  };
  const submit = (selector) => {
    const target = $(selector);
    assert.ok(target, `Missing ${selector}`);
    target.dispatchEvent(
      new w.Event('submit', { bubbles: true, cancelable: true }),
    );
  };
  async function wait(predicate, label) {
    for (let i = 0; i < 250; i++) {
      if (predicate()) return;
      await new Promise((r) => setTimeout(r, 20));
    }
    throw Error(
      `Timed out: ${label}\n${document.body.textContent.slice(-1000)}`,
    );
  }
  const heading = (text) =>
    $$('h1,h2,h3').some((h) => h.textContent.trim() === text);
  const tmpWeb = fs.mkdtempSync(path.join(os.tmpdir(), 'accel-web-'));
  for (const file of fs.readdirSync(path.join(repo, 'web'))) {
    if (!file.endsWith('.js')) continue;
    let code = fs.readFileSync(path.join(repo, 'web', file), 'utf8');
    if (file === 'markdown.js') {
      for (const [from, to] of [
        ['/vendor/pele.js', 'node_modules/pele/dist/pele.js'],
        ['/vendor/marked.js', 'node_modules/marked/lib/marked.esm.js'],
        ['/vendor/purify.js', 'node_modules/dompurify/dist/purify.es.mjs'],
        ['/vendor/katex.js', 'node_modules/katex/dist/katex.mjs'],
      ]) {
        code = code
          .replace(`'${from}'`, JSON.stringify(pathToFileURL(path.join(repo, to)).href))
          .replace(`"${from}"`, JSON.stringify(pathToFileURL(path.join(repo, to)).href));
      }
    }
    fs.writeFileSync(path.join(tmpWeb, file), code);
  }
  // Pele can estimate label widths without native canvas support in JSDOM.
  w.HTMLCanvasElement.prototype.getContext = () => null;
  const { markdown } = await import(pathToFileURL(path.join(tmpWeb, 'markdown.js')).href);
  assert.match(markdown('```mermaid\ngraph TD; A-->B\n```'), /diagram-block.*?<svg/s);
  assert.match(markdown('```mermaid\nbogus\n```'), /diagram-error.*bogus/s);
  const demo = markdown('```demo\n<script>alert(1)</script>\n```');
  assert.match(demo, /sandbox="allow-scripts"/);
  assert.doesNotMatch(demo, /allow-same-origin|<script>/);
  const visual = markdown('```svg\n<svg onload="bad()"><script>bad()</script><circle r="5"/></svg>\n```');
  assert.match(visual, /svg-visual.*circle/s);
  assert.doesNotMatch(visual, /bad\(|onload|script/);
  await import(pathToFileURL(path.join(tmpWeb, 'app.js')).href);
  t.after(() => fs.rmSync(tmpWeb, { recursive: true, force: true }));
  await wait(() => heading('Knowledge map'), 'graph home');
  assert.equal($('.wordmark').textContent, 'Accel');
  assert.equal($('.brand svg'), null);
  assert.ok($('.sidebar') && $('#home-form') && !$('.topbar'));
  assert.equal($('.sidebar-doors'), null, 'no redundant top doors');
  assert.equal($('.session-filter'), null, 'no sidebar mode filter');
  assert.equal($$('.sidebar [data-action="new-project"]').length, 1);
  assert.equal(
    $('[data-action="toggle-web-search"]').getAttribute('aria-pressed'),
    'false',
  );
  click('[data-action="model-picker"]');
  assert.ok($('.model-picker-empty').textContent.includes('No models match'));

  click('[data-action="new-project"]');
  assert.equal(document.activeElement?.getAttribute('name'), 'name');
  fill('#modal-form [name=name]', 'Linear Algebra');
  submit('#modal-form');
  await wait(
    () => $('.workspace-project')?.textContent.includes('Linear Algebra'),
    'project created',
  );
  // Sidebar footer only shows Knowledge map, Curriculum, Materials, and Settings.
  assert.equal($$('.project-nav .project-nav-row').length, 3);
  assert.equal($('[data-view="data"]'), null);

  click('[data-view="curriculum"]');
  await wait(() => $('.window-title')?.textContent === 'Curriculum', 'curriculum page');
  click('[data-action="paste-outline"]');
  fill(
    '#modal-form [name=text]',
    'Module 1: Vector spaces\n- Span\n- Basis\nModule 2: Transformations\n- Linear maps',
  );
  submit('#modal-form');
  await wait(() => $('#replace-outline'), 'outline preview');
  click('#replace-outline');
  await wait(() => heading('Module 1: Vector spaces'), 'curriculum saved');
  assert.equal(
    $('.module-card-header [data-action="move-module"][data-direction="-1"]')?.disabled,
    true,
  );

  click('[data-action="models"]');
  assert.ok($('.settings-rail') && $('.settings-content'));
  assert.equal($('.window-title')?.textContent, 'Settings');
  assert.ok(!$('#dialog').hasAttribute('open'), 'settings is a page, not a dialog');
  click('[data-action="add-model"]');
  assert.ok($('#provider-select option[value="opencode"]'));
  assert.ok($('#provider-select option[value="opencode-go"]'));
  fill('#provider-select', 'opencode-go');
  $('#provider-select').dispatchEvent(new w.Event('change', { bubbles: true }));
  assert.ok($('#custom-fields').classList.contains('hidden'));
  assert.match($('#key-hint').textContent, /coding agents/);
  fill('#provider-select', 'custom');
  $('#provider-select').dispatchEvent(new w.Event('change', { bubbles: true }));
  fill('#connection-form [name=baseUrl]', modelUrl + '/v1');
  click('#discover-models');
  await wait(
    () => $('#connection-form [name=model]').value === 'local-test',
    'discover model',
  );
  submit('#connection-form');
  await wait(
    () =>
      $('.settings-provider-row') &&
      $('.settings-content')?.textContent.includes('local-test'),
    'connection saved',
  );

  const spanLink = $$('.lesson-link').find(
    (b) => $('.session-name', b)?.textContent.trim() === 'Span',
  );
  spanLink.click();
  await wait(() => $('.window-title')?.textContent === 'Span', 'lesson selected');
  assert.ok($('.opening-composer'));
  assert.ok($('.model-pill').textContent.includes('local-test'));
  assert.ok($('.topbar-mode'), 'direct Teaching/Practice toggle in header');
  assert.ok($('[data-action="toggle-complete"]'), 'direct complete toggle');
  click('[data-action="toggle-web-search"]');
  assert.equal(
    $('[data-action="toggle-web-search"]').getAttribute('aria-pressed'),
    'true',
  );
  // Exercise queued input while the first response is held.
  holdReply = true;
  click('[data-action="begin-session"]');
  await wait(() => releaseReply, 'held opening');
  fill('#lesson-message', 'Skip this');
  submit('#lesson-form');
  assert.ok($('.queued-steer'));
  click('[data-action="unqueue"]');
  assert.equal($('.queued-steer'), null);
  releaseReply();
  await wait(
    () =>
      document.body.textContent.includes(
        'What does it mean to span a vector space?',
      ),
    'first tutor turn',
  );
  {
    const { state } = await import(pathToFileURL(path.join(tmpWeb, 'state.js')).href);
    const { renderLesson, activeQuestion } = await import(pathToFileURL(path.join(tmpWeb, 'lesson.js')).href);
    const last = state.session.messages.at(-1);
    const original = activeQuestion();
    last.question = { kind: 'coding', language: 'python', options: [], prompt: 'Try it', starterCode: 'print(42)' };
    assert.match(renderLesson(), /print\(42\).*run-code/s);
    last.question = original;
  }
  click('[data-action="ask-side"]');
  assert.ok($('#side-panel textarea'));
  click('#side-panel button');
  assert.equal($('#side-panel'), null);
  click('[data-action="find-session"]');
  fill('#session-find', 'vectors');
  assert.ok($('mark.find-hit.current'));
  $('#session-find').dispatchEvent(new window.KeyboardEvent('keydown', {key:'Escape', bubbles:true}));
  assert.equal($('mark.find-hit'), null);
  click('[data-action="draw"]');
  assert.ok($('#pad'));
  click('[data-action="close-dialog"]');
  assert.ok($('.katex'), 'math rendered');
  assert.equal(searches, 1);
  assert.equal($('.web-sources a').href, 'https://example.org/textbook');
  assert.equal($('.web-sources a').textContent, 'Vector spaces');
  assert.equal($('.web-citation').href, 'https://example.org/textbook');
  assert.equal($('.web-citation').textContent, '[1]');
  click('[data-action="toggle-web-search"]');
  assert.ok($('.question-dock'));
  assert.equal($$('.quiz-option').length, 4);
  click('input[name="choice"][value="1"]');
  fill('#confidence', '75');
  assert.equal($('#confidence-value').textContent, '75%');
  fill('#lesson-form textarea', 'Every combination of the basis vectors.');
  submit('#lesson-form');
  await wait(
    () => document.body.textContent.includes('Exactly.'),
    'second tutor turn',
  );
  assert.ok($('.past-question'));
  assert.equal(searches, 1, 'no web request when search is off');
  assert.ok($('#session-select'), 'session switcher visible in header');
  assert.ok(
    $('[data-action="toggle-complete"]').classList.contains('complete'),
  );
  assert.ok($('.lesson-next'), 'next lesson action shown on completion');
  click('[data-action="toggle-plan"]');
  assert.ok($('.session-plan'));
  click('[data-action="toggle-plan"]');

  click('[data-view="graph"]');
  await wait(
    () => $('#graph-stat')?.textContent.includes('2 concepts · 1 connection'),
    'graph',
  );
  assert.equal($$('.graph-dot').length, 2);
  const node = $$('[data-node-id]').find(
    (n) => n.getAttribute('aria-label') === 'Span',
  );
  node.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await wait(
    () =>
      $('.graph-detail')?.textContent.includes(
        'The span is the set of all linear combinations.',
      ),
    'graph details',
  );
  assert.ok($('#graph-open-lesson') && $('#graph-practice-lesson'));
  click('[data-graph="zoom-in"]');
  click('[data-graph="fit"]');
  click('[data-graph="toggle-view"]');
  assert.ok($('.chains-table'));
  click('[data-graph="toggle-view"]');
  assert.ok($('#graph-canvas'));

  // Curriculum and Plan with AI live in one unified Curriculum screen.
  click('[data-view="curriculum"]');
  click('[data-action="curriculum-tab"][data-tab="plan"]');
  assert.ok($('#planner-form'));
  assert.equal($('#planner-form button[type=submit]').disabled, true);
  click('[data-action="toggle-web-search"]');
  fill('#planner-form textarea', 'Add linear independence after span.');
  assert.equal($('#planner-form button[type=submit]').disabled, false);
  submit('#planner-form');
  await wait(() => $('[data-action="apply-proposal"]'), 'planner proposal');
  assert.ok($('.proposal-diff'), 'inline diff marker in proposed curriculum');
  assert.equal(searches, 2);
  assert.ok($('.web-sources a'));
  click('[data-action="toggle-web-search"]');
  click('[data-action="apply-proposal"]');
  await wait(
    () =>
      $$('.session-name').some(
        (b) => b.textContent.trim() === 'Linear independence',
      ),
    'AI insertion applied',
  );
  // Lessons in Curriculum outline are directly clickable.
  const basisBtn = $$('.edit-lesson-open').find((b) =>
    b.textContent.includes('Basis'),
  );
  assert.ok(basisBtn);
  basisBtn.click();
  await wait(() => $('.window-title')?.textContent === 'Basis', 'open lesson from curriculum');

  // Start directly from the Knowledge map home dock in Practice mode.
  click('[data-action="home"]');
  click('[data-action="home-mode"][data-mode="practice"]');
  assert.ok(
    $('[data-action="practice-ten"]'),
    'Practice 10 button on the home dock',
  );
  click('[data-action="practice-ten"]');
  await wait(
    () =>
      $('.window-title')?.textContent === 'Span' && $('.question-dock'),
    'Practice 10 session started without manual picking',
  );

  releaseReply = null;
  holdReply = true;
  fill('#lesson-message', 'First held turn');
  submit('#lesson-form');
  await wait(() => releaseReply, 'hold practice response');
  fill('#lesson-message', 'Queued practice follow-up');
  submit('#lesson-form');
  assert.equal($('#lesson-message').value, '');
  assert.match($('.queued-steer').textContent, /Queued practice follow-up/);
  releaseReply();
  await wait(() => $('.question-dock') && $('#messages').textContent.includes('Queued practice follow-up'), 'automatic queue drain');
  assert.equal($('.queued-steer'), null);
  click('[data-action="ask-side"]');
  fill('#side-panel textarea', 'Can you clarify?');
  click('#side-send');
  await wait(() => $('.side-history')?.textContent.includes('Can you clarify?'), 'side chat reply');
  assert.ok(!$('#messages').textContent.includes('Can you clarify?'));
  click('#side-panel button');

  // Attach-files opens a checklist popover above the paperclip, not a modal.
  click('[data-action="choose-materials"]');
  assert.ok(
    $('.attach-control .sources-popover'),
    'sources popover anchored to the attach button',
  );
  assert.ok(!$('#dialog').hasAttribute('open'), 'no modal dialog for sources');
  assert.ok(
    $('.sources-popover').textContent.includes('No source files'),
    'empty popover message',
  );
  assert.equal(
    $('.attach-control [data-action="choose-materials"]').getAttribute(
      'aria-expanded',
    ),
    'true',
  );
  click('[data-action="choose-materials"]');
  assert.equal($('.sources-popover'), null, 'second click closes the popover');
  click('[data-action="choose-materials"]');
  click('.sources-popover [data-action="upload-material"]');
  const fileInput = $('#material-file');
  Object.defineProperty(fileInput, 'files', {
    value: [
      new w.File(['hello'], 'notes.txt', { type: 'text/plain' }),
    ],
    configurable: true,
  });
  fileInput.dispatchEvent(new w.Event('change', { bubbles: true }));
  await wait(
    () => $('.sources-popover input[name=source]')?.checked,
    'uploaded file attached in the popover',
  );
  assert.ok(
    $('.source-chip')?.textContent.includes('notes.txt'),
    'attached file shows as a chip',
  );
  const sourceBox = $('.sources-popover input[name=source]');
  sourceBox.checked = false;
  sourceBox.dispatchEvent(new w.Event('change', { bubbles: true }));
  assert.ok($('.sources-popover'), 'popover stays open after unticking');
  assert.equal($('.source-chip'), null, 'unticked file chip is removed');
  click('#lesson-message');
  assert.equal($('.sources-popover'), null, 'outside click closes the popover');

  click('[data-action="home"]');
  click('[data-action="home-mode"][data-mode="practice"]');
  fill('#home-form textarea', 'Composition of maps');
  submit('#home-form');
  await wait(() => $('#modal-form select[name="module"]'), 'topic module dialog');
  const moduleSelect = $('#modal-form select[name="module"]');
  moduleSelect.selectedIndex = 1;
  moduleSelect.dispatchEvent(new w.Event('change', { bubbles: true }));
  submit('#modal-form');
  await wait(
    () =>
      $('.window-title')?.textContent === 'Composition of maps' &&
      $('.question-dock'),
    'practice started from graph home',
  );
  assert.ok(
    $('.topbar-mode [data-mode="practice"]').classList.contains('active'),
  );
  assert.equal(
    $('.session-folder:last-child .lesson-link:last-child .session-name')
      ?.textContent,
    'Composition of maps',
  );
  assert.equal(decodeURIComponent(w.location.hash).split('/').length, 5);

  fill('#session-search', 'Composition');
  assert.equal($$('.session-name').length, 1);
  click('[data-action="clear-sidebar-search"]');
  assert.ok($$('.session-name').length > 1);

  // Data & export lives cleanly inside Settings.
  click('[data-action="models"]');
  click('[data-action="settings-data"]');
  assert.ok($('.settings-content').textContent.includes('Export .learn'));
  click('[data-action="manage-history"]');
  assert.ok($('.settings-content').textContent.includes('Learning sessions'));
  const managedRows = $$('.settings-content .file-row').length;
  assert.ok(managedRows > 0, 'saved sessions are listed in settings');
  click('.settings-content .file-row [data-action="delete-session"]');
  await wait(
    () => $$('.settings-content .file-row').length === managedRows - 1,
    'deleted session leaves the settings list',
  );
  assert.ok(!$('#dialog').hasAttribute('open'), 'session deleted without a dialog');
  click('[data-action="settings-data"]');
  click('[data-action="clear-data"]');
  $('#settings-data-form [value=history]').checked = true;
  submit('#settings-data-form');
  await wait(
    () => $('#toast').textContent === 'Selected data cleared.',
    'history clear',
  );
  assert.equal($$('[data-action="manage-history"]').length, 0);

  // Leave settings by navigating like any other page, then study note creation + Undo after deletion.
  assert.ok(!$('#dialog').hasAttribute('open'), 'settings never opened a dialog');
  click('[data-action="go"][data-view="materials"]');
  await wait(() => $('.window-title')?.textContent === 'Study materials', 'materials page');
  click('[data-action="new-note"]');
  fill('#modal-form [name=title]', 'Undoable note');
  fill('#modal-form [name=body]', 'Important identity');
  submit('#modal-form');
  await wait(() => $$('.note-row').some((r) => r.textContent.includes('Undoable note')), 'note created');
  click('.note-row [data-action="delete-note"]');
  submit('#modal-form');
  await wait(() => $('#toast-undo'), 'undo toast shown');
  click('#toast-undo');
  await wait(() => $$('.note-row').some((r) => r.textContent.includes('Undoable note')), 'note restored via undo');

  // A stream that drops after the server saved the reply must not delete
  // the brand-new session; the saved exchange is adopted instead.
  const linearLink = $$('.lesson-link').find((b) =>
    b.textContent.includes('Linear independence'),
  );
  assert.ok(linearLink, 'linear independence lesson in sidebar');
  linearLink.click();
  await wait(
    () =>
      $('.window-title')?.textContent === 'Linear independence' &&
      $('[data-action="begin-session"]'),
    'fresh lesson without a session',
  );
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (target, options) => {
    const res = await realFetch(target, options);
    if (String(target).includes('/turn')) {
      return new Response(
        'event: error\ndata: {"status":502,"error":"simulated stream drop"}\n\n',
        { headers: { 'content-type': 'text/event-stream' } },
      );
    }
    return res;
  };
  click('[data-action="begin-session"]');
  await wait(
    () => $('.message.assistant')?.textContent.includes('begin with the vectors'),
    'saved reply adopted after the stream drop',
  );
  globalThis.fetch = realFetch;
  assert.ok(
    $$('.session-name').some((b) =>
      b.textContent.includes('Linear independence'),
    ),
    'new session kept in the sidebar',
  );
});
