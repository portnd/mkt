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
  checkAnswer,
  checkQuestion,
  MAX_OPEN_QUESTIONS,
  type InboxQuestion,
  type InboxQuestionId,
} from '../domain/inbox-question.js';
import type { Actor } from '../domain/trend-signal.js';
import { keyActor, openKey } from './inbox.js';
import type { BrandFacts, BrandRef, GrowthUnitOfWork, InspirationKeyLookup } from './ports.js';

/** Questions listed per request at most. */
export const MAX_QUESTION_PAGE = 100;

export interface InboxQuestionsDependencies {
  readonly uow: GrowthUnitOfWork;
  readonly brands: BrandFacts;
  readonly containsPersonalData: (text: string) => boolean;
  readonly ids: IdGenerator;
  readonly clock: Clock;
  readonly inboxKeys?: InspirationKeyLookup;
}

export interface InboxQuestions {
  /** Leaves a question for the client's bot to pick up; nothing is sent to anyone. */
  askInboxQuestion(
    ref: BrandRef,
    question: string,
    by: Actor,
  ): Promise<Result<InboxQuestion, AppError>>;
  /** Newest first, every status. */
  listInboxQuestions(
    ref: BrandRef,
    limit: number,
  ): Promise<Result<readonly InboxQuestion[], AppError>>;
  /** Takes an open question back. Idempotent; an answered one stays answered. */
  withdrawInboxQuestion(
    ref: BrandRef,
    id: InboxQuestionId,
    by: Actor,
  ): Promise<Result<InboxQuestion, AppError>>;
  /** The open questions of the key's brand, oldest first; notes when each was first read. */
  questionsForKey(rawKey: string): Promise<Result<readonly InboxQuestion[], AppError>>;
  /** One answer to one open question of the key's brand. The same answer again is accepted. */
  answerFromKey(
    rawKey: string,
    id: InboxQuestionId,
    answer: string,
  ): Promise<Result<InboxQuestion, AppError>>;
}

const notFound = (what: string) => new AppError('NOT_FOUND', `${what} not found`);
const conflict = (reason: string, message: string) =>
  new AppError('CONFLICT', message, { details: { reason } });

/**
 * Questions between the team and a client's own bot (ADR 0083). The team leaves a question; a bot
 * whose key was made for it comes for the open ones and brings back one answer each. Both sides
 * are words only, and text with personal data is refused: a question leaves for a third party's
 * bot, and an answer is read by Claude.
 */
