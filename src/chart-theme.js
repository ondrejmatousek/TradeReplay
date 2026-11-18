// Light / dark look of the app (button next to the account avatar); the choice is remembered per browser. Colours of the chart library are set here, the HTML overlays by CSS (.chart-light).
const KEY='tradeReplay.chartTheme';
export const CHART_THEMES={
  dark:{background:'#101419',text:'#7e8997',grid:'#1b222b',border:'#29313c',separator:'#485468',separatorHover:'#7694bc66',volumeUp:'#21534d',volumeDown:'#583638'},
  light:{background:'#ffffff',text:'#4a5464',grid:'#eef1f5',border:'#d6dbe3',separator:'#c4ccd8',separatorHover:'#7694bc66',volumeUp:'#a9dcd2',volumeDown:'#f2bcbe'},
};
export function loadChartTheme(storage=globalThis.localStorage){try{return storage?.getItem(KEY)==='light'?'light':'dark';}catch{return 'dark';}}
export function saveChartTheme(theme,storage=globalThis.localStorage){try{storage?.setItem(KEY,theme==='light'?'light':'dark');}catch{}}
// Options for createChart/applyOptions of lightweight-charts.
export function chartThemeOptions(theme){
  const t=CHART_THEMES[theme]||CHART_THEMES.dark;
  return {
    layout:{background:{color:t.background},textColor:t.text,panes:{separatorColor:t.separator,separatorHoverColor:t.separatorHover}},
    grid:{vertLines:{color:t.grid},horzLines:{color:t.grid}},
    rightPriceScale:{borderColor:t.border},
    timeScale:{borderColor:t.border},
  };
}
export const volumeColor=(theme,up)=>(CHART_THEMES[theme]||CHART_THEMES.dark)[up?'volumeUp':'volumeDown'];
const sun='<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M2 12h2m16 0h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
const moon='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5Z"/></svg>';
// The toggle shows what a click switches to: a sun on the dark chart, a moon on the light one.
export function themeToggleMarkup(theme){
  const next=theme==='light'?'tmavý':'světlý';
  return {html:theme==='light'?moon:sun,label:`Přepnout na ${next} vzhled`};
}
