/** Capture-time NPC sale multipliers. Units retain five decimal places. */
export const FISH_TITAN_SCALE = 100_000;
export type FishTitanValue = { titanMultiplierUnits: number; quantity: number };

const TITAN_RARITIES = new Set(['legendary', 'mythic', 'exotic', 'arcane']);
const STRENGTH_PRICE_ANCHORS = [
  [0, 100_000],
  [10_500, 250_000],
  [20_000, 287_500],
  [28_000, 317_500],
  [50_000, 400_000],
] as const;

export function hasFishTitanValue(rarity: string): boolean {
  return TITAN_RARITIES.has(rarity);
}

/** Interpolate the supplied exact anchors; continue the final slope above 50,000. */
export function fishTitanMultiplierUnits(strength: number, rarity: string): number {
  if (!hasFishTitanValue(rarity)) return FISH_TITAN_SCALE;
  const value = Number.isFinite(strength) ? Math.max(0, Math.floor(strength)) : 0;
  let index = 1;
  while (index < STRENGTH_PRICE_ANCHORS.length - 1 && value > STRENGTH_PRICE_ANCHORS[index][0]) index++;
  const [lowStrength, lowUnits] = STRENGTH_PRICE_ANCHORS[index - 1];
  const [highStrength, highUnits] = STRENGTH_PRICE_ANCHORS[index];
  return Math.round(lowUnits + (value - lowStrength) * (highUnits - lowUnits) / (highStrength - lowStrength));
}

export function mergeFishTitanValues(values: readonly FishTitanValue[]): FishTitanValue[] {
  const quantities = new Map<number, number>();
  for (const value of values) {
    if (!Number.isSafeInteger(value.titanMultiplierUnits) || value.titanMultiplierUnits < FISH_TITAN_SCALE
      || !Number.isSafeInteger(value.quantity) || value.quantity < 0) throw new Error('Invalid fish sale valuation');
    if (value.quantity > 0) quantities.set(value.titanMultiplierUnits, (quantities.get(value.titanMultiplierUnits) ?? 0) + value.quantity);
  }
  return [...quantities].sort(([a], [b]) => a - b).map(([titanMultiplierUnits, quantity]) => ({ titanMultiplierUnits, quantity }));
}

/** Unrecorded legacy fish and non-catch rewards retain their original 1x value. */
export function inventoryFishTitanValues(values: readonly FishTitanValue[], quantity: number): FishTitanValue[] {
  const merged = mergeFishTitanValues(values);
  const recorded = merged.reduce((sum, value) => sum + value.quantity, 0);
  if (!Number.isSafeInteger(quantity) || quantity < recorded) throw new Error('Fish valuation exceeds inventory quantity');
  return mergeFishTitanValues([...merged, { titanMultiplierUnits: FISH_TITAN_SCALE, quantity: quantity - recorded }]);
}

/** Consume cheaper tiers first, preserving higher-value fish for partial sales or contributions. */
export function splitFishTitanValues(values: readonly FishTitanValue[], quantity: number, take: number) {
  if (!Number.isSafeInteger(take) || take < 0 || take > quantity) throw new Error('Invalid fish valuation debit');
  const consumed: FishTitanValue[] = [], remaining: FishTitanValue[] = [];
  let needed = take;
  for (const value of inventoryFishTitanValues(values, quantity)) {
    const amount = Math.min(needed, value.quantity);
    if (amount > 0) consumed.push({ ...value, quantity: amount });
    if (amount < value.quantity) remaining.push({ ...value, quantity: value.quantity - amount });
    needed -= amount;
  }
  return { consumed, remaining };
}

/** Base-price fish are implicit so old inventory and ordinary fish need no extra records. */
export function compactFishTitanValues(values: readonly FishTitanValue[]): FishTitanValue[] {
  return mergeFishTitanValues(values).filter(value => value.titanMultiplierUnits > FISH_TITAN_SCALE);
}

export function publicFishTitanValues(values: readonly FishTitanValue[], quantity: number, basePrice: number, npcPriceMultiplier = 1) {
  return inventoryFishTitanValues(values, quantity).map(value => {
    const titanMultiplier = value.titanMultiplierUnits / FISH_TITAN_SCALE;
    const unitSellPrice = Math.round(basePrice * titanMultiplier * npcPriceMultiplier);
    return { ...value, titanMultiplier, unitSellPrice, totalSellValue: unitSellPrice * value.quantity };
  });
}

export function fishTitanValueSummary(values: readonly FishTitanValue[], quantity: number, basePrice: number, npcPriceMultiplier = 1) {
  const tiers = publicFishTitanValues(values, quantity, basePrice, npcPriceMultiplier);
  return {
    totalSellValue: tiers.reduce((sum, tier) => sum + tier.totalSellValue, 0),
    titanValueSummary: { tierCount: tiers.length, singleValue: tiers.length === 1 ? tiers[0] : null },
  };
}
