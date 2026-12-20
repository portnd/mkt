import type { Clock } from '@agency-os/kernel';
import { EncryptJWT, jwtDecrypt } from 'jose';
import { z } from 'zod';
import type { LoginChecks } from './identity-provider';

/** What the console remembers between sending the browser to Keycloak and its return. */
export interface LoginState extends LoginChecks {
  /** A same-origin path to open after sign-in. */
  readonly returnTo: string;
}

/**
 * Thirty minutes to finish signing in, as long as Keycloak keeps a login open (its login timeout).
 * A first sign-in has several steps (the one-time password, a new password of one's own, a profile
 * page), and ten minutes cut people off in the middle (ADR 0071, amendment).
 */
export const LOGIN_STATE_TTL_SECONDS = 1800;

const AUDIENCE = 'agency-os-console:login-state';

const payload = z.object({
  state: z.string().min(1),
  nonce: z.string().min(1),
  codeVerifier: z.string().min(43),
  returnTo: z.string().startsWith('/'),
});

function key(base64urlKey: string): Uint8Array {
  return Buffer.from(base64urlKey, 'base64url');
}

/**
 * Seals the login state into an encrypted, integrity-protected token (JWE, dir + A256GCM) for a
 * short-lived HttpOnly cookie. Nothing in it is readable or forgeable by the browser.
 */
export async function sealLoginState(
  state: LoginState,
  encryptionKey: string,
  clock: Clock,
): Promise<string> {
  const now = Math.floor(clock.now().getTime() / 1000);
  return new EncryptJWT({
    state: state.state,
    nonce: state.nonce,
    codeVerifier: state.codeVerifier,
    returnTo: state.returnTo,
  })
    .setProtectedHeader({ alg: 'dir', enc: 'A256GCM' })
    .setAudience(AUDIENCE)
    .setIssuedAt(now)
    .setExpirationTime(now + LOGIN_STATE_TTL_SECONDS)
    .encrypt(key(encryptionKey));
}

/** The login state, or undefined when the token is missing, tampered with, foreign or expired. */
export async function openLoginState(
  sealed: string | undefined,
  encryptionKey: string,
  clock: Clock,
): Promise<LoginState | undefined> {
  if (sealed === undefined || sealed === '') return undefined;
  try {
    const { payload: claims } = await jwtDecrypt(sealed, key(encryptionKey), {
      audience: AUDIENCE,
      currentDate: clock.now(),
      keyManagementAlgorithms: ['dir'],
      contentEncryptionAlgorithms: ['A256GCM'],
    });
    const parsed = payload.safeParse(claims);
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}
