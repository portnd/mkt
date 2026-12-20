import { AppError, err, ok, type Clock, type Result } from '@agency-os/kernel';
import { z } from 'zod';
import type { IdentityAccount, IdentityProviderAdmin, SecureRandom } from '../application/ports.js';
import type { Email } from '../domain/values.js';

/**
 * Keycloak's admin REST API through the `agency-os-provisioner` service account (ADR 0048):
 * a confidential client whose only role is realm-management `manage-users`. The secret stays in
 * this adapter; nothing it returns or throws contains the secret, a token or a password.
 */
export interface KeycloakAdminConfig {
  /** Keycloak's base URL as the API reaches it, e.g. http://agency-os-keycloak:8080. */
  readonly baseUrl: URL;
  readonly realm: string;
  readonly clientId: string;
  readonly clientSecret: string;
  readonly timeoutMs?: number;
}

export interface KeycloakAdminDependencies {
  readonly random: SecureRandom;
  readonly clock: Clock;
  readonly fetch?: typeof fetch;
}

/**
 * What Keycloak makes the person do at first sign-in (stage 0 has no email): their own password.
 * A password alone signs in (ADR 0061), so no one-time code is set up.
 */
export const FIRST_SIGN_IN_ACTIONS = ['UPDATE_PASSWORD'] as const;
/** 15 random bytes = 20 base64url characters, inside the realm's length(8)…maxLength(128). */
const TEMPORARY_PASSWORD_BYTES = 15;
/** Renew the service-account token this long before Keycloak says it expires. */
const TOKEN_MARGIN_MS = 30_000;

const tokenResponse = z.object({
  access_token: z.string().min(1),
  expires_in: z.number().int().positive(),
});

const userRepresentation = z.object({
  id: z.string().min(1).max(255),
  username: z.string().optional(),
  email: z.string().optional(),
  createdTimestamp: z.number().int().optional(),
  requiredActions: z.array(z.string()).optional(),
});
const userList = z.array(userRepresentation);
type KeycloakUser = z.infer<typeof userRepresentation>;

function unavailable(operation: string, detail: string, cause?: unknown): AppError {
  return new AppError('DEPENDENCY_UNAVAILABLE', `Keycloak ${operation} failed: ${detail}`, {
    ...(cause !== undefined && { cause }),
    details: { dependency: 'keycloak', operation },
  });
}

/** The chosen username belongs to another account; the form asks for a different one. */
function usernameTaken(): AppError {
  return new AppError('CONFLICT', 'That username is taken', {
    details: { reason: 'username_taken' },
  });
}

/** Keycloak's own given/family name fields, from the one name the invitee typed. */
function nameParts(displayName: string): { firstName: string; lastName?: string } {
  // A linear scan, not a backtracking regex: the name is untrusted input (ReDoS).
  const space = displayName.search(/\s/);
  const first = space > 0 ? displayName.slice(0, space) : displayName;
  const rest = space > 0 ? displayName.slice(space).trim() : '';
  return rest === '' ? { firstName: first } : { firstName: first, lastName: rest };
}

