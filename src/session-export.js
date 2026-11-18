// "Export pro AI": ZIP with report.md, trades.json, README and per-trade chart images.
import {instrument} from './instruments.js';
import {createZip} from './zip.js';
import {renderTradeImages} from './trade-snapshots.js';
import {selectExportTrades,tradeRecord,buildReport,buildExportJson,buildReadme,exportFileName} from './trade-export.js';

export async function buildSessionExport({session,snapshot,analytics,zone,theme,options,loadData,onProgress=()=>{}}){
  const selected=selectExportTrades(analytics.closed,options);
  if(!selected.length)throw new Error('Výběru neodpovídá žádný uzavřený obchod.');
  const spec=instrument(session.instrumentId||'EURUSD');
  const timeframe=session.timeframe||'15m';
  const records=selected.map(item=>tradeRecord(item,{precision:spec.precision,zone,images:options.images}));
  const files=[];
  if(options.images!=='none'){
    onProgress('Načítám data grafu…');
    const {bars}=await loadData();
    const sessionLabel=spec.label;
    for(const [i,item] of selected.entries()){
      onProgress(`Vytvářím obrázky obchodů ${i+1} / ${selected.length}…`);
      const images=await renderTradeImages({bars,trade:item.trade,no:item.no,cursor:session.cursor,timeframe,spec,zone,theme,images:options.images,sessionLabel});
      const names=records[i].images;
      for(const kind of ['entry','result'])if(images[kind]&&names[kind])files.push({name:names[kind],data:new Uint8Array(await images[kind].arrayBuffer())});
    }
  }
  onProgress('Balím ZIP…');
  const context={session,instrumentLabel:spec.label,datasetLabel:snapshot.dataset.label,timeframe,zone,analytics,records,options};
  const zip=createZip([
    {name:'README-pro-AI.md',data:buildReadme(context)},
    {name:'report.md',data:buildReport(context)},
    {name:'trades.json',data:buildExportJson(context)},
    ...files,
  ]);
  return {blob:new Blob([zip],{type:'application/zip'}),fileName:exportFileName(session.name),tradeCount:records.length,imageCount:files.length};
}
