// Indicator templates (like TradingView): a saved combination of indicators with their settings.
// Starred templates get a one-letter button on the chart toolbar. Stored per browser, shared by all sessions.
import { INDICATORS, normalizeIndicator } from './indicators.js';
import { openObjectSettings } from './settings-dialog.js';

const KEY='tradeReplay.indicatorTemplates';
// The Fixed Range Volume Profile is anchored to a candle range of one session, so it is not part of a template.
const portable=config=>config.type!=='fixedVolume';

export function loadTemplates(storage=globalThis.localStorage){
  try{
    const list=JSON.parse(storage?.getItem(KEY)||'[]');
    return Array.isArray(list)?list.filter(t=>t&&typeof t.id==='string'&&typeof t.name==='string'&&Array.isArray(t.configs)).map(t=>({
      id:t.id,name:t.name.slice(0,60),favorite:t.favorite===true,configs:t.configs.flatMap(c=>{try{return portable(c)?[normalizeIndicator(c)]:[];}catch{return [];}}),
    })):[];
  }catch{return [];}
}
export function saveTemplates(list,storage=globalThis.localStorage){try{storage?.setItem(KEY,JSON.stringify(list));}catch{}}

export function createTemplate(name,configs){
  const clean=String(name||'').trim().slice(0,60);
  if(!clean)throw new Error('Zadej název šablony.');
  const items=configs.filter(portable).map(({id,...rest})=>rest);
  if(!items.length)throw new Error('Na grafu nejsou žádné indikátory, které jde uložit do šablony.');
  return {id:crypto.randomUUID(),name:clean,favorite:false,configs:items};
}
// Replaces the chart's indicators with the template's (new ids); a Fixed Range Volume Profile stays.
export function applyTemplate(current,template){
  return [...template.configs.map(config=>normalizeIndicator({...config,id:crypto.randomUUID()})),...current.filter(config=>!portable(config))];
}
const param=c=>['sma','ema','rsi','atr','bb','stoch'].includes(c.type)&&c.length?` ${c.length}`:c.type==='macd'?` ${c.fast}/${c.slow}/${c.signal}`:'';
export const templateSummary=t=>t.configs.map(c=>`${INDICATORS[c.type]?.name||c.type}${param(c)}`).join(', ')||'Bez indikátorů';
export const templateLetter=name=>(name.trim().match(/[\p{L}\p{N}]/u)?.[0]||'?').toUpperCase();

export function mountIndicatorTemplates({panel}){
  const toggle=document.querySelector('#indicator-templates-toggle'),favorites=document.querySelector('.template-favorites');
  if(!toggle||!favorites)return {destroy(){}};
  let templates=loadTemplates(),menu=null;
  const persist=()=>{saveTemplates(templates);renderFavorites();if(menu)renderMenu();};
  const apply=template=>{panel.configs=applyTemplate(panel.configs,template);panel.save();close();};
  function renderFavorites(){
    favorites.replaceChildren(...templates.filter(t=>t.favorite).map(t=>{
      const b=document.createElement('button');b.type='button';b.className='template-favorite';b.textContent=templateLetter(t.name);
      b.title=`${t.name} · ${templateSummary(t)}`;b.setAttribute('aria-label',`Použít šablonu ${t.name}`);b.onclick=()=>apply(t);return b;
    }));
  }
  function close(){menu?.remove();menu=null;toggle.setAttribute('aria-expanded','false');}
  function renderMenu(){
    menu.replaceChildren();
    const save=document.createElement('button');save.type='button';save.className='template-save';save.textContent='Uložit šablonu indikátorů…';
    save.onclick=()=>{close();openObjectSettings({title:'Uložit šablonu indikátorů',tabs:[{label:'Šablona',fields:[{key:'name',label:'Název šablony',type:'text'}]}],values:{name:''},
      onApply:v=>{const t=createTemplate(v.name,panel.configs);templates=[t,...templates.filter(o=>o.name!==t.name)];persist();}});};
    const title=document.createElement('div');title.className='template-section';title.textContent=templates.length?'Šablony':'Zatím žádná šablona — ulož aktuální indikátory.';
    menu.append(save,title);
    for(const t of templates){
      const row=document.createElement('div');row.className='template-row';
      const use=document.createElement('button');use.type='button';use.className='template-use';
      const name=document.createElement('strong');name.textContent=t.name;const summary=document.createElement('small');summary.textContent=templateSummary(t);use.append(name,summary);
      use.onclick=()=>apply(t);
      const star=document.createElement('button');star.type='button';star.className=`template-star${t.favorite?' active':''}`;star.textContent='★';
      star.title=t.favorite?'Odebrat z horní lišty':'Zobrazit na horní liště';star.setAttribute('aria-pressed',String(t.favorite));
      star.onclick=()=>{t.favorite=!t.favorite;persist();};
      const remove=document.createElement('button');remove.type='button';remove.className='template-remove';remove.textContent='×';remove.title='Smazat šablonu';
      remove.onclick=()=>{templates=templates.filter(o=>o!==t);persist();};
      row.append(use,star,remove);menu.append(row);
    }
  }
  toggle.onclick=()=>{
    if(menu){close();return;}
    menu=document.createElement('div');menu.className='template-menu';menu.setAttribute('role','dialog');menu.setAttribute('aria-label','Šablony indikátorů');
    const rect=toggle.getBoundingClientRect();menu.style.left=`${Math.max(8,Math.min(rect.left,innerWidth-348))}px`;menu.style.top=`${rect.bottom+6}px`;
    renderMenu();document.body.append(menu);toggle.setAttribute('aria-expanded','true');
  };
  const outside=e=>{if(menu&&!menu.contains(e.target)&&!toggle.contains(e.target))close();};
  const escape=e=>{if(e.key==='Escape')close();};
  document.addEventListener('pointerdown',outside);document.addEventListener('keydown',escape);
  renderFavorites();
  return {destroy(){close();document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',escape);}};
}
