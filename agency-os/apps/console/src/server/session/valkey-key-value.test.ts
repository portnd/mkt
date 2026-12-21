import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Valkey } from 'iovalkey';
import { READY_TIMEOUT_MS, valkeyKeyValue, whenReady, type ReadyAware } from './valkey-key-value';

class FakeClient extends EventEmitter implements ReadyAware {
  status = 'connecting';
  readonly calls: string[] = [];
  readonly values = new Map<string, string>();
  get(key: string): Promise<string | null> {
    this.calls.push(`get ${key}`);
    return Promise.resolve(this.values.get(key) ?? null);
  }
  set(key: string, value: string, ...rest: (string | number)[]): Promise<'OK' | null> {
    this.calls.push(`set ${key} ${rest.join(' ')}`);
    if (rest.includes('NX') && this.values.has(key)) return Promise.resolve(null);
    this.values.set(key, value);
    return Promise.resolve('OK');
  }
  del(key: string): Promise<number> {
    this.calls.push(`del ${key}`);
    return Promise.resolve(this.values.delete(key) ? 1 : 0);
  }
  becomeReady(): void {
    this.status = 'ready';
    this.emit('ready');
  }
}

afterEach(() => {
  vi.useRealTimers();
});

describe('whenReady', () => {
  it('returns at once when the connection is up', async () => {
    const client = new FakeClient();
    client.status = 'ready';
    await expect(whenReady(client, 50)).resolves.toBeUndefined();
    expect(client.listenerCount('ready')).toBe(0);
  });

  it('waits for the ready event instead of failing the first command', async () => {
    const client = new FakeClient();
    let done = false;
    const waiting = whenReady(client, 1_000).then(() => {
      done = true;
    });
    await Promise.resolve();
    expect(done).toBe(false);
    client.becomeReady();
    await waiting;
    expect(done).toBe(true);
    expect(client.listenerCount('ready')).toBe(0);
  });

  it('fails fast once the wait is over, leaving no listener behind', async () => {
    vi.useFakeTimers();
    const client = new FakeClient();
    const outcome = whenReady(client, 500).then(
      () => 'ready',
      (error: unknown) => (error instanceof Error ? error.message : 'unknown'),
    );
    await vi.advanceTimersByTimeAsync(500);
    expect(await outcome).toBe('Valkey is not ready');
    expect(client.listenerCount('ready')).toBe(0);
  });
});

describe('valkeyKeyValue', () => {
  const store = (client: FakeClient) => valkeyKeyValue(client as unknown as Valkey);

  it('runs every command once the connection is up', async () => {
    const client = new FakeClient();
    client.status = 'ready';
    const kv = store(client);
    await kv.set('console:a', '1', 60);
    expect(await kv.get('console:a')).toBe('1');
    expect(await kv.get('console:missing')).toBeUndefined();
    expect(await kv.setIfAbsent('console:a', '2', 1_000)).toBe(false);
    expect(await kv.setIfAbsent('console:b', '2', 1_000)).toBe(true);
    await kv.delete('console:a');
    expect(client.calls).toEqual([
      'set console:a EX 60',
      'get console:a',
      'get console:missing',
      'set console:a PX 1000 NX',
      'set console:b PX 1000 NX',
      'del console:a',
    ]);
  });

  it('holds the first command until the connection is up', async () => {
    const client = new FakeClient();
    const kv = store(client);
    const first = kv.get('console:a');
    await Promise.resolve();
    expect(client.calls).toEqual([]);
    client.becomeReady();
    await expect(first).resolves.toBeUndefined();
    expect(client.calls).toEqual(['get console:a']);
  });

  it('rejects when Valkey stays down for longer than the ready timeout', async () => {
    vi.useFakeTimers();
    const client = new FakeClient();
    const outcome = store(client)
      .get('console:a')
      .then(
        () => 'ready',
        (error: unknown) => (error instanceof Error ? error.message : 'unknown'),
      );
    await vi.advanceTimersByTimeAsync(READY_TIMEOUT_MS);
    expect(await outcome).toBe('Valkey is not ready');
    expect(client.calls).toEqual([]);
  });
});
