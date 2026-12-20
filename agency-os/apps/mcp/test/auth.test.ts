import { beforeAll, describe, expect, it } from 'vitest';
import { authorizationHeader, bearerChallenge, createTokenVerifier } from '../src/auth.js';
import { AUDIENCE, ISSUER, testIssuer } from './fixtures.js';

describe('token verifier', () => {
  let issuer: Awaited<ReturnType<typeof testIssuer>>;
  let verify: ReturnType<typeof createTokenVerifier>;

  beforeAll(async () => {
    issuer = await testIssuer();
    verify = createTokenVerifier({ issuer: ISSUER, audience: AUDIENCE, keys: issuer.keys });
  });

  it('accepts a valid token and passes it on unchanged', async () => {
    const token = await issuer.token();
    expect(await verify(`Bearer ${token}`)).toEqual({
      ok: true,
      caller: { token, subject: 'user-1' },
    });
  });

  it('passes a connected computer’s key on for the API to check (ADR 0069)', async () => {
    const key = 'k'.repeat(43);
    expect(await verify(`Helper ${key}`)).toEqual({
      ok: true,
      caller: { token: `Helper ${key}`, subject: 'production-helper' },
    });
    expect(authorizationHeader(`Helper ${key}`)).toBe(`Helper ${key}`);
  });

  it('calls the API with a person’s token as a bearer token', () => {
    expect(authorizationHeader('abc.def.ghi')).toBe('Bearer abc.def.ghi');
  });

  it.each([
    [`Helper ${'k'.repeat(42)}`, 'invalid_request'],
    [`Helper ${'k'.repeat(44)}`, 'invalid_request'],
    [`Helper ${'k'.repeat(42)}=`, 'invalid_request'],
    [`helper ${'k'.repeat(43)}`, 'invalid_request'],
    [`Helper  ${'k'.repeat(43)}`, 'invalid_request'],
  ])('refuses a malformed key %j', async (header, error) => {
    expect(await verify(header)).toMatchObject({ ok: false, error });
  });

  it.each([
    [undefined, 'invalid_request'],
    ['', 'invalid_request'],
    ['Basic dXNlcjpwYXNz', 'invalid_request'],
    ['Bearer ', 'invalid_request'],
    ['Bearer not a token', 'invalid_request'],
    ['Bearer abc.def.ghi', 'invalid_token'],
  ])('rejects %j as %s', async (header, error) => {
    expect(await verify(header)).toMatchObject({ ok: false, error });
  });

  it.each([
    ['another audience', { audience: 'agency-os-console' }],
    ['another issuer', { issuer: 'https://evil.example/realms/agency-os' }],
  ])('rejects a token for %s', async (_case, options) => {
    expect(await verify(`Bearer ${await issuer.token({}, options)}`)).toMatchObject({
      ok: false,
      error: 'invalid_token',
      description: 'The token is not valid',
    });
  });

  it('says so when the token has expired', async () => {
    const token = await issuer.token({}, { expiresIn: '-2m' });
    expect(await verify(`Bearer ${token}`)).toMatchObject({
      ok: false,
      error: 'invalid_token',
      description: 'The token has expired',
    });
  });

  it('rejects a token signed by another key', async () => {
    const other = await testIssuer();
    expect(await verify(`Bearer ${await other.token()}`)).toMatchObject({
      ok: false,
      error: 'invalid_token',
    });
  });
});

describe('bearer challenge', () => {
  it('points at the resource metadata and escapes quotes', () => {
    expect(
      bearerChallenge('https://mcp.example/.well-known/oauth-protected-resource/mcp', {
        error: 'invalid_token',
        description: 'say "hi"',
      }),
    ).toBe(
      'Bearer resource_metadata="https://mcp.example/.well-known/oauth-protected-resource/mcp", error="invalid_token", error_description="say \\"hi\\""',
    );
  });
});
