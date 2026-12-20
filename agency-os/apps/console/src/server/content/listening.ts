/**
 * Whether the team's decision form must ask the person to say they listened to the clip (ADR 0055).
 * The service asks for it whenever the files have sound and no person has heard exactly these
 * files, so the form asks in every state but one: when the files already passed (a person heard
 * them, or there is nothing to hear). It used to ask only in `awaiting_listener`, so a piece no one
 * had reviewed (`missing`, as every piece from the production queue is since 19 Dec 2026) was
 * refused with no box to tick (founder, 20 Dec 2026).
 */
export function needsListening(input: {
  readonly stage: string | undefined;
  readonly hasSound: boolean | undefined;
  readonly review: string;
}): boolean {
  const heardOrNothingToHear = input.review === 'passed' || input.review === 'not_needed';
  return input.stage === 'team' && input.hasSound === true && !heardOrNothingToHear;
}
