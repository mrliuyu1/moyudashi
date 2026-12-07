export function patchSacrificePhase(bundle) {
  const replaceOnce = (before, after) => {
    if (bundle.split(before).length !== 2) throw new Error(`Sacrifice phase patch target changed: ${before.slice(0, 100)}`);
    bundle = bundle.replace(before, after);
  };
  // A missing open round also occurs while the previous round's surge is active.
  replaceOnce(
    'const M=m.data,G=M.currentRound,he=G?.resourceType??null,',
    'const M=m.data,G=M.currentRound,sacrificeDone=M.day.completedRounds>=2,sacrificeWaitTitle=`等待第 ${Math.min(2,M.day.completedRounds+1)} 轮${Ps[M.nextResourceType]}献祭开放`,he=G?.resourceType??null,',
  );
  replaceOnce('pending:"等待前一轮",cooldown:"冷却中"', 'pending:"等待前一轮",scheduled:"待开放",cooldown:"冷却中"');
  replaceOnce(
    'i.status==="cooldown"&&i.opensAt?e.jsxs(e.Fragment,{children:["冷却 ",e.jsx(ht,{target:i.opensAt,serverTime:n})]})',
    '(i.status==="cooldown"||i.status==="scheduled")&&i.opensAt?e.jsxs(e.Fragment,{children:[i.status==="scheduled"?"待开放 · 涌流剩余 ":"冷却 ",e.jsx(ht,{target:i.opensAt,serverTime:n})]})',
  );
  // Scheduled API placeholders use the request time as opensAt; only the real surge end is a useful countdown.
  replaceOnce(
    'e.jsx(cK,{rounds:M.rounds,serverTime:M.serverTime})',
    'e.jsx(cK,{rounds:M.rounds.map(fe=>fe.status==="scheduled"?{...fe,opensAt:M.surge.isActive?M.surge.endsAt:null}:fe),serverTime:M.serverTime})',
  );
  replaceOnce('he?Ps[he]:"本期完成"', 'he?Ps[he]:sacrificeDone?"本期完成":"等待开放"');
  replaceOnce('children:he?`全服${Ps[he]}进度`:"本期两轮已经完成"', 'children:he?`全服${Ps[he]}进度`:sacrificeDone?"本期两轮已经完成":sacrificeWaitTitle');
  replaceOnce('children:G?.status?CC[G.status]:"已完成"', 'children:G?.status?CC[G.status]:sacrificeDone?"已完成":"待开放"');
  replaceOnce(
    'className:"sacrifice-complete-copy",children:["下一资源为",Ps[M.nextResourceType],"，将在下一个北京时间 10:00 开启新一期。"]',
    'className:"sacrifice-complete-copy",children:sacrificeDone?["下一资源为",Ps[M.nextResourceType],"，将在下一个北京时间 10:00 开启新一期。"]:M.surge.isActive&&M.surge.endsAt?["当前奥秘涌流剩余 ",e.jsx(ht,{target:M.surge.endsAt,serverTime:M.serverTime}),"；涌流结束后将自动开放下一轮，页面每 10 秒自动刷新。"]:[sacrificeWaitTitle,"，页面每 10 秒自动刷新。"]',
  );
  replaceOnce('children:he?`献祭${Ps[he]}`:"本期献祭结束"', 'children:he?`献祭${Ps[he]}`:sacrificeDone?"本期献祭结束":`${Ps[M.nextResourceType]}献祭待开放`');
  replaceOnce(
    ':G?"当前轮次尚未开放。":"本期两轮均已完成。"',
    ':G?"当前轮次尚未开放。":sacrificeDone?"本期两轮均已完成。":M.surge.isActive?"当前奥秘涌流结束后将自动开放下一轮，请稍后再来。":"下一轮正在等待开放，页面会自动刷新。"',
  );
  return bundle;
}
