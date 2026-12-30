import { AppError, err, ok, type Result } from '@agency-os/kernel';

/**
 * The channels a brand's report can be about (ADR 0080). None chosen means all of them. Leaving
 * one out hides it from the report; its numbers are still collected and kept.
 */
export const REPORT_CHANNELS = ['web', 'instagram', 'facebook'] as const;
export type ReportChannel = (typeof REPORT_CHANNELS)[number];

/** Checks untrusted names against the closed list; kept once each, in catalogue order. */
export function validateReportChannels(
  input: readonly string[],
): Result<readonly ReportChannel[], AppError> {
  if (!input.every((name) => (REPORT_CHANNELS as readonly string[]).includes(name))) {
    return err(
      new AppError(
        'VALIDATION_FAILED',
        `Invalid report channels: each one of ${REPORT_CHANNELS.join(', ')}`,
        { details: { field: 'reportChannels' } },
      ),
    );
  }
  return ok(REPORT_CHANNELS.filter((channel) => input.includes(channel)));
}
