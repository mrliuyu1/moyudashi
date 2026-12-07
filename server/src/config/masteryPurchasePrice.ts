/** Smoothstep from 1x at completed level 0 to 4x at completed level 9. */
export function masteryPurchaseUnitPrice(basePrice: number, completedLevel: number): number {
  if (!Number.isSafeInteger(basePrice) || basePrice <= 0) return 0;
  if (!Number.isSafeInteger(completedLevel)) throw new RangeError('Invalid mastery level');
  const level = Math.max(0, Math.min(9, completedLevel));
  // t = level / 9; factor = 1 + 3 * t² * (3 - 2t).
  // Keep the numerator integral so exact whole-coin prices never round up an extra coin.
  const denominator = 9 ** 3;
  const factorNumerator = denominator + 3 * level ** 2 * (27 - 2 * level);
  const numerator = basePrice * 2 * factorNumerator;
  if (!Number.isSafeInteger(numerator)) throw new RangeError('Mastery purchase price exceeds safe integer range');
  return Math.ceil(numerator / denominator);
}
