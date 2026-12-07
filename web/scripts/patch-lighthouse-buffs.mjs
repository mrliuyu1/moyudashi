export function patchLighthouseBuffs(bundle) {
  const replaceOnce = (before, after) => {
    if (bundle.split(before).length !== 2) throw new Error(`Lighthouse blessing patch target changed: ${before.slice(0, 100)}`);
    bundle = bundle.replace(before, after);
  };
  // Lighthouse blessings have a dedicated row; all sources remain part of the same calculation.
  replaceOnce('...t.buffs.filter(i=>i.buffType==="experience").map(Dy)', '...t.buffs.filter(i=>i.buffType==="experience"&&i.source!=="lighthouse").map(Dy)');
  replaceOnce('...t.buffs.filter(r=>r.buffType==="gold").map(Dy)', '...t.buffs.filter(r=>r.buffType==="gold"&&r.source!=="lighthouse").map(Dy)');
  const marker = 'e.jsxs("div",{className:"experience-section other-buff-section",children:';
  const blessingRow = 'e.jsxs("div",{className:"experience-section lighthouse-blessing-section",children:[e.jsx("span",{className:"configuration-label",children:"灯塔祝福"}),e.jsx("div",{className:"experience-list",children:d.data.activeBuffs.some(pe=>pe.source==="lighthouse")?d.data.activeBuffs.filter(pe=>pe.source==="lighthouse").map(pe=>e.jsx(ug,{bonus:Dy({...pe,endsAt:pe.buffType==="competition"?null:pe.endsAt}),serverTime:d.data.serverTime},pe.id)):e.jsx("span",{className:"experience-empty",children:"暂无生效中的灯塔祝福"})})]}),';
  replaceOnce(marker, blessingRow + marker);
  // Old clients used the effect type as the React key, which collides for different tiers.
  replaceOnce('e.jsx(PK,{buff:i,serverTime:n},i.type)', 'e.jsx(PK,{buff:i,serverTime:n},`${i.type}:${i.bonusBasisPoints}`)');
  return bundle;
}
