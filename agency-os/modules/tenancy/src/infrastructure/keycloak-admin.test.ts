import { ManualClock } from '@agency-os/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Email } from '../domain/values.js';
import { createKeycloakAdmin, FIRST_SIGN_IN_ACTIONS } from './keycloak-admin.js';

const BASE = 'http://keycloak.test:8080';
const EMAIL = 'somchai@je-solar.co.th' as Email;
// nosemgrep: ajinabraham.njsscan.generic.hardcoded_secrets.node_secret -- test fixture, checked never to leak
const SECRET = 'provisioner-secret-must-never-leak';
const INVITED_AT = new Date('2026-12-04T03:00:00.000Z');

interface Call {
  readonly method: string;
  readonly url: string;
  readonly headers: Record<string, string>;
  readonly body?: string;
}

type Responder = (call: Call) => Response | Promise<Response>;

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
const empty = (status: number, headers: Record<string, string> = {}) =>
  new Response(null, { status, headers });
const token = (expiresIn = 300) =>
  json(200, { access_token: 'service-token', expires_in: expiresIn });

/** A scripted Keycloak: each request is answered by the next responder in the queue. */
function fakeKeycloak(responders: Responder[]) {
  const calls: Call[] = [];
  const fetchFake = async (input: URL, init?: RequestInit) => {
    const headers = Object.fromEntries(new Headers(init?.headers).entries());
    const body = init?.body;
    const call: Call = {
      method: init?.method ?? 'GET',
      url: input.href,
      headers,
      ...(typeof body === 'string' && { body }),
      ...(body instanceof URLSearchParams && { body: body.toString() }),
    };
    calls.push(call);
    const next = responders.shift();
    if (!next) throw new Error(`unexpected request ${call.method} ${call.url}`);
    return next(call);
  };
  return { calls, fetch: fetchFake as typeof fetch };
}

let clock: ManualClock;
let counter: number;
beforeEach(() => {
  clock = new ManualClock('2026-12-04T04:00:00.000Z');
  counter = 0;
});

function admin(responders: Responder[], baseUrl = BASE) {
  const keycloak = fakeKeycloak(responders);
  const adapter = createKeycloakAdmin(
    {
      baseUrl: new URL(baseUrl),
      realm: 'agency-os',
      clientId: 'agency-os-provisioner',
      clientSecret: SECRET,
    },
    {
      clock,
      fetch: keycloak.fetch,
      random: {
        bytes: (length) => {
          counter += 1;
          return new Uint8Array(length).fill(counter);
        },
      },
    },
  );
  return { adapter, calls: keycloak.calls };
}

const SIGN_IN_NAME = 'somchai';
const ensure = (adapter: ReturnType<typeof admin>['adapter'], username: string = SIGN_IN_NAME) =>
  adapter.ensureAccount({
    email: EMAIL,
    username,
    displayName: 'Somchai Jaidee',
    unusedSince: INVITED_AT,
  });

const existing = (overrides: Record<string, unknown> = {}) => ({
  id: 'kc-user-1',
  username: 'somchai-old',
  email: EMAIL,
  createdTimestamp: INVITED_AT.getTime() - 1,
  requiredActions: [],
  ...overrides,
});

