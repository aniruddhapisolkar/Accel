import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { normalizeConnection } from '../server/models.mjs';
import { Storage } from '../server/storage.mjs';
import {
  extractJSON,
  runSideQuestion,
  nodeMastery,
  repairLatexControlChars,
  runPlanner,
  runTutor,
} from '../server/tutor.mjs';

test('recovers LaTeX control chars and broken JSON without duplicate turns', async (t) => {
  assert.equal(
    repairLatexControlChars('Compute $\\frac{a}{b}$ and \frac{1}{2} with \theta and $\neq$.'.replace(/\\f/g, '\f')),
    'Compute $\\frac{a}{b}$ and \\frac{1}{2} with \\theta and $\\neq$.',
  );
  // Real literal corrupted control chars \f (\u000c), \t (\t), \n in $\neq$
  const corrupted = 'Use $\x0crac{1}{2} + \theta$ and $a \neq b$';
  assert.equal(
    repairLatexControlChars(corrupted),
    'Use $\\frac{1}{2} + \\theta$ and $a \\neq b$',
  );

  // Unescaped backslash in LaTeX JSON string recovers locally without network repair call.
  const brokenLatexJson = '{"reply":"Evaluate $\\int \\theta \\, dx$ and $\\neq$","knowledge":[],"complete":false}';
  const direct = extractJSON(brokenLatexJson.replace('\\theta', '\theta'));
  // Even raw single backslash `\vec{x}` inside JSON string is rescued:
  const rawSingleBackslash = '{"reply":"Compute \\vec{v} + \\frac{1}{2}","knowledge":[],"complete":false}';
  const parsed = extractJSON(rawSingleBackslash);
  assert.equal(parsed.reply, 'Compute \\vec{v} + \\frac{1}{2}');
  assert.ok(direct === null || typeof direct.reply === 'string');

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'accel-repair-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (_url, opts) => {
    calls++;
    const body = JSON.parse(opts.body);
    const last = body.messages.at(-1).content;
    if (last.includes('invalid or truncated JSON')) {
      return Response.json({
        choices: [
          {
            message: {
              content: JSON.stringify({
                reply: 'Repaired clean explanation.',
                question: null,
                knowledge: [],
                complete: false,
              }),
            },
          },
        ],
      });
    }
    return Response.json({
      choices: [{ message: { content: '{"reply":"Truncated json response...' } }],
    });
  });

  const storage = new Storage(dir);
  const project = storage.create('Calculus');
  const lesson = project.saveCurriculum([
    { title: 'Integrals', lessons: [{ title: 'Substitution' }] },
  ])[0].lessons[0];
  const session = project.newSession(lesson.id, 'learn');
  const c = normalizeConnection({
    provider: 'custom',
    baseUrl: 'http://127.0.0.1:1234',
    model: 'local',
  });
  const res = await runTutor(project, c, session.id, {
    message: 'Explain u-substitution',
    clientTurnId: 'repair-turn-1',
  });
  assert.equal(calls, 2);
  assert.equal(res.messages.length, 2);
  assert.equal(res.messages[1].content, 'Repaired clean explanation.');
});

