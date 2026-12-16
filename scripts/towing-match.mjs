// Towing company matching by name (ROADMAP towing lists). FMCSA has no tow-truck category ("drive/tow-away"
// cargo means delivering vehicles, already in the car-haulers list), so towing, wrecker and roadside
// companies are picked by the legal name or DBA they registered. Pure module: the page build
// (scripts/towing.mjs) and its test (scripts/tests/towing.test.mjs) use the same rules.
//
// Rules, tuned on the 2026-12-15 release (every active census carrier, by name and DBA, upper case):
//   tow      the whole word TOW, TOWING (also the common misspellings TOWNING, TOWIN, TOWZ, TOWS, TOWED);
//            "TOWN", "TOWER", "TOWNSEND", "HOMETOWN" never match (whole words only). Boat and
//            towing-equipment names (a name starting SEA TOW, BOAT TOWING, TOWING EQUIPMENT) are left out.
//   wrecker  WRECKER or WRECKERS, but not salvage yards ("AUTO WRECKERS", "TRUCK WRECKERS") or
//            wrecker equipment dealers; WRECKING (demolition) never matches.
//   recovery RECOVERY only beside a vehicle word in the same name (AUTO, AUTOMOTIVE, VEHICLE, HEAVY,
//            ROADSIDE, TRUCK, COLLISION, ROLLBACK, WINCH...): RECOVERY alone is mostly debt collection,
//            asset, disaster, oil or waste recovery firms.
//   roadside ROADSIDE ASSISTANCE, ROADSIDE SERVICE(S), ROADSIDE RESCUE, ROADSIDE HELP or RESPONSE.
// A name is tested rule by rule in that order; the first rule that matches names the company's rule.

const TOW = /\b(?:TOWING|TOWINGS|TOW|TOWS|TOWIN|TOWZ|TOWED|TOWNING)\b/;
const TOW_NOT = /^SEA TOW\b|\b(?:BOAT|MARINE)\s+TOW(?:ING)?\b|\bTOW(?:ING)?\s+(?:EQUIPMENT|EQUIPMENTS|PARTS|SALES)\b/g;
const WRECKER = /\bWRECKERS?\b/;
const WRECKER_NOT = /\b(?:AUTO|AUTOMOTIVE|CAR|CARS|TRUCK|TRUCKS|USED)\s+WRECKERS\b|\bWRECKER\s+(?:ACCESSORIES|SALES|PARTS|EQUIPMENT)\b/g;
const RECOVERY = /\bRECOVERY\b/;
const RECOVERY_CTX = /\b(?:AUTO|AUTOS|AUTOMOTIVE|VEHICLE|VEHICLES|HEAVY|ROADSIDE|TRUCK|TRUCKS|DIESEL|COLLISION|ROLLBACK|WINCH|WINCHING|FLATBED|MOTOR|MOTORS|CAR|CARS)\b/;
const RECOVERY_NOT = /\b(?:OIL|TIRE|TIRES|METAL|METALS|WASTE|RESOURCE|RESOURCES|REFRIGERANT|DISASTER|DEBT|MEDICAL|ADDICTION|ENERGY)\b/;
const ROADSIDE = /\bROADSIDE\s+(?:ASSISTANCE|ASSISTANCES|ASSIST|SERVICE|SERVICES|SVC|RESCUE|HELP|RESPONSE)\b/;

export const TOW_RULES = ['tow', 'wrecker', 'recovery', 'roadside'];

/** The rule one name string matches, or null. */
export function towRuleOf(s) {
  const u = String(s || '').toUpperCase().replace(/\s+/g, ' ');
  if (!u) return null;
  if (TOW.test(u.replace(TOW_NOT, ' '))) return 'tow';
  if (WRECKER.test(u.replace(WRECKER_NOT, ' '))) return 'wrecker';
  if (RECOVERY.test(u) && RECOVERY_CTX.test(u) && !RECOVERY_NOT.test(u)) return 'recovery';
  if (ROADSIDE.test(u)) return 'roadside';
  return null;
}

/**
 * { rule, shown } for a carrier whose legal name or DBA says towing, else null. shown is the name
 * that matched (the DBA when only the DBA says it, so a sole proprietor's own name is not the label).
 */
export function towMatch(name, dba) {
  const a = towRuleOf(name), b = towRuleOf(dba);
  if (!a && !b) return null;
  const order = (r) => (r ? TOW_RULES.indexOf(r) : 9);
  return { rule: order(a) <= order(b) ? a : b, shown: a ? name : dba };
}
