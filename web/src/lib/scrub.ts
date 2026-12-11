// What crash reports leave the device with, shared by the phone app
// (lib/crash.ts) and the website (site/src/lib/crash.ts), so both keep the
// promise PRIVACY.md makes. No imports: the website can't share '../api'.

// "at save (https://orpit.app/assets/index-B4x2.js?v=3:12:3456)" — where in the
// code it happened. Kept, minus any query string, so the stack still points at
// a file and line; everything around it is scrubbed.
const FRAME = /((?:[a-z][\w+.-]*:\/\/|\/)[^\s()'"`@?]*|[\w.-]+\.(?:m?js|tsx?|jsx))(\?[^\s():]*)?:(\d+)(?::(\d+))?/gi;

// A number in Western, Arabic-Indic or Persian digits, with the grouping and
// decimal marks money is written with ("12,500.00", "١٢٬٥٠٠", "1 234,56",
// "+20 100 123 4567"), so a formatted amount counts as one number.
const DIGIT = '[0-9٠-٩۰-۹]';
const NUMBER = new RegExp(`${DIGIT}(?:[.,٫٬   ' -]?${DIGIT})*`, 'g');
const DIGITS = new RegExp(DIGIT, 'g');

/**
 * Error text with anything a person typed or owns taken out: emails, numbers
 * of 4 or more digits (amounts, card endings, phone numbers, ids), quoted
 * strings, sign-in tokens and keys, and the query strings and fragments of web
 * addresses. Stack frames keep their file, line and column.
 */
export function scrub(text: string): string {
  if (!text) return '';
  const kept: string[] = [];
  // Set the frames aside first, so their line numbers and hashed file names
  // aren't mistaken for user digits. \u0000 can't appear in the text itself.
  let s = text.replace(/\u0000/g, '').replace(FRAME, (_m, file: string, _q: string | undefined, line: string, col: string | undefined) => {
    kept.push(`${file}:${line}${col ? `:${col}` : ''}`);
    return `\u0000${kept.length - 1}\u0000`;
  });
  s = s
    // Query strings and fragments: "?token=…&email=…", "#token=…".
    .replace(/[?#][^\s#?=]+=[^\s]*/g, (m) => `${m[0]}…`)
    // Sign-in tokens (JWTs) and Claude keys, wherever they appear.
    .replace(/\beyJ[\w-]+\.[\w-]+\.[\w-]*/g, '[token]')
    .replace(/\borb_[0-9a-f]{8,}/gi, '[key]')
    // Also an email cut short by the length cap ("sara@gma").
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)*/g, '[email]')
    // "…", '…', “…”, ‘…’, «…» (but not an apostrophe inside a word: "can't") and `…`.
    .replace(/"[^"\n]*"|“[^”\n]*”|‘[^’\n]*’|«[^»\n]*»|`[^`\n]*`|(^|[^\w])'[^'\n]*'(?!\w)/g, (m, pre?: string) => (pre !== undefined ? `${pre}'…'` : `${m[0]}…${m[m.length - 1]}`))
    .replace(NUMBER, (m) => ((m.match(DIGITS) || []).length >= 4 ? '####' : m));
  return s.replace(/\u0000(\d+)\u0000/g, (_m, i: string) => kept[Number(i)] ?? '');
}
