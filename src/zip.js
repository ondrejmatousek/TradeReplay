// Minimal ZIP writer (STORE, no compression). PNG images are already compressed,
// so storing keeps the code small and needs no extra dependency.
const CRC_TABLE=(()=>{
  const table=new Uint32Array(256);
  for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;table[n]=c>>>0;}
  return table;
})();

export function crc32(bytes){
  let c=0xffffffff;
  for(let i=0;i<bytes.length;i++)c=CRC_TABLE[(c^bytes[i])&0xff]^(c>>>8);
  return (c^0xffffffff)>>>0;
}

function dosDateTime(date){
  const time=(date.getHours()<<11)|(date.getMinutes()<<5)|Math.floor(date.getSeconds()/2);
  const day=((Math.max(1980,date.getFullYear())-1980)<<9)|((date.getMonth()+1)<<5)|date.getDate();
  return {time,day};
}

/**
 * @param {{name:string,data:Uint8Array|string}[]} files
 * @returns {Uint8Array} ZIP archive bytes
 */
export function createZip(files,date=new Date()){
  const encoder=new TextEncoder(),{time,day}=dosDateTime(date);
  const names=new Set(),locals=[],centrals=[];let offset=0;
  for(const file of files){
    const name=String(file.name).replace(/\\/g,'/');
    if(!name||name.startsWith('/')||name.split('/').includes('..'))throw new Error(`Neplatný název souboru v ZIP: ${name}`);
    if(names.has(name))throw new Error(`Duplicitní soubor v ZIP: ${name}`);
    names.add(name);
    const nameBytes=encoder.encode(name),data=typeof file.data==='string'?encoder.encode(file.data):file.data;
    if(data.length>0xfffffffe||offset>0xfffffffe)throw new Error('Export je příliš velký pro ZIP.');
    const crc=crc32(data);
    const local=new Uint8Array(30+nameBytes.length),lv=new DataView(local.buffer);
    lv.setUint32(0,0x04034b50,true);lv.setUint16(4,20,true);lv.setUint16(6,0x0800,true);lv.setUint16(8,0,true);
    lv.setUint16(10,time,true);lv.setUint16(12,day,true);lv.setUint32(14,crc,true);
    lv.setUint32(18,data.length,true);lv.setUint32(22,data.length,true);lv.setUint16(26,nameBytes.length,true);lv.setUint16(28,0,true);
    local.set(nameBytes,30);
    const central=new Uint8Array(46+nameBytes.length),cv=new DataView(central.buffer);
    cv.setUint32(0,0x02014b50,true);cv.setUint16(4,20,true);cv.setUint16(6,20,true);cv.setUint16(8,0x0800,true);cv.setUint16(10,0,true);
    cv.setUint16(12,time,true);cv.setUint16(14,day,true);cv.setUint32(16,crc,true);
    cv.setUint32(20,data.length,true);cv.setUint32(24,data.length,true);cv.setUint16(28,nameBytes.length,true);
    cv.setUint32(42,offset,true);central.set(nameBytes,46);
    locals.push(local,data);centrals.push(central);
    offset+=local.length+data.length;
  }
  if(files.length>0xffff)throw new Error('Export obsahuje příliš mnoho souborů.');
  const centralSize=centrals.reduce((sum,c)=>sum+c.length,0);
  const end=new Uint8Array(22),ev=new DataView(end.buffer);
  ev.setUint32(0,0x06054b50,true);ev.setUint16(8,files.length,true);ev.setUint16(10,files.length,true);
  ev.setUint32(12,centralSize,true);ev.setUint32(16,offset,true);
  const out=new Uint8Array(offset+centralSize+22);let at=0;
  for(const part of [...locals,...centrals,end]){out.set(part,at);at+=part.length;}
  return out;
}
