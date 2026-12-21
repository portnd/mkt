import { createLogger } from '@agency-os/observability';
import { withClient } from '@agency-os/testing';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { scratchDatabase } from '../../test/support.js';
import { runMigrateCommand } from './migrate.js';

function capturingLogger() {
  const lines: Record<string, unknown>[] = [];
  const logger = createLogger({
    service: 'db-migrate',
    level: 'info',
    environment: 'test',
    destination: new Writable({
      write(chunk: Buffer, _encoding, callback) {
        lines.push(JSON.parse(chunk.toString()) as Record<string, unknown>);
        callback();
      },
    }),
  });
  return { logger, lines };
}

describe('runMigrateCommand', () => {
  let database: Awaited<ReturnType<typeof scratchDatabase>>;

  beforeEach(async () => {
    database = await scratchDatabase();
  });

  afterEach(async () => {
    await database.drop();
  });

  it('applies the core migrations and exits 0', async () => {
    const { logger, lines } = capturingLogger();
    const code = await runMigrateCommand({
      environment: { NODE_ENV: 'test', DATABASE_MIGRATOR_URL: database.url },
      logger,
    });

    expect(code).toBe(0);
    expect(lines.at(-1)).toMatchObject({
      message: 'migrations complete',
      applied: 84,
      alreadyApplied: 0,
    });
    const tables = await withClient(database.url, async (client) => {
      const result = await client.query(
        "SELECT count(*)::int AS n FROM pg_tables WHERE schemaname = 'core'",
      );
      return (result.rows[0] as { n: number }).n;
    });
    // 9 core tables + platform_operators and invitations (0049, ADR 0048).
    expect(tables).toBe(11);
  });

  it('exits 78 on invalid configuration without logging the bad value', async () => {
    const { logger, lines } = capturingLogger();
    const code = await runMigrateCommand({
      environment: { NODE_ENV: 'test', DATABASE_MIGRATOR_URL: 'mysql://root:hunter2@db/x' },
      logger,
    });
    expect(code).toBe(78);
    expect(lines[0]).toMatchObject({ level: 'error', message: 'invalid configuration' });
    expect(JSON.stringify(lines)).not.toContain('hunter2');
  });

  it('exits 78 on invalid configuration with its own logger when none is injected', async () => {
    const code = await runMigrateCommand({ environment: { NODE_ENV: 'nope' } });
    expect(code).toBe(78);
  });

  it('exits 65 when the migration files are invalid', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'bad-migrations-'));
    try {
      await writeFile(join(directory, 'oops.sql'), 'SELECT 1;');
      const { logger, lines } = capturingLogger();
      const code = await runMigrateCommand({
        environment: { NODE_ENV: 'test', DATABASE_MIGRATOR_URL: database.url },
        migrationsDirectory: directory,
        logger,
      });
      expect(code).toBe(65);
      expect(lines[0]).toMatchObject({ level: 'error', reason: 'invalid_file_name' });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('exits 1 when a migration fails', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'failing-migrations-'));
    try {
      await writeFile(join(directory, '0001_broken.sql'), 'SELECT * FROM missing_table;');
      const { logger, lines } = capturingLogger();
      const code = await runMigrateCommand({
        environment: { NODE_ENV: 'test', DATABASE_MIGRATOR_URL: database.url },
        migrationsDirectory: directory,
        logger,
      });
      expect(code).toBe(1);
      expect(lines.at(-1)).toMatchObject({
        level: 'error',
        reason: 'execution_failed',
        version: 1,
      });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('exits 1 when the database is unreachable', async () => {
    const { logger, lines } = capturingLogger();
    const code = await runMigrateCommand({
      environment: { NODE_ENV: 'test', DATABASE_MIGRATOR_URL: 'postgres://u:p@127.0.0.1:1/x' },
      logger,
    });
    expect(code).toBe(1);
    expect(lines.at(-1)).toMatchObject({ level: 'error', message: 'migration run failed' });
  });
});
