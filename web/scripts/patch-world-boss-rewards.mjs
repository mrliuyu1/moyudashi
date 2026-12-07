export function patchWorldBossRewards(bundle) {
  const replaceOnce = (before, after) => {
    if (bundle.split(before).length !== 2) throw new Error(`World boss frontend patch target changed: ${before.slice(0, 90)}`);
    bundle = bundle.replace(before, after);
  };
  replaceOnce(
    'function Y5(){return Z({queryKey:["inventory","items"],queryFn:()=>ee("/api/inventory/items")})}',
    'function Y5(){return Z({queryKey:["inventory","items"],queryFn:()=>ee("/api/inventory/items"),staleTime:0,refetchOnWindowFocus:"always",refetchInterval:15e3})}',
  );
  replaceOnce(
    'title:"暂无收藏品",detail:"击败世界 Boss 后，获得的遗珍会陈列在这里。"',
    'title:"暂无收藏品",detail:"每次击败世界 Boss，全服抽取 1 件遗珍；获得后会陈列在这里，已登记的遗珍可到收藏册查看。"',
  );
  return bundle;
}
