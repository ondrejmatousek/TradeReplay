import {fibStyle} from './fib-settings.js';
// Drawing kinds and how many chart points (time+price) each one is anchored to.
export const ONE_POINT=['horizontal','hray','vertical','cross','text','arrowUp','arrowDown','priceLabel'];
export const THREE_POINT=['channel','fibext','triangle'];
export const DRAWING_KINDS=['position','line','rectangle','ellipse','arrow','fib','priceRange','dateRange','measure',...ONE_POINT,...THREE_POINT];
export const pointCount=kind=>ONE_POINT.includes(kind)?1:THREE_POINT.includes(kind)?3:2;
const POINT_FIELDS=[[],['time','price'],['time','endTime','price','endPrice'],['time','endTime','price','endPrice','time3','price3']];

export function validateDrawings(drawings) {
  if (!Array.isArray(drawings) || drawings.length > 100) throw new Error('Session může obsahovat nejvýše 100 nákresů.');
  const ids = new Set();
  return drawings.map(d => {
    if (!d || typeof d.id !== 'string' || !/^[a-zA-Z0-9-]{1,64}$/.test(d.id) || ids.has(d.id)
      || !DRAWING_KINDS.includes(d.kind)) throw new Error('Neplatný nákres.');
    ids.add(d.id);
    const result = { id:d.id,kind:d.kind };
    const fields = d.kind === 'position' ? ['time','endTime','entry','stop','target'] : POINT_FIELDS[pointCount(d.kind)];
    for (const field of fields) {
      if (!Number.isFinite(d[field]) || d[field] <= 0 || (field.toLowerCase().includes('time') && d[field] > 4102444800)) throw new Error('Neplatná cena nebo čas nákresu.');
      result[field] = d[field];
    }
    if (d.kind === 'position') {
      if (!['buy','sell'].includes(d.side)) throw new Error('Neplatný směr pozice.');
      const direction = d.side === 'buy' ? 1 : -1;
      if (direction*(d.entry-d.stop) <= 0 || direction*(d.target-d.entry) <= 0) throw new Error('Nákres má SL nebo TP na nesprávné straně.');
      result.side = d.side;
    }
    if (d.kind === 'text') {
      if (typeof d.text !== 'string' || !d.text.trim() || d.text.length > 200) throw new Error('Text nákresu musí mít 1 až 200 znaků.');
      result.text = d.text.trim();
    }
    if (d.axisLabel === true) result.axisLabel = true;
    return {...result,...drawingStyle(d)};
  });
}

// Optional style of lines and zones (TradingView-like settings); unknown or default values are dropped.
const STYLE_CHOICES = {
  lineStyle:['solid','dashed','dotted'],
  extend:['none','left','right','both'],
  stats:['hidden','compact','values'],
  statsPosition:['right','left','center'],
};
export function drawingStyle(d) {
  const style = {};
  if (d.kind === 'position') return style;
  if (typeof d.color === 'string' && /^#[0-9a-f]{6}$/i.test(d.color)) style.color = d.color.toLowerCase();
  if (Number.isInteger(d.width) && d.width >= 1 && d.width <= 4) style.width = d.width;
  if (STYLE_CHOICES.lineStyle.includes(d.lineStyle) && d.lineStyle !== 'solid') style.lineStyle = d.lineStyle;
  if (d.kind === 'fib' || d.kind === 'fibext') return {...style,...fibStyle(d)};
  if (d.kind !== 'line') return style;
  for (const key of ['extend','stats','statsPosition'])
    if (STYLE_CHOICES[key].includes(d[key]) && d[key] !== STYLE_CHOICES[key][0]) style[key] = d[key];
  for (const key of ['middlePoint','alwaysStats']) if (d[key] === true) style[key] = true;
  return style;
}
