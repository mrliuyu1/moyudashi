export function patchTournamentStart(bundle) {
  const replaceFunction = (name, nextName, replacement) => {
    const start = `function ${name}(t,n){`;
    const end = `function ${nextName}(`;
    if (bundle.split(start).length !== 2 || bundle.split(end).length !== 2) throw new Error(`Tournament start patch target changed: ${name}`);
    const startAt = bundle.indexOf(start);
    const endAt = bundle.indexOf(end, startAt);
    if (endAt < 0) throw new Error(`Tournament start patch boundary missing: ${name}`);
    bundle = bundle.slice(0, startAt) + replacement + bundle.slice(endAt);
  };
  // Check upcoming starts even while an older match is still shown as active/finalizing.
  const polling = (name, activeInterval) => `function ${name}(t,n){if(n>0)return Math.min(6e4,${activeInterval}*2**Math.min(n,3));if(!t)return!1;const phase=t.current?.status,upcoming=t.upcoming.filter(v=>v.status==="scheduled").map(v=>Date.parse(v.startAt)-Date.parse(t.serverTime)).filter(Number.isFinite),end=phase==="active"?Date.parse(t.current.endAt)-Date.parse(t.serverTime):NaN;if(!t.current&&!upcoming.length)return 3e4;let delay=phase==="active"?${activeInterval}:phase==="finalizing"?3e3:3e4;for(const remaining of [...upcoming,...Number.isFinite(end)?[end]:[]])delay=Math.min(delay,remaining>0?remaining+100:1e3);return Math.max(250,delay)}`;
  replaceFunction('sq', 'iq', polling('sq', 'bd'));
  replaceFunction('Lq', 'fw', polling('Lq', 'om'));
  return bundle;
}
