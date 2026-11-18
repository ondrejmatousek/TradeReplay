import { INSTRUMENTS } from './instruments.js';
export function instrumentOptions({selected='EURUSD',allowed,allLabel}={}){
  const available=INSTRUMENTS.filter(s=>!allowed||allowed.includes(s.id));
  return (allLabel?`<option value="">${allLabel}</option>`:'')+[...new Set(available.map(s=>s.group))].map(group=>`<optgroup label="${group}">${available.filter(s=>s.group===group).map(s=>`<option value="${s.id}" ${s.id===selected?'selected':''}>${s.label}</option>`).join('')}</optgroup>`).join('');
}
export function parseOHLCFile(text){
  if(text.trim().startsWith('{')||text.trim().startsWith('[')){const d=JSON.parse(text);return Array.isArray(d)?d:d.bars;}
  const lines=text.trim().split(/\r?\n/),separator=lines[0].includes(';')?';':',',header=lines.shift().split(separator).map(s=>s.trim().replace(/^"|"$/g,'').toLowerCase());
  const indexes=['time','open','high','low','close','volume'].map(k=>header.findIndex(h=>h===k||h===({time:'timestamp',volume:'vol'}[k])));
  if(indexes.slice(0,5).some(i=>i<0))throw new Error('CSV musí mít sloupce time, open, high, low, close; volitelně volume.');
  return lines.filter(Boolean).map(line=>{const cells=line.split(separator).map(v=>v.trim().replace(/^"|"$/g,''));const raw=cells[indexes[0]];let time=Number(raw);if(!Number.isFinite(time)){if(!/Z$|[+-]\d\d:\d\d$/.test(raw))throw new Error('ISO čas musí mít Z nebo časové pásmo.');time=Date.parse(raw)/1000;}if(time>1e12)time/=1000;return {time,open:Number(cells[indexes[1]]),high:Number(cells[indexes[2]]),low:Number(cells[indexes[3]]),close:Number(cells[indexes[4]]),volume:indexes[5]<0?0:Number(cells[indexes[5]])};});
}
