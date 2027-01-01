import { z } from 'zod';
import type { Send } from './pipeline-api.js';

/**
 * The public inbox of the Agency OS API (ADR 0077, 0083), as the connector for a client's own bot
 * uses it: links in, open questions out, answers in. The key decides the brand; nothing here
 * names one.
 */

/** The bot's key, and the address it called from (the API counts calls per address). */
export interface BotCaller {
  readonly key: string;
  readonly clientIp: string;
}

const sentSchema = z.object({
  added: z.int(),
  duplicates: z.int(),
  restored: z.int(),
  rejected: z.array(z.object({ input: z.string(), reason: z.string() })),
});
const questionsSchema = z.object({
  questions: z.array(z.object({ id: z.uuid(), question: z.string(), askedAt: z.string() })),
});
const answeredSchema = z.object({ answered: z.literal(true) });

export type BotSent = z.infer<typeof sentSchema>;
export type BotQuestion = z.infer<typeof questionsSchema>['questions'][number];

export interface BotApi {
  botSendLinks(
    caller: BotCaller,
    links: readonly { readonly url: string; readonly note: string }[],
  ): Promise<BotSent>;
  botQuestions(caller: BotCaller): Promise<readonly BotQuestion[]>;
  botAnswer(caller: BotCaller, questionId: string, answer: string): Promise<void>;
}

const INBOX = '/v1/public/inspiration-inbox';

export function createBotApi(send: Send): BotApi {
  return {
    botSendLinks: ({ key, clientIp }, links) =>
      send(key, { method: 'POST', path: INBOX, body: { links }, clientIp }, sentSchema),
    botQuestions: async ({ key, clientIp }) =>
      (await send(key, { method: 'GET', path: `${INBOX}/questions`, clientIp }, questionsSchema))
        .questions,
    async botAnswer({ key, clientIp }, questionId, answer) {
      const path = `${INBOX}/questions/${encodeURIComponent(z.uuid().parse(questionId))}/answer`;
      await send(key, { method: 'POST', path, body: { answer }, clientIp }, answeredSchema);
    },
  };
}
