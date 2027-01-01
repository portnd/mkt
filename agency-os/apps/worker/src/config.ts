import { parseServiceAccountKey } from '@agency-os/analytics';
import { mediaLinkKeySchema } from '@agency-os/content';
import {
  booleanFlag,
  logLevel,
  nodeEnvironment,
  positiveInteger,
  secretString,
  secretUrl,
  url,
} from '@agency-os/config';
import { vaultPrivateKeysSchema } from '@agency-os/vault';
import { z } from 'zod';

export const workerConfigSchema = z
  .object({
    NODE_ENV: nodeEnvironment,
    LOG_LEVEL: logLevel.prefault('info'),
    SERVICE_VERSION: z.string().min(1).prefault('0.0.0'),

    /** Application role (RLS-scoped) used by activities. */
    DATABASE_URL: secretUrl(['postgres:', 'postgresql:']),
    /** Outbox relay role: reads pending events across tenants, nothing else. */
    DATABASE_RELAY_URL: secretUrl(['postgres:', 'postgresql:']),
    DATABASE_TLS_CA: z.string().min(1).optional(),

    /** host:port of the Temporal frontend (Temporal Cloud: <ns>.<acct>.tmprl.cloud:7233). */
    TEMPORAL_ADDRESS: z.string().regex(/^[A-Za-z0-9.-]+:\d{1,5}$/, 'must be host:port'),
    TEMPORAL_NAMESPACE: z.string().min(1),
    TEMPORAL_TASK_QUEUE: z.string().min(1).prefault('agency-os'),
    TEMPORAL_TLS: booleanFlag.prefault('false'),
    TEMPORAL_API_KEY: secretString.optional(),

    /** Voyage AI key for Brand Brain embeddings (ADR 0023). Optional only outside production. */
    VOYAGE_API_KEY: secretString.optional(),
    /**
     * Server-side AI profile extraction (ADR 0025). Optional everywhere: the team drafts profiles
     * in agent chat over the MCP connector (ADR 0030), and without the key the job fails closed.
     */
    ANTHROPIC_API_KEY: secretString.optional(),

    /**
     * The agency's Google service account key file (JSON), for Search Console and GA4 syncs
     * (ADR 0028 §3). Without it, Google connections fail closed with CONFIG_INVALID.
     */
    GOOGLE_SERVICE_ACCOUNT_KEY: secretString
      .refine(
        (key) => parseServiceAccountKey(key.reveal()).ok,
        'must be a service account key file (JSON)',
      )
      .optional(),
    /**
     * The same key as a read-only mounted file (stage 0: a Compose secret), so the JSON never
     * sits in the environment. Absolute path; set this or GOOGLE_SERVICE_ACCOUNT_KEY, not both.
     */
    GOOGLE_SERVICE_ACCOUNT_KEY_FILE: z
      .string()
      .regex(/^\/[^\0]*$/, 'must be an absolute path')
      .max(4096)
      .optional(),
    /**
     * The vault's private keys (`id:base64 PKCS#8`, comma-separated, old keys kept until every
     * credential is re-wrapped). Only the worker holds them, to open Meta tokens for syncs
     * (ADR 0028 §4). Without them, Meta connections fail closed with CONFIG_INVALID.
     */
    VAULT_PRIVATE_KEYS: vaultPrivateKeysSchema.optional(),
    /**
     * A Google Cloud API key restricted to the PageSpeed Insights and CrUX APIs (ADR 0044 §5).
     * Optional: without it PageSpeed is called keyless (Google's shared low quota, retried with
     * backoff) and field data comes from PageSpeed's own CrUX section instead of the CrUX API.
     * The key travels in a request header, never in a URL.
     */
    GOOGLE_API_KEY: secretString.optional(),
    /**
     * The hourly analytics sync and the daily anomaly scan schedules (ADR 0028, 0034); turn off
     * where no syncs should run (e.g. tests).
     */
    ANALYTICS_SCHEDULE_ENABLED: booleanFlag.prefault('true'),
    /** The 5-minute booking reminder schedule (ADR 0032 §7); off where none should run. */
    BOOKING_REMINDER_SCHEDULE_ENABLED: booleanFlag.prefault('true'),

    /**
     * Posting to Facebook and Instagram (ADR 0053 §4). The same media folder as the API's, mounted
     * read-only, plus VAULT_PRIVATE_KEYS: without both, approved posts wait.
     */
    MEDIA_ROOT: z
      .string()
      .regex(/^\/[^\0]*$/, 'must be an absolute path')
      .max(4096)
      .optional(),
    /** The API's key for signed image links; Instagram photos wait without it and PUBLIC_API_URL. */
    MEDIA_LINK_KEY: mediaLinkKeySchema.optional(),
    /** Where Meta's servers reach the API, e.g. https://api.agency.how.co.th. */
    PUBLIC_API_URL: url(['https:']).optional(),
    /** The 5-minute posting schedule; off where nothing may be posted. */
    CONTENT_POSTING_SCHEDULE_ENABLED: booleanFlag.prefault('true'),
    /** The Monday orders for ideas; it orders only for brands a person switched on (ADR 0082). */
    WEEKLY_IDEAS_SCHEDULE_ENABLED: booleanFlag.prefault('true'),

    OUTBOX_BATCH_SIZE: positiveInteger.prefault('50'),
    OUTBOX_IDLE_INTERVAL_MS: positiveInteger.prefault('1000'),
    OUTBOX_LEASE_MS: positiveInteger.prefault('30000'),
    OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: url(['http:', 'https:']).optional(),
  })
  .superRefine((config, context) => {
    if (config.TEMPORAL_API_KEY !== undefined && !config.TEMPORAL_TLS) {
      context.addIssue({
        code: 'custom',
        path: ['TEMPORAL_TLS'],
        message: 'an API key must only travel over TLS',
      });
    }
    if (
      config.GOOGLE_SERVICE_ACCOUNT_KEY !== undefined &&
      config.GOOGLE_SERVICE_ACCOUNT_KEY_FILE !== undefined
    ) {
      context.addIssue({
        code: 'custom',
        path: ['GOOGLE_SERVICE_ACCOUNT_KEY_FILE'],
        message: 'set the key or the key file, not both',
      });
    }
    if (config.NODE_ENV !== 'production') return;
    if (config.DATABASE_TLS_CA === undefined) {
      context.addIssue({
        code: 'custom',
        path: ['DATABASE_TLS_CA'],
        message: 'required in production',
      });
    }
    if (config.VOYAGE_API_KEY === undefined) {
      context.addIssue({
        code: 'custom',
        path: ['VOYAGE_API_KEY'],
        message: 'required in production',
      });
    }
    if (!config.TEMPORAL_TLS) {
      context.addIssue({
        code: 'custom',
        path: ['TEMPORAL_TLS'],
        message: 'must be true in production',
      });
    }
  });

export type WorkerConfig = z.output<typeof workerConfigSchema>;