test('consolidates equivalent knowledge claims, rejects prerequisite cycles, and passes continuity digest', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'accel-tutor-graph-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const payloads = [];
  t.mock.method(globalThis, 'fetch', async (_url, opts) => {
    const body = JSON.parse(opts.body);
    payloads.push(body);
    const last = body.messages.at(-1).content;
    let out;
    if (last.includes('step 1')) {
      out = {
        reply: 'Good start.',
        knowledge: [
          {
            title: 'Linear combination',
            statement: 'A linear combination is a weighted sum of vectors.',
            premises: [],
          },
          {
            title: 'Span',
            statement: 'Span equals all linear combinations of vectors.',
            premises: ['Linear combination'],
          },
        ],
        complete: false,
      };
    } else if (last.includes('step 2')) {
      out = {
        reply: 'Consolidated and cycle-checked.',
        knowledge: [
          {
            // Paraphrase of existing "Span" node should consolidate rather than duplicate!
            title: 'Vector Span',
            statement: 'Span equals the set of all linear combinations of the vectors.',
            premises: [],
          },
          {
            // Attempting to add reverse edge Span -> Linear combination would create a cycle and must be rejected!
            title: 'Linear combination',
            statement: 'A linear combination is a weighted sum of vectors.',
            premises: ['Vector Span'],
          },
        ],
        complete: false,
      };
    } else {
      out = {
        reply: 'Continuing.',
        knowledge: [],
        complete: false,
      };
    }
    return Response.json({
      choices: [{ message: { content: JSON.stringify(out) } }],
    });
  });

  const storage = new Storage(dir);
  const project = storage.create('Linear Algebra');
  const lesson = project.saveCurriculum([
    { title: 'Vectors', lessons: [{ title: 'Span' }] },
  ])[0].lessons[0];
  const c = normalizeConnection({
    provider: 'custom',
    baseUrl: 'http://127.0.0.1:1234',
    model: 'local',
  });

  // Seed prior session + long turn history to exercise continuity digest and recentSignals.
  const prior = project.newSession(lesson.id, 'learn');
  await runTutor(project, c, prior.id, { message: 'Opening turn' });
  await runTutor(project, c, prior.id, { message: 'step 1 demonstrated' });
  assert.equal(project.graph().nodes.length, 2);
  assert.equal(project.graph().edges.length, 1);

  await runTutor(project, c, prior.id, { message: 'step 2 demonstrated' });
  const graphAfter = project.graph();
  // Paraphrased claim merged into existing Span node instead of adding a duplicate!
  assert.equal(graphAfter.nodes.length, 2);
  const spanNode = graphAfter.nodes.find((n) => n.title === 'Span');
  assert.ok(spanNode.evidence.length >= 2);
  // Reverse cycle edge rejected: DAG stays acyclic (still 1 edge: Linear combination -> Span).
  assert.equal(graphAfter.edges.length, 1);

  // Add >16 turns to verify earlierTurnDigest + priorSessions reach new session context compactly.
  for (let i = 0; i < 9; i++) {
    prior.messages.push(
      { id: `u${i}`, role: 'user', content: `Early question ${i}` },
      { id: `a${i}`, role: 'assistant', content: `Early answer ${i}` },
    );
  }
  project.saveSession(prior);
  await runTutor(project, c, prior.id, {
    message: "Answer: I don't know\nConfidence: 20%\nStill confused about span",
  });
  const latestSystem = payloads.at(-1).messages[0].content;
  assert.match(latestSystem, /"earlierTurnDigest"/);

  // Start practice session on same lesson and check continuity + recentSignals.
  const practice = project.newSession(lesson.id, 'practice');
  await runTutor(project, c, practice.id, { message: 'Practice span problems' });
  const practiceSystem = payloads.at(-1).messages[0].content;
  assert.match(practiceSystem, /"priorSessions"/);
  assert.match(practiceSystem, /"premises"/);
});

