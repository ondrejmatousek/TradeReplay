import {sessionDashboardTemplate,renderSessionTrades} from './session-dashboard.js';
import {sessionAnalytics} from './session-analytics.js';
import {EXPORT_FILTERS,EXPORT_IMAGES,AI_IMAGE_LIMIT,selectExportTrades} from './trade-export.js';
import {SessionOverlay} from './session-overlay.js';
import {MARKET_SESSIONS,normalizeSessionSettings,nextMarketSession} from './market-sessions.js';
import {sessionDatasets,historyBounds,planSessionRange,sessionInputTime,defaultSessionStart} from './session-data.js';
import { loginView } from './auth-ui.js';
import { dataLibraryTemplate } from './data-library-template.js';
import { INSTRUMENTS,instrument,datasetInstrument,roundPrice,quantityText,distanceText } from './instruments.js';
import { instrumentOptions,parseOHLCFile } from './instrument-ui.js';
import './style.css';
import './theme-light.css';
import './theme-light-tweaks.css';
import { createChart, CandlestickSeries, HistogramSeries } from 'lightweight-charts';
import { TIMEFRAMES, aggregate, balance, floating, pnl, prepareOrder, bucketStart, bucketEnd } from './engine.js';
import { ChartDrawings } from './chart-drawings.js';
import { drawingName } from './drawing-shapes.js';
import { mountIndicatorTemplates } from './indicator-templates.js';
import { workspaceTemplate } from './workspace-template.js';
import { mountDrawingToolbar } from './drawing-toolbar.js';
import { RiskControls } from './risk-controls.js';
import { DISPLAY_ZONES,validDisplayZone,zoneLabel,zoneOptionLabel,displayTimestamp,displayTick,candleRangeLabel,remainingLabel,weekdayName } from './display-time.js';
import { PendingOrderControls } from './pending-order-controls.js';
import { IndicatorPanel } from './indicator-panel.js';
import { mountChartResize } from './chart-resize.js';
import { mountChartScaleButtons } from './chart-scale-buttons.js';
import { loadChartTheme, saveChartTheme, chartThemeOptions, volumeColor, themeToggleMarkup } from './chart-theme.js';

