/**
 * Contract test for the Keycloak adapter against the real development Keycloak: the image pinned
 * in compose.yaml and the realm in infra/dev/keycloak/, so the `agency-os-provisioner` service
 * account is exactly what local development and stage 0 configure (ADR 0048).
 */
import { systemClock } from '@agency-os/kernel';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { GenericContainer, Wait, type StartedTestContainer } from 'testcontainers';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Email } from '../src/domain/values.js';
import { createKeycloakAdmin } from '../src/infrastructure/keycloak-admin.js';

/** Must match the keycloak service in compose.yaml and infra/internal/compose.yaml. */
const KEYCLOAK_IMAGE =
  'quay.io/keycloak/keycloak:26.8.2@sha256:7e66a96e4739239070aeaf72e4c5decf0f7f682cfc725b9f7ea2b336eaba38b3';
const REALM_FILE = fileURLToPath(
  new URL('../../../infra/dev/keycloak/agency-os-realm.json', import.meta.url),
);
const CLIENT_SECRET = 'provisioner-dev-secret-local-only';
/** The sign-in look (ADR 0059), mounted as compose.yaml mounts it. */
const THEME_DIR = fileURLToPath(
  new URL('../../../infra/keycloak/themes/agency-os', import.meta.url),
);

/**
 * The dev realm as is, except `sslRequired`: Testcontainers reaches Keycloak through Docker's port
 * forwarding, whose source address Keycloak does not count as local, so "external" would demand
 * HTTPS. Every client, scope and role mapping under test is unchanged.
 */
function realmForTest(): string {
  const realm = JSON.parse(readFileSync(REALM_FILE, 'utf8')) as Record<string, unknown>;
  return JSON.stringify({ ...realm, sslRequired: 'none' });
}

let container: StartedTestContainer;
let baseUrl: URL;

beforeAll(async () => {
  container = await new GenericContainer(KEYCLOAK_IMAGE)
    .withCommand(['start-dev', '--import-realm'])
    .withEnvironment({ KC_HEALTH_ENABLED: 'true' })
    .withCopyContentToContainer([
      { content: realmForTest(), target: '/opt/keycloak/data/import/agency-os-realm.json' },
    ])
    .withCopyDirectoriesToContainer([
      { source: THEME_DIR, target: '/opt/keycloak/themes/agency-os' },
    ])
    .withExposedPorts(8080, 9000)
    .withWaitStrategy(Wait.forHttp('/health/ready', 9000).forStatusCode(200))
    .withStartupTimeout(180_000)
    .start();
  baseUrl = new URL(`http://${container.getHost()}:${String(container.getMappedPort(8080))}`);
}, 240_000);

afterAll(async () => {
  await container.stop();
});

const random = { bytes: (length: number) => new Uint8Array(randomBytes(length)) };

function adapter(clientSecret = CLIENT_SECRET) {
  return createKeycloakAdmin(
    { baseUrl, realm: 'agency-os', clientId: 'agency-os-provisioner', clientSecret },
    { random, clock: systemClock },
  );
}

const freshEmail = () => `invitee-${randomBytes(4).toString('hex')}@je-solar.test` as Email;
const freshUsername = () => `invitee-${randomBytes(4).toString('hex')}`;

/** Reads a user back through the service account, to see what the adapter really did. */
async function inspect(email: Email): Promise<Record<string, unknown>> {
  const token = await serviceToken();
  const users = await fetch(
    new URL(
      `admin/realms/agency-os/users?email=${encodeURIComponent(email)}&exact=true&briefRepresentation=false`,
      baseUrl.href,
    ),
    { headers: { authorization: `Bearer ${token}` } },
  );
  const list = (await users.json()) as Record<string, unknown>[];
  expect(list).toHaveLength(1);
  return list[0] ?? {};
}

async function serviceToken(): Promise<string> {
  const response = await fetch(
    new URL('realms/agency-os/protocol/openid-connect/token', baseUrl.href),
    {
      method: 'POST',
      body: new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: 'agency-os-provisioner',
        client_secret: CLIENT_SECRET,
      }),
    },
  );
  expect(response.status).toBe(200);
  return ((await response.json()) as { access_token: string }).access_token;
}

