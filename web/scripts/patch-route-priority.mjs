export function patchRoutePriority(bundle) {
  const replaceOnce = (before, after) => {
    if (bundle.split(before).length !== 2) throw new Error(`Route priority frontend patch target changed: ${before.slice(0, 90)}`);
    bundle = bundle.replace(before, after);
  };
  replaceOnce(
    'children:"设置保存后从下一次状态变化开始判断"',
    'children:"调整后点击底部保存，将按保存的优先级重新判断航线"',
  );
  replaceOnce(
    '"比赛、金风、经验按下方顺序判断"',
    'S.priorities.map(N=>ag[N]).join(" → ")+"，按此顺序判断"',
  );
  replaceOnce(
    '"比赛优先航线除外；其他航线会避开把成员留在原图"',
    '"比赛排第一时可前往自己已解锁的赛图；其他航线只选全员已解锁地图"',
  );
  return bundle;
}
