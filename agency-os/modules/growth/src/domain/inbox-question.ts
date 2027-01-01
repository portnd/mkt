import { AppError, err, ok, type Id, type Result, type TenantId } from '@agency-os/kernel';
import type { InspirationKeyId } from './inbox-key.js';
import { cleanLine, type Actor, type BrandId } from './trend-signal.js';

export type InboxQuestionId = Id<'InboxQuestionId'>;

/** `open` waits for the client's bot, `answered` has its answer, `withdrawn` was taken back. */
export const INBOX_QUESTION_STATUSES = ['open', 'answered', 'withdrawn'] as const;
export type InboxQuestionStatus = (typeof INBOX_QUESTION_STATUSES)[number];

export const MAX_QUESTION_CHARS = 500;
export const MAX_ANSWER_CHARS = 2_000;
/** Questions one brand may have waiting: a client asked twenty things answers none. */
export const MAX_OPEN_QUESTIONS = 20;

export interface InboxQuestion {
  readonly id: InboxQuestionId;
  readonly tenantId: TenantId;
  readonly brandId: BrandId;
  readonly question: string;
  readonly status: InboxQuestionStatus;
  readonly askedBy: Actor;
  readonly askedAt: Date;
  /** When a bot first read it. */
  readonly fetchedAt: Date | null;
  readonly answer: string | null;
  readonly answeredAt: Date | null;
  readonly answeredKeyId: InspirationKeyId | null;
}

const line =
  (field: 'question' | 'answer', max: number) =>
  (raw: string): Result<string, AppError> => {
    const text = cleanLine(raw);
    return text === '' || Array.from(text).length > max
      ? err(
          new AppError('VALIDATION_FAILED', `Invalid ${field}: 1–${String(max)} characters`, {
            details: { field },
          }),
        )
      : ok(text);
  };

export const checkQuestion = line('question', MAX_QUESTION_CHARS);
export const checkAnswer = line('answer', MAX_ANSWER_CHARS);