describe('Keycloak admin adapter (contract, dev realm)', () => {
  it('creates an account that must set its own password at first sign-in, and nothing else', async () => {
    const email = freshEmail();
    const username = freshUsername();
    const created = await adapter().ensureAccount({
      email,
      username,
      displayName: 'Somchai Jaidee',
      unusedSince: new Date(Date.now() - 60_000),
    });
    if (!created.ok) throw created.error;
    expect(created.value.temporaryPassword).toMatch(/^[A-Za-z0-9_-]{20}$/);
    expect(created.value.username).toBe(username);
    const user = await inspect(email);
    expect(user).toMatchObject({
      id: created.value.subject,
      username,
      email,
      enabled: true,
      emailVerified: false,
      firstName: 'Somchai',
      lastName: 'Jaidee',
    });
    expect(user['requiredActions']).toEqual(['UPDATE_PASSWORD']);
  });

  it('is idempotent by email: a retry refreshes the unused one-time password, same account', async () => {
    const email = freshEmail();
    const unusedSince = new Date(Date.now() - 60_000);
    const username = freshUsername();
    const first = await adapter().ensureAccount({
      email,
      username,
      displayName: 'Somchai',
      unusedSince,
    });
    const second = await adapter().ensureAccount({
      email,
      username: freshUsername(),
      displayName: 'Somchai',
      unusedSince,
    });
    if (!first.ok || !second.ok) throw new Error('ensureAccount failed');
    expect(second.value.subject).toBe(first.value.subject);
    // The account keeps the username it was made with.
    expect(second.value.username).toBe(username);
    expect(second.value.temporaryPassword).toBeDefined();
    expect(second.value.temporaryPassword).not.toBe(first.value.temporaryPassword);
  });

  it('only links an account that existed before the invitation', async () => {
    const email = freshEmail();
    const username = freshUsername();
    const first = await adapter().ensureAccount({
      email,
      username,
      displayName: 'Somchai',
      unusedSince: new Date(0),
    });
    const later = await adapter().ensureAccount({
      email,
      username: freshUsername(),
      displayName: 'Somchai',
      unusedSince: new Date(Date.now() + 60_000),
    });
    if (!first.ok || !later.ok) throw new Error('ensureAccount failed');
    expect(later.value).toEqual({ subject: first.value.subject, username });
  });

  it('links the e2e owner already in the realm without touching its password', async () => {
    const linked = await adapter().ensureAccount({
      email: 'e2e-owner@agency-os.test' as Email,
      username: freshUsername(),
      displayName: 'E2E Owner',
      unusedSince: new Date(0),
    });
    expect(linked.ok && linked.value.subject).toBe('e2e00000-0000-4000-8000-000000000001');
  });

  it('refuses a username another account has, and creates nothing', async () => {
    const taken = freshUsername();
    const first = await adapter().ensureAccount({
      email: freshEmail(),
      username: taken,
      displayName: 'First',
      unusedSince: new Date(0),
    });
    expect(first.ok).toBe(true);
    const otherEmail = freshEmail();
    const second = await adapter().ensureAccount({
      email: otherEmail,
      username: taken,
      displayName: 'Second',
      unusedSince: new Date(0),
    });
    expect(second.ok ? undefined : [second.error.code, second.error.details]).toEqual([
      'CONFLICT',
      { reason: 'username_taken' },
    ]);
    const token = await serviceToken();
    const found = await fetch(
      new URL(
        `admin/realms/agency-os/users?email=${encodeURIComponent(otherEmail)}&exact=true`,
        baseUrl.href,
      ),
      { headers: { authorization: `Bearer ${token}` } },
    );
    expect(await found.json()).toEqual([]);
  });

  it('fails closed with a wrong client secret', async () => {
    const result = await adapter('wrong-secret').ensureAccount({
      email: freshEmail(),
      username: freshUsername(),
      displayName: 'X',
      unusedSince: new Date(),
    });
    expect(result.ok ? undefined : result.error.code).toBe('DEPENDENCY_UNAVAILABLE');
  });

  /** The user as Keycloak holds it, by email; undefined when there is none. */
  async function userByEmail(email: Email): Promise<Record<string, unknown> | undefined> {
    const token = await serviceToken();
    const users = await fetch(
      new URL(
        `admin/realms/agency-os/users?email=${encodeURIComponent(email)}&exact=true&briefRepresentation=false`,
        baseUrl.href,
      ),
      { headers: { authorization: `Bearer ${token}` } },
    );
    return ((await users.json()) as Record<string, unknown>[])[0];
  }

  it('resets a password: a new one-time password, a new one required at first sign-in', async () => {
    const email = freshEmail();
    const created = await adapter().ensureAccount({
      email,
      username: freshUsername(),
      displayName: 'Somchai Jaidee',
      unusedSince: new Date(Date.now() - 60_000),
    });
    if (!created.ok) throw created.error;
    const reset = await adapter().resetPassword(created.value.subject);
    if (!reset.ok) throw reset.error;
    expect(reset.value.temporaryPassword).toMatch(/^[A-Za-z0-9_-]{20}$/);
    expect(reset.value.temporaryPassword).not.toBe(created.value.temporaryPassword);
    expect((await userByEmail(email))?.['requiredActions']).toEqual(['UPDATE_PASSWORD']);
  });

  it('answers NOT_FOUND when resetting an account that does not exist', async () => {
    const result = await adapter().resetPassword('00000000-0000-4000-8000-00000000dead');
    expect(result.ok ? undefined : result.error.code).toBe('NOT_FOUND');
  });

  it('deletes an account, the email and username are free again, and a second delete is fine', async () => {
    const email = freshEmail();
    const username = freshUsername();
    const created = await adapter().ensureAccount({
      email,
      username,
      displayName: 'Somchai',
      unusedSince: new Date(Date.now() - 60_000),
    });
    if (!created.ok) throw created.error;
    expect(await adapter().deleteAccount(created.value.subject)).toEqual({
      ok: true,
      value: undefined,
    });
    expect(await userByEmail(email)).toBeUndefined();
    expect(await adapter().deleteAccount(created.value.subject)).toEqual({
      ok: true,
      value: undefined,
    });
    const again = await adapter().ensureAccount({
      email,
      username,
      displayName: 'Somchai Again',
      unusedSince: new Date(Date.now() - 60_000),
    });
    expect(again.ok && again.value.subject).not.toBe(created.value.subject);
    expect(again.ok && again.value.temporaryPassword).toMatch(/^[A-Za-z0-9_-]{20}$/);
  });

  it('gives the service account user management only, not realm or client administration', async () => {
    const token = await serviceToken();
    const headers = { authorization: `Bearer ${token}` };
    const clients = await fetch(new URL('admin/realms/agency-os/clients', baseUrl.href), {
      headers,
    });
    const realm = await fetch(new URL('admin/realms/agency-os', baseUrl.href), {
      method: 'PUT',
      headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify({ registrationAllowed: true }),
    });
    const master = await fetch(new URL('admin/realms/master/users', baseUrl.href), { headers });
    expect(clients.status).toBe(403);
    expect(realm.status).toBe(403);
    expect([401, 403]).toContain(master.status);
  });
});

