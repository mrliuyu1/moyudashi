export function patchGlobalBuffQueue(bundle) {
  const replaceOnce = (before, after) => {
    if (bundle.split(before).length !== 2) throw new Error(`Global buff queue patch target changed: ${before.slice(0, 100)}`);
    bundle = bundle.replace(before, after);
  };
  replaceOnce('同档位重复购买会累计时长，加成比例保持不变。', '按购买顺序依次生效，每笔保留购买者和自己的生效时段。');
  replaceOnce('children:["助力记录 ",g.data.globalBuffs.queueTotalItems]', 'children:["队列 ",g.data.globalBuffs.queueTotalItems]');
  replaceOnce('购买万流共鸣后全服共享经验加成，重复购买累计时长。', '购买万流共鸣后按购买顺序排队，轮到时自动生效。');
  replaceOnce('n.globalBuff&&i.globalBuffs?{...i.globalBuffs', 'n.globalBuff&&n.globalBuff.buffType==="experience"&&i.globalBuffs?{...i.globalBuffs');
  replaceOnce(
    'return ee(`/api/shop/v2?${n.toString()}`)},staleTime:0,refetchOnWindowFocus:"always"}',
    'return ee(`/api/shop/v2?${n.toString()}`)},staleTime:0,refetchInterval:t.tab==="fragment"?1e4:!1,refetchOnWindowFocus:"always"}',
  );
  replaceOnce(
    '`已购买 ${A.quantity.toLocaleString("zh-CN")} 次“${A.product.name}”。`',
    '`已购买 ${A.quantity.toLocaleString("zh-CN")} 次“${A.product.name}”。${A.globalBuff?.status==="queued"?`已排队，将于 ${Ag(A.globalBuff.startsAt)} 生效。`:""}`',
  );
  return bundle;
}
