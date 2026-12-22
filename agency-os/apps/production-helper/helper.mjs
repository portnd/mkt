#!/usr/bin/env node
// node helper.mjs [helper.json]
// Waits for production orders and starts Claude Code on each the moment it is ordered (ADR 0066).
// macOS starts it at login (install.mjs). Waiting is a plain HTTP request the server holds open,
// so it spends no tokens; only an order starts Claude. Claude takes and reports the order through
// the agency-os MCP server, signed in with the same key (ADR 0069): only its workspace, only what
// an order needs, for the person who connected the computer, until the key is revoked.
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  backoff,
  BUSY_WAIT_MS,
  choose,
  claudeArgs,
  findClaude,
  freeGb,
  JOB_LIMIT_MS,
  KEYCHAIN_SERVICE,
  parseConfig,
  PROGRESS_EVERY_MS,
  progressBody,
  prune,
  supportDir,
  TOKEN,
  trouble,
  holdLock,
} from './lib.mjs';

const log = (...a) => console.log(new Date().toISOString(), ...a);
const sleep = (ms, signal) =>
  new Promise((r) => {
    const t = setTimeout(r, ms);
    signal?.addEventListener('abort', () => (clearTimeout(t), r()), { once: true });
  });

/** The workspace's token from the login Keychain; never logged, never handed to Claude. */
export function keychainToken(tenantId, run = execFileSync) {
  const token = run(
    'security',
    ['find-generic-password', '-s', KEYCHAIN_SERVICE, '-a', tenantId, '-w'],
    {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    },
  ).trim();
  if (!TOKEN.test(token)) throw new Error(`no helper token in the Keychain for ${tenantId}`);
  return token;
}

