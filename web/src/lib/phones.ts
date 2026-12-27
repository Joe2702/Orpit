import { getLang } from '../i18n';

// Phone numbers as the whole world writes them (+20 100 123 4567), from
// however they're saved in someone's contacts: with spaces, with 00, or the
// way they're dialled at home (0100 123 4567). Two phones only find each other
// by a number if both sides end up with exactly the same digits.

/** Every country's calling code, by its two letters. */
const DIAL =
  'AC247 AD376 AE971 AF93 AG1268 AI1264 AL355 AM374 AO244 AR54 AS1684 AT43 AU61 AW297 AZ994 BA387 BB1246 BD880 BE32 BF226 BG359 BH973 BI257 BJ229 BM1441 BN673 BO591 BR55 BS1242 BT975 BW267 BY375 BZ501 CA1 CD243 CF236 CG242 CH41 CI225 CK682 CL56 CM237 CN86 CO57 CR506 CU53 CV238 CY357 CZ420 DE49 DJ253 DK45 DM1767 DO1809 DZ213 EC593 EE372 EG20 ER291 ES34 ET251 FI358 FJ679 FM691 FO298 FR33 GA241 GB44 GD1473 GE995 GF594 GH233 GI350 GL299 GM220 GN224 GP590 GQ240 GR30 GT502 GU1671 GW245 GY592 HK852 HN504 HR385 HT509 HU36 ID62 IE353 IL972 IN91 IQ964 IR98 IS354 IT39 JM1876 JO962 JP81 KE254 KG996 KH855 KI686 KM269 KN1869 KR82 KW965 KY1345 KZ7 LA856 LB961 LC1758 LI423 LK94 LR231 LS266 LT370 LU352 LV371 LY218 MA212 MC377 MD373 ME382 MG261 MH692 MK389 ML223 MM95 MN976 MO853 MQ596 MR222 MS1664 MT356 MU230 MV960 MW265 MX52 MY60 MZ258 NA264 NC687 NE227 NG234 NI505 NL31 NO47 NP977 NR674 NZ64 OM968 PA507 PE51 PF689 PG675 PH63 PK92 PL48 PR1787 PS970 PT351 PW680 PY595 QA974 RE262 RO40 RS381 RU7 RW250 SA966 SB677 SC248 SD249 SE46 SG65 SI386 SK421 SL232 SM378 SN221 SO252 SR597 SS211 ST239 SV503 SX1721 SY963 SZ268 TC1649 TD235 TG228 TH66 TJ992 TL670 TM993 TN216 TO676 TR90 TT1868 TV688 TW886 TZ255 UA380 UG256 US1 UY598 UZ998 VC1784 VE58 VG1284 VI1340 VN84 VU678 WS685 XK383 YE967 YT262 ZA27 ZM260 ZW263';
const CODES = new Map(DIAL.split(' ').map((s) => [s.slice(0, 2), s.slice(2)]));
/** What's dialled before a number at home and dropped abroad. A 0 nearly everywhere; these are the rest ('' keeps a leading 0). */
const TRUNK: Record<string, string> = { RU: '8', KZ: '8', BY: '8', TM: '8', HU: '06', IT: '', SM: '', CI: '', CG: '', GA: '' };

export const dialCode = (country: string): string => CODES.get(country) ?? '';

/** Digits only, whichever numerals they were typed in; a leading + is kept. */
export function digitsOf(raw: string): string {
  const s = raw
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x660))
    .replace(/[\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) - 0x6f0))
    .replace(/[^\d+]/g, '');
  return (s.startsWith('+') ? '+' : '') + s.replace(/\+/g, '');
}

/** "0100 123 4567" from an Egyptian's contacts → "+201001234567". Null when it can't be a whole number (a short code, a word). */
export function toInternational(raw: string, country: string): string | null {
  // An extension isn't part of the number.
  const s = digitsOf(raw.split(/(?:ext|x|;|,|#|\*)/i)[0]);
  const fits = (d: string) => (/^[1-9]\d{6,14}$/.test(d) ? `+${d}` : null);
  if (s.startsWith('+')) return fits(s.slice(1));
  if (s.startsWith('00')) return fits(s.slice(2));
  const dial = dialCode(country);
  if (!dial) return null;
  if (dial.startsWith('1')) {
    // North America: ten digits, or eleven with the 1. 011 is their 00.
    if (s.startsWith('011') && s.length > 11) return fits(s.slice(3));
    const d = s.length === 11 && s[0] === '1' ? s.slice(1) : s.length === 7 && dial.length === 4 ? dial.slice(1) + s : s;
    return d.length === 10 ? `+1${d}` : null;
  }
  const trunk = TRUNK[country] ?? '0';
  // Saved the way WhatsApp shows it, without the +.
  if (s.startsWith(dial) && s.length >= Math.max(11, dial.length + 8) && !(trunk && s.startsWith(trunk))) return fits(s);
  const home = trunk && s.startsWith(trunk) ? s.slice(trunk.length) : s;
  return home.length >= 6 ? fits(dial + home) : null;
}

const flag = (c: string): string => String.fromCodePoint(...[...c].map((x) => 0x1f1a5 + x.charCodeAt(0)));
/** Every country, by name in the reader's language, for choosing one. */
export function countries(): { code: string; label: string }[] {
  let names: Intl.DisplayNames | null = null;
  try {
    names = new Intl.DisplayNames([getLang()], { type: 'region' });
  } catch {
    /* an old browser: the two letters */
  }
  const name = (c: string) => names?.of(c) ?? c;
  return [...CODES.keys()].sort((a, b) => name(a).localeCompare(name(b), getLang())).map((c) => ({ code: c, label: `${flag(c)} ${name(c)} +${CODES.get(c)}` }));
}

const KEY = 'orbit_phone_country';
/**
 * The country a number with no code is from: the one chosen before, the
 * phone's own region (which its contacts were typed in), the one their money
 * is from (EGP is Egypt's), then the browser's.
 */
export function homeCountry(region?: string | null, currency?: string | null): string {
  let picked: string | null = null;
  try {
    picked = localStorage.getItem(KEY);
  } catch {
    /* private window */
  }
  const lang = typeof navigator === 'undefined' ? '' : /-([A-Z]{2})\b/.exec(navigator.language)?.[1];
  return [picked, region?.toUpperCase(), currency?.slice(0, 2), lang].find((c) => !!c && CODES.has(c)) ?? 'EG';
}
export function keepCountry(c: string): void {
  try {
    localStorage.setItem(KEY, c);
  } catch {
    /* asked again next time */
  }
}
