export function patchWorldBossTitles(bundle) {
  const before = 'o.unlockedTitleId&&(n.invalidateQueries({queryKey:["titles"]}),n.invalidateQueries({queryKey:["players"]}))';
  const after = 'o.unlockedTitleId&&(n.invalidateQueries({queryKey:["titles"]}),n.invalidateQueries({queryKey:["players"]}),n.invalidateQueries({queryKey:["player-profile","settings"]}))';
  if (bundle.split(before).length !== 2) throw new Error('World boss title cache patch target changed');
  return bundle.replace(before, after);
}
