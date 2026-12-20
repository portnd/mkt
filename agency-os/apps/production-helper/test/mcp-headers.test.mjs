import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { headers } from '../mcp-headers.mjs';

const T = '01938f3e-0000-7000-8000-000000000001';
const KEY = 'k'.repeat(43);

test('prints the workspace key as the Authorization header Claude Code sends (ADR 0069)', () => {
  const asked = [];
  const read = (tenantId) => {
    asked.push(tenantId);
    return KEY;
  };
  assert.deepEqual(JSON.parse(headers(T, read)), { Authorization: `Helper ${KEY}` });
  assert.deepEqual(asked, [T]);
});

test('refuses anything but a workspace id, before it reads the Keychain', () => {
  for (const bad of [undefined, '', 'x', `${T} extra`, '../../etc/passwd']) {
    assert.throws(
      () =>
        headers(bad, () => {
          throw new Error('read');
        }),
      /usage/,
    );
  }
});

test('says why it failed on stderr, and prints no key', () => {
  const script = fileURLToPath(new URL('../mcp-headers.mjs', import.meta.url));
  let failed;
  try {
    execFileSync(process.execPath, [script, 'not-a-tenant'], { stdio: 'pipe' });
  } catch (e) {
    failed = e;
  }
  assert.equal(failed?.status, 1);
  assert.equal(failed.stdout.toString(), '');
  assert.match(failed.stderr.toString(), /usage/);
});
