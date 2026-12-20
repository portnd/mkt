import { AppError, err, ok, type Brand, type Result } from '@agency-os/kernel';

/** A normalised (trimmed, lower-case) email address that satisfies the database CHECKs. */
export type Email = Brand<string, 'Email'>;

export const MAX_EMAIL_LENGTH = 320;
/** The same shape the database checks (users_email_format, invitations_email_format). */
const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function invalid(field: string, message: string): AppError {
  return new AppError('VALIDATION_FAILED', message, { details: { field } });
}

export function parseEmail(raw: string): Result<Email, AppError> {
  const email = raw.trim().toLowerCase();
  if (email.length > MAX_EMAIL_LENGTH || !EMAIL_PATTERN.test(email)) {
    return err(invalid('email', 'email must be a valid address'));
  }
  return ok(email as Email);
}

export const MAX_NAME_LENGTH = 200;

/** A tenant or person name: trimmed, 1–200 characters (tenants_name_length, users_display_name_length). */
export function parseName(field: 'name' | 'displayName', raw: string): Result<string, AppError> {
  const name = raw.trim();
  if (name.length === 0 || name.length > MAX_NAME_LENGTH) {
    return err(invalid(field, `${field} must be 1–${String(MAX_NAME_LENGTH)} characters`));
  }
  return ok(name);
}

export const MIN_USERNAME_LENGTH = 3;
export const MAX_USERNAME_LENGTH = 32;
const NAME_SEPARATORS = '._-';
const LOWER_LETTERS_AND_DIGITS = 'abcdefghijklmnopqrstuvwxyz0123456789';

/**
 * The name a person signs in with, chosen when they accept an invitation (ADR 0071): 3–32 lower-case
 * letters, digits and the separators `.` `_` `-`, starting and ending with a letter or digit. Capitals
 * are folded (the identity provider keeps usernames lower-case). An `@` is never allowed, so a
 * username can never read as somebody else's email address, which also signs in. A character scan,
 * not a regex: the value is untrusted input.
 */
export function parseUsername(raw: string): Result<string, AppError> {
  const username = raw.trim().toLowerCase();
  const refuse = (why: string) => err(invalid('username', why));
  if (username.length < MIN_USERNAME_LENGTH || username.length > MAX_USERNAME_LENGTH) {
    return refuse(
      `username must be ${String(MIN_USERNAME_LENGTH)}–${String(MAX_USERNAME_LENGTH)} characters`,
    );
  }
  for (let index = 0; index < username.length; index += 1) {
    const char = username.charAt(index);
    const inner = index > 0 && index < username.length - 1;
    const allowed =
      LOWER_LETTERS_AND_DIGITS.includes(char) || (inner && NAME_SEPARATORS.includes(char));
    if (!allowed) {
      return refuse(
        'username may hold letters a–z, digits and . _ - inside, and starts and ends with a letter or digit',
      );
    }
  }
  return ok(username);
}

export type TenantSlug = Brand<string, 'TenantSlug'>;

/** Mirrors tenants_slug_format: lower-case letters, digits and inner hyphens, at most 63. */
const SLUG_PATTERN = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;

export function parseSlug(raw: string): Result<TenantSlug, AppError> {
  return SLUG_PATTERN.test(raw)
    ? ok(raw as TenantSlug)
    : err(invalid('slug', 'slug must be lower-case letters, digits and inner hyphens (≤ 63)'));
}

/**
 * The tenant statuses (tenants_status_valid). Provisioning moves a tenant between active and
 * suspended; offboarding is the PDPA workflow (paused) and is never set or undone here.
 */
export const TENANT_STATUSES = ['active', 'suspended', 'offboarded'] as const;
export type TenantStatus = (typeof TENANT_STATUSES)[number];
export const SETTABLE_TENANT_STATUSES = ['active', 'suspended'] as const;
export type SettableTenantStatus = (typeof SETTABLE_TENANT_STATUSES)[number];

/** Checks a status change; `undefined` means nothing changes. */
export function changeTenantStatus(
  current: TenantStatus,
  next: SettableTenantStatus,
): Result<SettableTenantStatus | undefined, AppError> {
  if (current === 'offboarded') {
    return err(
      new AppError('CONFLICT', 'An offboarded tenant cannot be reactivated or suspended', {
        details: { reason: 'tenant_offboarded' },
      }),
    );
  }
  return ok(current === next ? undefined : next);
}

/**
 * Monthly AI/API spend caps are kept in USD micro-units, the cost ledger's currency
 * (core.tenant_budgets, ADR 0048). The upper bound only catches typing mistakes.
 */
export const BUDGET_CURRENCY = 'USD';
export const MAX_MONTHLY_CAP_MICROS = 100_000n * 1_000_000n;
export const DEFAULT_WARNING_RATIO = '0.80';

export interface BudgetInput {
  readonly monthlyCapMicros: bigint;
  /** A two-decimal ratio in (0, 1); defaults to 0.80. */
  readonly warningRatio?: string;
}

export interface Budget {
  readonly monthlyCapMicros: bigint;
  readonly currency: typeof BUDGET_CURRENCY;
  readonly warningRatio: string;
}

const RATIO_PATTERN = /^0\.(0[1-9]|[1-9][0-9]?)$/;

export function parseBudget(input: BudgetInput): Result<Budget, AppError> {
  if (input.monthlyCapMicros <= 0n || input.monthlyCapMicros > MAX_MONTHLY_CAP_MICROS) {
    return err(
      invalid('monthlyCapMicros', 'the monthly cap must be above 0 and at most USD 100,000'),
    );
  }
  const warningRatio = input.warningRatio ?? DEFAULT_WARNING_RATIO;
  if (!RATIO_PATTERN.test(warningRatio)) {
    return err(invalid('warningRatio', 'the warning ratio must be between 0.01 and 0.99'));
  }
  return ok({
    monthlyCapMicros: input.monthlyCapMicros,
    currency: BUDGET_CURRENCY,
    warningRatio: warningRatio.padEnd(4, '0'),
  });
}

/** What a deleted account's row is left with (ADR 0072; mirrors users_deleted_tombstone). */
export const TOMBSTONE_NAME = 'ผู้ใช้ที่ถูกลบ';
export const tombstoneEmail = (userId: string): string => `deleted-${userId}@deleted.invalid`;
export const tombstoneSubject = (userId: string): string => `deleted:${userId}`;