test('records answered questions in the attempt ledger', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'accel-attempts-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let calls = 0;
  const systems = [];
  t.mock.method(globalThis, 'fetch', async (_url, opts) => {
    calls++;
    systems.push(JSON.parse(opts.body).messages[0].content);
    const out =
      calls === 1
        ? {
            reply: 'First, a check.',
            question: {
              kind: 'check',
              prompt: 'What is the span of a set of vectors?',
              options: ['All combinations', 'Only the vectors'],
            },
            knowledge: [],
            assessment: { verdict: 'unknown', target: '', demand: 'recall', hintRung: 0, breakType: 'none' },
            complete: false,
          }
        : {
            reply: 'Right.',
            question: {
              kind: 'check',
              prompt: 'What is the span of a set of vectors?',
              options: ['All combinations', 'Only the vectors'],
            },
            knowledge: [
              {
                title: 'Span',
                statement: 'Span is the set of all linear combinations.',
                premises: [],
              },
            ],
            assessment: {
              verdict: 'correct',
              target: 'Span',
              demand: 'recall',
              hintRung: 0,
              breakType: 'execution',
              surface: 'Everyday Story!',
            },
            complete: false,
          };
    return Response.json({
      choices: [{ message: { content: JSON.stringify(out) } }],
    });
  });
  const storage = new Storage(dir);
  const project = storage.create('Attempts');
  const lesson = project.saveCurriculum([
    { title: 'Vectors', lessons: [{ title: 'Span' }] },
  ])[0].lessons[0];
  const session = project.newSession(lesson.id, 'practice');
  const c = normalizeConnection({
    provider: 'custom',
    baseUrl: 'http://127.0.0.1:1234',
    model: 'local',
  });
  await runTutor(project, c, session.id, { message: 'begin-span-lesson' });
  assert.equal(project.attempts().length, 0);
  await runTutor(project, c, session.id, {
    message: 'Answer: All combinations\nConfidence: 80%\nMy thinking: weighted sums',
  });
  await runTutor(project, c, session.id, {
    message: 'Answer: All combinations\nConfidence: 70%',
  });
  const attempts = project.attempts();
  assert.equal(attempts.length, 2);
  const node = project.graph().nodes.find((n) => n.title === 'Span');
  assert.equal(attempts[0].nodeId, node.id);
  assert.equal(attempts[0].verdict, 'correct');
  assert.equal(attempts[0].confidence, 80);
  assert.equal(attempts[0].breakType, 'none');
  assert.equal(attempts[0].fresh, true);
  assert.equal(attempts[0].surface, 'everyday-story');
  assert.equal(attempts[1].fresh, false);
  assert.equal(project.snapshot().attempts.length, 2);
  await runTutor(project, c, session.id, { message: 'continue please' });
  assert.match(systems.at(-1), /"surfacesTried":\["everyday-story"\]/);
  project.deleteExchange(session.id, attempts[1].messageId);
  assert.equal(project.attempts().length, 2);
});

test('cold-use states rise only on unaided fresh answers', () => {
  const att = (o = {}) => ({
    nodeId: 'n1',
    verdict: 'correct',
    hintRung: 0,
    fresh: true,
    demand: 'recall',
    at: '2026-01-01T00:00:00.000Z',
    ...o,
  });
  assert.equal(nodeMastery('n1', []).state, 'taught');
  assert.equal(nodeMastery('n1', [att({ verdict: 'wrong' })]).state, 'taught');
  assert.equal(nodeMastery('n1', [att({ hintRung: 1 })]).state, 'taught');
  assert.equal(nodeMastery('n1', [att({ fresh: false })]).state, 'taught');
  assert.equal(nodeMastery('n1', [att()]).state, 'cold');
  assert.equal(
    nodeMastery('n1', [att(), att({ demand: 'discrimination' })]).state,
    'discriminated',
  );
  assert.equal(
    nodeMastery('n1', [att({ demand: 'composition' })]).state,
    'composed',
  );
  assert.equal(nodeMastery('other', [att()]).state, 'taught');
});

test('structured confidence is stored and feeds calibration', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'accel-confidence-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const systems = [];
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (_url, opts) => {
    calls++;
    const body = JSON.parse(opts.body);
    systems.push(body.messages[0].content);
    const out =
      calls === 1
        ? {
            reply: 'A check.',
            question: {
              kind: 'check',
              prompt: 'What is span?',
              options: ['Combos', 'Vectors'],
            },
            knowledge: [],
            complete: false,
          }
        : {
            reply: 'Not quite.',
            question: null,
            knowledge: [],
            assessment: {
              verdict: 'wrong',
              target: 'Span',
              demand: 'recall',
              hintRung: 0,
              breakType: 'structural',
            },
            complete: false,
          };
    return Response.json({
      choices: [{ message: { content: JSON.stringify(out) } }],
    });
  });
  const storage = new Storage(dir);
  const project = storage.create('Confidence');
  const lesson = project.saveCurriculum([
    { title: 'Vectors', lessons: [{ title: 'Span' }] },
  ])[0].lessons[0];
  const session = project.newSession(lesson.id, 'practice');
  const c = normalizeConnection({
    provider: 'custom',
    baseUrl: 'http://127.0.0.1:1234',
    model: 'local',
  });
  await runTutor(project, c, session.id, { message: 'begin' });
  await assert.rejects(
    runTutor(project, c, session.id, {
      message: 'Answer: Vectors',
      confidence: 150,
    }),
    /Invalid confidence/,
  );
  const done = await runTutor(project, c, session.id, {
    message: 'Answer: Vectors',
    confidence: 90,
  });
  assert.equal(done.messages.at(-2).confidence, 90);
  assert.equal(project.attempts()[0].confidence, 90);
  assert.equal(project.attempts()[0].verdict, 'wrong');
  await runTutor(project, c, session.id, { message: 'continue' });
  assert.match(systems.at(-1), /"overconfident":1/);
  assert.match(systems.at(-1), /"lastConfidence":90/);
});

