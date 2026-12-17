// Street addresses and PO boxes typed by filers into the name, DBA or city box of the MCS-150. Never publish
// them (CLAUDE.md non-negotiables): the data build (build-data.mjs) cuts them before a record is written, the
// page build (build-pages.mjs) runs the same cut on what it renders, and check-data-release.mjs fails a
// release that still carries one. Pure module, no imports; tests: scripts/tests/no-address.test.mjs.
//
// What counts as an address (case does not matter):
// - a PO box with its number in any spelling: "PO BOX 12", "P.O. BOX 12", "P O BOX 12", "POBOX 12",
//   "POST OFFICE BOX 12", "PO DRAWER 7", "RR 2 BOX 5", "HC 61 BOX 3" (a bare "BOX 12" only as a whole city);
// - a house number, one to four words and a street suffix ("2102 WALDEN PARK CIRCLE", "621 S D ST",
//   "96-09 71ST AVENUE", "N8150 TOWNLINE ROAD"), or a numbered road ("31550 US HIGHWAY 71", "1860 RTE 68"),
//   when nothing but a direction, a unit, a city, a state or a ZIP comes after it;
// - a house number of 3+ digits anywhere before a state and ZIP at the end ("2390 E CAMELBACK PHOENIX AZ 85016").
// Not an address: a number inside a trade name ("A1 TRUCKING", "3 BROTHERS LLC", "I-95 EXPRESS", "ROUTE 66
// FREIGHT", "24 HOUR FAST LANE TOWING", "ONE 4 THE RD TRANSPORT"), and a registered company named after its
// building ("288 E MAIN ST INC", "25 WALL STREET PARTNERS"): more words follow the street, so the street is
// part of the name. Those are counted by the build log, not cut.

const STATE_LIST = 'AL|AK|AZ|AR|CA|CO|CT|DE|DC|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|PR|GU|VI|AS|MP|'
  + 'ALABAMA|ALASKA|ARIZONA|ARKANSAS|CALIFORNIA|COLORADO|CONNECTICUT|DELAWARE|FLORIDA|GEORGIA|HAWAII|IDAHO|ILLINOIS|INDIANA|IOWA|KANSAS|'
  + 'KENTUCKY|LOUISIANA|MAINE|MARYLAND|MASSACHUSETTS|MICHIGAN|MINNESOTA|MISSISSIPPI|MISSOURI|MONTANA|NEBRASKA|NEVADA|NEW HAMPSHIRE|'
  + 'NEW JERSEY|NEW MEXICO|NEW YORK|NORTH CAROLINA|NORTH DAKOTA|OHIO|OKLAHOMA|OREGON|PENNSYLVANIA|RHODE ISLAND|SOUTH CAROLINA|'
  + 'SOUTH DAKOTA|TENNESSEE|TEXAS|UTAH|VERMONT|VIRGINIA|WASHINGTON|WEST VIRGINIA|WISCONSIN|WYOMING|PUERTO RICO|GUAM|CALIF|FLA|TEX|PENN';