describe('sign-in pages (ADR 0059)', () => {
  /** The console's own sign-in request, as the console sends it (PKCE S256). */
  function signInUrl(locale?: string): URL {
    const url = new URL('realms/agency-os/protocol/openid-connect/auth', baseUrl.href);
    url.search = new URLSearchParams({
      client_id: 'agency-os-console',
      redirect_uri: 'http://localhost:53000/auth/callback',
      response_type: 'code',
      scope: 'openid',
      code_challenge: 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
      code_challenge_method: 'S256',
      ...(locale === undefined ? {} : { ui_locales: locale }),
    }).toString();
    return url;
  }

  it('renders the Agency OS page in Thai by default, keeping the fields people and tests use', async () => {
    const response = await fetch(signInUrl());
    const html = await response.text();
    expect(response.status).toBe(200);
    expect(html).toContain('<html class="aos" lang="th"');
    expect(html).toContain('<title>เข้าสู่ระบบ · Agency OS</title>');
    expect(html).toContain('พิมพ์ชื่อผู้ใช้ หรืออีเมลที่ได้รับคำเชิญ ก็เข้าได้เหมือนกัน');
    for (const id of ['id="username"', 'id="password"', 'id="kc-login"']) {
      expect(html).toContain(id);
    }
    expect(html).not.toMatch(/FreeMarker|template error/i);
  });

  it('speaks English when asked, and offers both languages in a fixed order', async () => {
    const html = await (await fetch(signInUrl('en'))).text();
    expect(html).toContain('<title>Sign in · Agency OS</title>');
    // The apostrophe survives the message format and comes out escaped, as text should.
    expect(html).toMatch(/Can(?:'|&#39;|&#x27;|&apos;)t sign in\?/);
    expect(html.indexOf('>ไทย</a>')).toBeLessThan(html.indexOf('>EN</a>'));
  });

  it('serves its own styles and Thai font from Keycloak, nothing from another host', async () => {
    const html = await (await fetch(signInUrl())).text();
    const stylesheet = /href="([^"]+\/css\/login\.css)"/.exec(html)?.[1];
    expect(stylesheet).toBeDefined();
    const css = await fetch(new URL(stylesheet ?? '', baseUrl.href));
    expect(css.status).toBe(200);
    const font = await fetch(
      new URL(
        (stylesheet ?? '').replace('css/login.css', 'fonts/anuphan-thai-wght-normal.woff2'),
        baseUrl.href,
      ),
    );
    expect(font.status).toBe(200);
    expect(html).not.toMatch(/(?:src|href)="https?:\/\/(?!localhost)/);
  });
});
