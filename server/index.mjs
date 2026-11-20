import './env.mjs';
import {sessionData,chartHistory,timeframeHistory,warmAggregates,stopAggregateWorker} from './session-range.mjs';
import {planSessionRange} from '../src/session-data.js';
import { INSTRUMENTS,datasetInstrument } from '../src/instruments.js';
import { importFuturesOHLC } from './ohlc-import.mjs';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { datasetSummaries, sessions, getDataset, getBars, getSession, saveSession, deleteSession } from './store.mjs';
import { importStatus, startImport } from './importer.mjs';
import { TIMEFRAMES, advance, openTrade, closeTrade, cancelOrder,moveStopToBreakeven,restoreStop,goToMarketSession,floating } from '../src/engine.js';
import { validateDrawings } from '../src/drawing-model.js';
import { createAuth } from './auth.mjs';
import {createGoogleAuth} from './google-auth.mjs';
import { dataRoot, marketRoot } from './store.mjs';
import { join } from 'node:path';
import { loadCotData } from './cot-data.mjs';

export async function createApp({ dev = false, authEnv = process.env, googleClient } = {}) {
  const auth=createAuth(authEnv);
  const google=createGoogleAuth({env:authEnv,auth,client:googleClient});
  if(dev && auth.required)throw new Error('Nasazení s přihlášením vyžaduje npm run build a npm start.');
  const vite = dev ? await (await import('vite')).createServer({ server: { middlewareMode: true, watch:{ignored:['**/data/**',`${dataRoot.replaceAll('\\','/')}/**`,...(marketRoot?[`${marketRoot.replaceAll('\\','/')}/**`]:[])]}, hmr:{port:Number(process.env.PORT || 4173)+10000} }, appType: 'spa' }) : null;
  const json = (res, code, body) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(body)); };
  const server = http.createServer(async (req, res) => {
    try {
      const host=req.headers.host||'';
      if(auth.required ? host!==auth.host : !['127.0.0.1', 'localhost', '[::1]'].includes(host.replace(/:\d+$/, '')))return json(res,403,{error:'Nepovolený host.'});
      const expectedOrigin=auth.required?auth.origin:`http://${host}`;
      if ((req.headers.origin && req.headers.origin!==expectedOrigin)||(auth.required&&req.method==='POST'&&req.headers.origin!==expectedOrigin))return json(res,403,{error:'Nepovolený původ požadavku.'});
      res.setHeader('X-Content-Type-Options','nosniff');
      if(auth.required){res.setHeader('Strict-Transport-Security','max-age=31536000');res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'");res.setHeader('Referrer-Policy','same-origin');}
      const url = new URL(req.url, 'http://localhost');
      const path = url.pathname;
      if (path.startsWith('/api/')) {
        let body = {};
        if (req.method === 'POST') {
          let raw = '';
          for await (const chunk of req) { raw += chunk; if (raw.length > (path === '/api/import/ohlc' ? 25000000 : 100000)) throw new Error('Požadavek je příliš velký.'); }
          body = JSON.parse(raw || '{}');
        }
        if (req.method === 'GET' && path === '/api/health') return json(res, 200, { status: 'ok', version: '0.2.0', mode: auth.required?'deployment':'local-pilot' });
        const user=auth.user(req);
        if(req.method==='GET'&&path==='/api/auth')return json(res,200,{required:auth.required,user,google:google.enabled,canManageData:!auth.required||auth.canManageData(user)});
        if(req.method==='GET'&&path==='/api/auth/google/start'&&google.enabled){res.writeHead(302,{Location:google.start(req,res)});return res.end();}
        if(req.method==='POST'&&path==='/api/auth/google/link'&&google.enabled){if(!user)return json(res,401,{error:'Nejdřív se přihlas ke stávajícímu účtu.'});return json(res,200,{url:google.start(req,res,user)});}
        if(req.method==='GET'&&path==='/api/auth/google/callback'&&google.enabled){
          res.setHeader('Referrer-Policy','no-referrer');
          try{await google.finish(req,res,url);res.writeHead(303,{Location:'/'});}
          catch{google.clear(res);res.writeHead(303,{Location:'/?authError=google'});}
          return res.end();
        }
        if(req.method==='POST'&&path==='/api/auth/login'&&auth.required)return json(res,200,{user:await auth.login(req,body,res)});
        if(req.method==='POST'&&path==='/api/auth/logout'&&auth.required){auth.logout(req,res);return json(res,200,{ok:true});}
        if(auth.required&&!user)return json(res,401,{error:'Přihlas se ke svému účtu.'});
        if(auth.required&&req.method==='POST'&&['/api/import','/api/import/ohlc'].includes(path)&&!auth.canManageData(user))return json(res,403,{error:'Import společných dat může spustit správce aplikace.'});
        if(req.method==='GET'&&path==='/api/history'){try{const state=JSON.parse(await readFile(join(dataRoot,'history-import-status.json'),'utf8'));delete state.pid;return json(res,200,state);}catch{return json(res,200,{status:'not-started'});}}
        if (req.method === 'POST' && path === '/api/import/ohlc') return json(res,201,await importFuturesOHLC(body));
        if (req.method === 'GET' && path === '/api/catalog') return json(res, 200, { datasets: datasetSummaries(), sessions: sessions().filter(s=>!auth.required||s.ownerId===user.id), instruments:INSTRUMENTS, importStatus });
        const cotMatch=path.match(/^\/api\/cot\/([A-Z0-9]{3,10})$/);
        if(req.method==='GET'&&cotMatch){
          try{return json(res,200,await loadCotData(cotMatch[1]));}
          catch{return json(res,502,{error:'Zdroj COT je dočasně nedostupný.'});}
        }
        if (req.method === 'GET' && path === '/api/import') return json(res, 200, importStatus);
        if (req.method === 'POST' && path === '/api/import') { startImport(body.from, body.to,body.instrumentId); return json(res, 202, importStatus); }
        const dataMatch = path.match(/^\/api\/datasets\/([a-zA-Z0-9-]+)$/);
        if (req.method === 'GET' && dataMatch) return json(res, 200, { metadata: getDataset(dataMatch[1]), bars: getBars(dataMatch[1]) });
        if (req.method === 'POST' && path === '/api/sessions') {
          const startTime=Date.parse(body.start)/1000,endTime=Date.parse(body.end)/1000;
          const sources=body.end!==undefined?planSessionRange(datasetSummaries(),body.instrumentId,startTime,endTime):null;
          const dataset = sources?.[0]||getDataset(body.datasetId);
          const range=sources?{sourceDatasets:sources.map(d=>({id:d.id,hash:d.hash})),rangeStart:startTime,rangeEnd:endTime}:{};
          const bars = sessionData({datasetId:dataset.id,...range}).bars;
          const name = String(body.name || '').trim().slice(0, 100);
          const initialBalance = Number(body.initialBalance);
          const start = Date.parse(body.start) / 1000;
          if (!name || !Number.isFinite(initialBalance) || initialBalance < 100 || initialBalance > 100000000 || !Number.isFinite(start)) throw new Error('Vyplň název, počáteční účet (100–100 000 000 USD) a datum.');
          if (!sources && (start < dataset.from || start >= dataset.to)) throw new Error('Začátek session musí být v rozsahu datasetu.');
          const cursor = bars.findIndex(b => b.time >= start);
          if (cursor < 0 || cursor >= bars.length - 1) throw new Error('Za tímto datem nejsou data pro replay.');
          return json(res, 201, saveSession({ id: randomUUID(), name, datasetId: dataset.id, datasetHash: dataset.hash,
            ...(auth.required?{ownerId:user.id}:{}),
            ...range,instrumentId:datasetInstrument(dataset).id,initialBalance, cursor, startCursor: cursor, timeframe: '15m', replayTimeframe:'1m', drawings:[], trades: [], notes: '', rulesVersion: 2,
            createdAt: new Date().toISOString() }));
        }
        const sessionMatch = path.match(/^\/api\/sessions\/([a-zA-Z0-9-]+)(?:\/(command|fork|overview|data|chart-history|delete))?$/);
        if (sessionMatch) {
          let s;try{s=getSession(sessionMatch[1]);}catch{return json(res,404,{error:'Session nenalezena.'});}
          if(auth.required&&s.ownerId!==user.id)return json(res,404,{error:'Session nenalezena.'});
          if(req.method==='POST'&&sessionMatch[2]==='delete'){deleteSession(s.id);return json(res,200,{deleted:s.id});}
          if(req.method==='GET'&&sessionMatch[2]==='data')return json(res,200,sessionData(s));
          if(req.method==='GET'&&sessionMatch[2]==='chart-history')return json(res,200,url.searchParams.has('timeframe')?await timeframeHistory(s,{timeframe:url.searchParams.get('timeframe'),before:url.searchParams.get('before')??undefined,limit:url.searchParams.get('limit')??undefined}):chartHistory(s));
          if (req.method === 'GET' && sessionMatch[2]==='overview') {
            const {bars,metadata:dataset}=sessionData(s);
            return json(res,200,{session:s,snapshot:{dataset:{id:dataset.id,label:dataset.label,provider:dataset.provider},startTime:s.rangeStart??bars[s.startCursor??0].time+60,currentTime:bars[s.cursor].time+60,endTime:s.rangeEnd??bars.at(-1).time+60,floating:floating(s,bars[s.cursor])}});
          }
          if (req.method === 'GET') return json(res, 200, s);
          if (req.method === 'POST' && sessionMatch[2] === 'fork') {
            const dataset = getDataset(body.datasetId);
            const current = sessionData(s).bars[s.cursor].time;
            const sources=s.sourceDatasets?planSessionRange(datasetSummaries(),datasetInstrument(dataset).id,current,s.rangeEnd,dataset.id):null;
            const range=sources?{sourceDatasets:sources.map(d=>({id:d.id,hash:d.hash})),rangeStart:current,rangeEnd:s.rangeEnd}:{};
            const bars = sessionData({datasetId:dataset.id,...range}).bars;
            if (dataset.from > current || dataset.to <= current) throw new Error('Nový dataset nepokrývá aktuální okamžik.');
            let cursor = bars.findIndex(b => b.time >= current);
            if (cursor < 0 || bars[cursor].time !== current) throw new Error('Nový dataset nemá odpovídající minutu.');
            return json(res, 201, saveSession({ ...s, id: randomUUID(), name: `${s.name} · ${dataset.provider}`.slice(0,100),
              ...range,instrumentId:datasetInstrument(dataset).id,drawings:datasetInstrument(dataset).id===(s.instrumentId||'EURUSD')?(s.drawings||[]):[],datasetId: dataset.id, datasetHash: dataset.hash, cursor, startCursor: cursor, trades: [], notes: '', createdAt: new Date().toISOString() }));
          }
          if (req.method === 'POST' && sessionMatch[2] === 'command') {
            const bars = sessionData(s).bars;
            if (body.action === 'advance') advance(s, bars, s.replayTimeframe || '1m', body.steps ?? 1);
            else if(body.action==='goToSession')goToMarketSession(s,bars,body.market,body.settings);
            else if (body.action === 'timeframe') {
              if (!TIMEFRAMES.includes(body.timeframe)) throw new Error('Neplatný timeframe.');
              s.timeframe = body.timeframe;
            } else if (body.action === 'replayTimeframe') {
              if (!TIMEFRAMES.includes(body.timeframe)) throw new Error('Neplatný krok replaye.');
              s.replayTimeframe = body.timeframe;
            } else if (body.action === 'drawings') s.drawings = validateDrawings(body.drawings);
            else if (body.action === 'order') {
              if (s.cursor >= bars.length - 1) throw new Error('Session je na konci.');
              if (body.drawingId && !(s.drawings || []).some(d=>d.id===body.drawingId && d.kind==='position')) throw new Error('Vybraný nákres pozice ještě není uložený.');
              openTrade(s, bars[s.cursor], body, randomUUID());
            } else if (body.action === 'close') closeTrade(s, bars[s.cursor], body.tradeId);
            else if (body.action === 'cancel') cancelOrder(s,bars[s.cursor],body.tradeId);
            else if (body.action === 'breakeven') moveStopToBreakeven(s,bars[s.cursor],body.tradeId);
            else if (body.action === 'restoreStop') restoreStop(s,bars[s.cursor],body.tradeId);
            else if (body.action === 'notes') s.notes = String(body.notes || '').slice(0,10000);
            else if(body.action==='metadata') {
              const name=String(body.name??s.name).trim();
              if(!name||name.length>100)throw new Error('Název session musí mít 1 až 100 znaků.');
              s.name=name;s.description=String(body.description??s.description??'').slice(0,5000);
            }
            else throw new Error('Neznámá operace.');
            return json(res, 200, saveSession(s));
          }
        }
        return json(res, 404, { error: 'API nenalezeno.' });
      }
      if (!['GET', 'HEAD'].includes(req.method)) return json(res, 405, { error: 'Nepodporovaná metoda.' });
      if (vite) return vite.middlewares(req, res, () => json(res, 404, { error: 'Nenalezeno.' }));
      const root = resolve('dist');
      const asset = resolve(root, `.${decodeURIComponent(path)}`);
      if (asset !== root && !asset.startsWith(root + sep)) return json(res, 403, { error: 'Nepovolená cesta.' });
      let contents, file = asset;
      try { contents = await readFile(file); } catch {
        if (extname(path)) return json(res, 404, { error: 'Soubor nenalezen.' });
        file = resolve(root, 'index.html'); contents = await readFile(file);
      }
      const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' };
      res.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream', 'X-Content-Type-Options': 'nosniff' });
      res.end(req.method === 'HEAD' ? undefined : contents);
    } catch (error) {
      if (!res.headersSent) json(res, error.status||400, { error: error.message });
      else res.end();
    }
  });
  // Caddy keeps idle upstream connections open much longer than Node's default 5 s keep-alive;
  // when Node closes one just as Caddy reuses it, the request fails with 502 ("Unexpected end of JSON input").
  server.keepAliveTimeout=75000;server.headersTimeout=76000;
  return { server, close: async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); await stopAggregateWorker(); await vite?.close(); } };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const app = await createApp({ dev: process.argv.includes('--dev') });
  const port = Number(process.env.PORT || 4173);
  app.server.listen(port, '127.0.0.1', () => console.log(`TradeReplay ready: http://127.0.0.1:${port} · svíčky: ${marketRoot ?? dataRoot}`));
  // Precompute chart history candles in the background worker (skips files already cached on disk).
  setTimeout(()=>console.log(`Chart history cache: warming ${warmAggregates()} file/timeframe pairs in the background`),5000).unref();
  process.on('SIGINT', async () => { await app.close(); process.exit(0); });
}
