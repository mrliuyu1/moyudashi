function ReelaxReadMasteryGoldPending(playerId) {
  try {
    const stored = JSON.parse(sessionStorage.getItem(`reelax-mastery-gold-pending:${playerId}`) || 'null');
    return stored?.playerId === playerId && stored.target?.targetId && stored.target?.fish &&
      stored.body?.requestId && Number.isSafeInteger(stored.body.quantity) && stored.body.quantity > 0 ? stored : null;
  } catch { return null; }
}

function ReelaxMasteryGoldDialog({ confirmation, onClose, onPurchased }) {
  const queryClient = Pe(), session = Z(Ye()), dialog = x.useRef(null), inFlight = x.useRef(false);
  const target = confirmation.target, unitPrice = confirmation.body?.unitPrice ?? target.purchaseUnitPrice ?? target.fish.sellPrice;
  const [attempt, setAttempt] = x.useState(confirmation.body ?? null);
  const [quantity, setQuantity] = x.useState(String(confirmation.body?.quantity ?? target.remainingQuantity));
  const gold = Number(session.data?.player.gold ?? 0), amount = Number(quantity), total = amount * unitPrice;
  const affordable = Math.max(0, Math.min(target.remainingQuantity, Math.floor(gold / unitPrice)));
  const valid = Number.isSafeInteger(amount) && amount > 0 && amount <= target.remainingQuantity && Number.isSafeInteger(total) && total > 0;
  const storageKey = `reelax-mastery-gold-pending:${confirmation.playerId}`;
  const clearPending = () => { try { sessionStorage.removeItem(storageKey); } catch {} };
  const mutation = Be({
    mutationFn: body => ee(`/api/mastery/${target.targetId}/purchases`, { method: 'POST', body, idempotencyKey: body.requestId }),
    retry: false,
    onSuccess: result => {
      inFlight.current = false;
      clearPending();
      queryClient.setQueryData(bc, result.mastery);
      queryClient.setQueryData(['session'], old => old ? { ...old, player: result.player } : old);
      zL(queryClient);
      queryClient.invalidateQueries({ queryKey: ['fishing'] });
      queryClient.invalidateQueries({ queryKey: ['inventory', 'fish'] });
      queryClient.invalidateQueries({ queryKey: bw });
      queryClient.invalidateQueries({ queryKey: ['market'] });
      onPurchased(result);
      onClose();
    },
    onError: error => {
      inFlight.current = false;
      const rejected = ['VALIDATION_ERROR', 'INSUFFICIENT_GOLD', 'MASTERY_PRICE_CHANGED', 'MASTERY_QUANTITY_CHANGED',
        'MASTERY_PURCHASE_UNAVAILABLE', 'TARGET_NOT_FOUND', 'TARGET_COMPLETED', 'TARGET_NOT_ACTIVE', 'BIOME_LOCKED',
        'MASTERY_WAITING', 'FISH_NOT_FOUND', 'IDEMPOTENCY_CONFLICT'].includes(error?.code);
      if (rejected) { clearPending(); setAttempt(null); }
      Bd(queryClient);
      queryClient.invalidateQueries({ queryKey: ['session'] });
    }
  });
  x.useEffect(() => {
    const element = dialog.current, previous = document.activeElement;
    if (element && !element.open) element.showModal();
    return () => { if (element?.open) element.close(); previous?.focus?.(); };
  }, []);
  const confirm = () => {
    if (inFlight.current || mutation.isPending || (!attempt && (!valid || total > gold))) return;
    const body = attempt ?? { requestId: crypto.randomUUID(), fishId: target.fish.id, quantity: amount, unitPrice };
    inFlight.current = true;
    setAttempt(body);
    try { sessionStorage.setItem(storageKey, JSON.stringify({ ...confirmation, body })); } catch {}
    mutation.mutate(body);
  };
  const row = (label, value) => e.jsxs('div', { children: [e.jsx('dt', { children: label }), e.jsx('dd', { children: value })] }, label);
  return e.jsxs('dialog', {
    ref: dialog, className: 'shop-confirm-dialog mastery-gold-dialog',
    onCancel: event => { event.preventDefault(); if (!mutation.isPending) onClose(); },
    children: [
      e.jsxs('header', { children: [
        e.jsxs('div', { children: [e.jsx(Mn, { 'aria-hidden': true }), e.jsx('h2', { children: '金币补专精' })] }),
        e.jsx('button', { className: 'icon-button', type: 'button', 'aria-label': '关闭确认层', disabled: mutation.isPending, onClick: onClose, children: e.jsx(Qe, { 'aria-hidden': true }) })
      ] }),
      e.jsxs('div', { className: 'shop-confirm-body', children: [
        e.jsxs('div', { className: 'mastery-gold-fish', children: [
          e.jsx(Re, { src: target.fish.imagePath, alt: target.fish.name }),
          e.jsxs('div', { children: [e.jsx('strong', { children: target.fish.name }), e.jsx('p', { children: `${confirmation.biomeName} · ${target.rarityName} Lv ${target.targetLevel}` })] })
        ] }),
        e.jsx('dl', { className: 'shop-confirm-summary mastery-gold-summary', children: [
          row('购买单价', `${unitPrice.toLocaleString('zh-CN')} 金币 / 条`),
          row('当前还需', `${target.remainingQuantity.toLocaleString('zh-CN')} 条`),
          row('现有金币', `${gold.toLocaleString('zh-CN')} 金币`)
        ] }),
        e.jsxs('label', { className: 'mastery-gold-quantity', children: [
          e.jsx('span', { children: '补充数量' }),
          e.jsxs('span', { className: 'target-quantity-input', children: [
            e.jsx('input', { type: 'number', min: 1, max: target.remainingQuantity, step: 1, value: quantity, disabled: mutation.isPending || !!attempt,
              onChange: event => { setQuantity(event.target.value); mutation.reset(); } }),
            e.jsx('button', { type: 'button', disabled: mutation.isPending || !!attempt || affordable < 1, onClick: () => { setQuantity(String(affordable)); mutation.reset(); }, children: '最大可买' })
          ] })
        ] }),
        e.jsxs('div', { className: 'mastery-gold-total', 'aria-live': 'polite', children: [e.jsx('span', { children: '合计支付' }), e.jsx('strong', { children: valid ? `${total.toLocaleString('zh-CN')} 金币` : '—' })] }),
        e.jsx('p', { className: 'mastery-gold-note', children: '支付后直接增加当前目标进度。' }),
        !valid ? e.jsx('div', { className: 'operation-error', role: 'alert', children: '请输入不超过当前剩余需求的正整数。' }) : total > gold && !attempt ? e.jsx('div', { className: 'operation-error', role: 'alert', children: '金币不足，可减少数量或选择“最大可买”。' }) : null,
        mutation.isError ? e.jsx('div', { className: 'operation-error', role: 'alert', children: Ed(mutation.error) }) : null,
        attempt && mutation.isError ? e.jsx('p', { className: 'mastery-gold-note', children: '结果尚未确认，请重试核对同一笔购买。' }) : null
      ] }),
      e.jsxs('footer', { children: [
        e.jsx('button', { className: 'secondary-button', type: 'button', disabled: mutation.isPending, onClick: onClose, children: '取消' }),
        e.jsxs('button', { className: 'primary-button', type: 'button', disabled: mutation.isPending || (!attempt && (!valid || total > gold)), onClick: confirm,
          children: [e.jsx(mutation.isPending ? ie : Mn, { className: mutation.isPending ? 'spin' : undefined, 'aria-hidden': true }), mutation.isPending ? '处理中' : attempt && mutation.isError ? '重试确认' : '确认支付'] })
      ] })
    ]
  });
}

