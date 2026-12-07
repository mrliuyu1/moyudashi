export function patchLighthouseTitleChance(bundle, previousCategories) {
  const before = previousCategories
    ? `Ep=${JSON.stringify(previousCategories)},E9=[`
    : 'Ep=[{category:"fish",weight:2200},{category:"gold",weight:2e3},{category:"relic",weight:2e3},{category:"chest",weight:1950},{category:"artifact",weight:800},{category:"buff",weight:1e3},{category:"title",weight:50}],E9=[';
  if (bundle.split(before).length !== 2) throw new Error('Lighthouse title probability patch target changed');
  const categories = [
    { category: 'fish', weight: 2200 },
    { category: 'gold', weight: 2000 },
    { category: 'relic', weight: 2000 },
    { category: 'chest', weight: 1950 },
    { category: 'artifact', weight: 800 },
    { category: 'buff', weight: 1000 },
    { category: 'title', weight: 50 },
  ].map(item => ({ ...item, weight: item.category === 'title' ? 250 : item.weight * 195 / 199 }));
  return bundle.replace(before, `Ep=${JSON.stringify(categories)},E9=[`);
}
