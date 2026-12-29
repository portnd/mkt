import {
  CHECK_OUTCOMES,
  CHECK_RESULTS,
  MAX_ABOUT_CHARS,
  MAX_DESIGN_LOOK_CHARS,
  MAX_DESIGN_NAME_CHARS,
  MAX_OPEN_QUESTIONS,
  MAX_PRIORITIES,
  MAX_QUOTE_CHARS,
  MAX_READ_LABEL_CHARS,
  MAX_READ_LINE_CHARS,
  MAX_READ_SUMMARY_CHARS,
  MAX_REFERENCE_LOOK_CHARS,
  MAX_ROUND_CHARS,
  MAX_RULES,
  MAX_SHOWN_DESIGNS,
  MAX_SHOWN_REASON_CHARS,
  MAX_STATEMENTS,
  MAX_STATEMENTS_PER_CALL,
  MAX_TENSIONS,
  VERDICTS,
  VOICES,
} from '@agency-os/web/contract';
import { z } from 'zod';
import { actor, instant } from './research-schemas.js';

/**
 * Request and response schemas of the client read routes (ADR 0079). The DTO types the port and
 * the adapter use are derived from them.
 */

const id = z.uuid();
const date = z.iso.date();
const url = z.url({ protocol: /^https$/ }).max(2_048);
const text = (max: number) => z.string().min(1).max(max);

const meaning = z.strictObject({ statementId: id, meaning: text(MAX_READ_LINE_CHARS) });
const setAside = z.strictObject({ statementId: id, reason: text(MAX_READ_LINE_CHARS) });
const grounded = z.strictObject({
  text: text(MAX_READ_LINE_CHARS),
  statementIds: z.array(id).min(1).max(MAX_STATEMENTS),
});

export const statementsBody = z.strictObject({
  items: z
    .array(
      z.strictObject({
        voice: z.enum(VOICES),
        quote: text(MAX_QUOTE_CHARS),
        saidOn: date,
        about: text(MAX_ABOUT_CHARS).nullable().optional(),
        referenceUrl: url.nullable().optional(),
        referenceLook: text(MAX_REFERENCE_LOOK_CHARS).nullable().optional(),
        shownDesignId: id.nullable().optional(),
        verdict: z.enum(VERDICTS).nullable().optional(),
        replacesId: id.nullable().optional(),
      }),
    )
    .min(1)
    .max(MAX_STATEMENTS_PER_CALL),
});
export type StatementsBody = z.output<typeof statementsBody>;

export const shownDesignBody = z.strictObject({
  round: text(MAX_ROUND_CHARS),
  name: text(MAX_DESIGN_NAME_CHARS),
  url: url.nullable().optional(),
  look: text(MAX_DESIGN_LOOK_CHARS),
  shownOn: date,
  checkId: id.nullable().optional(),
  shownReason: text(MAX_SHOWN_REASON_CHARS).nullable().optional(),
});
export type ShownDesignBody = z.output<typeof shownDesignBody>;

export const clientReadBody = z.strictObject({
  summary: text(MAX_READ_SUMMARY_CHARS),
  priorities: z.array(text(MAX_READ_LABEL_CHARS)).min(1).max(MAX_PRIORITIES),
  meanings: z.array(meaning).max(MAX_STATEMENTS),
  setAside: z.array(setAside).max(MAX_STATEMENTS).optional(),
  tensions: z.array(grounded).max(MAX_TENSIONS).optional(),
  rules: z.array(grounded).min(1).max(MAX_RULES),
  openQuestions: z.array(text(MAX_READ_LABEL_CHARS)).max(MAX_OPEN_QUESTIONS).optional(),
});
export type ClientReadBody = z.output<typeof clientReadBody>;

export const designCheckBody = z.strictObject({
  readVersion: z.number().int().min(1),
  designName: text(MAX_DESIGN_NAME_CHARS),
  designUrl: url.nullable().optional(),
  designLook: text(MAX_DESIGN_LOOK_CHARS),
  answers: z
    .array(
      z.strictObject({
        statementId: id,
        result: z.enum(CHECK_RESULTS),
        seenIn: text(MAX_READ_LINE_CHARS),
      }),
    )
    .max(MAX_STATEMENTS),
  differences: z
    .array(z.strictObject({ shownDesignId: id, difference: text(MAX_READ_LINE_CHARS) }))
    .max(MAX_SHOWN_DESIGNS)
    .optional(),
});
export type DesignCheckBody = z.output<typeof designCheckBody>;

export const statementParams = z.object({ tenantId: id, brandId: id, statementId: id });

const statementDto = z.object({
  id,
  voice: z.enum(VOICES),
  quote: z.string().nullable(),
  saidOn: date,
  about: z.string().nullable(),
  referenceUrl: z.string().nullable(),
  referenceLook: z.string().nullable(),
  shownDesignId: id.nullable(),
  verdict: z.enum(VERDICTS).nullable(),
  replacesId: id.nullable(),
  redactedItems: z.number().int(),
});
export type StatementDto = z.output<typeof statementDto>;

export const recordedStatementsDto = z.object({
  recorded: z.array(statementDto),
  duplicates: z.number().int(),
});
export type RecordedStatementsDto = z.output<typeof recordedStatementsDto>;

export const shownDesignDto = z.object({
  id,
  round: z.string(),
  name: z.string(),
  url: z.string().nullable(),
  look: z.string(),
  shownOn: date,
  checkId: id.nullable(),
  shownReason: z.string().nullable(),
});
export type ShownDesignDto = z.output<typeof shownDesignDto>;

export const clientReadDto = z.object({
  version: z.number().int(),
  summary: z.string(),
  priorities: z.array(z.string()),
  meanings: z.array(z.object({ statementId: id, meaning: z.string() })),
  setAside: z.array(z.object({ statementId: id, reason: z.string() })),
  tensions: z.array(z.object({ text: z.string(), statementIds: z.array(id) })),
  rules: z.array(z.object({ text: z.string(), statementIds: z.array(id) })),
  openQuestions: z.array(z.string()),
  createdBy: actor,
  createdAt: instant,
});
export type ClientReadDto = z.output<typeof clientReadDto>;

const answerDto = z.object({
  statementId: id,
  voice: z.enum(VOICES),
  result: z.enum(CHECK_RESULTS),
  seenIn: z.string(),
});

const checkSummary = {
  id,
  readVersion: z.number().int(),
  designName: z.string(),
  outcome: z.enum(CHECK_OUTCOMES),
  createdAt: instant,
};
export const designCheckDto = z.object({
  ...checkSummary,
  designUrl: z.string().nullable(),
  designLook: z.string(),
  answers: z.array(answerDto),
  differences: z.array(z.object({ shownDesignId: id, difference: z.string() })),
});
export type DesignCheckDto = z.output<typeof designCheckDto>;

export const clientReadViewDto = z.object({
  state: z.enum(['empty', 'unread', 'stale', 'ready']),
  read: clientReadDto.nullable(),
  statements: z.array(statementDto),
  /** Statements the read has not taken in. */
  unread: z.array(id),
  designs: z.array(
    shownDesignDto.extend({
      rejected: z.boolean(),
      checkOutcome: z.enum(CHECK_OUTCOMES).nullable(),
      verdicts: z.array(
        z.object({ statementId: id, voice: z.enum(VOICES), verdict: z.enum(VERDICTS) }),
      ),
    }),
  ),
  /** The newest checks, with only the answers that contradict a statement. */
  checks: z.array(z.object({ ...checkSummary, contradictions: z.array(answerDto) })),
});
export type ClientReadViewDto = z.output<typeof clientReadViewDto>;