export function patchMasteryGoldPurchase(bundle) {
  if (bundle.includes('function ReelaxMasteryGoldDialog(')) return patchMasteryPurchasePricing(bundle);
  const replace = (before, after) => {
    if (bundle.split(before).length !== 2) throw new Error(`Mastery gold purchase patch target changed: ${before.slice(0, 140)}`);
    bundle = bundle.replace(before, after);
  };
  replace('onRequestBulkSacrificeLockChange:p}){const g=xt', 'onRequestBulkSacrificeLockChange:p,onPurchase:goldPurchase}){const g=xt');
  replace('" 条"]}),e.jsxs("div",{className:"target-market-actions"', '" 条"]}),e.jsxs("p",{className:"mastery-unit-price",children:["初始单价 ",Number(t.fish.sellPrice??0).toLocaleString("zh-CN")," 金币 / 条"]}),e.jsxs("div",{className:"target-market-actions"');
  replace('"前往市场"]}),k?e.jsxs("button"', '"前往市场"]}),t.targetId&&Number(t.fish.sellPrice)>0?e.jsxs("button",{className:"secondary-button target-market-link mastery-gold-button",type:"button",disabled:l||t.remainingQuantity<=0,onClick:()=>goldPurchase(t),children:[e.jsx(Mn,{"aria-hidden":true}),"金币补专精"]}):null,k?e.jsxs("button"');
  replace('function bQ({biome:t,playerId:n,onBarter:i}){const r=', 'function bQ({biome:t,playerId:n,onBarter:i}){const[goldConfirmation,setGoldConfirmation]=x.useState(()=>ReelaxReadMasteryGoldPending(n));const r=');
  replace('target:R,biomeId:t.biomeId,masteryLevel:t.masteryLevel,quantity:', 'target:R,biomeId:t.biomeId,masteryLevel:t.masteryLevel,onPurchase:A=>{p(null);setGoldConfirmation(ReelaxReadMasteryGoldPending(n)??{target:A,playerId:n,biomeName:r})},quantity:');
  replace('v?e.jsx(gQ,{confirmation:v,onClose:()=>S(null),onConfirm:()=>{N(v.rarity,!0),S(null)}}):null', 'v?e.jsx(gQ,{confirmation:v,onClose:()=>S(null),onConfirm:()=>{N(v.rarity,!0),S(null)}}):null,goldConfirmation?e.jsx(ReelaxMasteryGoldDialog,{confirmation:goldConfirmation,onClose:()=>setGoldConfirmation(null),onPurchased:result=>p(`已支付 ${result.purchase.goldSpent.toLocaleString("zh-CN")} 金币，专精进度 +${result.purchase.contributed.toLocaleString("zh-CN")} 条。${result.purchase.rarityCompleted?"当前目标已完成，永久加成立即生效。":""}`)}):null');
  return ReelaxReadMasteryGoldPending.toString() + '\n' + ReelaxMasteryGoldDialog.toString() + '\n' + bundle;
}

export function patchMasteryPurchasePricing(bundle) {
  if (bundle.includes('unitPrice = confirmation.body?.unitPrice ?? target.purchaseUnitPrice')) return bundle;
  for (const [before, after] of [
    ['const target = confirmation.target, unitPrice = target.fish.sellPrice;',
      'const target = confirmation.target, unitPrice = confirmation.body?.unitPrice ?? target.purchaseUnitPrice ?? target.fish.sellPrice;'],
    ["row('初始单价',", "row('购买单价',"],
  ]) {
    if (bundle.split(before).length !== 2) throw new Error(`Mastery price patch target changed: ${before}`);
    bundle = bundle.replace(before, after);
  }
  return bundle;
}
