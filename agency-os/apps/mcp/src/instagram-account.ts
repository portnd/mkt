import { z } from 'zod';

/** Who posted an Instagram post, as the link tools take it (ADR 0084). */
export const instagramAccount = z
  .string()
  .trim()
  .max(60)
  .describe(
    "For an Instagram post: the account that posted it, as its page shows it (such as facultynails). Only used to find the post; never a person's private account.",
  );
