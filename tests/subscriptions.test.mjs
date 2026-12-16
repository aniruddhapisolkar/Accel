import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { Storage, CATEGORIES } from '../server/storage.mjs';
import { subscription, authorize } from '../server/subscriptions.mjs';
import {
  connect,
  generate,
  getConnections,
  selectedConnection,
} from '../server/models.mjs';

test('device sign-in, pending, refresh, Responses stream, redaction and disconnect', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'accel-device-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const storage = new Storage(dir);
  const token =
    'access.' +
    Buffer.from(
      JSON.stringify({
        'https://api.openai.com/auth': { chatgpt_account_id: 'account' },
      }),
    ).toString('base64url') +
    '.secret';
  let polls = 0,
    refreshes = 0;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url.endsWith('/usercode'))
      return Response.json({
        device_auth_id: 'device-private',
        user_code: 'ABC',
        interval: '2',
      });
    if (url.endsWith('/deviceauth/token'))
      return ++polls === 1
        ? new Response('', { status: 403 })
        : Response.json({
            authorization_code: 'auth',
            code_verifier: 'verifier',
          });
    if (url.endsWith('/oauth/token')) {
      if (options.body.get('grant_type') === 'refresh_token') refreshes++;
      return Response.json({
        access_token: token,
        refresh_token: 'private-refresh',
        expires_in: refreshes ? 3600 : 1,
      });
    }
    assert.equal(url, 'https://chatgpt.com/backend-api/codex/responses');
    assert.equal(options.headers['chatgpt-account-id'], 'account');
    const payload = JSON.parse(options.body);
    assert.equal(payload.store, false);
    assert.equal(payload.input[0].role, 'developer');
    assert.ok(!options.body.includes(token));
    return new Response(
      'data: {"type":"response.output_text.delta","delta":"OK"}\n\ndata: {"type":"response.completed"}\n\n',
      { headers: { 'content-type': 'text/event-stream' } },
    );
  });
  const start = await subscription(storage, 'chatgpt', 'login');
  assert.ok(!JSON.stringify(start).includes('device-private'));
  const poll = () =>
    subscription(storage, 'chatgpt', 'status', start.attemptId);
  assert.equal((await poll()).pending, true);
  assert.equal((await poll()).connected, true);
  await connect(storage, { provider: 'chatgpt', model: 'gpt-5.4' });
  assert.equal(refreshes, 1);
  const c = selectedConnection(storage);
  assert.equal(c.apiKey, '');
  assert.equal(
    await generate(await authorize(storage, c), 'test', [
      { role: 'user', content: 'reply' },
    ]),
    'OK',
  );
  const archive = storage.create('Private').export(CATEGORIES);
  const exposed = JSON.stringify([
    getConnections(storage),
    await subscription(storage, 'chatgpt', 'status'),
    ...archive.files.map((f) => Buffer.from(f.data, 'base64').toString()),
  ]);
  assert.ok(!exposed.includes(token) && !exposed.includes('private-refresh'));
  await subscription(storage, 'chatgpt', 'disconnect');
  await assert.rejects(authorize(storage, c), /Sign in/);
});

test('Copilot and Grok use provider-specific credentials and support cancellation', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'accel-oauth-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const storage = new Storage(dir);
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (url.includes('copilot_internal'))
      return Response.json({
        token: 'proxy-ep=proxy.business.githubcopilot.com;secret',
        expires_at: Date.now() / 1000 + 3600,
      });
    if (url.endsWith('token'))
      return Response.json({
        access_token: 'oauth',
        refresh_token: 'refresh',
        expires_in: 3600,
      });
    return Response.json({
      device_code: 'dev',
      user_code: 'code',
      verification_uri: 'https://auth.x.ai/activate',
    });
  });
  for (const provider of ['copilot', 'grok']) {
    const login = () => subscription(storage, provider, 'login');
    const poll = (id) => subscription(storage, provider, 'status', id);
    const a = await login();
    await subscription(storage, provider, 'cancel');
    await assert.rejects(poll(a.attemptId));
    assert.equal((await poll((await login()).attemptId)).connected, true);
    const c = await authorize(storage, { provider });
    assert.equal(
      c.baseUrl,
      provider === 'copilot'
        ? 'https://api.business.githubcopilot.com'
        : 'https://api.x.ai/v1',
    );
  }
});
