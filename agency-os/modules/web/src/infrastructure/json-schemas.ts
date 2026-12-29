import { LEAD_CONVERSIONS } from '@agency-os/onboarding/contract';
import { z } from 'zod';
import type { Baseline, BriefAudience } from '../domain/brief.js';
import {
  CHECK_RESULTS,
  VOICES,
  type CheckAnswer,
  type Difference,
  type GroundedLine,
  type Meaning,
  type SetAside,
} from '../domain/client-read.js';
import { AUDIENCES } from '../domain/common.js';
import { GEO_ASSISTANTS, type GeoSummary } from '../domain/geo.js';

/**
 * The shapes this module writes into jsonb columns, checked again when read: a row that does not
 * match was not written by this code, so reading it throws (like a CHECK value out of its list).
 */

const kpis = z.object({
  sessions: z.number(),
  engagedSessions: z.number(),
  keyEvents: z.number(),
  keyEventRate: z.number().nullable(),
  searchClicks: z.number(),
  searchImpressions: z.number(),
  searchCtr: z.number().nullable(),
  queriesInTop10: z.number(),
  metaLeads: z.number(),
});

export const baselineSchema: z.ZodType<Baseline> = z.object({
  capturedAt: z.string(),
  through: z.string(),
  searchConsoleSyncedThrough: z.string().nullable(),
  windows: z.array(
    z.object({
      days: z.union([z.literal(28), z.literal(90)]),
      from: z.string(),
      to: z.string(),
      kpis,
    }),
  ),
});

export const meaningsSchema: z.ZodType<Meaning[]> = z.array(
  z.object({ statementId: z.string(), meaning: z.string() }),
);
export const setAsideSchema: z.ZodType<SetAside[]> = z.array(
  z.object({ statementId: z.string(), reason: z.string() }),
);
export const groundedLinesSchema: z.ZodType<GroundedLine[]> = z.array(
  z.object({ text: z.string(), statementIds: z.array(z.string()) }),
);
export const checkAnswersSchema: z.ZodType<CheckAnswer[]> = z.array(
  z.object({
    statementId: z.string(),
    voice: z.enum(VOICES),
    result: z.enum(CHECK_RESULTS),
    seenIn: z.string(),
  }),
);
export const differencesSchema: z.ZodType<Difference[]> = z.array(
  z.object({ shownDesignId: z.string(), difference: z.string() }),
);

export const audiencesSchema: z.ZodType<BriefAudience[]> = z.array(
  z.object({
    audience: z.enum(AUDIENCES),
    primaryConversion: z.enum(LEAD_CONVERSIONS),
    description: z.string(),
  }),
);

export const geoSummarySchema: z.ZodType<GeoSummary> = z.object({
  questions: z.number(),
  answeredQuestions: z.number(),
  assistantsCovered: z.number(),
  answers: z.number(),
  brandMentions: z.number(),
  mentionRate: z.number().nullable(),
  averagePosition: z.number().nullable(),
  brandCitations: z.number(),
  competitorMentions: z.array(z.object({ name: z.string(), mentions: z.number() })),
  shareOfVoice: z.number().nullable(),
  latestObservedOn: z.string().nullable(),
  byAssistant: z.array(
    z.object({
      assistant: z.enum(GEO_ASSISTANTS),
      answered: z.number(),
      mentions: z.number(),
      mentionRate: z.number().nullable(),
      averagePosition: z.number().nullable(),
      citations: z.number(),
    }),
  ),
});

/** Parses a stored jsonb value; a mismatch is a bug or tampering, so it throws. */
export function stored<T>(schema: z.ZodType<T>, value: unknown, what: string): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new Error(`Unexpected ${what} value from database`);
  return parsed.data;
}