/** One long poll: the server answers at once when an order waits, else after about 25 s. */
export async function wait(apiUrl, token, body, signal, fetchImpl = fetch) {
  const res = await fetchImpl(`${apiUrl}/v1/public/production-helper/wait`, {
    method: 'POST',
    headers: { authorization: `Helper ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.any([signal, AbortSignal.timeout(60_000)].filter(Boolean)),
  });
  if (res.status === 401)
    throw Object.assign(new Error('the server refused the helper token'), { refused: true });
  if (res.status === 429) throw Object.assign(new Error('too many calls'), { slow: true });
  if (!res.ok) throw new Error(`the server answered ${res.status}`);
  const { jobs } = await res.json();
  return Array.isArray(jobs) ? jobs : [];
}

/**
 * Says that Claude still runs on an order, so the console shows it is not stuck and the order stays
 * Claude's. The server writes the words; the helper sends none. Answers `early` while Claude has
 * not taken the order yet, and `gone` when it is no longer this try's or closed (409), not found
 * (404) or the key was refused (401): then the helper stops.
 */
export async function progress(apiUrl, token, job, body, fetchImpl = fetch) {
  const res = await fetchImpl(
    `${apiUrl}/v1/public/production-helper/jobs/${encodeURIComponent(job.id)}/progress`,
    {
      method: 'POST',
      headers: { authorization: `Helper ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    },
  );
  if (res.status === 409) {
    const reason = await res.json().then(
      (b) => b?.details?.reason,
      () => undefined,
    );
    return reason === 'not_taken' ? 'early' : 'gone';
  }
  if (res.status === 401 || res.status === 404) return 'gone';
  if (!res.ok) throw new Error(`the server answered ${res.status}`);
  return (await res.json())?.added === true ? 'added' : 'kept';
}

/** Runs the helper until `signal` aborts. Returns the map of running orders (for tests). */
export function start(config, deps = {}) {
  const {
    token = keychainToken,
    claude = config.claude ?? findClaude(),
    fetchImpl = fetch,
    free = () => freeGb(config.jobsDir),
    signal,
    spawnImpl = spawn,
    limitMs = JOB_LIMIT_MS,
    progressEveryMs = PROGRESS_EVERY_MS,
  } = deps;
  if (!claude) throw new Error('Claude Code is not on this computer: open the Claude app once');
  fs.mkdirSync(config.jobsDir, { recursive: true });
  fs.mkdirSync(config.logDir, { recursive: true });
  // two helpers on one key share its call budget and could start the same order twice (19 Dec 2026)
  if (!holdLock(config.jobsDir, deps.pid))
    throw new Error(`another helper already runs on this computer (${config.jobsDir}/helper.pid)`);
  prune(config.jobsDir, 1);
  prune(config.logDir, 14);
  /**
   * Makes the folders again when something cleared them. They are in Caches and Logs, which
   * clean-ups empty: once the helper then failed every poll for 21 hours, and no order started
   * (21 Dec 2026).
   */
  const keepFolders = () => {
    if (!fs.existsSync(config.jobsDir)) {
      fs.mkdirSync(config.jobsDir, { recursive: true });
      holdLock(config.jobsDir, deps.pid);
      log(`made ${config.jobsDir} again: something had removed it`);
    }
    fs.mkdirSync(config.logDir, { recursive: true });
  };
  const running = new Map();
  // orders Claude ended on, and when: not started again for a while (lib.mjs RETRY_MS)
  const ended = new Map();

  /** Every `progressEveryMs` while Claude runs, until the server says the order is not its. */
  const keepSaying = (job, secret) => {
    const body = progressBody(job);
    if (body === undefined) return undefined;
    const beat = setInterval(() => {
      progress(config.apiUrl, secret, job, body, fetchImpl).then(
        (said) => {
          if (said === 'gone') clearInterval(beat);
          else if (said === 'added') log(`said Claude still works on ${job.id}`);
        },
        (e) => log(`could not say Claude still works on ${job.id}: ${e.message}`),
      );
    }, progressEveryMs);
    return beat;
  };

  const launch = (job, tenant, secret) => {
    const dir = path.join(config.jobsDir, job.id);
    fs.mkdirSync(dir, { recursive: true });
    const out = fs.openSync(path.join(config.logDir, `${job.id}.log`), 'a');
    // Claude gets the environment of a login session minus anything of ours.
    const child = spawnImpl(claude, claudeArgs(job, config, tenant.tenantId), {
      cwd: dir,
      stdio: ['ignore', out, out],
      env: { ...process.env, AGENCY_HELPER: '1' },
    });
    fs.closeSync(out);
    const stop = setTimeout(() => child.kill('SIGTERM'), limitMs);
    const beat = keepSaying(job, secret);
    running.set(job.id, child);
    log(`started Claude on ${job.kind} ${job.id} (${tenant.name}), ${running.size} running`);
    child.on('exit', (code) => {
      clearTimeout(stop);
      clearInterval(beat);
      running.delete(job.id);
      ended.set(job.id, Date.now());
      if (code !== 0) {
        let head = '';
        try {
          head = fs.readFileSync(path.join(config.logDir, `${job.id}.log`), 'utf8').slice(-4000);
        } catch {}
        const why = trouble(head);
        if (why) log(`Claude could not work on ${job.id}: ${why}`);
      }
      // the files it handed in are on the server; the folder is only scratch (19 Dec 2026: old
      // folders filled the disk)
      fs.rmSync(dir, { recursive: true, force: true });
      log(`Claude ended on ${job.id} with ${code}, ${running.size} running`);
    });
    child.on('error', (e) => log(`Claude did not start on ${job.id}: ${e.message}`));
  };

  const loop = async (tenant) => {
    let failures = 0,
      secret;
    while (!signal?.aborted) {
      try {
        secret ??= token(tenant.tenantId);
        keepFolders();
        const gb = free();
        const jobs = await wait(
          config.apiUrl,
          secret,
          { running: running.size, diskFreeGb: Math.round(gb * 10) / 10 },
          signal,
          fetchImpl,
        );
        failures = 0;
        const now = choose(jobs, running, { maxJobs: config.maxJobs, freeGb: gb, ended });
        for (const job of now) launch(job, tenant, secret);
        // orders wait but none can start (cap or disk): ask again in a while, not at once
        if (jobs.length > 0 && now.length === 0) await sleep(BUSY_WAIT_MS, signal);
      } catch (e) {
        if (signal?.aborted) break;
        failures++;
        if (e.refused) secret = undefined;
        const s = e.refused ? 300 : backoff(failures);
        log(`${tenant.name}: ${e.message}; trying again in ${s} s`);
        await sleep(s * 1000, signal);
      }
    }
  };

  const done = Promise.all(config.tenants.map(loop));
  return { running, done };
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const file = process.argv[2] ?? path.join(supportDir(), 'helper.json');
  const config = parseConfig(fs.readFileSync(file, 'utf8'));
  const stop = new AbortController();
  const { running } = start(config, { signal: stop.signal });
  log(`waiting for orders of ${config.tenants.map((t) => t.name).join(', ')} at ${config.apiUrl}`);
  for (const s of ['SIGINT', 'SIGTERM'])
    process.once(s, () => {
      stop.abort();
      for (const c of running.values()) c.kill('SIGTERM');
      setTimeout(() => process.exit(0), 2000).unref();
    });
}
