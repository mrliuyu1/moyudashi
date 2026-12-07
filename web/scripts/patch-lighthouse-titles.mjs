export function patchLighthouseTitles(bundle) {
  const before = 'function _q(t,n){';
  if (bundle.split(before).length !== 2) throw new Error('Lighthouse title cache patch target changed');
  return bundle.replace(before, 'function _q(t,n){if(n.rewards.some(reward=>reward.reward.category==="title")){t.invalidateQueries({queryKey:["titles"]});t.invalidateQueries({queryKey:["player-profile","settings"]})}');
}
