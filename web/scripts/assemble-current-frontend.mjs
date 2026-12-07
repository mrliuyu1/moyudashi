import fs from 'node:fs';
import path from 'node:path';
import { patchGoldChests } from './patch-gold-chests.mjs';
import { patchRelicYield } from './patch-relic-yield.mjs';
import { patchLighthouseAssistant } from './patch-lighthouse-assistant.mjs';
import { patchGearDrops } from './patch-gear-drops.mjs';
import { patchWorldBossRewards } from './patch-world-boss-rewards.mjs';
import { patchRoutePriority } from './patch-route-priority.mjs';
import { patchLoginPage } from './patch-login-page.mjs';
import { patchOfflineSettlement } from './patch-offline-settlement.mjs';
import { patchLighthouseBuffs } from './patch-lighthouse-buffs.mjs';
import { patchSacrificePhase } from './patch-sacrifice-phase.mjs';
import { patchGlobalBuffBoard } from './patch-global-buff-board.mjs';
import { patchGlobalBuffQueue } from './patch-global-buff-queue.mjs';
import { patchTournamentStart } from './patch-tournament-start.mjs';
import { patchLighthouseTitles } from './patch-lighthouse-titles.mjs';
import { patchLighthouseTitleChance } from './patch-lighthouse-title-chance.mjs';
import { patchWorldBossTitles } from './patch-world-boss-titles.mjs';
import { patchMapSurgeWeather } from './patch-map-surge-weather.mjs';
import { patchDailyCheckInLeaderboards } from './patch-daily-check-in-leaderboards.mjs';
import { patchMarketFilters } from './patch-market-filters.mjs';
import { patchWeeklyHistory } from './patch-weekly-history.mjs';
import { patchMasteryGoldPurchase } from './patch-mastery-gold-purchase.mjs';

