const paths={
  select:'<path d="M12 2v6m0 8v6M2 12h6m8 0h6"/>',
  line:'<path d="m4 20 16-16"/><circle cx="4" cy="20" r="1.7"/><circle cx="20" cy="4" r="1.7"/>',
  horizontal:'<path d="M2 12h20"/><circle cx="9" cy="12" r="2"/>',
  rectangle:'<rect x="4" y="5" width="16" height="14"/><path d="M3 4h3v3H3zm15 13h3v3h-3z"/>',
  ray:'<path d="M4 18 21 5.5"/><circle cx="4" cy="18" r="1.7"/><circle cx="12" cy="12" r="1.7"/>',
  extended:'<path d="M2 19.5 22 4.5"/><circle cx="8" cy="15" r="1.7"/><circle cx="16" cy="9" r="1.7"/>',
  hray:'<path d="M8 12h14"/><circle cx="6" cy="12" r="2"/>',
  vertical:'<path d="M12 2v8m0 4v8"/><circle cx="12" cy="12" r="2"/>',
  cross:'<path d="M12 2v8m0 4v8M2 12h8m4 0h8"/><circle cx="12" cy="12" r="2"/>',
  channel:'<path d="M3 14 17 4M7 20 21 10"/><path d="M5 17 19 7" stroke-dasharray="2 2"/><circle cx="3" cy="14" r="1.5"/><circle cx="17" cy="4" r="1.5"/>',
  fib:'<path d="M3 4h18M3 9h18M3 13.5h18M3 20h18"/><path d="m5 20 14-16" stroke-dasharray="2 2"/>',
  fibext:'<path d="M11 4h10M11 9h10M11 14h10"/><path d="m3 20 4-11 4 7" stroke-dasharray="2 2"/><circle cx="3" cy="20" r="1.3"/><circle cx="7" cy="9" r="1.3"/>',
  ellipse:'<ellipse cx="12" cy="12" rx="9" ry="6"/>',
  triangle:'<path d="M12 4 21 19H3Z"/>',
  text:'<path d="M5 6V4h14v2M12 4v16M9 20h6"/>',
  arrow:'<path d="M4 20 19 5M11 5h8v8"/>',
  arrowUp:'<path d="M12 4 5 12h4v8h6v-8h4Z"/>',
  arrowDown:'<path d="M12 20 5 12h4V4h6v8h4Z"/>',
  priceLabel:'<path d="M3 12l5-6h13v12H8Z"/><path d="M11 12h7"/>',
  priceRange:'<path d="M4 4h16M4 20h16M12 7v10m-3-7.5 3-3 3 3m-6 5 3 3 3-3"/>',
  dateRange:'<path d="M4 4v16M20 4v16M7 12h10m-7.5-3-3 3 3 3m5-6 3 3-3 3"/>',
  measure:'<rect x="4" y="4" width="16" height="16" rx="1"/><path d="M12 7v10M7 12h10"/>',
  long:'<path d="M4 3v18M4 6h15M4 12h15M4 18h15"/><circle cx="19" cy="6" r="1.5"/><circle cx="19" cy="12" r="1.5"/><circle cx="19" cy="18" r="1.5"/><path d="m9 10 3-3 3 3"/>',
  short:'<path d="M4 3v18M4 6h15M4 12h15M4 18h15"/><circle cx="19" cy="6" r="1.5"/><circle cx="19" cy="12" r="1.5"/><circle cx="19" cy="18" r="1.5"/><path d="m9 14 3 3 3-3"/>',
  volumeProfile:'<path d="M3 3v15m0-12h8m-8 4h13m-13 4h7m-7 4h4m14-10v13"/><circle cx="21" cy="5" r="2"/><circle cx="3" cy="21" r="2"/>',
  magnet:'<path d="M5 4v9a7 7 0 0 0 14 0V4h-4v9a3 3 0 0 1-6 0V4ZM5 8h4m6 0h4"/>',
  repeat:'<path d="m4 16 11-11 4 4L8 20H4Zm9-9 4 4M20 2v4h-4M3 8V4h4"/>',
  lock:'<rect x="5" y="10" width="14" height="11" rx="1.5"/><path d="M8 10V6a4 4 0 0 1 8 0v4m-4 5v2"/>',
  eye:'<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  hidden:'<path d="m3 3 18 18M9 5.5A11 11 0 0 1 12 5c6 0 10 7 10 7a20 20 0 0 1-3 3M6 6.5A24 24 0 0 0 2 12s4 7 10 7a13 13 0 0 0 5-1M10 10a3 3 0 0 0 4 4"/>',
  undo:'<path d="m8 4-5 5 5 5M3 9h11a6 6 0 0 1 0 12h-2"/>',
  trash:'<path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7"/>',
};
export const drawingIcon=name=>`<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round">${paths[name]}</svg>`;
// Tool groups in TradingView's order: lines, Fibonacci, shapes, annotations, projection & measuring.
const groups=[
  {id:'lines',label:'Čáry',tools:[['line','Trendová čára'],['ray','Paprsek'],['extended','Prodloužená čára'],['horizontal','Vodorovná čára'],['hray','Vodorovný paprsek'],['vertical','Svislá čára'],['cross','Křížová čára'],['channel','Paralelní kanál']]},
  {id:'fib',label:'Fibonacci',tools:[['fib','Fibonacci retracement'],['fibext','Fibonacci extension (trendová)']]},
  {id:'shapes',label:'Geometrické tvary',tools:[['rectangle','Obdélník / zóna'],['ellipse','Elipsa'],['triangle','Trojúhelník']]},
  {id:'annotations',label:'Anotace',tools:[['text','Text'],['arrow','Šipka'],['arrowUp','Značka šipka nahoru'],['arrowDown','Značka šipka dolů'],['priceLabel','Cenový štítek']]},
  {id:'positions',label:'Projekce a měření',tools:[['long','Long pozice'],['short','Short pozice'],['priceRange','Cenové rozpětí'],['dateRange','Časové rozpětí'],['measure','Rozpětí data a ceny']]},
];
const action=(id,label,path,toggle=false)=>`<button type="button" class="tv-tool" id="${id}" title="${label}" aria-label="${label}" ${toggle?'aria-pressed="false"':''}>${drawingIcon(path)}</button>`;
const volumeTools=`<div class="tv-menu-section" role="presentation">Objemové nástroje</div><button type="button" role="menuitem" data-volume-profile>${drawingIcon('volumeProfile')}<span>Fixed Range Volume Profile</span></button>`;
export function drawingToolbarHTML() {
  return `<nav class="drawing-tools tv-drawing-tools" aria-label="Kreslicí nástroje"><button type="button" class="tv-tool tv-cursor selected" data-tool="select" title="Kurzor · Escape" aria-label="Kurzor" aria-pressed="true">${drawingIcon('select')}</button>
  ${groups.map(g=>`<div class="tv-tool-group" data-group="${g.id}"><button type="button" class="tv-tool tv-group-primary" data-tool="${g.tools[0][0]}" title="${g.tools[0][1]}" aria-label="${g.tools[0][1]}" aria-pressed="false">${drawingIcon(g.tools[0][0])}</button><button type="button" class="tv-group-expand" data-expand="${g.id}" aria-label="Otevřít nástroje: ${g.label}" aria-expanded="false" aria-controls="tools-${g.id}"><svg viewBox="0 0 8 8"><path d="m2 1 3 3-3 3"/></svg></button><div class="tv-tool-menu" id="tools-${g.id}" hidden role="menu" aria-label="${g.label}"><div class="tv-menu-title">${g.label}</div>${g.tools.map(([tool,label])=>`<button type="button" role="menuitem" data-tool="${tool}">${drawingIcon(tool)}<span>${label}</span><span class="tv-menu-check" aria-hidden="true">✓</span></button>`).join('')}${g.id==='positions'?volumeTools:''}</div></div>`).join('')}
  <span class="tv-separator"></span>${action('drawing-magnet','Magnet: přichytit k OHLC svíčky','magnet',true)}${action('drawing-repeat','Zůstat v režimu kreslení','repeat',true)}${action('drawing-lock','Uzamknout všechny nákresy','lock',true)}${action('drawing-visibility','Skrýt všechny nákresy','eye',true)}<span class="tv-separator"></span>${action('drawing-undo','Vrátit poslední úpravu nákresů · Ctrl+Z','undo')}${action('delete-drawing','Smazat vybraný nákres · Delete','trash')}</nav>`;
}

