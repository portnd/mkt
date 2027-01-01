import { loadConfig } from '@agency-os/config';
import { generateVaultKey } from '@agency-os/vault';
import { describe, expect, it } from 'vitest';
import { workerConfigSchema } from './config.js';

const minimal = {
  NODE_ENV: 'development',
  DATABASE_URL: 'postgres://app:pw@localhost:55432/agency_os',
  DATABASE_RELAY_URL: 'postgres://relay:pw@localhost:55432/agency_os',
  TEMPORAL_ADDRESS: 'localhost:57233',
  TEMPORAL_NAMESPACE: 'agency-os',
};

const issuePaths = (environment: Record<string, string>) => {
  const result = loadConfig(workerConfigSchema, environment);
  return result.ok
    ? []
    : (result.error.details?.['issues'] as { path: string }[]).map((i) => i.path).sort();
};

describe('workerConfigSchema', () => {
  it('applies defaults for local development', () => {
    const result = loadConfig(workerConfigSchema, minimal);
    expect(result.ok && result.value).toMatchObject({
      TEMPORAL_TASK_QUEUE: 'agency-os',
      TEMPORAL_TLS: false,
      OUTBOX_BATCH_SIZE: 50,
      OUTBOX_IDLE_INTERVAL_MS: 1_000,
      OUTBOX_LEASE_MS: 30_000,
    });
  });

  it.each(['localhost', 'http://localhost:7233', 'host:port'])(
    'rejects TEMPORAL_ADDRESS %j',
    (address) => {
      expect(issuePaths({ ...minimal, TEMPORAL_ADDRESS: address })).toEqual(['TEMPORAL_ADDRESS']);
    },
  );

  it('runs without a Voyage key outside production', () => {
    const result = loadConfig(workerConfigSchema, minimal);
    expect(result.ok && result.value.VOYAGE_API_KEY).toBeUndefined();
  });

  it('turns the analytics schedule on by default and accepts no Google key', () => {
    const result = loadConfig(workerConfigSchema, minimal);
    expect(result.ok && result.value.ANALYTICS_SCHEDULE_ENABLED).toBe(true);
    expect(result.ok && result.value.BOOKING_REMINDER_SCHEDULE_ENABLED).toBe(true);
    expect(result.ok && result.value.GOOGLE_SERVICE_ACCOUNT_KEY).toBeUndefined();
  });

  it('posts by default, and checks the folder, the link key and the public address', () => {
    const result = loadConfig(workerConfigSchema, minimal);
    expect(result.ok && result.value.CONTENT_POSTING_SCHEDULE_ENABLED).toBe(true);
    expect(result.ok && result.value.WEEKLY_IDEAS_SCHEDULE_ENABLED).toBe(true);
    expect(result.ok && result.value.MEDIA_ROOT).toBeUndefined();
    const posting = {
      MEDIA_ROOT: '/var/lib/agency-os/media',
      MEDIA_LINK_KEY: Buffer.alloc(32, 1).toString('base64'),
      PUBLIC_API_URL: 'https://api.example.com',
    };
    expect(loadConfig(workerConfigSchema, { ...minimal, ...posting }).ok).toBe(true);
    expect(issuePaths({ ...minimal, MEDIA_ROOT: 'media' })).toEqual(['MEDIA_ROOT']);
    expect(issuePaths({ ...minimal, MEDIA_LINK_KEY: 'short' })).toEqual(['MEDIA_LINK_KEY']);
    expect(issuePaths({ ...minimal, PUBLIC_API_URL: 'http://api.example.com' })).toEqual([
      'PUBLIC_API_URL',
    ]);
  });

  it('runs PageSpeed keyless without a Google API key and keeps a configured one secret', () => {
    const keyless = loadConfig(workerConfigSchema, minimal);
    expect(keyless.ok && keyless.value.GOOGLE_API_KEY).toBeUndefined();
    const keyed = loadConfig(workerConfigSchema, { ...minimal, GOOGLE_API_KEY: 'test-only-key' });
    expect(keyed.ok && String(keyed.value.GOOGLE_API_KEY)).toBe('[REDACTED]');
    expect(keyed.ok && keyed.value.GOOGLE_API_KEY?.reveal()).toBe('test-only-key');
  });

  it('accepts a service account key file and keeps it secret', () => {
    const key = JSON.stringify({
      type: 'service_account',
      client_email: 'sync@agency-os.iam.gserviceaccount.com',
      private_key: '-----BEGIN PRIVATE KEY-----\nMII\n-----END PRIVATE KEY-----\n',
    });
    const result = loadConfig(workerConfigSchema, { ...minimal, GOOGLE_SERVICE_ACCOUNT_KEY: key });
    expect(result.ok && String(result.value.GOOGLE_SERVICE_ACCOUNT_KEY)).toBe('[REDACTED]');
  });

  it('rejects a Google key that is not a service account key file, without echoing it', () => {
    const result = loadConfig(workerConfigSchema, {
      ...minimal,
      GOOGLE_SERVICE_ACCOUNT_KEY: '{"type":"authorized_user","refresh_token":"1//secret"}',
    });
    expect(issuePaths({ ...minimal, GOOGLE_SERVICE_ACCOUNT_KEY: 'not json' })).toEqual([
      'GOOGLE_SERVICE_ACCOUNT_KEY',
    ]);
    expect(JSON.stringify(result)).not.toContain('1//secret');
  });

  it('accepts the key as an absolute file path', () => {
    const result = loadConfig(workerConfigSchema, {
      ...minimal,
      GOOGLE_SERVICE_ACCOUNT_KEY_FILE: '/run/secrets/google-service-account',
    });
    expect(result.ok && result.value.GOOGLE_SERVICE_ACCOUNT_KEY_FILE).toBe(
      '/run/secrets/google-service-account',
    );
  });

  it.each(['secrets/key.json', '', `/${'a'.repeat(4096)}`])(
    'rejects the key file path %j',
    (path) => {
      expect(issuePaths({ ...minimal, GOOGLE_SERVICE_ACCOUNT_KEY_FILE: path })).toEqual([
        'GOOGLE_SERVICE_ACCOUNT_KEY_FILE',
      ]);
    },
  );

  it('refuses both the key and the key file', () => {
    const key = JSON.stringify({
      type: 'service_account',
      client_email: 'sync@agency-os.iam.gserviceaccount.com',
      private_key: '-----BEGIN PRIVATE KEY-----\nMII\n-----END PRIVATE KEY-----\n',
    });
    expect(
      issuePaths({
        ...minimal,
        GOOGLE_SERVICE_ACCOUNT_KEY: key,
        GOOGLE_SERVICE_ACCOUNT_KEY_FILE: '/run/secrets/google-service-account',
      }),
    ).toEqual(['GOOGLE_SERVICE_ACCOUNT_KEY_FILE']);
  });

  it('refuses to send a Temporal API key without TLS', () => {
    expect(issuePaths({ ...minimal, TEMPORAL_API_KEY: 'secret' })).toEqual(['TEMPORAL_TLS']);
  });

  it('requires TLS everywhere in production', () => {
    expect(issuePaths({ ...minimal, NODE_ENV: 'production' })).toEqual([
      'DATABASE_TLS_CA',
      'TEMPORAL_TLS',
      'VOYAGE_API_KEY',
    ]);
  });

  it('accepts a hardened production configuration', () => {
    const result = loadConfig(workerConfigSchema, {
      ...minimal,
      NODE_ENV: 'production',
      DATABASE_TLS_CA: 'ca',
      TEMPORAL_ADDRESS: 'agency-os.abc12.tmprl.cloud:7233',
      TEMPORAL_TLS: 'true',
      TEMPORAL_API_KEY: 'key',
      VOYAGE_API_KEY: 'voyage-key',
    });
    expect(result.ok).toBe(true);
  });

  it('runs in production without an Anthropic key: reasoning happens in agent chat (ADR 0030)', () => {
    const result = loadConfig(workerConfigSchema, {
      ...minimal,
      NODE_ENV: 'production',
      DATABASE_TLS_CA: 'ca',
      TEMPORAL_ADDRESS: 'agency-os.abc12.tmprl.cloud:7233',
      TEMPORAL_TLS: 'true',
      VOYAGE_API_KEY: 'voyage-key',
    });
    expect(result.ok && result.value.ANTHROPIC_API_KEY).toBeUndefined();
  });

  it('reads the vault private keys, old and new, for opening Meta tokens', () => {
    const old = generateVaultKey('k1');
    const current = generateVaultKey('k2');
    const result = loadConfig(workerConfigSchema, {
      ...minimal,
      VAULT_PRIVATE_KEYS: `k1:${old.privateKey},k2:${current.privateKey}`,
    });
    expect(result.ok && [...(result.value.VAULT_PRIVATE_KEYS?.keys() ?? [])]).toEqual(['k1', 'k2']);
  });

  it('refuses a public key where private keys belong, without echoing the value', () => {
    const key = generateVaultKey('k1');
    const result = loadConfig(workerConfigSchema, {
      ...minimal,
      VAULT_PRIVATE_KEYS: `k1:${key.publicKey}`,
    });
    expect(issuePaths({ ...minimal, VAULT_PRIVATE_KEYS: `k1:${key.publicKey}` })).toEqual([
      'VAULT_PRIVATE_KEYS',
    ]);
    expect(JSON.stringify(result)).not.toContain(key.publicKey);
  });
});
