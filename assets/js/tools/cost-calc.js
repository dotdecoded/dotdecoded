// Cost to run a truck, from the driver's own numbers. Pure functions, no DOM. No built-in averages.
//   fixed per month = truck payment + insurance + maintenance + tires + other + permits and fees per year / 12
//   fuel per month  = miles per month / mpg x diesel price
//   cost per mile   = (fixed + fuel) / miles per month      <- break-even rate on every mile driven
//   per loaded mile = cost per mile / (1 - empty share)      <- if some miles are empty (deadhead)
//   with your pay   = (fixed + fuel + your pay) / miles

/**
 * All money in dollars, monthly unless named. Blank cost fields (null) count as 0.
 * fuelPrice and mpg go together. deadheadPct is 0 to 99. ownerPay is optional.
 */
export function runningCost({ payment, insurance, maintenance, tires, other, permitsYear, fuelPrice, mpg, miles, deadheadPct = null, ownerPay = null }) {
  const money = [payment, insurance, maintenance, tires, other, permitsYear, ownerPay];
  if (miles == null) return { ok: false, error: 'miles' };
  if (![...money, fuelPrice, mpg, miles, deadheadPct].every((x) => x == null || (Number.isFinite(x) && x >= 0))) return { ok: false, error: 'invalid' };
  if (miles <= 0) return { ok: false, error: 'miles' };
  if ((fuelPrice == null) !== (mpg == null)) return { ok: false, error: 'fuel-pair' };
  if (mpg === 0) return { ok: false, error: 'invalid' };
  if (deadheadPct != null && deadheadPct >= 100) return { ok: false, error: 'invalid' };
  const z = (x) => x ?? 0;
  const lines = {
    payment: z(payment), insurance: z(insurance), maintenance: z(maintenance), tires: z(tires), other: z(other),
    permits: z(permitsYear) / 12,
    fuel: fuelPrice == null ? 0 : (miles / mpg) * fuelPrice,
  };
  const fixed = lines.payment + lines.insurance + lines.maintenance + lines.tires + lines.other + lines.permits;
  const total = fixed + lines.fuel;
  const perMile = total / miles;
  return {
    ok: true, lines, fixed, total, perMile,
    fuelPerMile: fuelPrice == null ? null : fuelPrice / mpg,
    fixedPerMile: fixed / miles,
    perLoadedMile: deadheadPct ? perMile / (1 - deadheadPct / 100) : null,
    withPay: ownerPay ? { total: total + ownerPay, perMile: (total + ownerPay) / miles, perLoadedMile: deadheadPct ? (total + ownerPay) / miles / (1 - deadheadPct / 100) : null } : null,
    hasFuel: fuelPrice != null,
  };
}
