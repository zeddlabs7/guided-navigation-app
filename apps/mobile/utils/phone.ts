/**
 * Phone number helpers for the recipient app.
 *
 * Users paste numbers in many shapes (05XXXXXXXX, +9665XXXXXXXX, 009665XXXXXXXX,
 * 966 5XX XXX XXX, with spaces/dashes/brackets, or Arabic-Indic digits). These
 * helpers turn any of them into E.164 (`+9665XXXXXXXX`) so the field works
 * without the user editing digits by hand.
 */

export const DEFAULT_COUNTRY_CODE = '966';

/** Minimum digits for a pasted/autofilled value to be treated as a full number. */
const MIN_PASTED_NUMBER_DIGITS = 9;

/** Convert Arabic-Indic (٠-٩) and Eastern Arabic-Indic (۰-۹) digits to 0-9. */
function toLatinDigits(input: string): string {
  return input
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

/**
 * Normalize a phone number typed or pasted in any common format to E.164.
 * Numbers without an international prefix are assumed to belong to
 * `countryCode` (Saudi Arabia by default). Returns '' when there are no digits.
 */
export function normalizePhoneNumber(
  input: string,
  countryCode: string = DEFAULT_COUNTRY_CODE,
): string {
  const latin = toLatinDigits(input).trim();
  const digits = latin.replace(/\D/g, '');
  if (!digits) return '';

  let international: string;
  if (latin.startsWith('+')) {
    international = digits; // +9665XXXXXXXX
  } else if (digits.startsWith('00')) {
    international = digits.replace(/^0+/, ''); // 009665XXXXXXXX
  } else if (digits.startsWith(countryCode)) {
    international = digits; // 9665XXXXXXXX
  } else if (digits.startsWith('0')) {
    international = countryCode + digits.replace(/^0+/, ''); // 05XXXXXXXX
  } else {
    international = countryCode + digits; // 5XXXXXXXX
  }

  // Drop a trunk "0" left after the country code, e.g. +966 05XXXXXXXX.
  if (international.startsWith(countryCode + '0')) {
    international = countryCode + international.slice(countryCode.length).replace(/^0+/, '');
  }

  return '+' + international;
}

/**
 * Use as the `onChangeText` transform for a phone field that is prefilled with
 * a country code. Normal typing and deleting (one character at a time) is left
 * alone. When a whole number is pasted or autofilled, the field is replaced
 * with its normalized form, so the prefilled "+966" is never doubled up.
 */
export function applyPhoneInputChange(
  previous: string,
  next: string,
  countryCode: string = DEFAULT_COUNTRY_CODE,
): string {
  let start = 0;
  while (start < previous.length && start < next.length && previous[start] === next[start]) {
    start++;
  }
  let endPrev = previous.length;
  let endNext = next.length;
  while (endPrev > start && endNext > start && previous[endPrev - 1] === next[endNext - 1]) {
    endPrev--;
    endNext--;
  }

  const inserted = next.slice(start, endNext);
  const insertedDigits = toLatinDigits(inserted).replace(/\D/g, '');
  if (insertedDigits.length >= MIN_PASTED_NUMBER_DIGITS) {
    return normalizePhoneNumber(inserted, countryCode);
  }
  return next;
}
