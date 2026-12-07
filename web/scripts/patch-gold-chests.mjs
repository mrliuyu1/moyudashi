export function patchGoldChests(bundle) {
  const replaceOnce = (before, after) => {
    if (bundle.split(before).length !== 2) throw new Error(`Gold chest frontend patch target changed: ${before.slice(0, 90)}`);
    bundle = bundle.replace(before, after);
  };
  replaceOnce(
    't.kind==="chest"&&t.goldMultiplier?',
    't.kind==="chest"&&t.autoOpened?`已自动开启 · ${t.goldMultiplier.toLocaleString("zh-CN")} 倍单杆金币${t.chestGoldBonusPercent?` · 宝藏加成 +${t.chestGoldBonusPercent}%`:""}`:t.kind==="chest"&&t.goldMultiplier?',
  );
  replaceOnce(
    '"data-rarity":fe?.rarity??"common"',
    '"data-rarity":fe?.kind==="chest"?"legendary":fe?.rarity??"common"',
  );
  replaceOnce(
    'style:xt(Ci?.colors)',
    'style:xt(fe?.kind==="chest"?["var(--gold-text)"]:Ci?.colors)',
  );
  replaceOnce(
    'fe?.kind==="carbon"?e.jsx("span",{children:"材料"}):fe?e.jsx(an',
    'fe?.kind==="carbon"?e.jsx("span",{children:"材料"}):fe?.kind==="chest"?e.jsx("span",{className:"gold-text",children:"金币奖励"}):fe?e.jsx(an',
  );
  replaceOnce(
    'fe.gold.toLocaleString("zh-CN"),fe.guildTaxGold?" 金币（实际到账）":" 金币"',
    'fe.gold.toLocaleString("zh-CN"),fe.autoOpened?" 金币（合计到账）":fe.guildTaxGold?" 金币（实际到账）":" 金币"',
  );
  replaceOnce(
    '}):null,fe?.guildTaxGold?',
    '}):null,fe?.chestGold?e.jsxs("span",{className:"gold-text",children:["其中宝箱 +",fe.chestGold.toLocaleString("zh-CN")," 金币"]}):null,fe?.guildTaxGold?',
  );
  replaceOnce(
    ':fe?.kind==="artifact"?e.jsx(Ge,{"aria-hidden":"true"}):e.jsx(xn',
    ':fe?.kind==="artifact"?e.jsx(Ge,{"aria-hidden":"true"}):fe?.kind==="chest"?e.jsx(sn,{className:"gold-text","aria-hidden":"true"}):e.jsx(xn',
  );
  replaceOnce(
    'label:"金币宝箱",quantity:t.settlement.chestCount??0',
    'label:t.settlement.goldChestsOpened?"金币宝箱（已开启）":"金币宝箱",quantity:t.settlement.chestCount??0',
  );
  replaceOnce(
    'e.jsx("dd",{className:"gold-text",children:t.settlement.gold.toLocaleString("zh-CN")})',
    'e.jsxs("dd",{className:"gold-text",children:[t.settlement.gold.toLocaleString("zh-CN"),t.settlement.chestGold?e.jsxs("small",{style:{display:"block",fontSize:12},children:["含宝箱 ",t.settlement.chestGold.toLocaleString("zh-CN")]}):null]})',
  );
  return bundle;
}
