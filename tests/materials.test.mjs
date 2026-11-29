import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { normalizeConnection } from '../server/models.mjs';
import { Storage } from '../server/storage.mjs';
import { runTutor } from '../server/tutor.mjs';

function pdf(statement) {
  return Buffer.from(
    `%PDF-1.4\n1 0 obj\n<< /Length 80 >>\nstream\nBT /F1 12 Tf (${statement}) Tj ET\nendstream\nendobj\n%%EOF\n`,
  ).toString('base64');
}

test('a selected PDF reaches every provider in a form it accepts', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'minilearn-materials-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const bodies = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    bodies.push(JSON.parse(options.body));
    return Response.json({
      choices: [
        {
          message: {
            content: JSON.stringify({ reply: 'Read it.', knowledge: [] }),
          },
        },
      ],
    });
  });

  const storage = new Storage(dir);
  const project = storage.create('Biology');
  const lesson = project.saveCurriculum([
    { title: 'Cells', lessons: [{ title: 'Membranes' }] },
  ])[0].lessons[0];
  const session = project.newSession(lesson.id, 'learn');
  const material = project.addMaterial({
    name: 'membranes.pdf',
    mime: 'application/pdf',
    data: pdf('Cell membranes are selectively permeable barriers'),
  });

  // OpenCode and OpenAI-compatible servers cannot receive PDF documents, so the
  // text is extracted locally instead of the provider rejecting the request.
  const local = normalizeConnection({
    provider: 'custom',
    baseUrl: 'http://127.0.0.1:1234',
    model: 'local',
  });
  await runTutor(project, local, session.id, {
    message: 'What does the document say?',
    materialIds: [material.id],
  });
  const system = bodies.at(-1).messages[0].content;
  assert.match(system, /Cell membranes are selectively permeable barriers/);
  assert.match(system, /extracted locally/);
  assert.equal(
    bodies.at(-1).messages.at(-1).content,
    'What does the document say?',
  );

  // A provider that accepts PDFs receives the document itself.
  const openai = normalizeConnection({
    provider: 'openai',
    apiKey: 'key',
    model: 'gpt',
  });
  await runTutor(project, openai, session.id, {
    message: 'And now?',
    materialIds: [material.id],
  });
  const parts = bodies.at(-1).messages.at(-1).content;
  assert.equal(parts[1].type, 'file');
  assert.equal(parts[1].file.filename, 'membranes.pdf');
  assert.match(parts[1].file.file_data, /^data:application\/pdf;base64,/);
});

test('a scanned PDF explains which model can read it instead of failing at the provider', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'minilearn-scanned-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ choices: [{ message: { content: '{"reply":"ok"}' } }] }),
  );
  const storage = new Storage(dir);
  const project = storage.create('Biology');
  const lesson = project.saveCurriculum([
    { title: 'Cells', lessons: [{ title: 'Membranes' }] },
  ])[0].lessons[0];
  const session = project.newSession(lesson.id, 'learn');
  const material = project.addMaterial({
    name: 'scan.pdf',
    mime: 'application/pdf',
    data: pdf(''),
  });
  const local = normalizeConnection({
    provider: 'custom',
    baseUrl: 'http://127.0.0.1:1234',
    model: 'local',
  });
  await assert.rejects(
    () =>
      runTutor(project, local, session.id, {
        message: 'Read this',
        materialIds: [material.id],
      }),
    (error) => {
      assert.equal(error.status, 400);
      assert.match(error.message, /no extractable text/);
      assert.match(error.message, /Gemini/);
      return true;
    },
  );
});
