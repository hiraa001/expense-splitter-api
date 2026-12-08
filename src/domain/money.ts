/**
 * All money is held as whole minor units (pennies / cents) in integers.
 * Floats never touch a stored amount, so 0.1 + 0.2 problems cannot happen.
 */
export function formatMinor(amount: number, currency = "GBP"): string {
  return new Intl.NumberFormat("en-GB", { style: "currency", currency }).format(amount / 100);
}

/**
 * Splits `total` across integer `weights` so the parts always add up to `total`.
 *
 * Uses the largest remainder method: everyone gets the rounded-down part, then
 * the pennies left over go one each to the parts with the largest remainder.
 * Ties go to the earlier entry, so the result is deterministic.
 */
export function allocate(total: number, weights: readonly number[]): number[] {
  if (!Number.isSafeInteger(total) || total < 0) {
    throw new RangeError("total must be a non-negative integer");
  }
  if (weights.length === 0) throw new RangeError("at least one weight is needed");
  if (weights.some((w) => !Number.isSafeInteger(w) || w < 0)) {
    throw new RangeError("weights must be non-negative integers");
  }
  const weightSum = weights.reduce((a, b) => a + b, 0);
  if (weightSum === 0) throw new RangeError("weights must not all be zero");

  const parts = weights.map((w, index) => {
    const numerator = total * w;
    return {
      index,
      amount: Math.floor(numerator / weightSum),
      remainder: numerator % weightSum,
    };
  });
  let leftover = total - parts.reduce((sum, p) => sum + p.amount, 0);

  const byRemainder = [...parts].sort((a, b) => b.remainder - a.remainder || a.index - b.index);
  for (const part of byRemainder) {
    if (leftover === 0) break;
    if (part.remainder === 0) continue;
    part.amount += 1;
    leftover -= 1;
  }
  return parts.map((p) => p.amount);
}
