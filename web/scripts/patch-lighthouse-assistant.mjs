export function patchLighthouseAssistant(bundle) {
  const replaceOnce = (before, after) => {
    if (bundle.split(before).length !== 2) throw new Error(`Lighthouse assistant patch target changed: ${before.slice(0, 90)}`);
    bundle = bundle.replace(before, after);
  };
  // Discover new lighting periods even when the player has no purchased entitlement.
  replaceOnce(
    'function bq(t){if(!t)return!1;',
    'function bq(t){if(!t)return 15e3;',
  );
  replaceOnce(
    'i.length>0?Math.min(gq,Math.max(250,Math.min(...i)-n+250)):!1}const Pd=',
    'i.length>0?Math.min(15e3,Math.max(250,Math.min(...i)-n+250)):15e3}const Pd=',
  );
  replaceOnce(
    'refetchIntervalInBackground:!1,refetchInterval:t=>bq(t.state.data)',
    'refetchIntervalInBackground:!0,refetchInterval:t=>bq(t.state.data)',
  );
  replaceOnce(
    'g=n.data.routeAssistant.isEnabled?n.data.routeAssistant.settings.isAutoTravelEnabled?',
    'g=m.source==="lighthouse"?(n.data.routeAssistant.isEnabled?(n.data.routeAssistant.settings.isAutoTravelEnabled?"灯塔联动 · 已自动开启":"灯塔联动 · 已开启，自动换图已关闭"):"灯塔免费 · 已手动关闭"):n.data.routeAssistant.isEnabled?n.data.routeAssistant.settings.isAutoTravelEnabled?',
  );
  replaceOnce(
    'children:"限时权益按服务端绝对时间连续生效。"',
    'children:"灯塔点亮期间免费开放，已购时长暂停消耗。"',
  );
  replaceOnce(
    'children:v.isActive?"生效中":v.endsAt?"已过期":"未购买"',
    'children:v.source==="lighthouse"?"灯塔免费生效中":v.isActive?"生效中":v.endsAt?"已过期":"未购买"',
  );
  replaceOnce(
    'children:["剩余 ",e.jsx(ht,{target:v.endsAt,serverTime:n.data.serverTime})]',
    'children:[v.source==="lighthouse"?"灯塔剩余 ":"剩余 ",e.jsx(ht,{target:v.endsAt,serverTime:n.data.serverTime})]',
  );
  replaceOnce(
    'children:["至 ",_b(v.endsAt)]',
    'children:v.source==="lighthouse"?[v.isPaused?"已购时长已暂停，熄灯后继续计时":"灯塔点亮期间免费使用"]:["至 ",_b(v.endsAt)]',
  );
  replaceOnce(
    'children:m.isActive&&m.endsAt?`从 ${_b(m.endsAt)} 继续延长`:"购买成功时开始计时"',
    'children:m.source==="lighthouse"?(m.paidRemainingSeconds>0?"续加到已购剩余时长，灯塔期间暂停消耗":"灯塔熄灭后开始计时"):m.isActive&&m.endsAt?`从 ${_b(m.endsAt)} 继续延长`:"购买成功时开始计时"',
  );
  replaceOnce(
    '"购买后仍需主动开启，订单不可取消"',
    '"灯塔点亮时自动开启；其他时间可手动开启，订单不可取消"',
  );
  bundle = bundle.replaceAll('航线助手仍需主动开启', '航线助手随灯塔自动开启，也可手动关闭');
  return bundle;
}