const app = document.querySelector('#app');
let authState={required:false,user:null};
let lastHistoryCount=-1;
const icons = {
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  stack: '<path d="m3 7 9-4 9 4-9 4-9-4Zm0 5 9 4 9-4M3 17l9 4 9-4"/>',
  chart: '<path d="M3 3v18h18M7 15l4-5 4 3 5-8"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  trash:'<path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7"/>',
  arrow: '<path d="M5 12h14m-5-5 5 5-5 5"/>',
  back: '<path d="M19 12H5m5-5-5 5 5 5"/>',
  play: '<path d="m8 5 11 7-11 7Z"/>',
  pause: '<path d="M8 5v14M16 5v14"/>',
  step: '<path d="m5 5 10 7-10 7ZM19 5v14"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 17v4h16v-4"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  trend: '<path d="m3 16 6-6 4 4 8-10m-7 0h7v7"/>',
  book: '<path d="M4 4h14a2 2 0 0 1 2 2v15H6a2 2 0 0 1-2-2Zm0 13h16M8 8h8M8 11h5"/>',
};
const icon = (name, cls = '') => `<svg class="icon ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name] || icons.chart}</svg>`;
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 }).format(n);
const number = n => new Intl.NumberFormat('cs-CZ').format(n);
const date = t => new Date(t * 1000).toLocaleDateString('cs-CZ', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' });
const timestamp = t => new Date(t * 1000).toLocaleString('cs-CZ', { timeZone: 'UTC', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const shortDate = t => new Date(t * 1000).toISOString().slice(0,10);
const importEndDate = new Date(Math.floor(Date.now()/86400000)*86400000+86400000).toISOString().slice(0,10);
const price = n => n.toFixed(dataset?datasetInstrument(dataset).precision:5);
const currentSpec=()=>datasetInstrument(dataset);
const qtyText=(n,id)=>quantityText(n,instrument(id||session?.instrumentId||currentSpec().id));
let catalog = { datasets: [], sessions: [], importStatus: {} }, view = 'dashboard', session = null, dataset = null, bars = [];
let undoOrder=[];
let chart, candles, volumes, timer, playing = false, busy = false, priceLines = [], importPoll, notesTimer, noteSaving = false;
let stepSpeed = 500, chartBarCount = 0;
// Candles before the session start, per chart timeframe, pre-aggregated by the server.
const HISTORY_CHUNK=1000,FIRST_HISTORY_CHUNK=250;
let chartSource=[], chartHistories={}, chartHistoryLength=0, chartSourceKey=null;
let editor, lastChartBars = [], drawingSaves = Promise.resolve(), drawingSaving = 0;
let commandQueue=Promise.resolve(), commandPending=0, orderSubmitting=false;
let drawingToolbar, ticketDrawingId=null;
let riskControls;
let pendingOrderControls;
let indicatorPanel, indicatorTemplates, scaleButtons, chartTheme=loadChartTheme();
let sessionOverlay;
let displayZone='Europe/Prague';
try{const saved=localStorage.getItem('tradeReplay.displayZone');if(validDisplayZone(saved))displayZone=saved;}catch{}
const workspaceTime=t=>displayTimestamp(t,displayZone);

async function api(path, body) {
  const res = await fetch(`/api${path}`, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const value = await res.json();
  if (!res.ok) {if(res.status===401 && authState.required && path!=='/auth/login'){dispose();authState.user=null;showLogin();}throw new Error(value.error || 'Požadavek se nezdařil.');}
  return value;
}
function toast(message, error = false) {
  document.querySelector('.toast')?.remove();
  const el = document.createElement('div'); el.className = `toast ${error ? 'error' : ''}`; el.role = 'status'; el.textContent = message;
  document.body.append(el); setTimeout(() => el.remove(), 6000);
}
function stop() { playing = false; clearTimeout(timer); const button = document.querySelector('#play'); if (button) { button.innerHTML = icon('play'); button.setAttribute('aria-label','Přehrát'); } }
function dispose() { stop();sessionOverlay?.destroy();sessionOverlay=null;ticketDrawingId=null;indicatorPanel?.destroy();indicatorPanel=null;indicatorTemplates?.destroy();indicatorTemplates=null;scaleButtons?.destroy();scaleButtons=null;pendingOrderControls?.destroy();pendingOrderControls=null;riskControls?.destroy();riskControls=null;drawingToolbar?.destroy();drawingToolbar=null; editor?.destroy(); editor=null; chart?.remove(); chart = null; clearInterval(importPoll); }
function shell(content) {
  app.innerHTML = `<div class="shell"><aside class="sidebar"><a href="#" class="brand" data-nav="dashboard"><span class="brand-mark">${icon('chart')}</span><span>trade<span class="brand-light">replay</span><small>OBCHODNÍ LABORATOŘ</small></span></a>
    <div class="workspace-label">PRACOVNÍ PROSTOR</div><nav><button data-nav="dashboard" class="nav-item ${view === 'dashboard' ? 'active' : ''}">${icon('grid')}Přehled</button><button data-nav="sessions" class="nav-item ${view === 'sessions' ? 'active' : ''}">${icon('chart')}Moje sessions<span class="nav-count">${catalog.sessions.length}</span></button><button data-nav="data" class="nav-item ${view === 'data' ? 'active' : ''}">${icon('stack')}Datová knihovna<span class="status-dot"></span></button></nav>
    <div class="sidebar-note"><span class="mini-label">TVŮJ PROSTOR PRO TRÉNINK</span><p>Historický trh.<br>Skutečná rozhodnutí.</p><div class="local-badge"><i></i> Lokální pilot <span>v0.2</span></div></div><div class="profile"><span class="avatar">O</span><div>Osobní workspace<small>Uloženo na tomto počítači</small></div></div></aside>
    <div class="main"><header class="topbar"><div><span class="breadcrumb">Workspace</span><span class="slash">/</span><span>${view === 'data' ? 'Datová knihovna' : view === 'sessions' ? 'Sessions' : 'Přehled'}</span></div><div class="topbar-right"><span class="avatar small">O</span></div></header><main class="content">${content}</main><footer class="footer"><span>TradeReplay · Pilot 0.2</span><span>Historická data pro simulaci · žádné živé objednávky</span></footer></div></div>`;
  app.querySelectorAll('[data-nav]').forEach(el => el.onclick = async e => { e.preventDefault(); await navigate(el.dataset.nav); });
  mountAccountControl();
  mountChartThemeToggle();
}
async function navigate(next) {
  ++detailRequest;dispose(); localStorage.removeItem('tradeReplay.activeSession'); view = next;
  catalog = await api('/catalog');
  if (next === 'data') renderData(); else renderDashboard();
}
function metrics() {
  const trades = catalog.sessions.flatMap(s => s.trades).filter(t => t.status === 'closed');
  return { count: trades.length, wins: trades.filter(t => t.pnl > 0).length, profit: trades.reduce((a,t) => a+t.pnl,0) };
}
function sessionCard(s) {
  const d = catalog.datasets.find(d => d.id === s.datasetId);
  const done = s.trades.filter(t => t.status === 'closed');
  return `<article class="session-card session-card-link" role="button" tabindex="0" data-id="${s.id}" aria-label="Detail session ${esc(s.name)}"><div class="card-top"><span class="pair-icon">€<small>$</small></span><span class="badge neutral">${esc(d?.provider || 'Dataset')}</span><button type="button" class="icon-button session-delete" data-delete="${s.id}" title="Smazat session" aria-label="Smazat session ${esc(s.name)}">${icon('trash')}</button></div><h3 class="session-card-name">${esc(s.name)}</h3><p class="muted"><strong class="session-card-instrument">${esc(instrument(s.instrumentId||datasetInstrument(d||{}).id).label)}</strong> <span class="separator">·</span> ${esc(s.timeframe)} <span class="separator">·</span> ${done.length} obchodů</p><div class="session-balance"><div><small>Zůstatek účtu</small><strong>${money(balance(s))}</strong></div><span class="${balance(s) >= s.initialBalance ? 'positive' : 'negative'}">${balance(s) >= s.initialBalance ? '+' : ''}${money(balance(s)-s.initialBalance)}</span></div><div class="card-bottom"><span>${icon('clock')}Uloženo ${new Date(s.updatedAt).toLocaleDateString('cs-CZ')}</span><span class="text-accent">Detail session ${icon('arrow')}</span></div></article>`;
}
function renderDashboard() {
  const m = metrics();
  shell(`<section class="page-heading"><div class="eyebrow">${view === 'sessions' ? 'TVŮJ OBCHODNÍ DENÍK' : 'TRÉNINK DĚLÁ ROZDÍL'}</div><div class="heading-row"><div><h1>${view === 'sessions' ? 'Moje sessions' : 'Přehled workspace'}<span class="accent">.</span></h1><p class="muted">Vrať se do trhu. Otestuj nápad. Poznej svůj obchodní styl.</p></div><button class="button primary" id="new-session">${icon('plus')}Nová session</button></div></section>
    <section class="stats"><div class="stat"><span>${icon('chart')} Celkový výsledek</span><strong class="${m.profit < 0 ? 'negative' : ''}">${money(m.profit)}</strong><small>Z uzavřených obchodů</small></div><div class="stat"><span>${icon('trend')} Úspěšnost</span><strong>${m.count ? (m.wins / m.count * 100).toFixed(1) + '<em>%</em>' : '—'}</strong><small>${m.wins} ziskových z ${m.count} obchodů</small></div><div class="stat"><span>${icon('book')} Uzavřené obchody</span><strong>${m.count.toString().padStart(2,'0')}</strong><small>Ve všech sessions</small></div><div class="stat"><span>${icon('stack')} Dostupné datasety</span><strong>${catalog.datasets.length.toString().padStart(2,'0')}</strong><small>${catalog.datasets.length ? 'Uložená minutová tržní data' : 'Připrav si svůj první trh'}</small></div></section>
    <section class="section"><div class="section-heading"><div><h2>${view === 'sessions' ? 'Uložené sessions' : 'Tvoje sessions'} <span class="count-label">${catalog.sessions.length}</span></h2><p class="muted">Každá session má vlastní účet, obchody a místo v historii.</p></div><button class="text-button" id="data-link">Datová knihovna ${icon('arrow')}</button></div><div class="session-grid">${catalog.sessions.map(sessionCard).join('')}
    <button class="new-session-card" id="new-card"><span class="add-circle">${icon('plus')}</span><h3>Nový začátek v trhu</h3><p>Pojmenuj session, zvol období<br>a začni s čistým účtem.</p><span class="text-accent">Vytvořit session ${icon('arrow')}</span></button></div></section>
    <section class="workflow"><div><span class="eyebrow">JEDNODUCHÝ POSTUP</span><h2>Od historických dat k vlastní zkušenosti.</h2></div><div class="workflow-steps"><div><b>01</b><strong>Zvol období</strong><p>Instrument a vlastní začátek a konec tréninku.</p></div><div><b>02</b><strong>Přehraj trh</strong><p>Svíčku po svíčce. Bez pohledu dopředu.</p></div><div><b>03</b><strong>Vyhodnoť obchody</strong><p>Výsledky a poznámky na jednom místě.</p></div></div></section>`);
  document.querySelector('#new-session').onclick = newSessionModal;
  document.querySelector('#new-card').onclick = newSessionModal;
  document.querySelector('#data-link').onclick = () => safe(navigate('data'));
  document.querySelectorAll('.session-card-link').forEach(el=>{el.onclick=()=>safe(openSessionDashboard(el.dataset.id));el.onkeydown=e=>{if(e.target!==el)return;if(e.key==='Enter'||e.key===' '){e.preventDefault();el.click();}};});
  document.querySelectorAll('[data-delete]').forEach(button=>button.onclick=e=>{e.stopPropagation();confirmDeleteSession(catalog.sessions.find(s=>s.id===button.dataset.delete));});
}
// Deleting a session removes its trades, notes, drawings and chart settings; asks first.
function confirmDeleteSession(s) {
  if(!s)return;
  const done=s.trades.filter(t=>t.status==='closed').length,drawings=(s.drawings||[]).length;
  const dialog=modal(`<h2>Smazat session?</h2><p class="muted">Session <strong>${esc(s.name)}</strong> se smaže natrvalo včetně ${done} uzavřených obchodů, všech příkazů, poznámek a ${drawings} nákresů. Tuto akci nejde vrátit.</p><div class="form-error" role="alert"></div><div class="confirm-actions"><button type="button" class="button secondary" data-cancel>Zrušit</button><button type="button" class="button danger" data-confirm>Smazat session</button></div>`);
  dialog.querySelector('[data-cancel]').onclick=()=>dialog.close();
  dialog.querySelector('[data-confirm]').onclick=async e=>{
    e.target.disabled=true;
    try{
      await api(`/sessions/${s.id}/delete`,{});
      try{localStorage.removeItem(`tradeReplay.indicators.${s.id}`);if(localStorage.getItem('tradeReplay.activeSession')===s.id)localStorage.removeItem('tradeReplay.activeSession');}catch{}
      dialog.close();catalog=await api('/catalog');renderDashboard();toast('Session byla smazána.');
    }catch(error){dialog.querySelector('.form-error').textContent=error.message;e.target.disabled=false;}
  };
  dialog.querySelector('[data-cancel]').focus();
}
let detailRequest=0;
async function openSessionDashboard(id) {
  const request=++detailRequest;
  dispose();view='sessions';localStorage.removeItem('tradeReplay.activeSession');
  const [overview,freshCatalog]=await Promise.all([api(`/sessions/${id}/overview`),api('/catalog')]);
  if(request!==detailRequest||view!=='sessions')return;
  catalog=freshCatalog;
  const s=overview.session;
  shell(sessionDashboardTemplate({session:s,snapshot:overview.snapshot,allSessions:catalog.sessions,zone:displayZone,icon}));
  document.querySelector('#sd-select').onchange=e=>safe(openSessionDashboard(e.target.value));
  document.querySelector('#sd-back').onclick=()=>safe(navigate('sessions'));
  document.querySelector('#sd-chart').onclick=()=>safe(openSession(id));
  document.querySelector('#sd-chart-top').onclick=()=>safe(openSession(id));
  document.querySelector('#sd-new').onclick=newSessionModal;
  const edit=()=>{
    const dialog=modal(`<h2>Upravit session</h2><form id="sd-edit-form"><label>Název session<input name="name" value="${esc(s.name)}" maxlength="100" required></label><label>Popis a pravidla<textarea name="description" rows="6" maxlength="5000" placeholder="Co testuješ? Jaká pravidla chceš dodržovat?">${esc(s.description||'')}</textarea></label><div class="form-error" role="alert"></div><button type="submit" class="button primary full">Uložit změny</button></form>`);
    dialog.querySelector('form').onsubmit=async e=>{e.preventDefault();const button=e.target.querySelector('[type=submit]');button.disabled=true;try{await api(`/sessions/${id}/command`,{action:'metadata',...Object.fromEntries(new FormData(e.target))});dialog.close();await openSessionDashboard(id);}catch(error){dialog.querySelector('.form-error').textContent=error.message;button.disabled=false;}};
  };
  document.querySelector('#sd-settings').onclick=edit;document.querySelector('#sd-description').onclick=edit;
  document.querySelector('#sd-export').onclick=()=>exportSessionModal(id,s,overview.snapshot);
  let tableState={page:0,size:5,filter:'closed'};
  const renderTable=next=>{tableState={...tableState,...next};renderSessionTrades(document.querySelector('#sd-trades'),s,displayZone,{...tableState,onChange:renderTable});};
  document.querySelector('#sd-trade-filter').onchange=e=>renderTable({page:0,filter:e.target.value});renderTable();
  window.scrollTo(0,0);
}
function exportSessionModal(id,s,snapshot){
  const analytics=sessionAnalytics(s,snapshot,displayZone);
  if(!analytics.closed.length){toast('Session zatím nemá žádné uzavřené obchody k exportu.');return;}
  const options=values=>Object.entries(values).map(([value,label])=>`<option value="${value}">${esc(label)}</option>`).join('');
  const dialog=modal(`<h2>Export pro AI</h2><p class="muted export-intro">Stáhne ZIP s reportem obchodů (Markdown), daty (JSON) a obrázky grafu ke každému obchodu. Soubor nahraj do chatu s AI (Claude, ChatGPT) a použij připravené zadání z README.</p><form id="sd-export-form"><label>Obchody<select name="filter">${options(EXPORT_FILTERS)}</select></label><label>Počet posledních obchodů<input name="limit" type="number" min="0" step="1" value="0" inputmode="numeric"><small class="muted">0 = všechny vybrané</small></label><label>Obrázky<select name="images">${options(EXPORT_IMAGES)}</select></label><p class="export-summary" aria-live="polite"></p><div class="form-error" role="alert"></div><button type="submit" class="button primary full">${icon('download')}Stáhnout ZIP</button></form>`);
  const form=dialog.querySelector('form'),summary=dialog.querySelector('.export-summary');
  const read=()=>{const v=Object.fromEntries(new FormData(form));return {filter:v.filter,images:v.images,limit:Math.max(0,Math.floor(Number(v.limit)||0))};};
  const update=()=>{const o=read(),count=selectExportTrades(analytics.closed,o).length,images=count*(o.images==='both'?2:o.images==='entry'?1:0);
    summary.textContent=`Obchodů v exportu: ${count} · obrázků: ${images}`+(images>AI_IMAGE_LIMIT?` · Chat AI obvykle přijme asi ${AI_IMAGE_LIMIT} obrázků v jedné zprávě, zvaž menší výběr nebo jen obrázky vstupu.`:'');
    summary.classList.toggle('warning',images>AI_IMAGE_LIMIT);};
  form.oninput=update;update();
  form.onsubmit=async e=>{e.preventDefault();const button=form.querySelector('[type=submit]'),error=dialog.querySelector('.form-error');button.disabled=true;error.textContent='';
    const chosen=read(),closeButton=dialog.querySelector('.modal-close'),fields=[...form.elements],block=event=>event.preventDefault();
    fields.forEach(el=>el.disabled=true);closeButton.disabled=true;form.oninput=null;dialog.addEventListener('cancel',block);
    try{
      const {buildSessionExport}=await import('./session-export.js');
      const result=await buildSessionExport({session:s,snapshot,analytics,zone:displayZone,theme:chartTheme,options:chosen,loadData:()=>api(`/sessions/${id}/data`),onProgress:text=>{summary.textContent=text;}});
      const url=URL.createObjectURL(result.blob),link=document.createElement('a');link.href=url;link.download=result.fileName;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
      dialog.close();toast(`Export připraven (obchody: ${result.tradeCount}, obrázky: ${result.imageCount}).`);
    }catch(err){error.textContent=err.message;update();}
    finally{fields.forEach(el=>el.disabled=false);closeButton.disabled=false;form.oninput=update;dialog.removeEventListener('cancel',block);}
  };
}
function datasetCard(d) {
  return `<article class="dataset-card"><div class="card-top"><span class="source-mark">D</span><div><h3>${esc(d.provider)}</h3><span class="muted small-text">${esc(d.label)} · ${esc(d.priceType.toUpperCase())}</span></div><span class="badge success">${icon('check')} Uloženo</span></div><div class="dataset-range">${timestamp(d.from)} <span>→</span> ${timestamp(d.to-60)} UTC</div><div class="dataset-facts"><span><small>Základní interval</small><strong>1 minuta</strong></span><span><small>Počet svíček</small><strong>${number(d.count)}</strong></span><span><small>Časové pásmo</small><strong>UTC</strong></span></div><div class="timeframe-tags">${TIMEFRAMES.map(t => `<span>${t}</span>`).join('')}</div><details><summary>Kvalita a původ dat</summary><p>${esc(d.sourceSymbol||d.symbol)} · ${esc(d.kind||'forex')} · ${esc(d.executionModel||'BID + ASK')}</p><p>${esc(d.notice||'')}</p><p>SHA-256: <code>${esc(d.hash)}</code></p><p>${d.gapCount??d.gaps.length} časových mezer včetně víkendů. ${(d.unmatchedBid||0) + (d.unmatchedAsk||0)} nepárových kotací vynecháno. Mezery se nedoplňují. ${number(d.unmatchedConversion||0)} minut vynecháno bez převodu do USD.</p>${d.emptyDays?.some(e=>!e.expectedClosure&&!e.partial)?`<p class="negative">Prázdné pracovní dny ve zdroji: ${esc(d.emptyDays.filter(e=>!e.expectedClosure&&!e.partial).map(e=>e.date).join(', '))}. Dataset nepředstavuje souvislé úplné pokrytí.</p>`:''}<p>Denní hranice 00:00 UTC, týden od pondělí. Počáteční a koncové vyšší svíčky mohou být neúplné.</p>${d.gaps.slice(0,8).map(g => `<div class="gap-row">${timestamp(g.after)} → ${timestamp(g.before)} · ${g.minutes} min</div>`).join('')}</details><button class="button secondary full dataset-session" data-id="${d.id}">${icon('plus')}Vytvořit session s těmito daty</button></article>`;
}
function renderDatasetList(){
  const filter=document.querySelector('#dataset-filter')?.value;
  const visible=catalog.datasets.filter(d=>!filter||datasetInstrument(d).id===filter);
  document.querySelector('.dataset-list').innerHTML=visible.length?visible.map(datasetCard).join(''):'<div class="empty-state">Zatím žádná uložená data. Vyber instrument v importu nebo jiný filtr.</div>';
  document.querySelectorAll('.dataset-session').forEach(el=>el.onclick=()=>newSessionModal(el.dataset.id));
}
function renderData(){
  shell(dataLibraryTemplate({icon,endDate:importEndDate}));renderDatasetList();
  document.querySelector('#dataset-filter').onchange=renderDatasetList;
  if(authState.required&&!authState.canManageData){
    for(const id of ['import-form','futures-import-form']){const form=document.querySelector('#'+id);if(form)form.hidden=true;}
    document.querySelector('.library-layout')?.insertAdjacentHTML('beforebegin','<p class="info-note">Uložené datasety můžeš používat pro své sessions. Import společných dat spravuje správce aplikace.</p>');return;
  }
  document.querySelector('#import-form').onsubmit=async e=>{e.preventDefault();const form=new FormData(e.target);await safe((async()=>{await api('/import',Object.fromEntries(form));await updateImport();})());};
  const futures=document.querySelector('#futures-import-form');
  futures.instrumentId.onchange=()=>{futures.sourceSymbol.value=instrument(futures.instrumentId.value).tradingViewSymbol;};
  futures.onsubmit=async e=>{e.preventDefault();const button=futures.querySelector('[type=submit]');button.disabled=true;const error=futures.querySelector('.form-error');try{const file=futures.file.files[0];if(file.size>20000000)throw new Error('Soubor musí být menší než 20 MB.');const bars=parseOHLCFile(await file.text());const d=await api('/import/ohlc',{instrumentId:futures.instrumentId.value,sourceSymbol:futures.sourceSymbol.value,provider:'CSV',bars});catalog=await api('/catalog');document.querySelector('#dataset-filter').value=d.instrumentId;renderDatasetList();error.textContent='Futures data jsou uložená.';}catch(e){error.textContent=e.message;}finally{button.disabled=false;}};
  updateImport();importPoll=setInterval(updateImport,1800);
}
async function updateImport() {
  if (view !== 'data') return;
  try {
    const [status,history]=await Promise.all([api('/import'),api('/history')]);
    const historyBox=document.querySelector('#history-status');
    if(historyBox&&history.status!=='not-started'){
      const completed=history.completed||[],count=completed.reduce((n,d)=>n+d.count,0);
      if(completed.length!==lastHistoryCount){lastHistoryCount=completed.length;catalog=await api('/catalog');renderDatasetList();}
      historyBox.innerHTML=`<strong>${history.status==='running'?'Stahování desetileté historie':'Historie tržních dat'}</strong><p>${esc(history.requestedFrom)} → ${esc(history.requestedTo)} · ${number(completed.length)} uložených ročních úseků · ${number(count)} minutových svíček.</p>${history.current?`<p>${esc(history.current.message)} · ${history.current.progress}%</p>`:''}<p class="muted small-text">Futures: připojený zdroj neposkytuje desetiletou minutovou historii. ${history.errors?.length?esc(history.errors.length)+' úseků vyžaduje opakování.':''}</p>`;
    }

    const box = document.querySelector('#import-status'); if (!box) return;
    document.querySelector('#import-button').disabled = status.running;
    box.innerHTML = status.message ? `<div class="import-progress ${status.error ? 'negative' : ''}"><div class="progress-track"><i style="width:${status.progress}%"></i></div><p>${esc(status.error || status.message)}</p></div>` : '';
    if (status.datasetId && !catalog.datasets.some(d => d.id === status.datasetId)) { catalog = await api('/catalog'); renderDatasetList(); }
  } catch (e) { toast(e.message, true); clearInterval(importPoll); }
}
function modal(html) {
  document.querySelector('dialog')?.remove();
  const dialog = document.createElement('dialog'); dialog.innerHTML = `<button class="modal-close icon-button" aria-label="Zavřít">${icon('close')}</button>${html}`;
  document.body.append(dialog); dialog.querySelector('.modal-close').onclick = () => dialog.close(); dialog.addEventListener('close', () => dialog.remove()); dialog.showModal(); return dialog;
}
function newSessionModal(preselected) {
  preselected=typeof preselected==='string'?preselected:undefined;
  if (!catalog.datasets.length) { toast('Nejprve stáhni data do knihovny.'); return safe(navigate('data')); }
  const dialog = modal(`<form id="session-form">
    <header class="session-create-header"><h2 id="session-create-title">Vytvořit session</h2><span class="session-type">Backtesting</span></header>
    <div class="session-create-layout"><nav class="session-create-nav" aria-label="Nastavení session">
      <button type="button" class="active" data-section="basics" aria-current="step"><strong>Základní nastavení</strong><span>Název, účet a instrument</span></button>
      <button type="button" data-section="dates"><strong>Období session</strong><span>Vlastní začátek a konec</span></button>
    </nav><div class="session-create-content">
      <section data-session-section="basics"><label>Instrument<select name="instrumentId">${instrumentOptions({selected:datasetInstrument(catalog.datasets.find(d=>d.id===preselected)||catalog.datasets.find(d=>datasetInstrument(d).id==='EURUSD')||catalog.datasets[0]).id,allowed:catalog.datasets.map(d=>datasetInstrument(d).id)})}</select></label><label>Název session <span class="required-mark">*</span><input name="name" placeholder="Pojmenuj svou session" maxlength="100" required autofocus></label>
      <fieldset class="balance-fieldset"><legend>Počáteční účet <span class="required-mark">*</span></legend><div class="balance-presets" role="group" aria-label="Počáteční účet v USD">${[10000,50000,100000,250000].map(v=>`<button type="button" data-balance="${v}" aria-pressed="${v===50000}">$${v/1000}K</button>`).join('')}<button type="button" data-balance="custom" aria-pressed="false">Vlastní</button></div><label class="custom-balance" hidden>Vlastní účet (USD)<input name="initialBalance" type="number" value="50000" min="100" max="100000000" required></label></fieldset>
      </section>
      <section data-session-section="dates"><div id="session-history" class="session-history" role="status"></div><label>Začátek session (UTC) <span class="required-mark">*</span><input name="start" type="datetime-local" step="60" required></label><label>Konec session (UTC) <span class="required-mark">*</span><input name="end" type="datetime-local" step="60" required></label><div class="session-data-note">${icon('clock')}<span>Zvol vlastní datum i čas začátku a konce. Data se načtou automaticky pro vybraný instrument. Replay se zastaví na konci session. Časy zadávej v UTC.</span></div><p id="session-date-hint" class="muted small-text" role="status"></p></section>
      <div class="form-error" role="alert"></div>
    </div></div><footer class="session-create-footer"><button type="button" class="session-cancel">Zrušit</button><button type="submit" class="session-create-submit">Vytvořit session</button></footer></form>`);
  dialog.classList.add('session-create-dialog'); dialog.setAttribute('aria-labelledby','session-create-title');
  const form = dialog.querySelector('form');
  const navButtons=[...form.querySelectorAll('[data-section]')];
  navButtons.forEach(button=>button.onclick=()=>{ const section=form.querySelector(`[data-session-section="${button.dataset.section}"]`); section.scrollIntoView({block:'start',behavior:'smooth'}); navButtons.forEach(b=>{b.classList.toggle('active',b===button);if(b===button)b.setAttribute('aria-current','step');else b.removeAttribute('aria-current');});section.querySelector('input,select')?.focus({preventScroll:true}); });
  form.querySelector('.session-cancel').onclick=()=>dialog.close();
  const balanceButtons=[...form.querySelectorAll('[data-balance]')];
  balanceButtons.forEach(button=>button.onclick=()=>{ const custom=button.dataset.balance==='custom';balanceButtons.forEach(b=>b.setAttribute('aria-pressed',String(b===button)));form.querySelector('.custom-balance').hidden=!custom;if(custom)form.initialBalance.focus();else form.initialBalance.value=button.dataset.balance; });
  let available=[];
  const inputDate=t=>new Date(t*1000).toISOString().slice(0,16);
  function selectDate(){
    const start=sessionInputTime(form.start.value),end=sessionInputTime(form.end.value);
    planSessionRange(available,form.instrumentId.value,start,end);
    dialog.querySelector('#session-date-hint').textContent=`${timestamp(start)} → ${timestamp(end)} UTC. V době uzavření trhu se svíčky nevytvářejí.`;
    form.querySelector('.form-error').textContent='';
    return {start,end};
  }
  function filterDatasets(){
    available=sessionDatasets(catalog.datasets,form.instrumentId.value);
    const bounds=historyBounds(available),last=Math.max(...available.map(d=>d.to));
    for(const input of [form.start,form.end]){input.min=inputDate(bounds.from);input.max=inputDate(last);}
    dialog.querySelector('#session-history').innerHTML=`<strong>Dostupná historie: ${date(bounds.from)} – ${date(last-1)}</strong><span>${esc(instrument(form.instrumentId.value).label)}</span>`;
    const start=defaultSessionStart(available.find(d=>d.id===preselected),bounds,last);
    form.start.value=inputDate(start);form.end.value=inputDate(Math.min(start+7*86400,last));
    try{selectDate();}catch(error){showFormError(error);}
  }
  const showFormError=error=>{const box=form.querySelector('.form-error');box.textContent=error.message;box.scrollIntoView({block:'nearest',behavior:'smooth'});};
  form.instrumentId.onchange=filterDatasets;filterDatasets();
  for(const input of [form.start,form.end])input.onchange=()=>{try{selectDate();}catch(error){showFormError(error);}};
  // Native validation bubbles can sit in a section scrolled out of view; show the reason in the form too.
  form.addEventListener('invalid',e=>{form.querySelector('.form-error').textContent=`${e.target.closest('label')?.firstChild?.textContent?.trim()||'Pole'}: ${e.target.validationMessage}`;},true);
  form.onsubmit = async e => {e.preventDefault();const submit=form.querySelector('[type="submit"]');submit.disabled=true;try{const range=selectDate();const values=Object.fromEntries(new FormData(form));values.start=new Date(range.start*1000).toISOString();values.end=new Date(range.end*1000).toISOString();const s=await api('/sessions',values);dialog.close();await openSession(s.id);}catch(error){showFormError(error);submit.disabled=false;}};

}
async function openSession(id) {
  dispose(); view = 'replay';
  session = await api(`/sessions/${id}`);
  const data = await api(`/sessions/${id}/data`); dataset = data.metadata; bars = data.bars;
  chartSource=bars;chartHistories={};chartHistoryLength=0;chartSourceKey=null;
  localStorage.setItem('tradeReplay.activeSession', id); renderWorkspace();
}
function renderWorkspace() {
  undoOrder=[];
  app.innerHTML = workspaceTemplate({session,dataset,bar:bars[session.cursor],icon,esc,date,price,TIMEFRAMES,DISPLAY_ZONES,displayZone,spec:currentSpec(),roundPrice,isDeployed:authState.required});
  mountAccountControl();
  mountChartResize();
  const container = document.querySelector('#chart');
  chart = createChart(container, { autoSize: true, layout: { background: { color: '#101419' }, textColor: '#7e8997', fontFamily: 'Segoe UI, sans-serif', attributionLogo: true,
      panes: { enableResize: true, separatorColor: '#485468', separatorHoverColor: '#7694bc66' } },
    grid: { vertLines: { color: '#1b222b' }, horzLines: { color: '#1b222b' } },
    rightPriceScale: { borderColor: '#29313c', scaleMargins: { top: 0.08, bottom: 0.2 } },
    timeScale: { borderColor: '#29313c', timeVisible: true, secondsVisible: false, rightOffset: 12, barSpacing: 8,tickMarkFormatter:(t,type)=>displayTick(t,type,displayZone) }, crosshair: { mode: 0 },
    localization: { locale: 'cs-CZ', timeFormatter: t => workspaceTime(Number(t)) } });
  chart.applyOptions(chartThemeOptions(chartTheme));
  mountChartThemeToggle();
  candles = chart.addSeries(CandlestickSeries, { upColor: '#40b8a1', downColor: '#e77678', wickUpColor: '#40b8a1', wickDownColor: '#e77678', borderVisible: false, priceFormat: { type: 'price', precision: currentSpec().precision, minMove: currentSpec().tickSize } });
  volumes = chart.addSeries(HistogramSeries, { priceFormat: { type: 'volume' }, priceScaleId: 'volume' });
  volumes.priceScale().applyOptions({ scaleMargins: { top: 0.88, bottom: 0 }, visible: false });
  chart.subscribeCrosshairMove(param => { const b = param.seriesData.get(candles); if(b || lastChartBars.length) showOHLC(b || lastChartBars.at(-1)); });
  pendingOrderControls=new PendingOrderControls({container,chart,series:candles,spec:currentSpec(),onCancel:id=>{stop();return safe(command({action:'cancel',tradeId:id}));},onClose:id=>{stop();return safe(command({action:'close',tradeId:id}));},onBreakeven:id=>{stop();return safe(command({action:'breakeven',tradeId:id}));},onRestoreStop:id=>{stop();return safe(command({action:'restoreStop',tradeId:id}));},formatMoney:money});
  editor = new ChartDrawings({ container,chart,series:candles,instrumentSpec:currentSpec(),drawings:session.drawings || [],
    onSelect:selectDrawing,onChange:saveDrawings,onHistory:()=>undoOrder.push('drawing'),onTool:toolChanged,onPlaceOrder:prepareDrawingOrder,onRender:()=>pendingOrderControls?.render(),onError:message=>toast(message,true) });
  drawingToolbar=mountDrawingToolbar({
    editor,
    onSelectTool:tool=>{indicatorPanel?.cancelVolumeSelection();stop();editor.setTool(tool);},
    onUndo:undoLast,
    canUndo:()=>editor.history.length>0||(indicatorPanel?.history.length>0),
    onVolumeProfile:()=>{
      try{indicatorPanel.startVolumeSelection();}
      catch(error){toast(error.message,true);}
    }
  });
  sessionOverlay=new SessionOverlay({chart,container,series:candles});
  indicatorPanel=new IndicatorPanel({
    chart,container,candles,sessionId:session.id,spec:currentSpec(),onPause:stop,
    onRangePick:()=>editor.setTool('select'),
    onHistory:()=>{undoOrder.push('indicators');drawingToolbar?.syncFlags();},
    onProfileSelect:selected=>{
      if(selected)editor.select(null);
      document.querySelector('#delete-drawing').disabled=!selected&&!editor.selection();
    },loadCot:id=>api(`/cot/${encodeURIComponent(id)}`),
    loadChartHistory,onCotHistoryMessage:message=>toast(message),
    volumeLabel:dataset.priceType==='trade-ohlc'?'Burzovní objem':'Objem z feedu (proxy)',
    onLayout:()=>{editor?.schedule();syncSessionOverlay();}
  });
  document.querySelector('#delete-drawing').onclick=()=>{if(!indicatorPanel.removeSelectedProfile())editor.removeSelected();};
  indicatorTemplates=mountIndicatorTemplates({panel:indicatorPanel});
  document.querySelector('#go-to-session').onclick=openSessionNavigation;
  document.querySelector('#exit-replay').onclick = () => safe(openSessionDashboard(session.id));
  document.querySelector('#terminal-home').onclick = e => { e.preventDefault(); safe(navigate('dashboard')); };
  // Switching TF first loads that TF's older history, so the chart is drawn once, already complete,
  // instead of a few oversized candles that jump after the history arrives. Hover starts it early.
  const preload=timeframe=>chartHistories[timeframe]?.bars.length||chartHistories[timeframe]?.complete?Promise.resolve():loadChartHistory(timeframe).catch(()=>{});
  document.querySelectorAll('[data-timeframe]').forEach(b => {
    b.onpointerenter=()=>{if(b.dataset.timeframe!==session.timeframe)preload(b.dataset.timeframe);};
    // Wait briefly for the first history chunk (usually instant from the cache), never longer than 250 ms.
    b.onclick = () => { stop(); safe((async()=>{await Promise.race([preload(b.dataset.timeframe),new Promise(r=>setTimeout(r,250))]);await command({ action: 'timeframe', timeframe: b.dataset.timeframe }, true);})()); };
  });
  document.querySelector('#fit-chart').onclick = fitChart;
  scaleButtons=mountChartScaleButtons({container,chart,onReset:fitChart,isDefault:isDefaultView,onChange:()=>{editor?.schedule();pendingOrderControls?.render();}});
  document.querySelector('#display-zone').onchange=e=>{
    if(!validDisplayZone(e.target.value))return;
    displayZone=e.target.value;
    try{localStorage.setItem('tradeReplay.displayZone',displayZone);}catch{}
    chart.applyOptions({localization:{timeFormatter:t=>workspaceTime(Number(t))},timeScale:{tickMarkFormatter:(t,type)=>displayTick(t,type,displayZone)}});
    updateWorkspace();
  };
  document.querySelector('#play').onclick = togglePlay;
  document.querySelector('#step').onclick = () => safe(command({ action: 'advance' }));
  document.querySelector('#step-ten').onclick = () => safe(command({ action: 'advance', steps: 10 }));
  document.querySelector('#speed').onchange = e => { stepSpeed = Number(e.target.value); };
  document.querySelector('#speed').value = String(stepSpeed);
  document.querySelector('#replay-timeframe').onchange=e=>{stop();safe(command({action:'replayTimeframe',timeframe:e.target.value}));};
  const form = document.querySelector('#order-form');
  riskControls=new RiskControls({form,getEquity:()=>balance(session)+floating(session,bars[session.cursor]),onChange:riskPreview,onOpen:stop});
  form.oninput = riskPreview;
  form.elements.side.onchange=()=>{resetTicketPrices();riskPreview();};
  form.elements.type.onchange=()=>{
    const setup=editor.drawings.find(d=>d.id===ticketDrawingId);
    if(form.elements.type.value==='limit' && setup)form.elements.entry.value=price(setup.entry);
    riskPreview();
  };
  for(const field of ['stop','target','entry'])form.elements[field].addEventListener('change',()=>{
    if(ticketDrawingId && editor.selection()?.id===ticketDrawingId)editor.updateSelected({stop:Number(form.elements.stop.value),target:Number(form.elements.target.value),...(form.elements.type.value==='limit'?{entry:Number(form.elements.entry.value)}:{})},true);
  });
  form.onsubmit = e => { e.preventDefault(); stop(); safe(submitOrder()); };
  document.querySelector('#switch-source').onclick = switchSourceModal;
  document.querySelectorAll('[data-journal-tab]').forEach(button => button.onclick = () => { document.querySelectorAll('[data-journal-tab]').forEach(b => b.classList.toggle('active', b === button)); for (const key of ['trades','stats','notes','drawings']) document.querySelector(`#journal-${key}`).hidden = key !== button.dataset.journalTab; });
  document.querySelector('#notes').oninput = e => {
    clearTimeout(notesTimer); const notes = e.target.value, id = session.id; noteSaving = true;
    document.querySelector('#notes-status').textContent = 'Ukládám…';
    notesTimer = setTimeout(async () => { try { await api(`/sessions/${id}/command`, { action: 'notes', notes }); if (session.id === id) { session.notes = notes; const label = document.querySelector('#notes-status'); if (label) label.textContent = 'Poznámky uloženy.'; } } catch(e) { toast(e.message, true); } finally { noteSaving = false; } }, 500);
  };
  // Scrolling near the left edge pulls in older candles, like a live chart.
  chart.timeScale().subscribeVisibleLogicalRangeChange(range=>{
    const entry=chartHistories[session.timeframe];
    if(range&&range.from<50&&entry&&!entry.complete&&!entry.request&&!entry.failed)requestChartHistory();
  });
  updateWorkspace(true); riskPreview();
}
function showOHLC(b) { const el = document.querySelector('#ohlc'); if (el) el.innerHTML = `O <b>${price(b.open)}</b> H <b>${price(b.high)}</b> L <b>${price(b.low)}</b> C <b class="${b.close >= b.open ? 'positive' : 'negative'}">${price(b.close)}</b>`; }
// Default view (button A, TF switch, opening a session): thin candles like a zoomed-out TradingView chart,
// the newest candle near the right edge with ~8 % free space, and an automatic price scale.
// Fixed candle width, so a chart whose history is still loading never shows a few stretched candles.
const DEFAULT_BAR_SPACING=2.5;
// The default visible range for `length` candles: ~2.5 px per candle, newest candle with 8 % free space on the right.
function defaultRange(length=lastChartBars.length){
  const bars=(chart.timeScale().width()||800)/DEFAULT_BAR_SPACING,offset=Math.round(bars*.08);
  return {from:length-1+offset-bars,to:length-1+offset};
}
function fitChart() {
  chart.timeScale().setVisibleLogicalRange(defaultRange());
  chart.priceScale('right').applyOptions({ autoScale: true });scaleButtons?.sync();
}
// True while the chart shows the default view; button A is lit only then.
function isDefaultView(length=lastChartBars.length) {
  const range=chart.timeScale().getVisibleLogicalRange(),expected=defaultRange(length),width=expected.to-expected.from;
  return chart.priceScale('right').options().autoScale!==false&&!!range&&Math.abs(range.to-expected.to)<1.5&&Math.abs(range.to-range.from-width)<width*.03;
}
function applyChartHistory(){
  const history=chartHistories[session.timeframe]?.bars||[];
  if(chartSourceKey===history&&chartSource.length===history.length+bars.length)return;
  chartSourceKey=history;chartHistoryLength=history.length;
  chartSource=history.length?history.concat(bars):bars;
}
// Loads the next older chunk of history for the current timeframe (first call: right before the session).
function loadChartHistory(timeframe=session.timeframe){
  const id=session.id,store=chartHistories;
  const entry=store[timeframe]??={bars:[],complete:false,request:null};
  if(entry.request)return entry.request;
  if(entry.complete)return Promise.resolve();
  const before=entry.bars.length?`&before=${entry.bars[0].time}`:'';
  // First a couple of screens (fast), then the rest in the background while the user looks at the chart.
  const first=!entry.bars.length;
  entry.request=api(`/sessions/${id}/chart-history?timeframe=${encodeURIComponent(timeframe)}&limit=${first?FIRST_HISTORY_CHUNK:HISTORY_CHUNK}${before}`).then(result=>{
    if(chartHistories!==store||session?.id!==id)return;
    const initial=!entry.bars.length;
    entry.bars=result.bars.concat(entry.bars);
    entry.complete=result.complete||!result.bars.length;
    // First chunk: refit so the context before the start is actually on screen.
    // Older chunks keep the user's current view.
    if(view==='replay'&&chart&&session.timeframe===timeframe)updateWorkspace(initial&&result.bars.length>0);
    if(first&&!entry.complete)setTimeout(()=>{if(chartHistories===store&&session?.id===id)loadChartHistory(timeframe).catch(()=>{});},400);
  }).finally(()=>{entry.request=null;});
  return entry.request;
}
function requestChartHistory(){
  const timeframe=session?.timeframe;
  loadChartHistory().catch(()=>{
    const entry=chartHistories[timeframe];
    if(entry)entry.failed=true;
    toast('Starší svíčky před začátkem session se nepodařilo načíst.',true);
  });
}
function orderInput() {
  const f=document.querySelector('#order-form').elements;
  return {side:f.side.value,type:f.type.value,riskMode:f.riskMode.value,riskValue:Number(f.riskValue.value),
    entry:Number(f.entry.value),stop:Number(f.stop.value),target:Number(f.target.value),
    ...(ticketDrawingId?{drawingId:ticketDrawingId}:{})};
}
function resetTicketPrices() {
  ticketDrawingId=null;document.querySelector('#ticket-source').textContent='Vlastní plán';
  const f=document.querySelector('#order-form').elements, bar=bars[session.cursor],buy=f.side.value==='buy';
  const entry=buy?bar.ask.close:bar.close,dir=buy?1:-1;
  const spec=currentSpec();f.entry.value=price(entry);f.stop.value=price(roundPrice(entry-dir*spec.defaultStop,spec));f.target.value=price(roundPrice(entry+dir*spec.defaultStop*2,spec));
  editor?.select(null);
}
function riskPreview() {
  const form=document.querySelector('#order-form'); if(!form)return;
  const f=form.elements,bar=bars[session.cursor],market=f.type.value==='market',buy=f.side.value==='buy';
  f.entry.readOnly=market;if(market)f.entry.value=price(buy?bar.ask.close:bar.close);
  document.querySelector('#entry-kind').textContent=market?(dataset.priceType==='trade-ohlc'?'poslední obchod':buy?'aktuální ASK':'aktuální BID'):'čekající limit';
  const button=document.querySelector('#submit-order');
  button.textContent=`${market?'Otevřít':'Zadat'} ${buy?'Buy':'Sell'} ${market?'Market':'Limit'}`;
  try {
    const order=prepareOrder(session,bar,orderInput());
    document.querySelector('#risk-preview').innerHTML=`<div><span>Velikost pozice</span><strong>${qtyText(order.lots)}</strong></div><div><span>Plánovaná ztráta na SL</span><strong class="negative">${money(order.plannedRisk)}</strong></div><div><span>Rozpočet rizika</span><strong>${money(order.riskBudget)}</strong></div><div><span>Potenciál / R:R</span><strong class="positive">${money(order.plannedReward)} · 1:${(order.plannedReward/order.plannedRisk).toFixed(2)}</strong></div>`;
    button.disabled=session.cursor>=bars.length-1 || orderSubmitting || Boolean(editor?.draft);
  } catch(e) {document.querySelector('#risk-preview').innerHTML=`<p class="negative">${esc(e.message)}</p>`;button.disabled=true;}
  document.querySelector('#ticket-note').textContent=(dataset.priceType==='trade-ohlc'?'Futures: OHLC obchodů, simulace bez spreadu a komise. Kontinuální graf neroluje otevřené pozice. ':'')+(market?'Market vstoupí na poslední známé ceně pro daný směr. Objem se podle vstupu a SL zaokrouhlí dolů. Gap může riziko překročit.':'Limit čeká na zadanou cenu. Objem se vypočítá z rizika a SL, při gapu se již nemění. Čekající příkaz lze zrušit v deníku.');
  riskControls?.sync();
}
async function submitOrder() {
  if(orderSubmitting)return;
  orderSubmitting=true;riskPreview();
  try {
    await drawingSaves;await commandQueue;
    if(drawingSaveError)throw new Error(drawingSaveError);
    const input=orderInput();prepareOrder(session,bars[session.cursor],input);
    await command({action:'order',...input});
    toast(input.type==='limit'?'Limitní příkaz čeká na cenu.':'Market obchod je otevřený.');
  } finally {orderSubmitting=false;if(view==='replay')riskPreview();}
}
let drawingSaveError=null;
// One Ctrl+Z history across drawings and the volume profile, in the order the changes were made.
function undoLast(){
  if(!editor||editor.locked)return;
  while(undoOrder.length){
    const kind=undoOrder.pop();
    if(kind==='indicators'?indicatorPanel?.undoIndicators():(editor.history.length&&(editor.undo(),true)))return;
  }
  if(editor.history.length)editor.undo();else indicatorPanel?.undoIndicators();
}
function saveDrawings(items) {
  const id=session.id;session.drawings=items;drawingSaving++;
  drawingSaves=drawingSaves.then(async()=>{
    for(let attempt=0;;attempt++) {
      try {await api(`/sessions/${id}/command`,{action:'drawings',drawings:items});break;}
      catch(e) {if(!(e instanceof TypeError) || attempt>=2)throw e;await new Promise(resolve=>setTimeout(resolve,250));}
    }
    drawingSaveError=null;
  }).catch(e=>{drawingSaveError=e.message;toast(`Nákres se nepodařilo uložit: ${e.message}`,true);})
    .finally(()=>{drawingSaving--;});
  renderDrawingList();drawingToolbar?.syncFlags();
}
function selectDrawing(d) {
  if(d)indicatorPanel?.selectProfile(false);
  document.querySelector('#delete-drawing').disabled=!d&&!indicatorPanel?.profileSelected;
  if(d?.kind==='position' && d.id===ticketDrawingId) {
    const f=document.querySelector('#order-form').elements;f.side.value=d.side;
    if(f.type.value==='limit')f.entry.value=price(d.entry);
    f.stop.value=price(d.stop);f.target.value=price(d.target);
  }
  riskPreview();renderDrawingList();drawingToolbar?.syncFlags();
}
function prepareDrawingOrder(d) {
  if(d?.kind!=='position' || editor?.draft)return;
  stop();ticketDrawingId=d.id;
  const form=document.querySelector('#order-form'),f=form.elements;
  f.side.value=d.side;f.type.value='limit';f.entry.value=price(d.entry);f.stop.value=price(d.stop);f.target.value=price(d.target);
  document.querySelector('#ticket-source').textContent=`Nákres ${d.side==='buy'?'Long':'Short'}`;
  riskPreview();form.scrollIntoView({block:'nearest',behavior:'smooth'});f.entry.focus({preventScroll:true});
  toast('Setup je připraven v panelu. Uprav příkaz a potvrď jeho zadání.');
}
function syncSessionOverlay(){if(sessionOverlay&&indicatorPanel)sessionOverlay.update(chartSource,session.cursor+chartHistoryLength,session.timeframe,indicatorPanel.configs);}
function openSessionNavigation(){
  stop();
  const config=indicatorPanel?.configs.find(c=>c.type==='sessions')||normalizeSessionSettings();
  const dialog=modal(`<span class="eyebrow">OBCHODNÍ SEANCE</span><h2>Go to session</h2><p class="muted">Přesun na další otevření vybrané seance. Všechny mezilehlé minuty vyhodnotí SL, TP i čekající příkazy.</p><div class="session-navigation"></div><p class="small-text muted">Časy jsou přepočítané podle data a místního pásma trhu. Zobrazení: ${esc(zoneLabel(displayZone))}. Go to odhalí první uzavřenou minutu seance a přesune replay dopředu; minulý průběh se nepřepisuje.</p>`);
  const list=dialog.querySelector('.session-navigation');
  for(const def of MARKET_SESSIONS){
    const row=document.createElement('div');row.className='session-navigation-row';const label=document.createElement('div'),name=document.createElement('strong'),detail=document.createElement('small'),button=document.createElement('button');name.textContent=def.name;label.append(name,detail);button.type='button';button.className='button secondary';button.textContent='Go to';button.setAttribute('aria-label',`Go to další ${def.name}`);
    try{const next=nextMarketSession(bars,session.cursor,def.id,config);detail.textContent=`${workspaceTime(next.time)} · ${def.zone}`;button.onclick=()=>{button.disabled=true;safe((async()=>{dialog.close();await command({action:'goToSession',market:def.id,settings:config},true);toast(`Replay přesunut na ${def.name}.`);})());};}catch(error){detail.textContent=error.message;button.disabled=true;}
    row.append(label,button);list.append(row);
  }
}
function toolChanged(tool) {
  if(tool!=='select')indicatorPanel?.cancelVolumeSelection();
  drawingToolbar?.syncTool(tool);
}
function renderDrawingList() {
  const list=document.querySelector('#drawing-list');if(!list || !editor)return;
  list.innerHTML=editor.drawings.length?editor.drawings.map(d=>`<button type="button" class="drawing-list-item ${editor.selected===d.id?'selected':''}" data-id="${d.id}"><strong>${esc(drawingName(d))}</strong><span>${d.kind==='position'?`${price(d.entry)} · SL ${price(d.stop)} · TP ${price(d.target)}`:d.kind==='text'?esc(d.text):price(d.price)}</span></button>`).join(''):'<div class="journal-empty">Zvol kreslicí nástroj vlevo od grafu. Nákresy se ukládají do session.</div>';
  list.querySelectorAll('[data-id]').forEach(b=>b.onclick=()=>editor.select(b.dataset.id));
}
function updateWorkspace(reset = false) {
  applyChartHistory();
  if(!chartHistories[session.timeframe])requestChartHistory();
  const bar=bars[session.cursor],chartCursor=session.cursor+chartHistoryLength;
  const previousFirst=lastChartBars[0]?.time,chartBars=aggregate(chartSource,chartCursor,session.timeframe);
  // A chart in the default view stays in it when history is prepended or the replay moves on.
  const keepDefault=!reset&&isDefaultView();
  lastChartBars=chartBars;
  const range = chart.timeScale().getVisibleLogicalRange();
  candles.setData(chartBars);
  volumes.setData(chartBars.map(b => ({ time: b.time, value: b.volume, color: volumeColor(chartTheme, b.close >= b.open) })));
  indicatorPanel?.update(chartBars,{source:chartSource,cursor:chartCursor,timeframe:session.timeframe});
  syncSessionOverlay();
  const prepended=chartBars[0]?.time<previousFirst ? chart.timeScale().timeToIndex(previousFirst)??0 : 0;
  const shift = range && range.to >= chartBarCount - 3 ? chartBars.length - chartBarCount : prepended;
  if (reset || !range) fitChart();
  else if (keepDefault) chart.timeScale().setVisibleLogicalRange(defaultRange());
  else chart.timeScale().setVisibleLogicalRange({ from: range.from + shift, to: range.to + shift });
  chartBarCount = chartBars.length;
  editor?.context(chartBars,session.timeframe);
  priceLines.forEach(line => candles.removePriceLine(line)); priceLines = [];
  const visibleOrders=session.trades.filter(t => ['open','pending'].includes(t.status)).slice(-4);
  for (const t of visibleOrders) for (const [key,title,color] of [['entry','','#929eae'],['stop',t.status==='open'?'':'SL','#e77678'],['target','TP','#40b8a1']]) priceLines.push(candles.createPriceLine({ price: t[key], color, lineWidth: 1, lineStyle: 2, axisLabelVisible: true, title }));
  // Open trades get a "Vstup" label with live P/L and × to close at the current price.
  pendingOrderControls?.setOrders(visibleOrders.map(t=>{
    if(t.status!=='open')return t;
    const exitQuote=t.side==='buy'?bar.close:bar.ask.close;
    const dir=t.side==='buy'?1:-1;
    return {...t,livePnl:pnl(t,exitQuote,bar),canBreakeven:dir*(exitQuote-t.entry)>0,canRestore:Number.isFinite(t.initialStop)&&dir*(exitQuote-t.initialStop)>0};
  }));
  document.querySelectorAll('[data-timeframe]').forEach(b => b.classList.toggle('selected', b.dataset.timeframe === session.timeframe));
  document.querySelector('#chart-label').textContent = ` · ${session.timeframe} · ${dataset.provider} · ${zoneLabel(displayZone)}`;
  document.querySelector('#replay-zone-label').textContent=`ČAS REPLAYE · ${zoneLabel(displayZone)}`;
  document.querySelector('#trade-time-heading').textContent=`VSTUP · ${zoneLabel(displayZone)}`;
  showOHLC(chartBars.at(-1));
  const cash = balance(session), unrealized = floating(session, bar);
  document.querySelector('#account-equity').textContent = money(cash + unrealized);
  document.querySelector('#account-balance').textContent = money(cash);
  const floatEl = document.querySelector('#account-floating'); floatEl.textContent = money(unrealized); floatEl.className = unrealized >= 0 ? 'positive' : 'negative';
  document.querySelector('#sell-quote').textContent = price(bar.close); document.querySelector('#buy-quote').textContent = price(bar.ask.close);
  document.querySelector('#spread').textContent = dataset.priceType==='trade-ohlc'?'Futures OHLC · nulový spread · bez komise':`Spread ${distanceText(bar.ask.close-bar.close,currentSpec())} · bez komise`;
  document.querySelector('#replay-time').textContent = `${weekdayName(bar.time+60,displayZone)} ${workspaceTime(bar.time+60)}`;
  // The chart's current candle follows the chart timeframe; the replay step decides how far each step moves.
  const candleStart=bucketStart(bar.time,session.timeframe),candleEnd=bucketEnd(bar.time,session.timeframe),now=bar.time+60;
  document.querySelector('#replay-candle-label').textContent=`AKTUÁLNÍ SVÍČKA ${session.timeframe} · krok ${session.replayTimeframe||'1m'}`;
  document.querySelector('#replay-candle').textContent=candleRangeLabel(candleStart,candleEnd,displayZone,session.timeframe);
  document.querySelector('#replay-candle-left').textContent=now>=candleEnd?'svíčka uzavřená':`tvoří se · do uzavření ${remainingLabel(candleEnd-now)}`;
  for(const option of document.querySelector('#display-zone').options)option.textContent=zoneOptionLabel(option.value,bar.time+60);
  document.querySelector('#replay-timeframe').value=session.replayTimeframe || '1m';
  const percent = (session.cursor-session.startCursor) / Math.max(1,bars.length-1-session.startCursor) * 100;
  document.querySelector('#replay-percent').textContent = `${percent.toFixed(1)} % replaye`;
  document.querySelector('#replay-end').textContent = `do ${displayTimestamp(session.rangeEnd??dataset.to-1,displayZone)}`;
  document.querySelector('#replay-progress-bar').style.width = `${percent}%`;
  if (session.cursor === bars.length-1) stop();
  for (const id of ['step','step-ten','play']) document.querySelector(`#${id}`).disabled = session.cursor === bars.length-1;
  document.querySelector('#play').innerHTML = icon(playing ? 'pause' : 'play');
  document.querySelector('#play').setAttribute('aria-label', playing ? 'Pozastavit' : 'Přehrát');
  document.querySelector('#trade-count').textContent = session.trades.length;
  document.querySelector('#journal-summary').textContent = `${session.trades.filter(t => t.status === 'open').length} otevřených · ${session.trades.filter(t=>t.status==='pending').length} čekajících · ${money(cash-session.initialBalance)} realizováno`;
  document.querySelector('#trade-rows').innerHTML = session.trades.length ? [...session.trades].reverse().map(t => {
    const value=t.status==='closed'?t.pnl:t.status==='open'?pnl(t,t.side==='buy'?bar.close:bar.ask.close,bar):null;
    const state=t.status==='open'?`<button class="close-trade" data-action="close" data-id="${t.id}">Uzavřít</button>`:t.status==='pending'?`<span class="badge pending">Čeká na cenu</span> <button class="close-trade" data-action="cancel" data-id="${t.id}">Zrušit</button>`:`<span class="muted">${t.status==='cancelled'?'Zrušený':'Uzavřený'}</span>`;
    return `<tr><td><span class="side-tag ${t.side}">${t.side.toUpperCase()}</span><span>${(t.type||'market').toUpperCase()} · ${qtyText(t.lots,t.instrumentId)}</span></td><td>${t.openedAt?workspaceTime(t.openedAt):'—'}${!t.openedAt?`<small>Zadáno ${workspaceTime(t.placedAt)}</small>`:''}</td><td class="numeric">${price(t.entry)}${t.riskBudget?`<small>Riziko ${money(t.plannedRisk)} / ${money(t.riskBudget)}</small>`:''}</td><td class="numeric"><span class="negative">${Number.isFinite(t.initialStop)&&t.initialStop!==t.stop?`${price(t.initialStop)} → BE `:''}${price(t.stop)}</span> / <span class="positive">${price(t.target)}</span></td><td>${t.status==='closed'?`<span class="numeric">${price(t.exit)}</span><small>${esc(t.reason)} · ${workspaceTime(t.closedAt)}</small>`:'—'}</td><td class="numeric ${value!==null?(value>=0?'positive':'negative'):''}">${value===null?'—':money(value)}</td><td>${state}</td></tr>`;
  }).join('') : `<tr><td colspan="7"><div class="journal-empty">${icon('book')} Zakresli plán nebo zadej první Market / Limit příkaz.</div></td></tr>`;
  document.querySelectorAll('.close-trade').forEach(b=>b.onclick=()=>{stop();safe(command({action:b.dataset.action,tradeId:b.dataset.id}));});
  riskPreview();renderDrawingList();
  const closed = session.trades.filter(t => t.status === 'closed').sort((a,b) => a.closedAt - b.closedAt);
  let equity = session.initialBalance, peak = equity, drawdown = 0; const values = [equity];
  closed.forEach(t => { equity += t.pnl; peak = Math.max(peak,equity); drawdown = Math.max(drawdown,peak-equity); values.push(equity); });
  const min = Math.min(...values), max = Math.max(...values), span = Math.max(1,max-min);
  const points = values.map((v,i) => `${10+i/Math.max(1,values.length-1)*580},${100-(v-min)/span*75}`).join(' ');
  document.querySelector('#journal-stats').innerHTML = `<div class="session-stats"><div><small>Realizované P/L</small><strong class="${cash >= session.initialBalance ? 'positive' : 'negative'}">${money(cash-session.initialBalance)}</strong></div><div><small>Úspěšnost</small><strong>${closed.length ? (closed.filter(t => t.pnl>0).length/closed.length*100).toFixed(1)+' %' : '—'}</strong></div><div><small>Max. drawdown · uzavřené obchody</small><strong>${money(drawdown)}</strong></div><div class="equity-chart"><small>Křivka zůstatku</small><svg viewBox="0 0 600 115" role="img" aria-label="Křivka zůstatku po uzavřených obchodech"><polyline points="${points}" fill="none" stroke="#d9a76b" stroke-width="2"/></svg></div></div>`;
}
function command(body, reset = false) {
  const id=session.id;commandPending++;busy=true;
  const task=commandQueue.then(async()=>{
    const el=document.querySelector('#save-status');if(el)el.textContent='Ukládám…';
    try {
      const updated=await api(`/sessions/${id}/command`,body);
      if(view!=='replay' || session.id!==id)return;
      session=updated;updateWorkspace(reset);
      if(el)el.innerHTML=`${icon('check')} ${authState.required?'Uloženo':'Uloženo lokálně'}`;
    } catch(e) {stop();if(el)el.textContent='Chyba uložení';throw e;}
    finally {commandPending--;busy=commandPending>0;}
  });
  commandQueue=task.catch(()=>{});return task;
}
function togglePlay() {
  if (playing) { stop(); updateWorkspace(); return; }
  if (busy || session.cursor >= bars.length-1) return;
  playing = true;
  const tick = async () => { if (!playing || view !== 'replay') return; try { await command({ action: 'advance' }); if (playing) timer = setTimeout(tick,stepSpeed); } catch(e) { toast(e.message,true); } };
  tick();
}
function switchSourceModal() {
  stop();
  const dialog = modal(`<span class="eyebrow">KNIHOVNA DAT</span><h2>Přepnout uložený dataset</h2><p class="muted">Obchody patří ke konkrétním cenám. Přepnutí vytvoří novou session se stejným časem a čistým účtem. Původní session zůstane uložená.</p><div class="source-options">${catalog.datasets.map(d => `<button class="source-option" data-id="${d.id}" ${d.id === session.datasetId ? 'disabled' : ''}><strong>${esc(d.provider)} · ${esc(d.label)}</strong><span>${date(d.from)} – ${date(d.to-1)}</span><small>${d.id === session.datasetId ? 'Aktuální dataset' : d.from <= bars[session.cursor].time && d.to > bars[session.cursor].time ? 'Pokrývá aktuální okamžik' : 'Nepokrývá aktuální okamžik'}</small></button>`).join('')}</div><p class="muted small-text">Forex, kovy a CFD lze stáhnout z Dukascopy. Futures mají vlastní burzovní OHLC zdroj; další minutová data lze importovat z CSV/JSON v datové knihovně.</p>`);
  dialog.querySelectorAll('.source-option').forEach(b => b.onclick = () => safe((async () => { const s = await api(`/sessions/${session.id}/fork`, { datasetId: b.dataset.id }); dialog.close(); await openSession(s.id); })()));
}
async function safe(promise) { try { await promise; } catch(e) { toast(e.message, true); } }
document.addEventListener('keydown', e => {
  if (view !== 'replay' || ['INPUT','TEXTAREA','SELECT'].includes(e.target.tagName) || document.querySelector('dialog,.risk-popover')) return;
  if(e.target.closest('[role=menu]') && e.code!=='Escape')return;
  if(e.code==='Escape'){e.preventDefault();indicatorPanel?.cancelVolumeSelection();indicatorPanel?.selectProfile(false);editor?.setTool('select');return;}
  // Match the character, not the physical key: on Czech/German QWERTZ layouts Z sits on KeyY.
  if((e.ctrlKey || e.metaKey) && !e.altKey && (e.key.toLowerCase()==='z' || (!/^[a-z]$/i.test(e.key) && e.code==='KeyZ'))){e.preventDefault();undoLast();drawingToolbar?.syncFlags();return;}
  if(e.code==='Delete'){e.preventDefault();if(!indicatorPanel?.removeSelectedProfile())editor?.removeSelected();return;}
  if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
  if (e.code === 'ArrowRight') { e.preventDefault(); safe(command({ action: 'advance' })); }
});
window.addEventListener('beforeunload', e => { if (noteSaving || drawingSaving) { e.preventDefault(); e.returnValue = ''; } });
app.innerHTML = '<div class="boot"><span class="brand-mark">TR</span><p>Otevírám obchodní laboratoř…</p></div>';
function showLogin(){view='login';loginView(app,{api,esc,google:authState.google,onSuccess:async user=>{authState={...authState,...await api('/auth')};await loadWorkspace();}});}
// Sun / moon button next to the account avatar on every screen: light or dark look of the whole app
// (the chart included).
function applyAppTheme(){document.documentElement.classList.toggle('theme-light',chartTheme==='light');document.documentElement.style.colorScheme=chartTheme;}
applyAppTheme();
function mountChartThemeToggle(){
  const terminal=document.querySelector('.terminal'),target=document.querySelector('.terminal-right,.topbar-right');
  terminal?.classList.toggle('chart-light',chartTheme==='light');
  if(!target||target.querySelector('.chart-theme-toggle'))return;
  const button=document.createElement('button');button.type='button';button.className='chart-theme-toggle icon-button';
  const paint=()=>{const {html,label}=themeToggleMarkup(chartTheme);button.innerHTML=html;button.title=label;button.setAttribute('aria-label',label);button.setAttribute('aria-pressed',String(chartTheme==='light'));};
  button.onclick=()=>{
    chartTheme=chartTheme==='light'?'dark':'light';saveChartTheme(chartTheme);
    paint();applyAppTheme();
    if(!terminal||!chart)return;
    terminal.classList.toggle('chart-light',chartTheme==='light');chart.applyOptions(chartThemeOptions(chartTheme));
    updateWorkspace();editor?.render();
  };
  paint();target.insertBefore(button,target.querySelector('.avatar'));
}
function mountAccountControl(){
  if(!authState.required||!authState.user)return;
  document.querySelectorAll('.local-badge').forEach(b=>b.textContent='Soukromý účet');
  const profileNote=document.querySelector('.profile small');if(profileNote)profileNote.textContent='Uloženo na serveru';
  const target=document.querySelector('.topbar-right,.terminal-right');if(!target||target.querySelector('.account-menu-toggle'))return;
  // The avatar opens the account menu: the signed-in e-mail and sign-out.
  const name=authState.user.username,avatar=target.querySelector('.avatar');
  const toggle=document.createElement('button');toggle.type='button';toggle.className=`${avatar?.className||'avatar small'} account-menu-toggle`;
  toggle.textContent=(name.match(/[\p{L}\p{N}]/u)?.[0]||'?').toUpperCase();toggle.title=name;
  toggle.setAttribute('aria-label',`Účet ${name}`);toggle.setAttribute('aria-haspopup','menu');toggle.setAttribute('aria-expanded','false');
  if(avatar)avatar.replaceWith(toggle);else target.append(toggle);
  let menu=null;
  const close=()=>{menu?.remove();menu=null;toggle.setAttribute('aria-expanded','false');document.removeEventListener('pointerdown',outside,true);document.removeEventListener('keydown',escape);};
  const outside=e=>{if(!menu?.contains(e.target)&&!toggle.contains(e.target))close();};
  const escape=e=>{if(e.key==='Escape'){close();toggle.focus();}};
  toggle.onclick=()=>{
    if(menu){close();return;}
    menu=document.createElement('div');menu.className='account-menu';menu.setAttribute('role','menu');
    const email=document.createElement('div');email.className='account-menu-user';email.textContent=name;menu.append(email);
    const item=(text,run)=>{const b=document.createElement('button');b.type='button';b.setAttribute('role','menuitem');b.textContent=text;b.onclick=()=>{close();run();};menu.append(b);return b;};
    item('Odhlásit',()=>safe((async()=>{await api('/auth/logout',{});dispose();localStorage.removeItem('tradeReplay.activeSession');authState.user=null;session=null;catalog={datasets:[],sessions:[]};showLogin();})())).classList.add('account-logout');
    const rect=toggle.getBoundingClientRect();menu.style.top=`${rect.bottom+8}px`;menu.style.right=`${Math.max(8,innerWidth-rect.right)}px`;
    document.body.append(menu);toggle.setAttribute('aria-expanded','true');
    document.addEventListener('pointerdown',outside,true);document.addEventListener('keydown',escape);
    menu.querySelector('[role=menuitem]').focus();
  };
}
async function loadWorkspace(){
  catalog=await api('/catalog');
  const id=localStorage.getItem('tradeReplay.activeSession');
  if(id&&catalog.sessions.some(s=>s.id===id))await openSession(id);else {view='dashboard';renderDashboard();}
}
try{
  authState=await api('/auth');
  if(authState.required&&!authState.user)showLogin();else await loadWorkspace();
}catch(e){app.innerHTML=`<div class="boot"><h1>Server není dostupný</h1><p>${esc(e.message)}</p><p>Spusť aplikaci příkazem <code>npm run dev</code>.</p></div>`;}

