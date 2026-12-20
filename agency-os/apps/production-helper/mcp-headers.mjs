#!/usr/bin/env node
// node mcp-headers.mjs <tenantId>
// Claude Code runs this when it connects to the agency-os MCP server (its `headersHelper`, ADR
// 0069) and sends what it prints as HTTP headers. It reads the workspace's key from the Keychain,
// where install.mjs put it, so the key never sits in a file, on a command line or in Claude's
// environment. Nothing else is printed: no key reaches a log.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { keychainToken } from './helper.mjs';
import { isUuid } from './lib.mjs';

/** The headers for one workspace, as the JSON object Claude Code expects. */
export function headers(tenantId, read = keychainToken) {
  if (!isUuid(tenantId)) throw new Error('usage: mcp-headers.mjs <tenantId>');
  return JSON.stringify({ Authorization: `Helper ${read(tenantId)}` });
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.stdout.write(headers(process.argv[2]));
  } catch (e) {
    // The reason only, never a key: Claude Code shows this when it cannot connect.
    process.stderr.write(`${e.message}\n`);
    process.exit(1);
  }
}
