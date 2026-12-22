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
  canMoveLink,
  extractLinks,
  MAX_LINKS_PER_ADD,
  MAX_NOTE_CHARS,
  MAX_WAITING_LINKS,
  normalizeLink,
  validateLearning,
  validateNote,
  type InspirationLink,
  type InspirationLinkId,
  type InspirationSource,
  type InspirationStatus,
} from '../domain/inspiration.js';
import type { Actor } from '../domain/trend-signal.js';
import type {
  BrandFacts,
  BrandRef,
  GrowthTransaction,
  GrowthUnitOfWork,
  InspirationListQuery,
} from './ports.js';

/** Links listed per request at most. */
export const MAX_INSPIRATION_PAGE = 200;

export interface InspirationDependencies {
  readonly uow: GrowthUnitOfWork;
  readonly brands: BrandFacts;
  /** True when text holds personal identifiers (email, phone, ID or card number, LINE ID). */
  readonly containsPersonalData: (text: string) => boolean;
  /**
   * Told after links that wait for Claude were saved, so it can be asked to learn from them
   * (ADR 0078). It never fails the add: the links are kept whatever becomes of it.
   */
  readonly linksWaiting?: ((ref: BrandRef, actor: Actor) => Promise<void>) | undefined;
  readonly ids: IdGenerator;
  readonly clock: Clock;
}

/** Why one pasted link was not added. */
export type RejectedReason = 'invalid' | 'personal_data' | 'board_full' | 'too_many';

export interface AddLinksInput {
  /** Addresses, each with its own note when it has one. */
  readonly items?: readonly { readonly url: string; readonly note?: string | undefined }[];
  /**
   * Free text with addresses in it (a list, or a chat bot's summary). Each address is kept with
   * what the text says about it.
   */
  readonly text?: string | undefined;
  /** One note for every address found in `text`, or for `items` that have none of their own. */
  readonly note?: string | undefined;
  readonly source: InspirationSource;
}

export interface AddLinksOutcome {
  /** New on the board, waiting for Claude. */
  readonly added: readonly InspirationLink[];
  /** Already on the board; at most their missing note was filled in. */
  readonly duplicates: readonly InspirationLink[];
  /** Put aside before and brought back, or could not be read and now came with words about it. */
  readonly restored: readonly InspirationLink[];
  readonly rejected: readonly { readonly input: string; readonly reason: RejectedReason }[];
}

export interface Inspiration {
  addInspirationLinks(
    ref: BrandRef,
    input: AddLinksInput,
    actor: Actor,
  ): Promise<Result<AddLinksOutcome, AppError>>;
  listInspiration(
    ref: BrandRef,
    query: InspirationListQuery,
  ): Promise<Result<readonly InspirationLink[], AppError>>;
  /** Claude read the page: what it is and how the brand can use it. */
  learnInspiration(
    ref: BrandRef,
    id: InspirationLinkId,
    learning: { readonly summary: string; readonly takeaway: string },
    actor: Actor,
  ): Promise<Result<InspirationLink, AppError>>;
  /** Moves a link to `unreadable` (Claude could not open it), `dismissed` or back to `new`. */
  setInspirationStatus(
    ref: BrandRef,
    id: InspirationLinkId,
    status: Exclude<InspirationStatus, 'learned'>,
    actor: Actor,
  ): Promise<Result<InspirationLink, AppError>>;
}

/** A link brought back keeps what Claude had learned: it is `learned` again, else it waits. */
const backTo = (link: InspirationLink): 'new' | 'learned' =>
  link.learnedSummary === null ? 'new' : 'learned';

/** The person's note and what the paste says about the link, in one line within the limit. */
const withWords = (note: string | null, words: string | undefined): string | null => {
  const both = [note, words].filter((part) => part !== null && part !== undefined).join(' · ');
  return both === '' ? null : Array.from(both).slice(0, MAX_NOTE_CHARS).join('').trim();
};

