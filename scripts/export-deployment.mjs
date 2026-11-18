import {DatabaseSync,backup} from 'node:sqlite';
import {mkdir,cp,link,copyFile,writeFile,stat} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';

const root=resolve(fileURLToPath(new URL('..',import.meta.url))),source=resolve(process.env.TRADE_REPLAY_DATA_DIR||join(root,'data'));
const output=join(root,'data','deployment-exports',new Date().toISOString().replace(/[:.]/g,'-'));
await mkdir(join(output,'data','datasets'),{recursive:true});
const live=new DatabaseSync(join(source,'tradereplay.sqlite'),{readOnly:true});
try{await backup(live,join(output,'data','tradereplay.sqlite'));}finally{live.close();}
const snapshot=new DatabaseSync(join(output,'data','tradereplay.sqlite'));
const datasets=snapshot.prepare('SELECT id,metadata FROM datasets').all();
if(snapshot.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='login_sessions'").get())snapshot.exec('DELETE FROM login_sessions');
snapshot.close();
let bytes=0;
for(const row of datasets){
  if(!/^[a-zA-Z0-9-]+$/.test(row.id))throw new Error('Neplatný identifikátor datasetu.');
  const from=join(source,'datasets',row.id+'.json'),to=join(output,'data','datasets',row.id+'.json');
  try{await link(from,to);}catch(error){if(!['EXDEV','EPERM','EACCES','ENOTSUP'].includes(error.code))throw error;await copyFile(from,to);}
  bytes+=(await stat(to)).size;
}
for(const path of ['src','server','scripts','public','deploy','Dockerfile','.dockerignore','compose.yaml','package.json','package-lock.json','index.html'])await cp(join(root,path),join(output,path),{recursive:true});
const manifest={createdAt:new Date().toISOString(),datasets:datasets.length,bytes,files:datasets.map(row=>({id:row.id,hash:JSON.parse(row.metadata).hash})),notes:'SQLite snapshot + immutable datasets; excludes raw cache and QA data. Existing login tokens removed from export. Local sessions keep their original ownership.'};
await writeFile(join(output,'manifest.json'),JSON.stringify(manifest,null,2));
console.log(JSON.stringify({output,datasets:datasets.length,bytes}));
