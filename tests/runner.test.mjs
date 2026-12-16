import test from 'node:test';
import assert from 'node:assert/strict';
import { runCode } from '../server/runner.mjs';

test('local exercises support both runtimes and cap runaway programs', async () => {
  for (const [language, code] of [
    ['python', 'print(42)'],
    ['javascript', 'console.log(42)'],
  ]) {
    assert.equal((await runCode({ language, code })).stdout, '42\n');
    assert.equal(
      (await runCode({ language, code, tests: 'invalid(' })).ok,
      false,
    );
  }
  await assert.rejects(runCode({ language: 'bash', code: 'true' }));
  assert.equal(
    (await runCode({ language: 'python', code: 'print("x"*50000)' })).truncated,
    true,
  );
  assert.equal(
    (await runCode({ language: 'javascript', code: 'while(true){}' })).timedOut,
    true,
  );
});
