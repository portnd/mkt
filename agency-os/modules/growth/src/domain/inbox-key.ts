import { createHash } from 'node:crypto';
import { AppError, err, ok, type Id, type Result, type TenantId } from '@agency-os/kernel';
import type { BrandId } from './trend-signal.js';

export type InspirationKeyId = Id<'InspirationKeyId'>;
declare const KEY: unique symbol;
/** A send-only key as the person holds it: `ik_` and 43 characters. Never stored. */
export type InspirationKeySecret = string & { readonly [KEY]: true };

export const INSPIRATION_KEY_BYTES = 32;
const KEY_PATTERN = /^ik_[A-Za-z0-9_-]{43}$/;
export const MAX_KEY_LABEL_CHARS = 60;
/** Keys one brand may have at once (revoked ones do not count). */
export const MAX_ACTIVE_KEYS = 5;

export interface InspirationKey {
  readonly id: InspirationKeyId;
  readonly tenantId: TenantId;
  readonly brandId: BrandId;
  readonly label: string;
  /** May also read the brand's open questions and answer them (ADR 0083); else it only adds links. */
  readonly answersQuestions: boolean;
  readonly createdBy: string;
  readonly createdAt: Date;
  readonly lastUsedAt: Date | null;
  readonly revokedAt: Date | null;
}

/** 32 random bytes as `ik_` + unpadded base64url; the prefix lets a leaked key be recognised. */
export function encodeInspirationKey(bytes: Uint8Array): InspirationKeySecret {
  if (bytes.length !== INSPIRATION_KEY_BYTES) {
    throw new RangeError(`An inspiration key needs exactly ${String(INSPIRATION_KEY_BYTES)} bytes`);
  }
  return `ik_${Buffer.from(bytes).toString('base64url')}` as InspirationKeySecret;
}

/** Nothing about why: an unknown, revoked or malformed key all read the same. */
export const unknownKey = (): AppError =>
  new AppError('UNAUTHENTICATED', 'Unknown inspiration key');

export function parseInspirationKey(raw: string): Result<InspirationKeySecret, AppError> {
  return KEY_PATTERN.test(raw) ? ok(raw as InspirationKeySecret) : err(unknownKey());
}

/** SHA-256 of the key as lower-case hex, the form growth.current_inspiration_key_sha256() reads. */
export function hashInspirationKey(key: InspirationKeySecret): string {
  return createHash('sha256').update(key, 'utf8').digest('hex');
}

/** A name a person can tell keys apart by, such as "Grok Bot ของแกม". One line, at most 60. */
export function checkKeyLabel(raw: string): Result<string, AppError> {
  const label = raw.normalize('NFC').replace(/\s+/g, ' ').trim();
  // eslint-disable-next-line no-control-regex -- control characters are exactly what is refused
  const clean = label.replace(/[\u0000-\u001f\u007f-\u009f]/g, '');
  if (clean !== label || label === '' || Array.from(label).length > MAX_KEY_LABEL_CHARS) {
    return err(
      new AppError(
        'VALIDATION_FAILED',
        `Invalid key name: one line of 1–${String(MAX_KEY_LABEL_CHARS)} characters`,
        { details: { field: 'label' } },
      ),
    );
  }
  return ok(label);
}