export function mountDrawingToolbar({editor,onSelectTool,onVolumeProfile,onUndo=()=>editor.undo(),canUndo=()=>editor.history.length>0}) {
  const root=document.querySelector('.tv-drawing-tools');
  function close() {root.querySelectorAll('.tv-tool-menu').forEach(m=>m.hidden=true);root.querySelectorAll('[data-expand]').forEach(b=>b.setAttribute('aria-expanded','false'));}
  const choose=tool=>{close();onSelectTool(tool);syncTool(tool);};
  root.querySelectorAll('[data-tool]').forEach(b=>b.onclick=()=>choose(b.dataset.tool));
  root.querySelector('[data-volume-profile]').onclick=()=>{
    close();
    onVolumeProfile();
  };
  root.querySelectorAll('[data-expand]').forEach(b=>b.onclick=()=>{
    const menu=root.querySelector(`#tools-${b.dataset.expand}`),wasOpen=!menu.hidden;close();
    if(!wasOpen){menu.hidden=false;b.setAttribute('aria-expanded','true');menu.style.top='0px';
      const bottom=menu.getBoundingClientRect().bottom;
      if(bottom>window.innerHeight-12)menu.style.top=`${window.innerHeight-12-bottom}px`;
      menu.querySelector('[role=menuitem]').focus();}
  });
  const outside=e=>{if(!root.contains(e.target))close();};
  const keyboard=e=>{
    if(e.code==='Escape'){close();return;}
    const menu=e.target.closest('.tv-tool-menu');if(!menu || menu.hidden)return;
    if(['ArrowDown','ArrowUp','Home','End'].includes(e.key)){
      e.preventDefault();const buttons=[...menu.querySelectorAll('[role=menuitem]')];const i=buttons.indexOf(e.target);
      const next=e.key==='Home'?0:e.key==='End'?buttons.length-1:(i+(e.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length;buttons[next].focus();
    }
  };
  document.addEventListener('pointerdown',outside);root.addEventListener('keydown',keyboard);
  document.querySelector('#drawing-magnet').onclick=()=>{editor.magnet=!editor.magnet;editor.snapPoint=null;editor.render();syncFlags();};
  document.querySelector('#drawing-repeat').onclick=()=>{editor.keepDrawing=!editor.keepDrawing;syncFlags();};
  document.querySelector('#drawing-lock').onclick=()=>{editor.locked=!editor.locked;editor.setTool('select');editor.render();syncFlags();};
  document.querySelector('#drawing-visibility').onclick=()=>{editor.hidden=!editor.hidden;editor.selected=null;editor.setTool('select');editor.onSelect?.(null);editor.render();syncFlags();};
  document.querySelector('#drawing-undo').onclick=()=>{onUndo();syncFlags();};
  document.querySelector('#delete-drawing').onclick=()=>editor.removeSelected();
  function syncTool(tool){
    for(const g of groups){const found=g.tools.find(([t])=>t===tool);if(!found)continue;
      const primary=root.querySelector(`[data-group="${g.id}"] .tv-group-primary`);
      primary.dataset.tool=tool;primary.title=found[1];primary.setAttribute('aria-label',found[1]);primary.innerHTML=drawingIcon(tool);
      primary.onclick=()=>choose(primary.dataset.tool);
    }
    root.querySelectorAll('[data-tool]').forEach(b=>{const active=b.dataset.tool===tool;b.classList.toggle('selected',active);if(b.getAttribute('role')!=='menuitem')b.setAttribute('aria-pressed',String(active));});
    syncFlags();
  }
  function syncFlags(){
    for(const [id,key] of [['drawing-magnet','magnet'],['drawing-repeat','keepDrawing'],['drawing-lock','locked'],['drawing-visibility','hidden']]){
      const b=root.querySelector(`#${id}`);b.classList.toggle('enabled',Boolean(editor[key]));b.setAttribute('aria-pressed',String(Boolean(editor[key])));
    }
    root.querySelector('#drawing-visibility').innerHTML=drawingIcon(editor.hidden?'hidden':'eye');
    root.querySelector('#drawing-undo').disabled=editor.locked || !canUndo();
    root.querySelector('#delete-drawing').disabled=editor.locked || !editor.selection();
  }
  syncTool(editor.tool);
  return {syncTool,syncFlags,destroy:()=>{close();document.removeEventListener('pointerdown',outside);root.removeEventListener('keydown',keyboard);}};
}
