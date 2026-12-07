export function patchOfflineSettlement(bundle) {
  const replaceOnce = (before, after) => {
    if (bundle.split(before).length !== 2) throw new Error(`Offline settlement patch target changed: ${before.slice(0, 100)}`);
    bundle = bundle.replace(before, after);
  };
  // State reads and action responses can both contain a completed settlement.
  // Deduplicate at the shared cache updater so observing either cannot add rewards twice in the UI.
  replaceOnce('function jw(t,n){', 'const __fishingAppliedResponses=new WeakMap;function __fishingResponseKey(n){return[n.playerPatch?.id,n.serverTime,n.run?.id,n.settlement?.mode,n.settlement?.castsResolved].join("|")}function jw(t,n){let seen=__fishingAppliedResponses.get(t);if(!seen)__fishingAppliedResponses.set(t,seen=new Set);const responseKey=__fishingResponseKey(n);if(seen.has(responseKey))return;seen.add(responseKey);if(seen.size>64)seen.delete(seen.values().next().value);');
  const start = bundle.indexOf('function VB(');
  const end = bundle.indexOf('function ', start + 10);
  if (start < 0 || end < 0) throw new Error('Fishing synchronizer was not found');
  let provider = bundle.slice(start, end);
  const replaceProvider = (before, after) => {
    if (provider.split(before).length !== 2) throw new Error(`Fishing synchronizer target changed: ${before.slice(0, 100)}`);
    provider = provider.replace(before, after);
  };
  replaceProvider('const i=Pe(),', 'const settlementResponses=x.useRef(new Set),i=Pe(),');
  replaceProvider('k=x.useCallback((B,F)=>{', 'k=x.useCallback((B,F)=>{const responseKey=__fishingResponseKey(B);if(settlementResponses.current.has(responseKey))return;settlementResponses.current.add(responseKey);if(settlementResponses.current.size>64)settlementResponses.current.delete(settlementResponses.current.values().next().value);');
  replaceProvider('T=l.data?.run;x.useEffect(', 'T=l.data?.run;x.useEffect(()=>{if(l.data?.settlement&&l.data?.playerPatch)k(l.data)},[l.data,k]);x.useEffect(');
  bundle = bundle.slice(0, start) + provider + bundle.slice(end);
  return bundle;
}