const notFound = (what: string) => new AppError('NOT_FOUND', `${what} not found`);

/**
 * The inspiration board (ADR 0076): public links a person pastes for Claude to read and learn the
 * brand's taste from. Only text is kept: the address, a short note and what Claude learned; a
 * note or a learning with personal data is refused. Nothing is fetched here.
 */
export function createInspiration(deps: InspirationDependencies): Inspiration {
  const scope = (tenantId: TenantId) => ({ tenantId });

  const change = (
    ref: BrandRef,
    id: InspirationLinkId,
    work: (
      tx: GrowthTransaction,
      link: InspirationLink,
    ) => Promise<Result<InspirationLink, AppError>>,
  ) =>
    deps.uow.run(scope(ref.tenantId), async (tx) => {
      const link = await tx.inspiration.find(ref.brandId, id, true);
      return link === undefined ? err(notFound('Inspiration link')) : work(tx, link);
    });

  const refused = (link: InspirationLink, status: InspirationStatus) =>
    err(
      new AppError(
        'CONFLICT',
        `An inspiration link that is ${link.status} cannot become ${status}`,
        {
          details: { reason: 'invalid_transition', from: link.status, to: status },
        },
      ),
    );

  return {
    async addInspirationLinks(ref, input, actor) {
      const common = validateNote(input.note);
      if (!common.ok) return common;
      const wanted = [
        ...(input.items ?? []).map((item) => ({
          url: item.url,
          note: item.note,
          words: undefined,
        })),
        ...extractLinks(input.text ?? '').map((link) => ({ ...link, note: undefined })),
      ];
      if (wanted.length === 0) {
        return err(
          new AppError(
            'VALIDATION_FAILED',
            'Invalid inspiration link: paste at least one https address',
            {
              details: { field: 'links' },
            },
          ),
        );
      }
      if (!(await deps.brands.brandExists(ref))) return err(notFound('Brand'));
      const now = deps.clock.now();
      const outcome = await deps.uow.run(scope(ref.tenantId), async (tx) => {
        const added: InspirationLink[] = [];
        const duplicates: InspirationLink[] = [];
        const restored: InspirationLink[] = [];
        const rejected: { input: string; reason: RejectedReason }[] = [];
        let waiting = await tx.inspiration.countWaiting(ref.brandId);
        const seen = new Set<string>();
        for (const [index, item] of wanted.entries()) {
          if (index >= MAX_LINKS_PER_ADD) {
            rejected.push({ input: item.url, reason: 'too_many' });
            continue;
          }
          const link = normalizeLink(item.url);
          const note = validateNote(item.note ?? input.note);
          if (!link.ok || !note.ok) {
            rejected.push({ input: item.url, reason: 'invalid' });
            continue;
          }
          // The same post twice in one paste is one link.
          if (seen.has(link.value.urlKey)) continue;
          seen.add(link.value.urlKey);
          if (note.value !== null && deps.containsPersonalData(note.value)) {
            rejected.push({ input: item.url, reason: 'personal_data' });
            continue;
          }
          // Words taken from a paste nobody checked are left out rather than refuse the link.
          const words =
            item.words !== undefined && deps.containsPersonalData(item.words)
              ? undefined
              : item.words;
          const about = withWords(note.value, words);
          const known = await tx.inspiration.findByKey(ref.brandId, link.value.urlKey, true);
          if (known !== undefined) {
            if (known.status === 'dismissed') {
              const back = backTo(known);
              restored.push(await tx.inspiration.update({ ...known, status: back }));
              if (back === 'new') waiting += 1;
            } else if (known.status === 'unreadable' && about !== null) {
              restored.push(await tx.inspiration.update({ ...known, status: 'new', note: about }));
              waiting += 1;
            } else if (known.status === 'new' && known.note === null && about !== null) {
              duplicates.push(await tx.inspiration.update({ ...known, note: about }));
            } else {
              duplicates.push(known);
            }
            continue;
          }
          if (waiting >= MAX_WAITING_LINKS) {
            rejected.push({ input: item.url, reason: 'board_full' });
            continue;
          }
          const created: InspirationLink = {
            id: deps.ids.next<'InspirationLinkId'>(),
            tenantId: ref.tenantId,
            brandId: ref.brandId,
            ...link.value,
            note: about,
            status: 'new',
            learnedSummary: null,
            learnedTakeaway: null,
            learnedAt: null,
            learnedBy: null,
            addedVia: input.source,
            addedBy: actor,
            createdAt: now,
            updatedAt: now,
          };
          await tx.inspiration.insert(created);
          added.push(created);
          waiting += 1;
        }
        if (added.length + restored.length > 0) {
          expectOk(
            await tx.effects.audit({
              occurredAt: now,
              actor,
              action: 'growth.inspiration_added',
              target: { type: 'brand', id: ref.brandId },
              // Counts and ids only: the notes are the person's words and may name people.
              metadata: {
                brandId: ref.brandId,
                via: input.source,
                added: added.length,
                restored: restored.length,
                duplicates: duplicates.length,
                rejected: rejected.length,
                linkIds: [...added, ...restored].map((link) => link.id),
              },
            }),
          );
        }
        return { added, duplicates, restored, rejected };
      });
      // After the links are saved: an order for Claude must never outlive an add that failed.
      if ([...outcome.added, ...outcome.restored].some((link) => link.status === 'new')) {
        await deps.linksWaiting?.(ref, actor);
      }
      return ok(outcome);
    },

    async listInspiration(ref, query) {
      const limit = Math.min(Math.max(query.limit, 1), MAX_INSPIRATION_PAGE);
      if (!(await deps.brands.brandExists(ref))) return err(notFound('Brand'));
      return ok(
        await deps.uow.run(scope(ref.tenantId), (tx) =>
          tx.inspiration.list(ref.brandId, { ...query, limit }),
        ),
      );
    },

    async learnInspiration(ref, id, learning, actor) {
      const valid = validateLearning(learning);
      if (!valid.ok) return valid;
      for (const field of ['summary', 'takeaway'] as const) {
        if (deps.containsPersonalData(valid.value[field])) {
          return err(
            new AppError(
              'VALIDATION_FAILED',
              'Invalid inspiration link: the text holds personal data (an email, phone, ID or card number or a LINE ID); write what the public page shows, never about a person',
              { details: { field, reason: 'personal_data' } },
            ),
          );
        }
      }
      const now = deps.clock.now();
      return change(ref, id, async (tx, link) => {
        if (!canMoveLink(link.status, 'learned')) return refused(link, 'learned');
        const learned = await tx.inspiration.update({
          ...link,
          status: 'learned',
          learnedSummary: valid.value.summary,
          learnedTakeaway: valid.value.takeaway,
          learnedAt: now,
          learnedBy: actor,
        });
        expectOk(
          await tx.effects.audit({
            occurredAt: now,
            actor,
            action: 'growth.inspiration_learned',
            target: { type: 'inspiration_link', id: link.id },
            metadata: { brandId: ref.brandId, linkId: link.id, platform: link.platform },
          }),
        );
        return ok(learned);
      });
    },

    async setInspirationStatus(ref, id, status, actor) {
      const now = deps.clock.now();
      return change(ref, id, async (tx, link) => {
        if (!canMoveLink(link.status, status)) return refused(link, status);
        const target = status === 'new' && link.status === 'dismissed' ? backTo(link) : status;
        const moved = await tx.inspiration.update({ ...link, status: target });
        expectOk(
          await tx.effects.audit({
            occurredAt: now,
            actor,
            action: `growth.inspiration_${status}`,
            target: { type: 'inspiration_link', id: link.id },
            metadata: { brandId: ref.brandId, linkId: link.id, from: link.status },
          }),
        );
        return ok(moved);
      });
    },
  };
}
