export function patchDailyCheckInLeaderboards(bundle) {
  const before = 'function k2({entry:t,type:n}){return';
  const after = 'function k2({entry:t,type:n}){t={...t,rank:Number(t.rank??t.position??0),currentStreak:Number(t.currentStreak??t.streakDays??0)};return';
  if (bundle.split(before).length !== 2) throw new Error('Daily check-in leaderboard patch target changed');
  return bundle.replace(before, after);
}
