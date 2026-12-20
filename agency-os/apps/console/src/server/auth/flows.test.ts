import { Secret } from '@agency-os/config';
import { ManualClock } from '@agency-os/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  FakeIdentityProvider,
  InMemoryKeyValue,
  TEST_LOGIN_STATE_KEY,
  tokens,
} from '../../../test/fakes';
import { SessionStore } from '../session/session-store';
import { beginLogin, completeLogin, logout, type AuthDeps, type FlowResult } from './flows';
import { openLoginState, sealLoginState } from './login-state';

const APP = 'https://app.example';

describe('auth flows', () => {
  let clock: ManualClock;
  let store: SessionStore;
  let idp: FakeIdentityProvider;
  let deps: AuthDeps;

  beforeEach(() => {
    clock = new ManualClock('2026-12-01T10:00:00Z');
    store = new SessionStore(new InMemoryKeyValue(clock), clock, {
      idleSeconds: 1800,
      absoluteSeconds: 36_000,
    });
    idp = new FakeIdentityProvider();
    deps = {
      config: { APP_URL: new URL(APP), LOGIN_STATE_KEY: new Secret(TEST_LOGIN_STATE_KEY) },
      store,
      identityProvider: idp,
      clock,
    };
  });

  function cookieValue(result: FlowResult, name: string): string | undefined {
    return result.setCookies.find((cookie) => cookie.spec.name === name)?.value;
  }

  async function loginCookieFor(returnTo: string | null): Promise<string> {
    const begun = await beginLogin(deps, returnTo);
    return cookieValue(begun, '__Secure-aos_login') ?? '';
  }

  describe('beginLogin', () => {
    it('redirects to the identity provider and seals the checks into the login cookie', async () => {
      const result = await beginLogin(deps, '/t/abc');
      expect(result.status).toBe(302);
      expect(result.location).toBe('https://login.example/auth?client_id=console');
      const sealed = cookieValue(result, '__Secure-aos_login');
      expect(await openLoginState(sealed, TEST_LOGIN_STATE_KEY, clock)).toEqual({
        state: 'state-1',
        nonce: 'nonce-1',
        codeVerifier: 'v'.repeat(43),
        returnTo: '/t/abc',
      });
      expect(result.setCookies[0]?.spec.options).toEqual({
        httpOnly: true,
        secure: true,
        sameSite: 'lax',
        path: '/auth/callback',
        maxAge: 1800,
      });
    });

    it('replaces an unsafe return path with the home page', async () => {
      const sealed = await loginCookieFor('https://evil.example/');
      expect((await openLoginState(sealed, TEST_LOGIN_STATE_KEY, clock))?.returnTo).toBe('/');
    });
  });

  describe('completeLogin', () => {
    it('starts a session, sets the session cookie and returns to the saved path', async () => {
      const loginCookieValue = await loginCookieFor('/t/abc?x=1');
      const result = await completeLogin(deps, {
        search: new URLSearchParams({ code: 'c', state: 'state-1', iss: 'https://login.example' }),
        loginCookieValue,
        currentSessionId: undefined,
      });
      expect(result.location).toBe(`${APP}/t/abc?x=1`);
      const sessionId = cookieValue(result, '__Host-aos_session') ?? '';
      expect(await store.read(sessionId)).toMatchObject({ subject: 'user-sub', ...tokens() });
      expect(result.clearCookies.map((cookie) => cookie.name)).toEqual(['__Secure-aos_login']);
    });

    it('rebuilds the callback URL from the configured origin, with the query it received', async () => {
      const loginCookieValue = await loginCookieFor('/');
      await completeLogin(deps, {
        search: new URLSearchParams({ code: 'c', state: 'state-1' }),
        loginCookieValue,
        currentSessionId: undefined,
      });
      expect(idp.completeCalls[0]?.url.href).toBe(`${APP}/auth/callback?code=c&state=state-1`);
      expect(idp.completeCalls[0]?.checks).toEqual({
        state: 'state-1',
        nonce: 'nonce-1',
        codeVerifier: 'v'.repeat(43),
        returnTo: '/',
      });
    });

    it('ends a session that was already in the browser (no fixation)', async () => {
      const planted = await store.create('attacker', tokens());
      const result = await completeLogin(deps, {
        search: new URLSearchParams({ code: 'c', state: 'state-1' }),
        loginCookieValue: await loginCookieFor('/'),
        currentSessionId: planted,
      });
      expect(await store.read(planted)).toBeUndefined();
      expect(cookieValue(result, '__Host-aos_session')).not.toBe(planted);
    });

    it('fails as expired without a valid login cookie, and never calls the provider', async () => {
      const result = await completeLogin(deps, {
        search: new URLSearchParams({ code: 'c', state: 'state-1' }),
        loginCookieValue: undefined,
        currentSessionId: undefined,
      });
      expect(result.location).toBe(`${APP}/auth/error?reason=expired`);
      expect(result.setCookies).toEqual([]);
      expect(idp.completeCalls).toEqual([]);
    });

    it('still signs in after twenty minutes: a first sign-in has several steps', async () => {
      const loginCookieValue = await loginCookieFor('/');
      clock.advance(20 * 60_000);
      const result = await completeLogin(deps, {
        search: new URLSearchParams({ code: 'c', state: 'state-1' }),
        loginCookieValue,
        currentSessionId: undefined,
      });
      expect(result.location).not.toContain('/auth/error');
    });

    it('fails as expired when the login cookie is too old', async () => {
      const loginCookieValue = await loginCookieFor('/');
      clock.advance(1_801_000);
      const result = await completeLogin(deps, {
        search: new URLSearchParams({ code: 'c', state: 'state-1' }),
        loginCookieValue,
        currentSessionId: undefined,
      });
      expect(result.location).toBe(`${APP}/auth/error?reason=expired`);
    });

    it('fails as denied when the provider reports an error (e.g. the user cancelled)', async () => {
      const result = await completeLogin(deps, {
        search: new URLSearchParams({ error: 'access_denied', state: 'state-1' }),
        loginCookieValue: await loginCookieFor('/'),
        currentSessionId: undefined,
      });
      expect(result.location).toBe(`${APP}/auth/error?reason=denied`);
      expect(idp.completeCalls).toEqual([]);
      expect(result.clearCookies.map((cookie) => cookie.name)).toEqual(['__Secure-aos_login']);
    });

    it('fails without a session when the provider rejects the code exchange', async () => {
      idp.completeResult = () => Promise.reject(new Error('state mismatch'));
      const result = await completeLogin(deps, {
        search: new URLSearchParams({ code: 'c', state: 'forged' }),
        loginCookieValue: await loginCookieFor('/'),
        currentSessionId: undefined,
      });
      expect(result.location).toBe(`${APP}/auth/error?reason=failed`);
      expect(result.setCookies).toEqual([]);
    });

    it('uses unprefixed, non-Secure cookies on a plain-http development origin', async () => {
      deps = { ...deps, config: { ...deps.config, APP_URL: new URL('http://localhost:3000') } };
      const begun = await beginLogin(deps, '/');
      const loginCookie = begun.setCookies[0];
      expect(loginCookie?.spec.name).toBe('aos_login');
      expect(loginCookie?.spec.options.secure).toBe(false);
      const done = await completeLogin(deps, {
        search: new URLSearchParams({ code: 'c', state: 'state-1' }),
        loginCookieValue: loginCookie?.value,
        currentSessionId: undefined,
      });
      expect(done.setCookies[0]?.spec.name).toBe('aos_session');
      expect(done.location).toBe('http://localhost:3000/');
    });
  });

  describe('logout', () => {
    it('destroys the session and sends the browser to end the SSO session', async () => {
      const sessionId = await store.create('user', tokens({ idToken: 'id-9' }));
      const result = await logout(deps, sessionId);
      expect(await store.read(sessionId)).toBeUndefined();
      expect(result.status).toBe(303);
      expect(result.location).toContain('https://login.example/logout');
      expect(idp.logoutCalls).toEqual([
        { idToken: 'id-9', afterLogout: new URL(`${APP}/auth/signed-out`) },
      ]);
      expect(result.clearCookies.map((cookie) => cookie.name)).toEqual(['__Host-aos_session']);
    });

    it('still ends SSO when there was no console session', async () => {
      const result = await logout(deps, undefined);
      expect(idp.logoutCalls[0]?.idToken).toBeUndefined();
      expect(result.location).toContain('https://login.example/logout');
    });

    it('falls back to the signed-out page when the provider is unreachable', async () => {
      idp.logoutResult = () => Promise.reject(new Error('down'));
      const sessionId = await store.create('user', tokens());
      const result = await logout(deps, sessionId);
      expect(result.location).toBe(`${APP}/auth/signed-out`);
      expect(await store.read(sessionId)).toBeUndefined();
    });
  });

  it('accepts a login cookie only from this flow (sealed with this key)', async () => {
    const foreign = await sealLoginState(
      { state: 'state-1', nonce: 'nonce-1', codeVerifier: 'v'.repeat(43), returnTo: '/' },
      Buffer.alloc(32, 1).toString('base64url'),
      clock,
    );
    const result = await completeLogin(deps, {
      search: new URLSearchParams({ code: 'c', state: 'state-1' }),
      loginCookieValue: foreign,
      currentSessionId: undefined,
    });
    expect(result.location).toBe(`${APP}/auth/error?reason=expired`);
  });
});
