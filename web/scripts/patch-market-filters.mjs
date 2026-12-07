// Keep a local draft while typing. URL updates can finish after the next input
// event, so controlling the field directly from search params can drop digits.
const numberFilter = `function ReelaxMarketNumberFilter(props) {
  const [draft, setDraft] = x.useState(() => String(props.value ?? ""));
  const focused = x.useRef(false);
  x.useEffect(() => {
    if (!focused.current) setDraft(String(props.value ?? ""));
  }, [props.value]);
  return e.jsx("input", {
    ...props,
    value: draft,
    onFocus: event => { focused.current = true; props.onFocus?.(event); },
    onBlur: event => {
      focused.current = false;
      setDraft(String(props.value ?? ""));
      props.onBlur?.(event);
    },
    onChange: event => {
      setDraft(event.currentTarget.value);
      props.onChange?.(event);
    }
  });
}\n`;

export function patchMarketFilters(bundle) {
  if (bundle.includes('function ReelaxMarketNumberFilter(')) return bundle;
  for (const [field, parameter, range] of [
    ['minPrice', 'gearMinPrice', 'min:1'],
    ['maxPrice', 'gearMaxPrice', 'min:1'],
    ['minQuality', 'gearMinQuality', 'min:0,max:100'],
    ['minUpgradeLevel', 'gearMinUpgrade', 'min:0,max:10'],
  ]) {
    const before = `e.jsx("input",{type:"number",${range},value:v.${field}??"",onChange:E=>j("${parameter}",E.target.value)})`;
    if (bundle.split(before).length !== 2) throw new Error(`Market filter input target changed: ${field}`);
    bundle = bundle.replace(before, before.replace('e.jsx("input",', 'e.jsx(ReelaxMarketNumberFilter,'));
  }
  return numberFilter + bundle;
}
