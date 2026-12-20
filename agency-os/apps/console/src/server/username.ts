/**
 * The same rule as the API's `parseUsername` (modules/tenancy, ADR 0071), so the form can say what
 * is wrong before the request leaves: 3–32 lower-case letters, digits and `. _ -` inside, starting
 * and ending with a letter or digit, never an `@`. The API still decides. A character scan, not a
 * regex: the value is untrusted input.
 */
export const MIN_USERNAME_LENGTH = 3;
export const MAX_USERNAME_LENGTH = 32;

const LETTERS_AND_DIGITS = 'abcdefghijklmnopqrstuvwxyz0123456789';
const SEPARATORS = '._-';

export function isUsername(value: string): boolean {
  if (value.length < MIN_USERNAME_LENGTH || value.length > MAX_USERNAME_LENGTH) return false;
  for (let index = 0; index < value.length; index += 1) {
    const char = value.charAt(index);
    const inner = index > 0 && index < value.length - 1;
    if (!LETTERS_AND_DIGITS.includes(char) && !(inner && SEPARATORS.includes(char))) return false;
  }
  return true;
}
