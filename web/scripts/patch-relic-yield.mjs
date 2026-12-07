export function patchRelicYield(bundle) {
  const replaceOnce = (before, after) => {
    if (bundle.split(before).length !== 2) throw new Error(`Relic yield frontend patch target changed: ${before.slice(0, 90)}`);
    bundle = bundle.replace(before, after);
  };
  replaceOnce(
    'function N$(t){return t?',
    'function N$(t){return t?t.kind==="relic"?`获得遗物 +${(t.relics??t.quantity??0).toLocaleString("zh-CN")} 枚`:',
  );
  replaceOnce(
    'fe?.kind==="chest"?e.jsx("span",{className:"gold-text",children:"金币奖励"}):fe?e.jsx(an',
    'fe?.kind==="chest"?e.jsx("span",{className:"gold-text",children:"金币奖励"}):fe?.kind==="relic"?e.jsx("span",{children:"遗物奖励"}):fe?e.jsx(an',
  );
  replaceOnce(
    ':fe?.kind==="chest"?e.jsx(sn,{className:"gold-text","aria-hidden":"true"}):e.jsx(xn',
    ':fe?.kind==="chest"?e.jsx(sn,{className:"gold-text","aria-hidden":"true"}):fe?.kind==="relic"?e.jsx(Ge,{"aria-hidden":"true"}):e.jsx(xn',
  );
  return bundle;
}