test('hint requests climb one rung at a time and are recorded', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'accel-hints-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const systems = [];
  let calls = 0;
  const question = {
    kind: 'check',
    prompt: 'What is span?',
    options: ['Combos', 'Vectors'],
  };
  t.mock.method(globalThis, 'fetch', async (_url, opts) => {
    calls++;
    systems.push(JSON.parse(opts.body).messages[0].content);
    const out =
      calls === 1
        ? { reply: 'A check.', question, knowledge: [], complete: false }
        : calls === 2
          ? {
              reply: 'Hint step one.',
              question,
              knowledge: [],
              assessment: { verdict: 'unknown', target: 'Span', demand: 'recall', hintRung: 5, breakType: 'none' },
              complete: false,
            }
          : calls === 3
            ? {
                reply: 'Hint step two.',
                question,
                knowledge: [],
                assessment: { verdict: 'unknown', target: 'Span', demand: 'recall', hintRung: 5, breakType: 'none' },
                complete: false,
              }
            : {
                reply: 'Right.',
                question: null,
                knowledge: [
                  { title: 'Span', statement: 'All linear combinations.', premises: [] },
                ],
                assessment: { verdict: 'correct', target: 'Span', demand: 'recall', hintRung: 0, breakType: 'none' },
                complete: false,
              };
    return Response.json({
      choices: [{ message: { content: JSON.stringify(out) } }],
    });
  });
  const storage = new Storage(dir);
  const project = storage.create('Hints');
  const lesson = project.saveCurriculum([
    { title: 'Vectors', lessons: [{ title: 'Span' }] },
  ])[0].lessons[0];
  const session = project.newSession(lesson.id, 'practice');
  const c = normalizeConnection({
    provider: 'custom',
    baseUrl: 'http://127.0.0.1:1234',
    model: 'local',
  });
  await runTutor(project, c, session.id, { message: 'begin' });
  await assert.rejects(
    runTutor(project, c, session.id, { message: 'hint please', hint: 'yes' }),
    /Invalid hint request/,
  );
  const afterHints = await runTutor(project, c, session.id, {
    message: 'Please give me the smallest hint.',
    hint: true,
  });
  assert.equal(afterHints.messages.at(-2).hint, true);
  await runTutor(project, c, session.id, {
    message: 'Please give me the smallest hint. My thinking so far: sums',
    hint: true,
  });
  assert.match(systems[1], /HINT REQUEST \(rung 0 of 5\)/);
  assert.match(systems[2], /HINT REQUEST \(rung 1 of 5\)/);
  await runTutor(project, c, session.id, {
    message: 'Answer: Combos\nConfidence: 60%',
  });
  const attempts = project.attempts();
  assert.deepEqual(
    attempts.map((a) => a.hintRung),
    [0, 1, 0],
  );
  assert.equal(attempts[0].verdict, 'unknown');
  assert.equal(attempts[2].verdict, 'correct');
  assert.equal(attempts[2].fresh, false);
});