export function createInboxQuestions(deps: InboxQuestionsDependencies): InboxQuestions {
  const scope = (tenantId: TenantId) => ({ tenantId });
  const withoutPersonalData = (
    field: 'question' | 'answer',
    checked: Result<string, AppError>,
  ): Result<string, AppError> =>
    checked.ok && deps.containsPersonalData(checked.value)
      ? err(
          new AppError(
            'VALIDATION_FAILED',
            `Invalid ${field}: it holds personal data (an email, phone, ID or card number or a LINE ID)`,
            { details: { field, reason: 'personal_data' } },
          ),
        )
      : checked;

  /** The key's brand, when the key was made for questions too. */
  const openForQuestions = async (rawKey: string) => {
    const key = await openKey(deps.inboxKeys, rawKey);
    if (!key.ok || key.value.answersQuestions) return key;
    return err(
      new AppError('FORBIDDEN', 'This key only adds links', {
        details: { reason: 'key_sends_only' },
      }),
    );
  };

  return {
    async askInboxQuestion(ref, questionInput, by) {
      const question = withoutPersonalData('question', checkQuestion(questionInput));
      if (!question.ok) return question;
      if (!(await deps.brands.brandExists(ref))) return err(notFound('Brand'));
      const now = deps.clock.now();
      const asked: InboxQuestion = {
        id: deps.ids.next<'InboxQuestionId'>(),
        tenantId: ref.tenantId,
        brandId: ref.brandId,
        question: question.value,
        status: 'open',
        askedBy: by,
        askedAt: now,
        fetchedAt: null,
        answer: null,
        answeredAt: null,
        answeredKeyId: null,
      };
      return deps.uow.run(scope(ref.tenantId), async (tx) => {
        if ((await tx.inboxQuestions.countOpen(ref.brandId)) >= MAX_OPEN_QUESTIONS) {
          return err(conflict('too_many_questions', 'Too many open questions'));
        }
        await tx.inboxQuestions.insert(asked);
        expectOk(
          await tx.effects.audit({
            occurredAt: now,
            actor: by,
            action: 'growth.inbox_question_asked',
            target: { type: 'inbox_question', id: asked.id },
            // Ids only: the words are the team's and the client's.
            metadata: { brandId: ref.brandId, questionId: asked.id },
          }),
        );
        return ok(asked);
      });
    },

    async listInboxQuestions(ref, limit) {
      if (!(await deps.brands.brandExists(ref))) return err(notFound('Brand'));
      const capped = Math.min(Math.max(limit, 1), MAX_QUESTION_PAGE);
      return ok(
        await deps.uow.run(scope(ref.tenantId), (tx) =>
          tx.inboxQuestions.list(ref.brandId, capped),
        ),
      );
    },

    withdrawInboxQuestion: (ref, id, by) =>
      deps.uow.run(scope(ref.tenantId), async (tx): Promise<Result<InboxQuestion, AppError>> => {
        const found = await tx.inboxQuestions.findForUpdate(ref.brandId, id);
        if (found === undefined) return err(notFound('Question'));
        if (found.status === 'withdrawn') return ok(found);
        if (found.status === 'answered') {
          return err(conflict('already_answered', 'The question has its answer'));
        }
        const now = deps.clock.now();
        const withdrawn: InboxQuestion = { ...found, status: 'withdrawn' };
        await tx.inboxQuestions.close(withdrawn);
        expectOk(
          await tx.effects.audit({
            occurredAt: now,
            actor: by,
            action: 'growth.inbox_question_withdrawn',
            target: { type: 'inbox_question', id },
            metadata: { brandId: ref.brandId, questionId: id },
          }),
        );
        return ok(withdrawn);
      }),

    async questionsForKey(rawKey) {
      const key = await openForQuestions(rawKey);
      if (!key.ok) return key;
      const { tenantId, brandId, id } = key.value;
      const now = deps.clock.now();
      return ok(
        await deps.uow.run(scope(tenantId), async (tx) => {
          await tx.inspirationKeys.touch(id, now);
          return tx.inboxQuestions.fetchOpen(brandId, now);
        }),
      );
    },

    async answerFromKey(rawKey, questionId, answerInput) {
      const key = await openForQuestions(rawKey);
      if (!key.ok) return key;
      const answer = withoutPersonalData('answer', checkAnswer(answerInput));
      if (!answer.ok) return answer;
      const { tenantId, brandId, id: keyId } = key.value;
      const now = deps.clock.now();
      return deps.uow.run(scope(tenantId), async (tx): Promise<Result<InboxQuestion, AppError>> => {
        await tx.inspirationKeys.touch(keyId, now);
        const found = await tx.inboxQuestions.findForUpdate(brandId, questionId);
        if (found === undefined) return err(notFound('Question'));
        if (found.status === 'answered') {
          // A bot that lost the first reply sends the same answer again; that is not a second one.
          return found.answer === answer.value && found.answeredKeyId === keyId
            ? ok(found)
            : err(conflict('already_answered', 'The question has its answer'));
        }
        if (found.status === 'withdrawn') {
          return err(conflict('question_withdrawn', 'The question was taken back'));
        }
        const answered: InboxQuestion = {
          ...found,
          status: 'answered',
          fetchedAt: found.fetchedAt ?? now,
          answer: answer.value,
          answeredAt: now,
          answeredKeyId: keyId,
        };
        await tx.inboxQuestions.close(answered);
        expectOk(
          await tx.effects.audit({
            occurredAt: now,
            actor: keyActor(keyId),
            action: 'growth.inbox_question_answered',
            target: { type: 'inbox_question', id: questionId },
            metadata: { brandId, questionId, keyId },
          }),
        );
        return ok(answered);
      });
    },
  };
}