describe('createKeycloakAdmin', () => {
  it('creates the account with a one-time password and the first sign-in actions', async () => {
    const { adapter, calls } = admin([
      () => token(),
      () => json(200, []),
      () => json(200, []),
      () => empty(201, { location: `${BASE}/admin/realms/agency-os/users/kc-new-id` }),
    ]);
    const result = await ensure(adapter);
    expect(result.ok && result.value.subject).toBe('kc-new-id');
    expect(result.ok && result.value.username).toBe(SIGN_IN_NAME);
    const password = result.ok ? result.value.temporaryPassword : undefined;
    expect(password).toMatch(/^[A-Za-z0-9_-]{20}$/);

    const [tokenCall, findCall, usernameCall, createCall] = calls;
    expect(tokenCall?.url).toBe(`${BASE}/realms/agency-os/protocol/openid-connect/token`);
    expect(new URLSearchParams(tokenCall?.body)).toEqual(
      new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: 'agency-os-provisioner',
        client_secret: SECRET,
      }),
    );
    const findUrl = new URL(findCall?.url ?? '');
    expect(findUrl.pathname).toBe('/admin/realms/agency-os/users');
    expect(Object.fromEntries(findUrl.searchParams)).toEqual({
      email: EMAIL,
      exact: 'true',
      briefRepresentation: 'false',
      max: '2',
    });
    expect(findCall?.headers['authorization']).toBe('Bearer service-token');
    expect(Object.fromEntries(new URL(usernameCall?.url ?? '').searchParams)).toEqual({
      username: SIGN_IN_NAME,
      exact: 'true',
      briefRepresentation: 'false',
      max: '2',
    });
    expect(createCall?.method).toBe('POST');
    expect(JSON.parse(createCall?.body ?? '{}')).toEqual({
      username: SIGN_IN_NAME,
      email: EMAIL,
      emailVerified: false,
      enabled: true,
      firstName: 'Somchai',
      lastName: 'Jaidee',
      requiredActions: [...FIRST_SIGN_IN_ACTIONS],
      credentials: [{ type: 'password', value: password, temporary: true }],
    });
  });

  it('keeps a single-word name as the given name only', async () => {
    const { adapter, calls } = admin([
      () => token(),
      () => json(200, []),
      () => json(200, []),
      () => empty(201, { location: `${BASE}/admin/realms/agency-os/users/kc-new-id` }),
    ]);
    await adapter.ensureAccount({
      email: EMAIL,
      username: SIGN_IN_NAME,
      displayName: 'Somchai',
      unusedSince: INVITED_AT,
    });
    const body = JSON.parse(calls[3]?.body ?? '{}') as Record<string, unknown>;
    expect(body['firstName']).toBe('Somchai');
    expect(body).not.toHaveProperty('lastName');
  });

  it.each([
    ['Somchai  Na  Ayutthaya', { firstName: 'Somchai', lastName: 'Na  Ayutthaya' }],
    [`!${'\t'.repeat(50_000)}x`, { firstName: '!', lastName: 'x' }],
  ])('splits %j at the first whitespace, in linear time', async (displayName, names) => {
    const { adapter, calls } = admin([
      () => token(),
      () => json(200, []),
      () => json(200, []),
      () => empty(201, { location: `${BASE}/admin/realms/agency-os/users/kc-new-id` }),
    ]);
    await adapter.ensureAccount({
      email: EMAIL,
      username: SIGN_IN_NAME,
      displayName,
      unusedSince: INVITED_AT,
    });
    expect(JSON.parse(calls[3]?.body ?? '{}')).toMatchObject(names);
  });

  it('only links an existing account that has signed in before: no password', async () => {
    const { adapter, calls } = admin([() => token(), () => json(200, [existing()])]);
    expect(await ensure(adapter)).toEqual({
      ok: true,
      value: { subject: 'kc-user-1', username: 'somchai-old' },
    });
    expect(calls).toHaveLength(2);
  });

  it('matches the email exactly and ignores near matches Keycloak returns', async () => {
    const { adapter } = admin([
      () => token(),
      () =>
        json(200, [
          existing({ email: 'other@je-solar.co.th' }),
          existing({ id: 'kc-exact', email: 'SomChai@JE-Solar.co.th' }),
        ]),
    ]);
    expect(await ensure(adapter)).toEqual({
      ok: true,
      value: { subject: 'kc-exact', username: 'somchai-old' },
    });
  });

  it('refreshes the one-time password of an unused account made for this invitation', async () => {
    const { adapter, calls } = admin([
      () => token(),
      () =>
        json(200, [
          existing({
            createdTimestamp: INVITED_AT.getTime(),
            requiredActions: ['UPDATE_PASSWORD'],
          }),
        ]),
      () => empty(204),
    ]);
    const result = await ensure(adapter);
    expect(result.ok && result.value.temporaryPassword).toMatch(/^[A-Za-z0-9_-]{20}$/);
    expect(calls[2]?.method).toBe('PUT');
    expect(calls[2]?.url).toBe(`${BASE}/admin/realms/agency-os/users/kc-user-1/reset-password`);
    expect(JSON.parse(calls[2]?.body ?? '{}')).toMatchObject({ type: 'password', temporary: true });
  });

  it('never resets an unused account that existed before the invitation', async () => {
    const { adapter } = admin([
      () => token(),
      () => json(200, [existing({ requiredActions: ['UPDATE_PASSWORD'] })]),
    ]);
    expect(await ensure(adapter)).toEqual({
      ok: true,
      value: { subject: 'kc-user-1', username: 'somchai-old' },
    });
  });

  it('links the account another request created between lookup and create', async () => {
    const { adapter } = admin([
      () => token(),
      () => json(200, []),
      () => json(200, []),
      () => empty(409),
      () => json(200, [existing()]),
    ]);
    expect(await ensure(adapter)).toEqual({
      ok: true,
      value: { subject: 'kc-user-1', username: 'somchai-old' },
    });
  });

  it('refuses a username another account has, before creating anything', async () => {
    const { adapter, calls } = admin([
      () => token(),
      () => json(200, []),
      () =>
        json(200, [existing({ id: 'kc-other', username: SIGN_IN_NAME, email: 'x@example.com' })]),
    ]);
    const result = await ensure(adapter);
    expect(result.ok ? undefined : [result.error.code, result.error.details]).toEqual([
      'CONFLICT',
      { reason: 'username_taken' },
    ]);
    expect(calls.map((call) => call.method)).toEqual(['POST', 'GET', 'GET']);
  });

  it('matches the username exactly, ignoring near matches', async () => {
    const { adapter } = admin([
      () => token(),
      () => json(200, []),
      () => json(200, [existing({ username: 'somchai2', email: 'x@example.com' })]),
      () => empty(201, { location: `${BASE}/admin/realms/agency-os/users/kc-new-id` }),
    ]);
    expect((await ensure(adapter)).ok).toBe(true);
  });

  it('says the username is taken when another request took it between lookup and create', async () => {
    const { adapter } = admin([
      () => token(),
      () => json(200, []),
      () => json(200, []),
      () => empty(409),
      () => json(200, []),
      () =>
        json(200, [existing({ id: 'kc-other', username: SIGN_IN_NAME, email: 'x@example.com' })]),
    ]);
    const result = await ensure(adapter);
    expect(result.ok ? undefined : result.error.details).toEqual({ reason: 'username_taken' });
  });

  describe('resetPassword', () => {
    it('sets a temporary password and ends the sessions, and gives the password back once', async () => {
      const { adapter, calls } = admin([() => token(), () => empty(204), () => empty(204)]);
      const result = await adapter.resetPassword('kc-user-1');
      const password = result.ok ? result.value.temporaryPassword : undefined;
      expect(password).toMatch(/^[A-Za-z0-9_-]{20}$/);
      expect(calls[1]?.method).toBe('PUT');
      expect(calls[1]?.url).toBe(`${BASE}/admin/realms/agency-os/users/kc-user-1/reset-password`);
      expect(JSON.parse(calls[1]?.body ?? '{}')).toEqual({
        type: 'password',
        value: password,
        temporary: true,
      });
      expect(calls[2]?.method).toBe('POST');
      expect(calls[2]?.url).toBe(`${BASE}/admin/realms/agency-os/users/kc-user-1/logout`);
    });

    it('encodes the subject so it cannot reach another path', async () => {
      const { adapter, calls } = admin([() => token(), () => empty(204), () => empty(204)]);
      await adapter.resetPassword('a/../../x?y');
      expect(calls[1]?.url).toBe(
        `${BASE}/admin/realms/agency-os/users/a%2F..%2F..%2Fx%3Fy/reset-password`,
      );
    });

    it('answers NOT_FOUND when there is no such account, and ends no sessions', async () => {
      const { adapter, calls } = admin([() => token(), () => empty(404)]);
      const result = await adapter.resetPassword('kc-gone');
      expect(result.ok ? undefined : result.error.code).toBe('NOT_FOUND');
      expect(calls).toHaveLength(2);
    });

    it.each([
      ['the reset fails', [() => token(), () => empty(500)]],
      ['ending the sessions fails', [() => token(), () => empty(204), () => empty(500)]],
      [
        'Keycloak cannot be reached',
        [() => token(), () => Promise.reject(new TypeError('fetch failed'))],
      ],
    ] as [string, Responder[]][])(
      'reports DEPENDENCY_UNAVAILABLE without secrets when %s',
      async (_case, responders) => {
        const { adapter } = admin(responders);
        const result = await adapter.resetPassword('kc-user-1');
        expect(result.ok ? undefined : result.error.code).toBe('DEPENDENCY_UNAVAILABLE');
        const exposed = JSON.stringify(result.ok ? {} : { message: result.error.message });
        expect(exposed).not.toContain(SECRET);
      },
    );
  });

  describe('when Keycloak cannot be reached half way', () => {
    const down = () => Promise.reject(new TypeError('fetch failed'));

    it('says so when the sessions cannot be ended after the reset', async () => {
      const { adapter } = admin([() => token(), () => empty(204), down]);
      const result = await adapter.resetPassword('kc-user-1');
      expect(result.ok ? undefined : result.error.code).toBe('DEPENDENCY_UNAVAILABLE');
    });

    it('says so when the delete cannot be sent', async () => {
      const { adapter } = admin([() => token(), down]);
      const result = await adapter.deleteAccount('kc-user-1');
      expect(result.ok ? undefined : result.error.code).toBe('DEPENDENCY_UNAVAILABLE');
    });

    it('says so when the username lookup cannot be sent', async () => {
      const { adapter } = admin([() => token(), () => json(200, []), down]);
      const result = await ensure(adapter);
      expect(result.ok ? undefined : result.error.code).toBe('DEPENDENCY_UNAVAILABLE');
    });

    it('says so when the create cannot be sent', async () => {
      const { adapter } = admin([() => token(), () => json(200, []), () => json(200, []), down]);
      const result = await ensure(adapter);
      expect(result.ok ? undefined : result.error.code).toBe('DEPENDENCY_UNAVAILABLE');
    });

    it('says so when the lookup after a 409 for the username cannot be sent', async () => {
      const { adapter } = admin([
        () => token(),
        () => json(200, []),
        () => json(200, []),
        () => empty(409),
        () => json(200, []),
        down,
      ]);
      const result = await ensure(adapter);
      expect(result.ok ? undefined : result.error.code).toBe('DEPENDENCY_UNAVAILABLE');
    });
  });

  it('shows the email as the username of an old account that has no username of its own', async () => {
    const { adapter } = admin([
      () => token(),
      () => json(200, [existing({ username: undefined })]),
    ]);
    expect(await ensure(adapter)).toEqual({
      ok: true,
      value: { subject: 'kc-user-1', username: EMAIL },
    });
  });

  describe('deleteAccount', () => {
    it('deletes the account by its id', async () => {
      const { adapter, calls } = admin([() => token(), () => empty(204)]);
      expect(await adapter.deleteAccount('kc-user-1')).toEqual({ ok: true, value: undefined });
      expect(calls[1]?.method).toBe('DELETE');
      expect(calls[1]?.url).toBe(`${BASE}/admin/realms/agency-os/users/kc-user-1`);
    });

    it('treats an account that is already gone as done', async () => {
      const { adapter } = admin([() => token(), () => empty(404)]);
      expect(await adapter.deleteAccount('kc-gone')).toEqual({ ok: true, value: undefined });
    });

    it('reports DEPENDENCY_UNAVAILABLE when Keycloak refuses', async () => {
      const { adapter } = admin([() => token(), () => empty(403)]);
      const result = await adapter.deleteAccount('kc-user-1');
      expect(result.ok ? undefined : result.error.code).toBe('DEPENDENCY_UNAVAILABLE');
    });
  });

  it('reuses the service token until shortly before it expires', async () => {
    const { adapter, calls } = admin([
      () => token(300),
      () => json(200, [existing()]),
      () => json(200, [existing()]),
      () => token(300),
      () => json(200, [existing()]),
    ]);
    await ensure(adapter);
    clock.advance(200_000);
    await ensure(adapter);
    clock.advance(80_000);
    await ensure(adapter);
    expect(calls.filter((call) => call.url.endsWith('/token'))).toHaveLength(2);
  });

  it('gets a new token once when Keycloak rejects the cached one', async () => {
    const { adapter, calls } = admin([
      () => token(),
      () => empty(401),
      () => token(),
      () => json(200, [existing()]),
    ]);
    expect((await ensure(adapter)).ok).toBe(true);
    expect(calls.filter((call) => call.url.endsWith('/token'))).toHaveLength(2);
  });

  it('accepts a base URL with a path prefix', async () => {
    const { adapter, calls } = admin(
      [() => token(), () => json(200, [existing()])],
      `${BASE}/auth`,
    );
    await ensure(adapter);
    expect(calls[0]?.url).toBe(`${BASE}/auth/realms/agency-os/protocol/openid-connect/token`);
  });

  const failures: [string, Responder[]][] = [
    ['the token request fails', [() => empty(401)]],
    ['the token response is malformed', [() => json(200, { token: 'x' })]],
    ['Keycloak cannot be reached', [() => Promise.reject(new TypeError('fetch failed'))]],
    ['the lookup fails', [() => token(), () => empty(403)]],
    ['the lookup response is malformed', [() => token(), () => json(200, { users: [] })]],
    [
      'a retried request is rejected again',
      [() => token(), () => empty(401), () => token(), () => empty(401)],
    ],
    ['the username lookup fails', [() => token(), () => json(200, []), () => empty(403)]],
    [
      'the username lookup response is malformed',
      [() => token(), () => json(200, []), () => json(200, { users: [] })],
    ],
    [
      'the create fails',
      [() => token(), () => json(200, []), () => json(200, []), () => empty(400)],
    ],
    [
      'the create answers without a Location',
      [() => token(), () => json(200, []), () => json(200, []), () => empty(201)],
    ],
    [
      'the lookup after a 409 fails',
      [() => token(), () => json(200, []), () => json(200, []), () => empty(409), () => empty(500)],
    ],
    [
      'a 409 has no matching user',
      [
        () => token(),
        () => json(200, []),
        () => json(200, []),
        () => empty(409),
        () => json(200, []),
        () => json(200, []),
      ],
    ],
    [
      'the password reset fails',
      [
        () => token(),
        () =>
          json(200, [
            existing({
              createdTimestamp: INVITED_AT.getTime(),
              requiredActions: ['UPDATE_PASSWORD'],
            }),
          ]),
        () => empty(500),
      ],
    ],
  ];

  it.each(failures)(
    'reports DEPENDENCY_UNAVAILABLE without secrets when %s',
    async (_case, responders) => {
      const { adapter } = admin(responders);
      const result = await ensure(adapter);
      expect(result.ok ? undefined : result.error.code).toBe('DEPENDENCY_UNAVAILABLE');
      const exposed = JSON.stringify(
        result.ok ? {} : { message: result.error.message, details: result.error.details },
      );
      expect(exposed).not.toContain(SECRET);
      expect(exposed).not.toContain('service-token');
    },
  );
});