const STATES = `(?:${STATE_LIST})`;
const ZIP = '\\d{5}(?:-?\\d{4})?';
// Street suffixes. WEAK ones are everyday words too ("LARRY'S 24 HOUR TIRE ROAD"): those need a house number
// of 3+ digits, the street to be the whole text (2+ digit number, 1-2 words), or something after them (a unit, a city and state, a ZIP).
const STRONG = 'ST|STR|STREET|AVE|AV|AVENUE|RD|BLVD|BLV|BOULEVARD|DR|LN|LANE|HWY|HWAY|HIGHWAY|PKWY|PARKWAY|CT|COURT|CIR|CIRCLE|CR|PL|TRL|TER|TERR|TERRACE|PLZ|XING|EXPY|FWY|TPKE|PIKE';
const WEAK = 'ROAD|DRIVE|WAY|PLACE|TRAIL|LOOP|PLAZA|COVE|LA|SQ|SQUARE|ROW|RUN|PATH|BEND|PT|POINT|CROSSING';
const DIR = '(?:N|S|E|W|NE|NW|SE|SW|NORTH|SOUTH|EAST|WEST|NO|SO)\\.?';
// House number: digits with an optional letter or second part (52B, 96-09, 123 1/2), or a Wisconsin grid
// number (N8150, W123N4567). It starts the text or follows a space, so "I-95", "A1" and "#2" are not one.
const NUM = '(?:[NSEW]\\d{3,}(?:[NSEW]\\d+)?|\\d+[A-Z]?(?:-\\d+[A-Z]?)?(?:\\s+1/2)?)';
// Street-name words; small words ("ONE 4 THE RD", "702 ON THE RUN") mark a slogan, not a street.
const WORD = "(?!(?:THE|ON|OF|AND|IN|TO|A|MY|OUR|FOR|AT)\\s)[A-Z0-9][A-Z0-9.'&-]*";
const STREET_RE = new RegExp(`(?:^|[\\s,(])(${NUM})\\s+(?:${WORD}\\s+){1,4}(?:(${STRONG})|(${WEAK}))\\.?(?=$|[\\s,#])`, 'g');
const ROAD_RE = new RegExp(`(?:^|[\\s,(])(${NUM})\\s+(?:${DIR}\\s+)?(?:OLD\\s+)?(?:(?:US|U\\.S\\.|STATE|ST|CO|COUNTY|CTY)\\s+)?(?:(?:HWY|HIGHWAY|ROUTE|RTE|RT|RD|ROAD|CR|FM|SR|I)\\s*-?\\s*#?\\s*\\d+[A-Z]?|(?:CTY|COUNTY|CO)\\s+(?:RD|ROAD|HWY|HIGHWAY)\\s+[A-Z]{1,2})(?=$|[\\s,#])`, 'g');
const UNIT = "(?:APT|APARTMENT|APATMENTS|UNIT|SUITE|SUTE|STE|SITE|SPC|SPACE|LOT|BLDG|TRLR|RM|ROOM|FL|FLOOR|#)\\.?\\s*#?\\s*[A-Z0-9][A-Z0-9-]{0,6}";
const POBOX = `(?:P\\.?\\s*O\\.?\\s*B(?:OX|0X)|POBOX|POST\\s+OFFICE\\s+BOX|P\\.?\\s*O\\.?\\s+DRAWER|(?:R\\.?\\s?R|RT|RTE|HC|PSC|CMR)\\s*#?\\s*\\d+\\s*,?\\s*BOX)\\s*#?\\s*\\d+`;
const POBOX_RE = new RegExp(`(?:^|[\\s,(])${POBOX}`);
// What may follow a street for it to be an address: nothing, units, a direction, a PO box, a city (one to four
// words) with a state and/or ZIP, a run-on city ("LNNEW CANEY TX 77357").
const TAIL_RE = new RegExp(`^(?:[\\s,.]*(?:${DIR}|EXT|EXTENSION|${UNIT}|\\d+[A-Z]?|${POBOX})(?=$|[\\s,]))*[\\s,.]*`
  + `(?:$|(?:[A-Z][A-Z.'-]*[\\s,]+){0,4}(?:${STATES}\\.?(?:[\\s,]+${ZIP})?|${ZIP}|\\d{6})\\s*$)`);
const STATE_ZIP_RE = new RegExp(`(?:^|[\\s,])${STATES}\\.?,?\\s*${ZIP}\\s*$`);
const ZIP_END_RE = new RegExp(`(?:^|[\\s,])${ZIP}\\s*$`);
const HOUSE3_RE = new RegExp(`(?:(?:^|[\\s,(])(?:[NSEW]\\d{3,}|\\d{3,}[A-Z]?(?:-\\d+)?|\\d+[A-Z])|(?<=[A-Z])\\d{3,})\\s+[A-Z0-9]`);

