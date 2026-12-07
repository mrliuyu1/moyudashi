export function patchGearDrops(bundle) {
  const replaceOnce = (before, after) => {
    if (bundle.split(before).length !== 2) throw new Error(`Gear drop frontend patch target changed: ${before.slice(0, 90)}`);
    bundle = bundle.replace(before, after);
  };
  // Existing settlement records have quantity=0 but correctly include gearCount and gearId.
  replaceOnce(
    'function N$(t){return t?',
    'function N$(t){return t?t.kind==="gear"?`获得装备 +${Math.max(0,Number(t.gearCount??(t.gearId?1:t.quantity??0))).toLocaleString("zh-CN")} 件${t.name&&t.name!=="装备"?` · ${t.name}`:""}`:',
  );
  replaceOnce(
    ':fe?.kind==="relic"?e.jsx(Ge,{"aria-hidden":"true"}):e.jsx(xn',
    ':fe?.kind==="relic"?e.jsx(Ge,{"aria-hidden":"true"}):fe?.kind==="gear"?e.jsx(Tc,{"aria-hidden":"true"}):e.jsx(xn',
  );
  return bundle;
}