const root = process.cwd();
const recovered = path.join(root, 'recovered');
const dist = path.join(root, 'dist');
let index = fs.readFileSync(path.join(recovered, 'index.html'), 'utf8');
index = index.replaceAll('https://static.reelax.cn', '');
index = index.replace(/<link rel="canonical"[^>]*>/i, '');
if (!index.includes('/site-config.js')) index = index.replace('</body>', '  <script src="/site-config.js?v=20261027-1"></script>\n</body>');
// 功能：编辑展示各面板保存按钮吸顶常驻，不必滚到底
index = index.replace('</head>', '<style>.profile-editor-actions{position:sticky;bottom:0;z-index:5;background:var(--surface,#0e1a20);padding:10px 0;margin-top:8px;border-top:1px solid var(--border,#1e3038)}</style></head>');
index = index.replace('</head>', '<link rel="stylesheet" href="/login/catch-login-20261206.css"></head>');
index = index.replace('</head>', '<link rel="stylesheet" href="/assets/mastery-gold-20261207.css"></head>');
// 玩家端 JS 使用带本地修订后缀的新文件名，避开服务端压缩缓存与浏览器强缓存
const playerBundleName = 'index-4tUIWu2j-local35.js';
index = index.replace(/(assets\/)index-4tUIWu2j\.js(\?[^"']*)?/g, `$1${playerBundleName}`);
fs.writeFileSync(path.join(dist, 'index.html'), index);
fs.mkdirSync(path.join(dist, 'assets'), { recursive: true });
fs.copyFileSync(path.join(root, 'src/styles/mastery-gold-purchase.css'), path.join(dist, 'assets/mastery-gold-20261207.css'));
for (const file of fs.readdirSync(path.join(recovered, 'assets'))) {
  const source = path.join(recovered, 'assets', file);
  if (/\.(?:js|css)$/i.test(file)) {
    let content = fs.readFileSync(source, 'utf8')
      .replaceAll('https://static.reelax.cn', '')
      .replaceAll('https://main.api.reelax.cn', '')
      .replaceAll('https://sync.api.reelax.cn', '')
      // 最新鱼获明确标出实际到账与本杆公会税，税金由服务端结算并返回。
      .replace('"+",fe.gold.toLocaleString("zh-CN")," 金币"', '"+",fe.gold.toLocaleString("zh-CN"),fe.guildTaxGold?" 金币（实际到账）":" 金币"')
      .replace('"-",fe.guildTaxGold.toLocaleString("zh-CN"),"（公会税）"', '"公会税 -",fe.guildTaxGold.toLocaleString("zh-CN")," 金币"')
      // 周赛计分说明直接读取服务端规则，与实际每杆鱼分一致。
      .replace('e.jsx(oC,{rows:i.ranking})', 'n.data.scoring?e.jsx("p",{className:"weekly-settling-note",children:"每杆鱼获计分："+[["common","普通至史诗"],["legendary","传说"],["mythic","神话"],["exotic","奇异"],["arcane","奥秘"]].map(([rarity,label])=>label+" "+n.data.scoring.pointsByRarity[rarity].toLocaleString("zh-CN")+" 分").join(" · ")}):null,e.jsx(oC,{rows:i.ranking})')
      .replace('onSuccess:p=>Aw(o,p)', 'onSuccess:p=>{Aw(o,p);window.setTimeout(r,350)}')
      // 修复：周赛商店兑换后「还需」不刷新——原代码把最新商店数据写进了错误的缓存键，改为强制刷新商店查询
      .replace('t.setQueryData(bw,T.shop)', 't.invalidateQueries({queryKey:bw,refetchType:"all"})')
      // 功能：确认兑换层增加数量选择，专精商品默认勾选填满当前目标所需的最大档数
      .replace('onClose:o,onConfirm:d}){const h=x.useRef(null);', 'onClose:o,onConfirm:d}){const[qty,setQty]=x.useState(1),h=x.useRef(null);')
      .replace(',h=x.useRef(null);return x.useEffect', ',h=x.useRef(null);const maxQ=t.productType==="mastery"?Math.max(1,Math.min(t.remainingLimit,Math.floor(i/t.price),Math.ceil((n?.remainingQuantity??t.progressQuantity)/t.progressQuantity))):1;x.useEffect(()=>{setQty(maxQ)},[maxQ]);return x.useEffect')
      .replace('e.jsx("dt",{children:"支付"}),e.jsxs("dd",{children:[t.price.toLocaleString("zh-CN")," 周赛积分"]})', 'e.jsx("dt",{children:"支付"}),e.jsxs("dd",{children:[(t.price*qty).toLocaleString("zh-CN")," 周赛积分"]})')
      .replace('e.jsx("dt",{children:"获得"}),e.jsx("dd",{children:uC(t,n)})', 'e.jsx("dt",{children:"获得"}),e.jsx("dd",{children:t.productType==="mastery"&&n?`${n.biomeName??"所选地图"} · ${t.rarityName}专精鱼进度 +${Math.min(n.remainingQuantity,t.progressQuantity*qty).toLocaleString("zh-CN")} 条`:uC(t,n)})')
      .replace('Math.max(0,i-t.price).toLocaleString("zh-CN")," 周赛积分"', 'Math.max(0,i-t.price*qty).toLocaleString("zh-CN")," 周赛积分"')
      .replace('"兑换后剩余 ",Math.max(0,t.remainingLimit-1)," / ",t.weeklyLimit', '"兑换后剩余 ",Math.max(0,t.remainingLimit-qty)," / ",t.weeklyLimit')
      .replace('t.productType==="mastery"?e.jsx("p",{className:"weekly-shop-rule-note"', 't.productType==="mastery"?e.jsxs("label",{className:"weekly-shop-qty",style:{display:"flex",alignItems:"center",gap:8,margin:"8px 0"},children:[e.jsx("span",{children:"兑换数量"}),e.jsx("select",{value:qty,disabled:r,onChange:m=>setQty(Number(m.target.value)),children:Array.from({length:maxQ},(m,pi)=>pi+1).map(m=>e.jsx("option",{value:m,children:m===maxQ?`${m} 档（填满当前目标）`:`${m} 档`},m))}),e.jsxs("small",{className:"muted",children:["每档 +",t.progressQuantity.toLocaleString("zh-CN")," 条"]})]}):null,t.productType==="mastery"?e.jsx("p",{className:"weekly-shop-rule-note"')
      .replace('mutationFn:({product:T,target:E,key:D})=>nD({productId:T.id,...E?{biomeId:E.biomeId}:{}},D)', 'mutationFn:async({product:T,target:E,key:D,qty:Q})=>{let last=null;for(let k=0;k<(Q??1);k++){last=await nD({productId:T.id,...E?{biomeId:E.biomeId}:{}},k===0?D:crypto.randomUUID());if(T.productType==="mastery"&&last?.mastery?.completedLevel>=1)break}return last}')
      .replace('消耗 ${T.pointsSpent.toLocaleString("zh-CN")} 积分。', '消耗 ${(T.pointsSpent*(E.qty??1)).toLocaleString("zh-CN")} 积分。')
      .replace('onConfirm:()=>g.mutate(d)', 'onConfirm:Q=>g.mutate({...d,qty:Q??1})')
      .replace('onClick:d,children:[r?e.jsx(ie', 'onClick:()=>d(qty),children:[r?e.jsx(ie')
      // 功能：专精领先限制同步到商店——等待中的目标标注、默认不选、禁止确认
      .replace('const d=n.find(p=>p.biomeId===i)??n[0],', 'const d=n.find(p=>p.biomeId===i)??n.find(p=>!p.isWaiting)??n[0],')
      .replace('children:[p.biomeName," · ",p.fish.name,"（还需 ",p.remainingQuantity.toLocaleString("zh-CN"),"）"]', 'children:[p.biomeName," · ",p.fish.name,p.isWaiting?"（等待最低档推进）":`（还需 ${p.remainingQuantity.toLocaleString("zh-CN")}）`]')
      .replace('onClose:o,onConfirm:d}){const[qty,setQty]', 'onClose:o,onConfirm:d,waiting:w}){const[qty,setQty]')
      .replace('disabled:r||t.productType==="mastery"&&!n,onClick:()=>d(qty)', 'disabled:r||w||t.productType==="mastery"&&!n,onClick:()=>d(qty)')
      // 修复：参与记录把未开始/进行中的场次误显示为「结算中」
      .replace('t.outcome==="awarded"?"已获奖":t.outcome==="not_qualified"?"未达资格":t.outcome==="canceled"?"已取消":t.outcome==="finalizing"?"结算中":"已完成"', 't.outcome==="awarded"?"已获奖":t.outcome==="not_qualified"?"未达资格":t.outcome==="canceled"?"已取消":t.outcome==="upcoming"?"未开始":t.outcome==="active"?"进行中":t.outcome==="finalizing"?"结算中":"已完成"')
      // 个人赛在结束时刷新，结算期间只轮询概览，状态变化时再刷新排名与奖励。
      .replace(
        'if(t?.current?.status==="active")return om;if(t?.current?.status==="finalizing")return c2;',
        'if(t?.current?.status==="active"){const remaining=Date.parse(t.current.endAt)-Date.parse(t.serverTime);return Number.isFinite(remaining)?Math.min(om,Math.max(1e3,remaining+250)):om}if(t?.current?.status==="finalizing")return 3e3;',
      )
      .replace(
        'function qq(t,n){return n.current?.status==="finalizing"||t?.current&&t.current.id!==n.current?.id?!0:t?.recentResult?.awardedAt!==n.recentResult?.awardedAt&&n.recentResult!==null}',
        'function qq(t,n){return n.current?.status==="finalizing"&&t?.current?.status!=="finalizing"||!!t?.current&&(t.current.id!==n.current?.id||t.current.status!==n.current?.status)||t?.recentResult?.awardedAt!==n.recentResult?.awardedAt&&n.recentResult!==null}',
      )
      // 修复：专精满级被误显示为「目标尚未生成/运行专精回填」——区分满级与等待
      .replace('e.jsx("strong",{children:"目标尚未生成"}),e.jsx("p",{children:"运行专精回填后可继续该稀有度。"})', 'e.jsx("strong",{children:t.isMaxed?"已完成全部等级":"等待最低档推进"}),e.jsx("p",{children:t.isMaxed?"该稀有度专精已全部完成，永久加成持续生效。":"请先推进当前地图最低等级的稀有度。"})')
      // 修复：服务端称号为扁平字段，组件只读 style 导致全局装饰丢失——加扁平字段兜底
      .replace('const l=t?.style,o=!!(l?.backgroundColor||l?.borderColor||l?.borderEffect);', 'const l=t?.style??((t?.backgroundColor||t?.borderColor||t?.borderEffect)?{textColor:t?.textColor,backgroundColor:t?.backgroundColor,borderColor:t?.borderColor,borderEffect:t?.borderEffect}:void 0),o=!!(l?.backgroundColor||l?.borderColor||l?.borderEffect);')
      // 功能：称号面板增加「只看已拥有」筛选
      .replace('function oG({settings:t}){const n=Pe(),[i,r]=x.useState(t.identity.equippedTitle?.id??null),l=Be(', 'function oG({settings:t}){const n=Pe(),[i,r]=x.useState(t.identity.equippedTitle?.id??null),[onlyOwned,setOnlyOwned]=x.useState(false),l=Be(')
      .replace('t.titles.map(o=>e.jsxs("button",{type:"button",role:"radio","aria-checked":i===o.id', '(onlyOwned?t.titles.filter(o=>o.isUnlocked):t.titles).map(o=>e.jsxs("button",{type:"button",role:"radio","aria-checked":i===o.id')
      .replace('e.jsx("p",{children:"只可装备已经解锁的称号。"})]})]})}),e.jsxs("div",{className:"profile-title-choices"', 'e.jsx("p",{children:"只可装备已经解锁的称号。"})]})]})}),e.jsxs("label",{style:{display:"flex",alignItems:"center",gap:6,margin:"8px 0",cursor:"pointer"},children:[e.jsx("input",{type:"checkbox",checked:onlyOwned,onChange:ev=>setOnlyOwned(ev.target.checked)}),e.jsx("span",{children:"只看已拥有"})]}),e.jsxs("div",{className:"profile-title-choices"')


      .replace('availablePoints:b.source?.availablePoints??0,isPending:g.isPending', 'availablePoints:b.source?.availablePoints??0,waiting:!!(b.masteryTargets.filter(B=>B.rarity===d.product.rarity).find(p=>p.biomeId===(l[d.product.id]??(b.masteryTargets.filter(B=>B.rarity===d.product.rarity).find(p=>!p.isWaiting)??b.masteryTargets.filter(B=>B.rarity===d.product.rarity)[0])?.biomeId))?.isWaiting),isPending:g.isPending');
    if (file === 'index-4tUIWu2j.js') {
      for (const patch of [patchGoldChests, patchRelicYield, patchLighthouseAssistant, patchGearDrops, patchWorldBossRewards, patchRoutePriority, patchLoginPage, patchOfflineSettlement, patchLighthouseBuffs, patchSacrificePhase, patchGlobalBuffBoard, patchGlobalBuffQueue, patchTournamentStart, patchLighthouseTitles, patchLighthouseTitleChance, patchWorldBossTitles, patchMapSurgeWeather, patchDailyCheckInLeaderboards, patchMarketFilters, patchWeeklyHistory, patchMasteryGoldPurchase]) content = patch(content);
    }
    const outName = file === 'index-4tUIWu2j.js' ? playerBundleName : file;
    fs.writeFileSync(path.join(dist, 'assets', outName), content);
  } else {
    fs.copyFileSync(source, path.join(dist, 'assets', file));
  }
}
const adminHtmlPath = path.join(dist, 'admin.html');
if (fs.existsSync(adminHtmlPath)) {
  let adminHtml = fs.readFileSync(adminHtmlPath, 'utf8');
  adminHtml = adminHtml
    .replace(/(assets\/admin-[\w-]+\.js)(\?[^"']*)?/g, '$1?v=20261204c')
    .replace(/(assets\/admin-[\w-]+\.css)(\?[^"']*)?/g, '$1?v=20261204c');
  fs.writeFileSync(adminHtmlPath, adminHtml);
}
console.log('current player frontend assembled at dist/index.html');