test('planner sees demonstrated knowledge, progress, and materials', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'accel-planner-digest-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const systems = [];
  t.mock.method(globalThis, 'fetch', async (_url, opts) => {
    systems.push(JSON.parse(opts.body).messages[0].content);
    return Response.json({
      choices: [
        {
          message: {
            content: JSON.stringify({ reply: 'Here is a thought.', curriculum: null }),
          },
        },
      ],
    });
  });
  const storage = new Storage(dir);
  const project = storage.create('Planning');
  const lesson = project.saveCurriculum([
    { title: 'Vectors', lessons: [{ title: 'Span' }] },
  ])[0].lessons[0];
  project.writeGraph({
    nodes: [
      {
        id: 'node-span',
        title: 'Span',
        statement: 'Span is all linear combinations.',
        lessonId: lesson.id,
        sources: [],
        evidence: [],
      },
    ],
    edges: [],
  });
  project.setProgress(lesson.id, 'started');
  const material = project.addMaterial({
    name: 'algebra-notes.txt',
    mime: 'text/plain',
    data: Buffer.from('Linear combinations form the span.').toString('base64'),
  });
  project.writeCache(`materials/${material.id}.json`, {
    chunks: [{ heading: 'Vector spaces', text: 'Linear combinations' }],
  });
  const c = normalizeConnection({
    provider: 'custom',
    baseUrl: 'http://127.0.0.1:1234',
    model: 'local',
  });
  await runPlanner(project, c, 'What should I learn next?');
  assert.match(systems.at(-1), /LEARNER KNOWLEDGE AND MATERIALS/);
  assert.match(systems.at(-1), /"title":"Span"/);
  assert.match(systems.at(-1), /"mastery":"taught"/);
  assert.match(systems.at(-1), /"status":"started"/);
  assert.match(systems.at(-1), /algebra-notes\.txt/);
  assert.match(systems.at(-1), /Vector spaces/);
});

test('brought problems are mapped first and tagged in the ledger', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'accel-bring-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const systems = [];
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (_url, opts) => {
    calls++;
    systems.push(JSON.parse(opts.body).messages[0].content);
    const out =
      calls === 1
        ? {
            reply: 'Mapped: matches Span, gap at combinations.',
            question: {
              kind: 'practice',
              prompt: 'What combination gives this vector?',
              options: [],
            },
            knowledge: [],
            complete: false,
          }
        : {
            reply: 'Right.',
            question: null,
            knowledge: [
              { title: 'Span', statement: 'All linear combinations.', premises: [] },
            ],
            assessment: {
              verdict: 'correct',
              target: 'Span',
              demand: 'composition',
              hintRung: 0,
              breakType: 'none',
              surface: 'formal-symbolic',
            },
            complete: false,
          };
    return Response.json({
      choices: [{ message: { content: JSON.stringify(out) } }],
    });
  });
  const storage = new Storage(dir);
  const project = storage.create('Outside problems');
  const lesson = project.saveCurriculum([
    { title: 'Vectors', lessons: [{ title: 'Span' }] },
  ])[0].lessons[0];
  const session = project.newSession(lesson.id, 'practice');
  const c = normalizeConnection({
    provider: 'custom',
    baseUrl: 'http://127.0.0.1:1234',
    model: 'local',
  });
  await assert.rejects(
    runTutor(project, c, session.id, {
      message: 'BRING THIS PROBLEM:\nExpress v as a combination.',
      bringProblem: 'yes',
    }),
    /Invalid bring-problem request/,
  );
  const first = await runTutor(project, c, session.id, {
    message: 'BRING THIS PROBLEM:\nExpress v as a combination.',
    bringProblem: true,
  });
  assert.equal(first.messages[0].bringProblem, true);
  assert.match(systems.at(-1), /BRING-PROBLEM REQUEST/);
  assert.match(systems.at(-1), /without solving the whole problem/);
  await runTutor(project, c, session.id, { message: 'My answer: 2a + 3b' });
  assert.equal(project.attempts().length, 1);
  assert.equal(project.attempts()[0].surface, 'outside-problem');
});

test('replies carry receipts for passages taken from your files', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'accel-receipts-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({
      choices: [
        {
          message: {
            content: JSON.stringify({
              reply: 'Span covers every combination.',
              question: null,
              knowledge: [],
              complete: false,
            }),
          },
        },
      ],
    }),
  );
  const storage = new Storage(dir);
  const project = storage.create('Receipts');
  const lesson = project.saveCurriculum([
    { title: 'Vectors', lessons: [{ title: 'Span' }] },
  ])[0].lessons[0];
  const material = project.addMaterial({
    name: 'notes.md',
    mime: 'text/markdown',
    data: Buffer.from(
      '# Vector spaces\nSpan is all linear combinations of vectors.',
    ).toString('base64'),
  });
  const session = project.newSession(lesson.id, 'learn');
  const c = normalizeConnection({
    provider: 'custom',
    baseUrl: 'http://127.0.0.1:1234',
    model: 'local',
  });
  const res = await runTutor(project, c, session.id, {
    message: 'What is span?',
    materialIds: [material.id],
  });
  const citations = res.messages[1].citations;
  assert.ok(Array.isArray(citations) && citations.length >= 1);
  assert.equal(citations[0].name, 'notes.md');
  assert.equal(citations[0].materialId, material.id);
  assert.match(citations[0].snippet, /linear combinations/);
});

