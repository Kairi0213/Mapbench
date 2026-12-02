"use strict";

const fs=require("node:fs/promises");
const path=require("node:path");
const byteLimit=1024*1024, rowLimit=5000;

function parse(text,separator,limit) {
  const rows=[];
  let row=[], field="", quoted=false;
  for (let i=0;i<text.length && rows.length<limit;i++) {
    const char=text[i];
    if (quoted) {
      if (char==='"' && text[i+1]==='"') {field+='"';i++;}
      else if (char==='"') quoted=false;
      else field+=char;
    } else if (char==='"' && !field) quoted=true;
    else if (char===separator) {row.push(field);field="";}
    else if (char==="\r" || char==="\n") {
      if (char==="\r" && text[i+1]==="\n") i++;
      if (row.length || field) rows.push([...row,field]);
      row=[];field="";
    } else field+=char;
  }
  if (rows.length<limit && (row.length || field)) rows.push([...row,field]);
  return rows;
}

async function previewLog(file,filename) {
  const handle=await fs.open(file,"r");
  let bytes;
  try {
    const buffer=Buffer.alloc(byteLimit+1);
    let offset=0;
    while (offset<buffer.length) {
      const {bytesRead}=await handle.read(buffer,offset,buffer.length-offset,offset);
      if (!bytesRead) break;
      offset+=bytesRead;
    }
    bytes=buffer.subarray(0,offset);
  } finally {await handle.close();}
  const limitedBytes=bytes.length>byteLimit;
  bytes=bytes.subarray(0,byteLimit);
  const twoByte=bytes[0]===0xff && bytes[1]===0xfe ? "utf-16le" :
    bytes[0]===0xfe && bytes[1]===0xff ? "utf-16be" : "";
  let text;
  if (twoByte) text=new TextDecoder(twoByte,{fatal:true}).decode(bytes.subarray(0,bytes.length-bytes.length%2));
  else {
    if (bytes.includes(0)) throw Error("This log uses a binary format. Export it for a compatible viewer.");
    for (let trim=0;trim<=(limitedBytes ? 3 : 0);trim++) {
      try { text=new TextDecoder("utf-8",{fatal:true}).decode(bytes.subarray(0,bytes.length-trim)); break; }
      catch { /* Try a complete prefix or a legacy text encoding. */ }
    }
    text??=new TextDecoder("windows-1252").decode(bytes);
  }
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(text.slice(0,4096))) throw Error("This log is not readable text.");
  const ext=path.extname(filename).toLowerCase();
  let selected, score=0;
  for (const delimiter of ext===".tsv" ? ["\t"] : ["\t",",",";"]) {
    const widths=parse(text,delimiter,6).map(row=>row.length).filter(width=>width>1);
    const matches=widths.filter(width=>width===widths[0]).length;
    if (matches>score) {selected=delimiter;score=matches;}
  }
  const parsed=selected && (score>=2 || ext===".csv" || ext===".tsv") ? parse(text,selected,rowLimit+1) : [];
  return {text,rows:parsed.slice(0,rowLimit),limited:limitedBytes || parsed.length>rowLimit};
}

function numeric(value) {
  const raw=String(value ?? "").trim().replace(",",".");
  return /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(raw) ? Number(raw) : NaN;
}
function numericChannels(rows) {
  const headers=(rows[0] || []).map(header=>header.trim());
  const occurrences=new Map(), samples=new Set();
  for (const header of headers) {
    const key=header.toLowerCase();
    occurrences.set(key,(occurrences.get(key) || 0)+1);
  }
  for (let r=1;r<rows.length;r++) {
    for (const [column,value] of rows[r].entries()) if (Number.isFinite(numeric(value))) samples.add(column);
  }
  return headers.filter((header,index)=>header && occurrences.get(header.toLowerCase())===1 && samples.has(index));
}
function compareLogs(a,b,x,y) {
  const other=new Set(numericChannels(b.rows).map(value=>value.toLowerCase()));
  const common=numericChannels(a.rows).filter(value=>other.has(value.toLowerCase()));
  if (x===undefined) return {channels:common};
  const valid=value=>common.some(name=>name.toLowerCase()===String(value).toLowerCase());
  if (!valid(x) || !valid(y) || x.toLowerCase()===y.toLowerCase()) throw Error("Choose two distinct shared numeric channels.");
  function points({rows}) {
    const column=key=>rows[0].findIndex(name=>name.trim().toLowerCase()===key.toLowerCase());
    const xi=column(x), yi=column(y);
    const samples=rows.slice(1).map(row=>[numeric(row[xi]),numeric(row[yi])]).filter(point=>point.every(Number.isFinite));
    const start=/time/i.test(x) ? samples[0]?.[0] ?? 0 : 0;
    return samples.map(([a,b])=>[a-start,b]).filter(point=>point.every(Number.isFinite));
  }
  return {x,y,before:points(a),after:points(b),limited:a.limited || b.limited};
}

module.exports={previewLog,compareLogs};
