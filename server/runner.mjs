import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AppError } from './storage.mjs';

export async function runCode({ language, code, tests = '' }, signal) {
  if (
    !['python', 'javascript'].includes(language) ||
    typeof code !== 'string' ||
    code.length > 40000 ||
    typeof tests !== 'string' ||
    tests.length > 8000
  )
    throw new AppError('Invalid code or language.');
  const cwd = await mkdtemp(join(tmpdir(), 'accel-run-'));
  try {
    const python = language === 'python';
    const file = python ? 'main.py' : 'main.mjs';
    await writeFile(join(cwd, file), code + '\n' + tests);
    signal?.throwIfAborted();
    return await new Promise((resolve, reject) => {
      const child = spawn(python ? 'python3' : process.execPath, [file], {
        cwd,
        env: { PATH: process.env.PATH },
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: process.platform !== 'win32',
      });
      const output = { stdout: [], stderr: [] };
      let remaining = 20480,
        timedOut = false,
        truncated = false;
      const stop = () => {
        if (!child.pid) return;
        try {
          if (process.platform === 'win32') child.kill('SIGKILL');
          else process.kill(-child.pid, 'SIGKILL');
        } catch {
          /* already exited */
        }
      };
      const timer = setTimeout(() => {
        timedOut = true;
        stop();
      }, 5000);
      signal?.addEventListener('abort', stop);
      for (const stream of Object.keys(output)) {
        child[stream].on('data', (chunk) => {
          output[stream].push(chunk.subarray(0, remaining));
          remaining = Math.max(0, remaining - chunk.length);
          if (!remaining) {
            truncated = true;
            stop();
          }
        });
      }
      child.once('error', () =>
        reject(new AppError('Could not start the local runtime.')),
      );
      child.once('close', (exitCode) => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', stop);
        resolve({
          language,
          exitCode,
          timedOut,
          truncated,
          ok: exitCode === 0 && !timedOut && !truncated,
          stdout: Buffer.concat(output.stdout).toString(),
          stderr: Buffer.concat(output.stderr).toString(),
        });
      });
    });
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}
