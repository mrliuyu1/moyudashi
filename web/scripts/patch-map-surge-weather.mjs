export function patchMapSurgeWeather(bundle) {
  const before = 'w.weather.name,e.jsx("small",{children:w.weather.effect})';
  const after = 'w.weather.name,e.jsx("small",{children:w.weather.weatherId==="arcane_surge"?"经验+"+((w.weather.xpBonusBasisPoints??7500)/100).toLocaleString("zh-CN")+"%":w.weather.effect})';
  if (bundle.split(before).length !== 2) throw new Error('Map surge weather patch target changed');
  return bundle.replace(before, after);
}
