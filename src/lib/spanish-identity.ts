// Shared request/form validation. A checksum is not evidence of identity.
export const spanishIdentityPattern = "^(?:[0-9]{8}|[XYZ][0-9]{7})[A-Z]$";
const format = new RegExp(spanishIdentityPattern);
const checkLetters = "TRWAGMYFPDXBNJZSQVHLCKE";

export function isSpanishIdentity(value: string): boolean {
  if (value.length !== 9 || !format.test(value)) return false;
  const digits = value
    .slice(0, 8)
    .replace(/^[XYZ]/, (letter) => String("XYZ".indexOf(letter)));
  return checkLetters[Number(digits) % 23] === value[8];
}
