function replaceOnce(bundle, before, after) {
  if (bundle.split(before).length !== 2) throw new Error(`Weekly history patch target changed: ${before.slice(0, 90)}`);
  return bundle.replace(before, after);
}

export function patchWeeklyHistory(bundle) {
  if (bundle.includes('function oC({rows:t,history:n=!1})')) return bundle;
  bundle = replaceOnce(bundle, 'function oC({rows:t})', 'function oC({rows:t,history:n=!1})');
  bundle = replaceOnce(bundle, 'e.jsx("span",{children:"预计奖励"})', 'e.jsx("span",{children:n?"结算奖励":"预计奖励"})');
  bundle = replaceOnce(bundle, 'e.jsx(sf,{reward:n.isRewardEligible?ey(n.rank,n.score):null,compact:!0})',
    'e.jsx(sf,{reward:"reward"in n?n.reward:n.isRewardEligible?ey(n.rank,n.score):null,compact:!0})');
  bundle = replaceOnce(bundle, 'className:"weekly-reward","data-compact":n,children:[',
    'className:"weekly-reward","data-compact":n,children:[t.relics>0?e.jsxs("span",{children:[e.jsx(Re,{src:"/icons/currency/relic.webp",alt:"","aria-hidden":"true"}),e.jsx("b",{children:t.relics}),e.jsx("small",{children:"遗物"})]}):null,');
  bundle = replaceOnce(bundle, '"查看同组冻结排名",e.jsx(Nn,{"aria-hidden":"true"})]}),e.jsx(oC,{rows:t.ranking})',
    '"查看同组排名",e.jsx(Nn,{"aria-hidden":"true"})]}),e.jsx(oC,{rows:t.ranking,history:!0})');
  bundle = replaceOnce(bundle, 't.rewardStatus==="pending"?"等待重试":"无奖励"', 't.rewardStatus==="pending"?"待发放":"无奖励"');
  return bundle;
}
