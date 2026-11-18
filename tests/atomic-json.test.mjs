import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawn} from 'node:child_process';

test('Windows transient read lock retries atomic replacement without losing existing data',{skip:process.platform!=='win32'},async()=>{
  const temp=await mkdtemp(join(tmpdir(),'tradereplay-atomic-'));process.env.TRADE_REPLAY_DATA_DIR=temp;
  const {atomicJson}=await import('../server/importer.mjs'),{db}=await import('../server/store.mjs');
  const path=join(temp,'status.json');await writeFile(path,'{"value":"old"}');
  const escaped=path.replaceAll("'","''");
  const child=spawn('powershell.exe',['-NoProfile','-NonInteractive','-Command',`$stream=[System.IO.File]::Open('${escaped}',[System.IO.FileMode]::Open,[System.IO.FileAccess]::Read,[System.IO.FileShare]::Read);Write-Output 'locked';Start-Sleep -Milliseconds 700;$stream.Dispose()`],{windowsHide:true});
  const exited=new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',code=>code===0?resolve():reject(new Error('Testovací čtečka skončila chybou.')));});
  try{
    await new Promise((resolve,reject)=>{child.stdout.on('data',chunk=>{if(String(chunk).includes('locked'))resolve();});child.once('error',reject);child.once('exit',code=>{if(code)reject(new Error('Nelze získat testovací zámek.'));});});
    await atomicJson(path,{value:'new'});await exited;
    assert.deepEqual(JSON.parse(await readFile(path,'utf8')),{value:'new'});
  }finally{child.kill();db.close();await rm(temp,{recursive:true,force:true});}
});
