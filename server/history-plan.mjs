import { DAY_MS } from './import-range.mjs';

// Calendar years bound memory and let the existing app open each dataset without loading a decade.
export function historyPlan(now=Date.now()) {
  const today=new Date(Math.floor(now/DAY_MS)*DAY_MS);
  const start=new Date(today);start.setUTCFullYear(start.getUTCFullYear()-10);
  const to=new Date(today.getTime()+DAY_MS).toISOString().slice(0,10);
  const ranges=[];let from=start.toISOString().slice(0,10);
  while(from<to){const next=`${Number(from.slice(0,4))+1}-01-01`,end=next<to?next:to;ranges.push({from,to:end});from=end;}
  return {from:start.toISOString().slice(0,10),to,ranges};
}
