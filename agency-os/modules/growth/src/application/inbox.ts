import {
  AppError,
  err,
  expectOk,
  ok,
  type Clock,
  type IdGenerator,
  type Result,
  type TenantId,
} from '@agency-os/kernel';
import {
  checkKeyLabel,
  encodeInspirationKey,
  hashInspirationKey,
  INSPIRATION_KEY_BYTES,
  MAX_ACTIVE_KEYS,
  parseInspirationKey,
  unknownKey,
  type InspirationKey,
  type InspirationKeyId,
  type InspirationKeySecret,
} from '../domain/inbox-key.js';
import type { Actor } from '../domain/trend-signal.js';
import type { AddLinksInput, AddLinksOutcome, Inspiration } from './inspiration.js';
import type {
  BrandFacts,
  BrandRef,
  FoundInspirationKey,
  GrowthUnitOfWork,
  InspirationKeyLookup,
  SecureRandom,
} from './ports.js';

/** Keys listed per brand at most; only those that still work are listed. */
export const MAX_LISTED_KEYS = 50;

export interface InboxDependencies {
  readonly uow: GrowthUnitOfWork;
  readonly brands: BrandFacts;
  readonly ids: IdGenerator;
  readonly clock: Clock;
  /** Without these the inbox is off: nothing is made and every key reads as unknown. */
  readonly random?: SecureRandom;
  readonly keys?: InspirationKeyLookup;
}

export interface Inbox {
  /** Makes a send-only key for the brand; the secret is returned once and never stored. */
  createInspirationKey(
    ref: BrandRef,
    label: string,
    by: Actor,
    /** Opt in to questions and answers (ADR 0083); without it the key only adds links. */
    rights?: { readonly answersQuestions?: boolean },
  ): Promise<
    Result<{ readonly key: InspirationKey; readonly secret: InspirationKeySecret }, AppError>
  >;
  /** The keys that still work, newest first; a revoked one is gone from here. */
  listInspirationKeys(ref: BrandRef): Promise<Result<readonly InspirationKey[], AppError>>;
  /** Idempotent: a key already revoked stays revoked. */
  revokeInspirationKey(
    ref: BrandRef,
    id: InspirationKeyId,
    by: Actor,
  ): Promise<Result<void, AppError>>;
  /** Adds links on behalf of the key, to the one brand it belongs to; nothing else is reachable. */
  acceptFromKey(
    rawKey: string,
    input: Pick<AddLinksInput, 'items' | 'text' | 'note'>,
  ): Promise<Result<AddLinksOutcome, AppError>>;
}

/** The presented key's own row; unknown, malformed and revoked keys all read the same. */
export async function openKey(
  keys: InspirationKeyLookup | undefined,
  rawKey: string,
): Promise<Result<FoundInspirationKey, AppError>> {
  const key = parseInspirationKey(rawKey);
  if (!key.ok) return key;
  const found = await keys?.find(hashInspirationKey(key.value));
  return found === undefined || found.revoked ? err(unknownKey()) : ok(found);
}

/** Who did it, in the audit log and on what was added. */
export const keyActor = (id: InspirationKeyId): Actor => ({
  type: 'agent',
  id: `inspiration-key:${id}`,
});

const notFound = () => new AppError('NOT_FOUND', 'Inspiration key not found');

/**
 * The inspiration board's send-only keys (ADR 0077). A key opens one thing: adding links, with the
 * source `inbox`, to its own brand (and, for a key made for it, the questions of ADR 0083). The key is made by a person who may manage them, shown once,
 * and only its SHA-256 is kept.
 */
export function createInbox(
  deps: InboxDependencies,
  board: Pick<Inspiration, 'addInspirationLinks'>,
): Inbox {
  const scope = (tenantId: TenantId) => ({ tenantId });
  return {
    async createInspirationKey(ref, labelInput, by, rights) {
      const label = checkKeyLabel(labelInput);
      if (!label.ok) return label;
      const { random } = deps;
      if (random === undefined) {
        return err(new AppError('CONFIG_INVALID', 'The inspiration inbox is not configured'));
      }
      if (by.type !== 'user') {
        return err(new AppError('FORBIDDEN', 'Only a person makes an inspiration key'));
      }
      if (!(await deps.brands.brandExists(ref))) {
        return err(new AppError('NOT_FOUND', 'Brand not found'));
      }
      const now = deps.clock.now();
      const secret = encodeInspirationKey(random.bytes(INSPIRATION_KEY_BYTES));
      const key: InspirationKey = {
        id: deps.ids.next<'InspirationKeyId'>(),
        tenantId: ref.tenantId,
        brandId: ref.brandId,
        label: label.value,
        answersQuestions: rights?.answersQuestions ?? false,
        createdBy: by.id,
        createdAt: now,
        lastUsedAt: null,
        revokedAt: null,
      };
      return deps.uow.run(scope(ref.tenantId), async (tx) => {
        if ((await tx.inspirationKeys.countActive(ref.brandId)) >= MAX_ACTIVE_KEYS) {
          return err(
            new AppError('CONFLICT', 'Too many inspiration keys', {
              details: { reason: 'too_many_keys' },
            }),
          );
        }
        await tx.inspirationKeys.insert(key, hashInspirationKey(secret));
        expectOk(
          await tx.effects.audit({
            occurredAt: now,
            actor: by,
            action: 'growth.inspiration_key_created',
            target: { type: 'inspiration_key', id: key.id },
            // The name is the person's word for the bot; the key itself never reaches the log.
            metadata: {
              brandId: ref.brandId,
              keyId: key.id,
              answersQuestions: key.answersQuestions,
            },
          }),
        );
        return ok({ key, secret });
      });
    },

    async listInspirationKeys(ref) {
      if (!(await deps.brands.brandExists(ref))) {
        return err(new AppError('NOT_FOUND', 'Brand not found'));
      }
      return ok(
        await deps.uow.run(scope(ref.tenantId), (tx) =>
          tx.inspirationKeys.list(ref.brandId, MAX_LISTED_KEYS),
        ),
      );
    },

    revokeInspirationKey: (ref, id, by) =>
      deps.uow.run(scope(ref.tenantId), async (tx): Promise<Result<void, AppError>> => {
        const key = await tx.inspirationKeys.find(ref.brandId, id, true);
        if (key === undefined) return err(notFound());
        if (key.revokedAt !== null) return ok(undefined);
        const now = deps.clock.now();
        await tx.inspirationKeys.revoke(key.id, now);
        expectOk(
          await tx.effects.audit({
            occurredAt: now,
            actor: by,
            action: 'growth.inspiration_key_revoked',
            target: { type: 'inspiration_key', id: key.id },
            metadata: { brandId: ref.brandId, keyId: key.id },
          }),
        );
        return ok(undefined);
      }),

    async acceptFromKey(rawKey, input) {
      const key = await openKey(deps.keys, rawKey);
      if (!key.ok) return key;
      const found = key.value;
      const ref = { tenantId: found.tenantId, brandId: found.brandId };
      const done = await board.addInspirationLinks(
        ref,
        { ...input, source: 'inbox' },
        keyActor(found.id),
      );
      // Used means it was understood: a key whose paste was refused outright is still used.
      await deps.uow.run(scope(ref.tenantId), (tx) =>
        tx.inspirationKeys.touch(found.id, deps.clock.now()),
      );
      return done;
    },
  };
}
