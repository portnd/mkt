import { Valkey } from 'iovalkey';
import type { SessionKeyValue } from './session-store';

/**
 * A client for the request path: commands fail fast while Valkey is down instead of queueing,
 * so a page shows an error rather than hanging.
 */
export function createValkeyClient(url: string): Valkey {
  const client = new Valkey(url, {
    enableOfflineQueue: false,
    maxRetriesPerRequest: 1,
    connectTimeout: 2_000,
    retryStrategy: (attempt) => Math.min(attempt * 200, 5_000),
  });
  // Connection errors surface where it matters, as rejected commands (the page then shows its
  // error boundary); the client keeps reconnecting in the background.
  client.on('error', () => undefined);
  return client;
}

/** What `whenReady` needs from a client, so a test can stand in for the real one. */
export interface ReadyAware {
  readonly status: string;
  once(event: 'ready', listener: () => void): unknown;
  off(event: 'ready', listener: () => void): unknown;
}

/** How long the first command after a start may wait for the connection (the connect timeout). */
export const READY_TIMEOUT_MS = 2_000;

/**
 * With the offline queue off, a command sent before the connection is up fails at once with
 * "Stream isn't writeable": the first request after a deploy used to get a 500. Wait for the
 * connection, but only up to `timeoutMs`, so a Valkey that is really down still fails fast.
 */
export function whenReady(client: ReadyAware, timeoutMs: number): Promise<void> {
  if (client.status === 'ready') return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    const onReady = (): void => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      client.off('ready', onReady);
      reject(new Error('Valkey is not ready'));
    }, timeoutMs);
    client.once('ready', onReady);
  });
}

/** Session storage on Valkey. The console's ACL user may only touch `console:*` keys. */
export function valkeyKeyValue(client: Valkey): SessionKeyValue {
  const ready = (): Promise<void> => whenReady(client, READY_TIMEOUT_MS);
  return {
    async get(key) {
      await ready();
      return (await client.get(key)) ?? undefined;
    },
    async set(key, value, ttlSeconds) {
      await ready();
      await client.set(key, value, 'EX', ttlSeconds);
    },
    async setIfAbsent(key, value, ttlMilliseconds) {
      await ready();
      return (await client.set(key, value, 'PX', ttlMilliseconds, 'NX')) === 'OK';
    },
    async delete(key) {
      await ready();
      await client.del(key);
    },
  };
}
