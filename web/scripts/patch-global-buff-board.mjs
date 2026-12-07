export function patchGlobalBuffBoard(bundle) {
  const replaceOnce = (before, after) => {
    if (bundle.split(before).length !== 2) throw new Error(`Global buff board patch target changed: ${before.slice(0, 100)}`);
    bundle = bundle.replace(before, after);
  };
  replaceOnce('children:"查看当前增益与后续队列。"', 'children:"同档位重复购买会累计时长，加成比例保持不变。"');
  replaceOnce('children:["队列 ",g.data.globalBuffs.queueTotalItems]', 'children:["助力记录 ",g.data.globalBuffs.queueTotalItems]');
  replaceOnce('title:"队列为空",detail:"购买全服经验增益后会依次进入队列。"', 'title:"暂无玩家经验助力",detail:"购买万流共鸣后全服共享经验加成，重复购买累计时长。"');
  return bundle;
}