export function createKeycloakAdmin(
  config: KeycloakAdminConfig,
  deps: KeycloakAdminDependencies,
): IdentityProviderAdmin {
  const doFetch = deps.fetch ?? fetch;
  const timeoutMs = config.timeoutMs ?? 5_000;
  const realm = encodeURIComponent(config.realm);
  const tokenUrl = new URL(
    `realms/${realm}/protocol/openid-connect/token`,
    withSlash(config.baseUrl),
  );
  const usersUrl = new URL(`admin/realms/${realm}/users`, withSlash(config.baseUrl));
  let cached: { token: string; expiresAt: number } | undefined;

  async function call(
    operation: string,
    url: URL,
    init: RequestInit,
  ): Promise<Result<Response, AppError>> {
    try {
      return ok(await doFetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) }));
    } catch (error) {
      return err(unavailable(operation, 'no response', error));
    }
  }

  async function serviceToken(): Promise<Result<string, AppError>> {
    const now = deps.clock.now().getTime();
    if (cached && cached.expiresAt > now) return ok(cached.token);
    const response = await call('token', tokenUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: config.clientId,
        client_secret: config.clientSecret,
      }),
    });
    if (!response.ok) return response;
    if (!response.value.ok)
      return err(unavailable('token', `HTTP ${String(response.value.status)}`));
    const parsed = tokenResponse.safeParse(await response.value.json());
    if (!parsed.success) return err(unavailable('token', 'unexpected response'));
    cached = {
      token: parsed.data.access_token,
      expiresAt: now + parsed.data.expires_in * 1000 - TOKEN_MARGIN_MS,
    };
    return ok(cached.token);
  }

  /** An admin call with the service token; a 401 (token revoked early) retries once. */
  async function admin(
    operation: string,
    url: URL,
    init: RequestInit,
    retried = false,
  ): Promise<Result<Response, AppError>> {
    const token = await serviceToken();
    if (!token.ok) return token;
    const headers = new Headers(init.headers);
    headers.set('authorization', `Bearer ${token.value}`);
    const response = await call(operation, url, { ...init, headers });
    if (response.ok && response.value.status === 401 && !retried) {
      cached = undefined;
      return admin(operation, url, init, true);
    }
    return response;
  }

  async function findByEmail(email: Email): Promise<Result<KeycloakUser | undefined, AppError>> {
    const url = new URL(usersUrl);
    url.search = new URLSearchParams({
      email,
      exact: 'true',
      briefRepresentation: 'false',
      max: '2',
    }).toString();
    const response = await admin('find user', url, { method: 'GET' });
    if (!response.ok) return response;
    if (!response.value.ok) {
      return err(unavailable('find user', `HTTP ${String(response.value.status)}`));
    }
    const parsed = userList.safeParse(await response.value.json());
    if (!parsed.success) return err(unavailable('find user', 'unexpected response'));
    return ok(parsed.data.find((user) => user.email?.toLowerCase() === email));
  }

  /** Keycloak keeps usernames lower-case, so `exact` finds the one account that has this name. */
  async function findByUsername(
    username: string,
  ): Promise<Result<KeycloakUser | undefined, AppError>> {
    const url = new URL(usersUrl);
    url.search = new URLSearchParams({
      username,
      exact: 'true',
      briefRepresentation: 'false',
      max: '2',
    }).toString();
    const response = await admin('find user by username', url, { method: 'GET' });
    if (!response.ok) return response;
    if (!response.value.ok) {
      return err(unavailable('find user by username', `HTTP ${String(response.value.status)}`));
    }
    const parsed = userList.safeParse(await response.value.json());
    if (!parsed.success) return err(unavailable('find user by username', 'unexpected response'));
    return ok(parsed.data.find((user) => user.username?.toLowerCase() === username));
  }

  function temporaryPassword(): string {
    return Buffer.from(deps.random.bytes(TEMPORARY_PASSWORD_BYTES)).toString('base64url');
  }

  async function resetPassword(id: string, password: string): Promise<Result<void, AppError>> {
    const url = new URL(`${usersUrl.pathname}/${encodeURIComponent(id)}/reset-password`, usersUrl);
    const response = await admin('reset password', url, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ type: 'password', value: password, temporary: true }),
    });
    if (!response.ok) return response;
    if (!response.value.ok) {
      return err(unavailable('reset password', `HTTP ${String(response.value.status)}`));
    }
    return ok(undefined);
  }

  /** Created 201 with the new id as the last path segment of Location; 409 when it exists. */
  async function create(
    email: Email,
    username: string,
    displayName: string,
    password: string,
  ): Promise<Result<{ readonly created: string } | 'exists', AppError>> {
    const response = await admin('create user', usersUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        username,
        email,
        emailVerified: false,
        enabled: true,
        ...nameParts(displayName),
        requiredActions: FIRST_SIGN_IN_ACTIONS,
        credentials: [{ type: 'password', value: password, temporary: true }],
      }),
    });
    if (!response.ok) return response;
    if (response.value.status === 409) return ok('exists');
    if (response.value.status !== 201) {
      return err(unavailable('create user', `HTTP ${String(response.value.status)}`));
    }
    const id = response.value.headers.get('location')?.split('/').at(-1) ?? '';
    if (id === '') return err(unavailable('create user', 'no Location header'));
    return ok({ created: decodeURIComponent(id) });
  }

  /** Reuses an existing account; refreshes the one-time password only if it was never used. */
  async function linkExisting(
    user: KeycloakUser,
    unusedSince: Date,
  ): Promise<Result<IdentityAccount, AppError>> {
    const neverSignedIn = user.requiredActions?.includes('UPDATE_PASSWORD') === true;
    const madeForThisInvite =
      user.createdTimestamp !== undefined && user.createdTimestamp >= unusedSince.getTime();
    // An account that exists keeps the username it has: the one typed now is not applied to it.
    const username = user.username ?? user.email ?? '';
    if (!neverSignedIn || !madeForThisInvite) return ok({ subject: user.id, username });
    const password = temporaryPassword();
    const reset = await resetPassword(user.id, password);
    if (!reset.ok) return reset;
    return ok({ subject: user.id, username, temporaryPassword: password });
  }

  const accountUrl = (subject: string, tail = ''): URL =>
    new URL(`${usersUrl.pathname}/${encodeURIComponent(subject)}${tail}`, usersUrl);

  return {
    async resetPassword(subject) {
      const password = temporaryPassword();
      const reset = await admin('reset password', accountUrl(subject, '/reset-password'), {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        // temporary: true also makes Keycloak ask for a new password at the next sign-in.
        body: JSON.stringify({ type: 'password', value: password, temporary: true }),
      });
      if (!reset.ok) return reset;
      if (reset.value.status === 404) return err(new AppError('NOT_FOUND', 'Account not found'));
      if (!reset.value.ok) {
        return err(unavailable('reset password', `HTTP ${String(reset.value.status)}`));
      }
      // Whoever held the old password, or a session made with it, is signed out at once.
      const ended = await admin('end sessions', accountUrl(subject, '/logout'), { method: 'POST' });
      if (!ended.ok) return ended;
      if (!ended.value.ok) {
        return err(unavailable('end sessions', `HTTP ${String(ended.value.status)}`));
      }
      return ok({ temporaryPassword: password });
    },

    async deleteAccount(subject) {
      const deleted = await admin('delete user', accountUrl(subject), { method: 'DELETE' });
      if (!deleted.ok) return deleted;
      // Already gone is what was asked for.
      if (deleted.value.status === 404 || deleted.value.ok) return ok(undefined);
      return err(unavailable('delete user', `HTTP ${String(deleted.value.status)}`));
    },

    async ensureAccount({ email, username, displayName, unusedSince }) {
      const existing = await findByEmail(email);
      if (!existing.ok) return existing;
      if (existing.value) return linkExisting(existing.value, unusedSince);

      // Told before anything is created, so the person can pick another name and try again.
      const holder = await findByUsername(username);
      if (!holder.ok) return holder;
      if (holder.value) return err(usernameTaken());

      const password = temporaryPassword();
      const created = await create(email, username, displayName, password);
      if (!created.ok) return created;
      if (created.value !== 'exists') {
        return ok({ subject: created.value.created, username, temporaryPassword: password });
      }

      // A 409 after both lookups found nothing: another request made an account for this email, or
      // took this username, in between.
      const raced = await findByEmail(email);
      if (!raced.ok) return raced;
      if (raced.value) return linkExisting(raced.value, unusedSince);
      const taken = await findByUsername(username);
      if (!taken.ok) return taken;
      if (taken.value) return err(usernameTaken());
      return err(unavailable('create user', 'conflict without a matching user'));
    },
  };
}

function withSlash(url: URL): URL {
  return url.pathname.endsWith('/') ? url : new URL(`${url.pathname}/`, url);
}