const up = (s) => (s == null ? '' : String(s)).replace(/\s+/g, ' ').trim().toUpperCase();
const startOf = (m) => m.index + (/^[\s,(]/.test(m[0]) ? 1 : 0);

// Start of the first street (or numbered road) in t that is followed only by address parts, or -1.
function streetAt(t) {
  let best = -1;
  for (const re of [STREET_RE, ROAD_RE]) {
    re.lastIndex = 0;
    for (let m; (m = re.exec(t));) {
      const start = startOf(m);
      const tail = t.slice(m.index + m[0].length);
      const weak = re === STREET_RE && m[3];
      const ok = TAIL_RE.test(tail) && (!weak || tail.trim() || /^\d{3,}/.test(m[1]) || (start === 0 && /^\d{2}/.test(m[1]) && m[0].trim().split(/\s+/).length <= 4));
      if (ok && (best < 0 || start < best)) best = start;
      re.lastIndex = m.index + 1;
    }
  }
  return best;
}

/** Index where an address starts in s (any case), or -1 when s carries none. */
export function addressAt(s) {
  const t = up(s);
  if (!t) return -1;
  const at = [];
  const p = POBOX_RE.exec(t);
  if (p) at.push(startOf(p));
  const st = streetAt(t);
  if (st >= 0) at.push(st);
  if (STATE_ZIP_RE.test(t)) {
    // A state and ZIP at the end: the address starts at the first house number of 3+ digits before it,
    // else at the state (a city before it is not private, the ZIP is cut either way).
    const z = t.search(STATE_ZIP_RE);
    const h = HOUSE3_RE.exec(t.slice(0, z));
    at.push(h ? startOf(h) : z + (/^[\s,]/.test(t[z]) ? 1 : 0));
  }
  return at.length ? Math.min(...at) : -1;
}

/** True when s carries a street address, a PO box or a state and ZIP. */
export const hasAddress = (s) => addressAt(s) >= 0;

// Words left dangling once the address after them is cut ("JOE TRUCKING AT", "ACME C/O", "ACME DBA").
const DANGLING = /(?:^|[\s,;:/#&(-]+)(?:AT|OF|IN|ON|C\/O|DBA|D\/B\/A|ADDRESS|ADDR|LOCATED|MAILING|MAIL|PHYSICAL|LOCATION|AND|NO|NUMBER)\s*$/i;
// After a cut, a name that is only a company form ("LLC", "INC.") is not a name.
const FORM_ONLY = /^(?:(?:LLC|L\.L\.C\.?|INC\.?|CORP\.?|CORPORATION|CO\.?|COMPANY|LTD\.?|LP|LLP|PLLC|PC|DBA|THE|[\s,.&-])\s*)*$/i;

/**
 * Name or DBA with any street address or PO box cut: from where the address starts to the end (filers type
 * it after the name), then tidied. Returns '' when nothing worth showing is left (fewer than 3 letters, or only
 * a company form): the caller drops a DBA and falls back to "USDOT n" for a legal name.
 */
export function cutAddress(s) {
  const t = s == null ? '' : String(s).replace(/\s+/g, ' ').trim();
  let out = t;
  // Repeat: a street that was part of the name can end the text once a later address is cut.
  for (let at = addressAt(out); at >= 0; at = addressAt(out)) {
    out = out.slice(0, at);
    for (let i = 0; i < 3; i++) out = out.replace(/[\s,;:/#(&-]+$/, '').replace(DANGLING, '');
    out = out.replace(/\(([^)]*)$/, '$1').replace(/^[\s,;:/#-]+/, '').trim();
  }
  if (out === t) return t;
  if ((out.match(/[A-Za-z]/g) || []).length < 3 || FORM_ONLY.test(out)) return '';
  return out;
}

// Real places whose name starts with a number.
const NUMBER_PLACES = /^(?:29|100|1000) PALMS$|^1000 OAKS$|^7 VALLEYS$/;
const CITY_UNIT = new RegExp(`(?:^|\\s)(?:APT|APARTMENT|UNIT|SUITE|STE|SPC|SPACE|LOT|BLDG|TRLR|RM|ROOM)\\.?\\s*#?\\s*[A-Z]?-?\\d|#\\s*\\d|\\b\\d+(?:ST|ND|RD|TH)\\s+FL(?:OOR)?\\b|^BOX\\s*#?\\s*\\d+$`);
const CITY_ROAD = new RegExp(`(?:^|\\s)(?:(?:US|STATE|ST|CO|COUNTY|CTY)\\s+)?(?:HWY|HIGHWAY|ROUTE|RTE|RT|RD|ROAD|CR|FM|SR)\\s*#?\\s*\\d+|\\b\\d+(?:ST|ND|RD|TH)\\s+(?:${STRONG}|${WEAK})\\b|(?:^|\\s)(?:${STRONG}|${WEAK})\\.?\\s+\\d+|(?:^|\\s)(?:APT|APARTMENT|SUITE|STE|UNIT)\\s+[A-Z0-9]{1,3}$`);

/**
 * City with any address cut: '' when the city box holds a street, PO box, unit, road or only digits (the
 * carrier then has no city, like a blank one), else the city with a trailing ZIP (and the state before it)
 * removed. "8000 NE PARRISH RD" -> '', "PO BOX 632" -> '', "MEBANE NC 27302" -> "MEBANE", "29 PALMS" stays.
 */
export function cityNoAddress(s) {
  const t = s == null ? '' : String(s).replace(/\s+/g, ' ').trim();
  if (!t) return t;
  const u = t.toUpperCase();
  if (NUMBER_PLACES.test(u)) return t;
  if (!/[A-Z]/.test(u)) return '';
  if (POBOX_RE.test(u) || streetAt(u) >= 0 || CITY_UNIT.test(u) || CITY_ROAD.test(u) || /^(?:[NSEW]\d{3,}|\d+[A-Z]?)\s+\S/.test(u)) return '';
  const z = STATE_ZIP_RE.test(u) ? u.search(STATE_ZIP_RE) : ZIP_END_RE.test(u) ? u.search(ZIP_END_RE) : -1;
  if (z < 0) return t;
  const out = t.slice(0, z).replace(/[\s,]+$/, '');
  return /[A-Za-z]{2}/.test(out) ? out : '';
}

/** True when a city value is address-shaped or ends in a ZIP (the release guard). */
export const cityHasAddress = (s) => !!s && cityNoAddress(s) !== String(s).replace(/\s+/g, ' ').trim();

// The page build reads every data file through this, so pages built from a release made before the scrub
// (2026-12-17) are clean too: any short string with a street address, PO box or state and ZIP is cut like a
// name (a city like "8000 NE PARRISH RD" becomes '', "MEBANE NC 27302" becomes "MEBANE"). Releases built with
// the scrub have nothing left to cut, so this changes nothing on them.
const shaped = (v) => v.length < 300 && /\d/.test(v) && /[A-Za-z]/.test(v) && hasAddress(v);
function cutIn(x) { // in place; a plain walk is about 5x faster than a JSON.parse reviver on the release
  if (Array.isArray(x)) {
    for (let i = 0; i < x.length; i++) { const v = x[i]; if (typeof v === 'string') { if (shaped(v)) x[i] = cutAddress(v); } else if (v && typeof v === 'object') cutIn(v); }
  } else {
    for (const k in x) { const v = x[k]; if (typeof v === 'string') { if (shaped(v)) x[k] = cutAddress(v); } else if (v && typeof v === 'object') cutIn(v); }
  }
  return x;
}
/** JSON.parse with every address-shaped string cut (see above). */
export const parseNoAddress = (text) => { const j = JSON.parse(text); return j && typeof j === 'object' ? cutIn(j) : (typeof j === 'string' && shaped(j) ? cutAddress(j) : j); };