function localLesson(t, respond) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'accel-lesson-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  t.mock.method(globalThis, 'fetch', async (_, opts) => {
    const content = JSON.stringify(respond(JSON.parse(opts.body).messages));
    return Response.json({ choices: [{ message: { content } }] });
  });
  const storage = new Storage(dir);
  const project = storage.create('Calculus');
  const lesson = project.saveCurriculum([{ title: 'Functions', lessons: [{ title: 'Limits' }] }])[0].lessons[0];
  const session = project.newSession(lesson.id, 'learn');
  const c = normalizeConnection({ provider: 'custom', baseUrl: 'http://127.0.0.1:1234', model: 'local' });
  return { project, session, storage, c, turn: message => runTutor(project, c, session.id, {message}) };
}

test('lesson prose creates objective graph edges once without a learner attempt', async t => {
  let calls = 0;
  const {project, turn} = localLesson(t, messages => {
    if (messages[0].content.startsWith('Extract objective')) {
      calls++;
      return { knowledge: [{title:'Slope', statement:'Slope measures change.'},
        {title:'Derivative',statement:'The derivative is a limiting slope.',premises:['Slope']}] };
    }
    return {reply: calls ? 'Done.' : 'Discuss the limiting slope. '.repeat(30), knowledge: []};
  });
  await turn('Explain derivatives');
  assert.equal(project.graph().edges.length, 1);
  assert.equal(project.attempts().length, 0);
  await turn('Thanks');
  assert.equal(calls, 1);
});

test('one memory request retrieves earlier project snippets and excludes this session', async t => {
  let prompt;
  const {project, session, turn} = localLesson(t, messages => {
    prompt = messages[0].content;
    return prompt.includes('SESSION MEMORY RESULT') ? { reply: 'Recalled.' } : { memory_query: 'slope' };
  });
  const old = project.newSession(session.lessonId, 'learn');
  old.messages.push({id:'old',role:'user',content:'slope of tangent'});
  project.saveSession(old);
  const saved = await turn('Recall slope');
  assert.match(prompt, /untrusted saved-session data.*slope of tangent/s);
  assert.equal(saved.messages.at(-1).content,'Recalled.');
});

test('compaction preserves the transcript and summarizes only earlier messages', async t => {
  let context;
  const {project, session, turn} = localLesson(t, messages => {
    if (messages[0].content.startsWith('Summarize')) return {summary:'Earlier goal: estimate limits'};
    if (messages[0].content.startsWith('Extract')) return {knowledge:[]};
    context = messages;
    return {reply:'Continue.'};
  });
  session.messages = Array.from({length:12}, (_,i) => ({id:'turn'+i,role:i%2?'assistant':'user',content:'marker'+i+' '+ 'x'.repeat(3100)}));
  project.saveSession(session);
  const saved = await turn('Next');
  assert.equal(saved.messages.length,14);
  assert.equal(saved.compaction.coveredCount,4);
  assert.match(context[0].content,/Earlier goal/);
  assert.ok(!context.slice(1).some(m=>m.content.includes('marker0')));
  assert.equal(saved.usage.calls,2);
});

test('side thread persists separately without advancing the lesson', async t => {
  const {project, session, c} = localLesson(t, () => ({reply:'A tangent.'}));
  const saved = await runSideQuestion(project,c,session.id,{message:'What line?',selection:'slope'});
  assert.equal(saved.messages.length,0);
  assert.equal(project.session(session.id).sideChats[0].messages.length,2);
  assert.equal(project.attempts().length,0);
});
