import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AppError } from './storage.mjs';

const fail = () =>
  new AppError(
    'Local model failed. Check the CLI installation and sign-in.',
    502,
  );

async function claude(child, lines, system, prompt) {
  child.stdin.end(system + '\n\nConversation (JSON):\n' + prompt);
  const result = [];
  for await (const line of lines) result.push(line);
  const data = JSON.parse(result.join('\n'));
  const text = data.result || data.text;
  if (data.is_error || typeof text !== 'string' || !text.trim()) throw fail();
  return text.trim();
}

async function antigravity(child, lines, cwd, system, prompt) {
  const send = (data) =>
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...data }) + '\n');
  send({
    id: 1,
    method: 'initialize',
    params: {
      protocolVersion: 1,
      clientCapabilities: {},
      clientInfo: { name: 'Accel', version: '0.2.0' },
    },
  });
  let sessionId,
    answer = '',
    stage = 1;
  for await (const line of lines) {
    const msg = JSON.parse(line);
    if (msg.method) {
      if (msg.id != null) {
        send(
          msg.method === 'session/request_permission'
            ? { id: msg.id, result: { outcome: { outcome: 'cancelled' } } }
            : { id: msg.id, error: { code: -32601, message: 'Unsupported' } },
        );
      } else if (
        msg.method === 'session/update' &&
        sessionId &&
        sessionId === msg.params?.sessionId
      ) {
        const update = msg.params.update;
        if (
          update.sessionUpdate === 'agent_message_chunk' &&
          update.content?.type === 'text'
        )
          answer += update.content.text;
      }
      continue;
    }
    if (msg.error || msg.id !== stage) throw fail();
    if (stage === 1) {
      send({
        id: ++stage,
        method: 'session/new',
        params: {
          cwd,
          mcpServers: [],
          _meta: { antigravity: { systemPrompt: { append: system } } },
        },
      });
    } else if (stage === 2) {
      sessionId = msg.result?.sessionId;
      if (!sessionId) throw fail();
      send({
        id: ++stage,
        method: 'session/prompt',
        params: { sessionId, prompt: [{ type: 'text', text: prompt }] },
      });
    } else if (answer.trim()) return answer.trim();
    else throw fail();
  }
  throw fail();
}

async function* boundedLines(stream) {
  let size = 0,
    pending = '';
  for await (const chunk of stream.setEncoding('utf8')) {
    size += Buffer.byteLength(chunk);
    if (size > 4194304) throw fail();
    const lines = (pending + chunk).split('\n');
    pending = lines.pop();
    for (const line of lines) if (line.trim()) yield line;
  }
  if (pending.trim()) yield pending;
}

export async function localModel(connection, system, messages, signal) {
  if (messages.some((m) => m.attachments?.length))
    throw new AppError('The local CLI requires text-only input.');
  const prompt = JSON.stringify(
    messages.map(({ role, content }) => ({ role, content })),
  );
  const cwd = await mkdtemp(join(tmpdir(), 'accel-cli-'));
  const env = { AGY_CLI_DISABLE_AUTO_UPDATE: 'true' };
  for (const k of [
    'HOME',
    'PATH',
    'USER',
    'TMPDIR',
    'LANG',
    'SystemRoot',
    'APPDATA',
    'USERPROFILE',
  ])
    if (process.env[k]) env[k] = process.env[k];
  env.PATH = [
    env.PATH,
    join(env.HOME || cwd, '.local/bin'),
    '/opt/homebrew/bin',
    '/usr/local/bin',
  ].join(process.platform === 'win32' ? ';' : ':');
  const useClaude = connection.provider === 'claude-code';
  const binary = useClaude
    ? process.env.ACCEL_CLAUDE_PATH || 'claude'
    : process.env.ACCEL_AGY_PATH || 'agy';
  const args = useClaude
    ? [
        '-p',
        '--output-format',
        'json',
        '--no-session-persistence',
        '--disable-slash-commands',
        '--tools',
        '',
        '--strict-mcp-config',
        '--setting-sources',
        '',
        '--model',
        connection.model,
      ]
    : [
        'acp',
        '--stdio',
        '--include-default-customizations=false',
        '--sandbox',
        '--process-per-session',
      ];
  const deadline = AbortSignal.timeout(180000);
  const stop = signal ? AbortSignal.any([deadline, signal]) : deadline;
  let child;
  const kill = () => {
    if (child?.pid) child.kill('SIGKILL');
  };
  try {
    stop.throwIfAborted();
    child = spawn(binary, args, {
      cwd,
      env,
      stdio: ['pipe', 'pipe', 'ignore'],
    });
    stop.addEventListener('abort', kill, { once: true });
    child.stdin.on('error', kill);
    const error = new Promise((_, reject) =>
      child.once('error', () => reject(fail())),
    );
    const lines = boundedLines(child.stdout);
    const task = useClaude
      ? claude(child, lines, system, prompt)
      : antigravity(child, lines, cwd, system, prompt);
    return await Promise.race([error, task]);
  } catch {
    if (signal?.aborted) throw new AppError('Cancelled.', 499);
    throw fail();
  } finally {
    stop.removeEventListener('abort', kill);
    kill();
    await rm(cwd, { recursive: true, force: true });
  }
}
