/** Per completed mastery level, shared by cast XP and direct gold. */
export function masteryRewardBasisPoints(rarity: string): number {
  return rarity === 'exotic' || rarity === 'arcane' ? 150 : 100;
}
