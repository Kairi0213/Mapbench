"use strict";

const fs=require("node:fs/promises");
const {readFileSync,constants}=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {createHash,randomUUID}=require("node:crypto");
const {readFile,writeNew,writeIndex}=require("./io.cjs");
const {previewLog}=require("./logs.cjs");

const maxFamily=128*1024*1024;
const maxInput=64*1024*1024;
const types=new Set([".kp",".xdf",".xml",".a2l",".dam",".damos",".json"]);
const reviews=["Stock","Draft","Tested","Archived"];
const epoch=978307200;
const stamp=()=>Date.now()/1000-epoch;
const id=()=>randomUUID().toUpperCase();
const validID=value=>typeof value==="string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
const hash=bytes=>createHash("sha256").update(bytes).digest("hex");
const cleanName=value=>typeof value==="string" && value.trim() && !/[\\/\x00-\x1f]/.test(value) && value!=="." && value!=="..";
const ext=name=>path.extname(name).toLowerCase();

function standardLibrary() {
  const home=process.platform==="win32" ? process.env.LOCALAPPDATA || path.join(os.homedir(),"AppData","Local") :
    process.env.XDG_DATA_HOME || path.join(os.homedir(),".local","share");
  return path.resolve(home,"ecu-file-library-portable");
}
function locationFile() {return standardLibrary()+".location.json";}

function defaultLibrary() {
  let data;
  try {data=readFileSync(locationFile(),"utf8");}
  catch (error) {
    if (error.code==="ENOENT") return standardLibrary();
    throw error;
  }
  const {folder}=JSON.parse(data);
  if (typeof folder!=="string" || !path.isAbsolute(folder)) throw Error("Invalid ECU File Library folder preference.");
  return folder;
}

async function setLibraryLocation(folder) {
  if (folder===null) {
    await fs.rm(locationFile(),{force:true});
    return standardLibrary();
  }
  const selected=await fs.realpath(folder);
  const items=await fs.readdir(selected);
  await fs.access(selected,constants.W_OK);
  const store=new Store(selected);
  if (items.includes("Library.json")) await store.load();
  else if (items.some(item=>!["Files",".portable-library-v1"].includes(item)) ||
      (items.includes("Files") && (await fs.readdir(path.join(selected,"Files"))).length)) {
    throw Error("Choose an existing ECU File Library folder or an empty folder.");
  }
  await fs.mkdir(path.dirname(locationFile()),{recursive:true,mode:0o700});
  await writeIndex(locationFile(),JSON.stringify({folder:selected}));
  return selected;
}

function encodeEntries(map) {return [...map.entries()].flat();}
function readEntries(array) {
  if (!Array.isArray(array) || array.length%2) throw Error("Invalid library index.");
  const result=new Map();
  for (let i=0;i<array.length;i+=2) {
    if (!validID(array[i]) || result.has(array[i])) throw Error("Invalid library index.");
    result.set(array[i],array[i+1]);
  }
  return result;
}
function validDate(value) {return Number.isFinite(value) && Math.abs((value+epoch)*1000)<=8.64e15;}
function validEntry(file) {
  return file && validID(file.id) && (file.parentID==null || validID(file.parentID)) &&
    (file.sourceID==null || validID(file.sourceID)) && cleanName(file.filename) &&
    typeof file.name==="string" && file.name.trim() && typeof file.notes==="string" &&
    ["vehicle","ecu","software","report"].every(key=>file[key]==null || typeof file[key]==="string") &&
    validDate(file.importedAt) && Number.isSafeInteger(file.byteCount) && file.byteCount>0 &&
    /^[0-9a-f]{64}$/.test(file.sha256) && (file.review==null || reviews.slice(1).includes(file.review));
}
function validLog(log) {
  return log && validID(log.id) && cleanName(log.filename) && validDate(log.importedAt) &&
    Number.isSafeInteger(log.byteCount) && log.byteCount>0;
}
function requireStock(items,stock) {
  if (stock.parentID!=null || !items.every(file=>file.id===stock.id || file.parentID===stock.id)) {
    throw Error("Invalid stock family.");
  }
  const byID=new Map(items.map(file=>[file.id,file]));
  if (byID.size!==items.length) throw Error("Duplicate file IDs in the archive.");
  const visited=new Set();
  for (const file of items) {
    const active=new Set();
    let next=file;
    while (next && !visited.has(next.id)) {
      if (active.has(next.id)) throw Error("The stock family contains a source cycle.");
      active.add(next.id);
      if (!next.sourceID) break;
      next=byID.get(next.sourceID);
      if (!next) throw Error("The revision source is outside the stock family.");
    }
    for (const member of active) visited.add(member);
  }
}
function unpackBytes(value) {
  if (typeof value!=="string" || !value.length) throw Error("An archive file is empty.");
  const bytes=Buffer.from(value,"base64");
  if (bytes.toString("base64")!==value) throw Error("Invalid archive encoding.");
  return bytes;
}
function review(file) {return file.parentID==null ? "Stock" : file.review || "Draft";}
function family(file) {return file.parentID || file.id;}
function display(file) {
  const date=new Date((file.importedAt+epoch)*1000);
  return {...file,importedAt:date.toISOString().replace(/\.\d{3}Z$/,"Z")};
}

class Store {
  constructor(folder) {
    this.root=path.resolve(folder);
    this.index=path.join(this.root,"Library.json");
    this.marker=path.join(this.root,".portable-library-v1");
    this.files=[];
    this.packs=new Map();
    this.logs=new Map();
    this.created=[];
    this.retired=[];
  }

  async load() {
    const data=await fs.readFile(this.index).catch(error=>{if(error.code!=="ENOENT") throw error;});
    if (!data) return;
    if (!(await fs.stat(this.marker).catch(()=>null))?.isFile()) {
      throw Error("This directory belongs to a different Library implementation. Use a separate directory and transfer an .ecufamily archive.");
    }
    const index=JSON.parse(data);
    if (index.version!==1 || !Array.isArray(index.files) || !index.files.every(validEntry)) throw Error("Invalid library index.");
    this.files=index.files;
    this.packs=readEntries(index.mapPacks || []);
    this.logs=readEntries(index.logs || []);
    for (const pack of this.packs.values()) {
      if (!pack || !validID(pack.id) || !cleanName(pack.filename) || !types.has(ext(pack.filename))) {
        throw Error("Invalid map pack in library index.");
      }
    }
    for (const logs of this.logs.values()) {
      if (!Array.isArray(logs) || !logs.every(validLog)) throw Error("Invalid log in library index.");
    }
  }

  async mutate(operation) {
    await fs.mkdir(this.root,{recursive:true,mode:0o700});
    const lock=path.join(this.root,".write-lock");
    try {await fs.mkdir(lock,{mode:0o700});}
    catch (error) {
      if (error.code==="EEXIST") throw Error("Another process is writing this library. Retry when it finishes.");
      throw error;
    }
    try {
      await this.load();
      await fs.mkdir(path.join(this.root,"Files"),{recursive:true,mode:0o700});
      await fs.writeFile(this.marker,"portable-library-v1\n",{flag:"wx",mode:0o600}).catch(error=>{if (error.code!=="EEXIST") throw error;});
      const result=await operation();
      await writeIndex(this.index,JSON.stringify({version:1,files:this.files,mapPacks:encodeEntries(this.packs),logs:encodeEntries(this.logs)}));
      await Promise.all(this.retired.map(file=>fs.unlink(file).catch(()=>{})));
      return result;
    } catch (error) {
      await Promise.all(this.created.map(file=>fs.unlink(file).catch(()=>{})));
      throw error;
    } finally {await fs.rmdir(lock);}
  }

  file(key) {
    const file=this.files.find(item=>item.id.toUpperCase()===String(key).toUpperCase());
    if (!file) throw Error("Unknown library file: "+key);
    return file;
  }
  object(name) {return path.join(this.root,"Files",name);}
  filePath(file) {return this.object(file.id);}
  packPath(pack) {return this.object(pack.id+ext(pack.filename));}
  logPath(log) {return this.object("log-"+log.id);}
  logsFor(file) {return this.logs.get(file.id) || [];}
  packFor(file) {return this.packs.get(family(file));}
  log(file,key) {
    const log=this.logsFor(file).find(item=>item.id.toUpperCase()===String(key).toUpperCase());
    if (!log) throw Error("Log does not belong to this file.");
    return log;
  }
  detail(file) {
    return {file:display(file),familyID:family(file),reviewStatus:review(file),mapPack:this.packFor(file),
      logs:this.logsFor(file).map(display),duplicates:this.files.filter(other=>other.id!==file.id && other.sha256===file.sha256).map(other=>other.id)};
  }
  async store(destination,bytes) {
    if (!bytes.length) throw Error("Empty files cannot be imported.");
    const handle=await fs.open(destination,"wx",0o600);
    this.created.push(destination);
    try {await handle.writeFile(bytes);}
    finally {await handle.close();}
  }
  async add(input,stock,source,details={}) {
    if (stock?.parentID || (source && (!stock || family(source)!==stock.id))) throw Error("Choose a source in the same stock family.");
    const bytes=await readFile(input,maxInput);
    const filename=path.basename(input);
    const name=details.name===undefined ? path.parse(filename).name : details.name.trim();
    if (!name || name.length>120 || (details.notes?.length ?? 0)>4000 ||
        Buffer.byteLength(details.report || "")>256*1024) throw Error("Invalid revision name, notes, or report length.");
    const file={id:id(),parentID:stock?.id,sourceID:source?.id,filename,importedAt:stamp(),byteCount:bytes.length,
      sha256:hash(bytes),name,notes:details.notes || "",report:details.report,review:stock ? "Draft" : undefined};
    if (!validEntry(file)) throw Error("Invalid file name or metadata.");
    await this.store(this.filePath(file),bytes);
    this.files.push(file);
    return display(file);
  }

  async attachPack(stock,input,filename) {
    const previous=this.packFor(stock), pack={id:id(),filename};
    await this.store(this.packPath(pack),await readFile(input,maxFamily));
    this.packs.set(stock.id,pack);
    if (previous) this.retired.push(this.packPath(previous));
    return this.detail(stock);
  }

  async exportFamily(stock,output) {
    if (stock.parentID) throw Error("Select the stock file as the family root.");
    let remaining=maxFamily;
    const capture=async file=>{
      const bytes=await readFile(file,remaining);
      remaining-=bytes.length;
      return bytes.toString("base64");
    };
    const items=[];
    for (const file of [stock,...this.files.filter(item=>item.parentID===stock.id)]) {
      const logs=[];
      for (const log of this.logsFor(file)) logs.push({log,bytes:await capture(this.logPath(log))});
      items.push({file,bytes:await capture(this.filePath(file)),logs});
    }
    const pack=this.packFor(stock);
    return writeNew(output,JSON.stringify({format:"mapbench-ecu-family-1",items,
      pack:pack ? {filename:pack.filename,bytes:await capture(this.packPath(pack))} : undefined}));
  }

  async importFamily(input) {
    const archive=JSON.parse(await readFile(input,maxFamily*1.5));
    const items=archive?.items;
    if (archive?.format!=="mapbench-ecu-family-1" || !Array.isArray(items) || !items.length ||
        !items.every(item=>validEntry(item?.file) && Array.isArray(item.logs))) throw Error("Invalid .ecufamily archive.");
    requireStock(items.map(item=>item.file),items[0].file);
    const ids=new Map(items.map(({file})=>[file.id,id()]));
    const stockID=ids.get(items[0].file.id);
    let remaining=maxFamily;
    const save=async (target,base64,verify)=>{
      const bytes=unpackBytes(base64);
      if (bytes.length>remaining) throw Error("Family archive exceeds 128 MiB of file data.");
      if (verify && !verify(bytes)) throw Error("Family archive contains inconsistent file data.");
      remaining-=bytes.length;
      await this.store(target,bytes);
      return bytes.length;
    };
    for (const [index,item] of items.entries()) {
      const original=item.file, file={...original,id:ids.get(original.id),
        sourceID:original.sourceID ? ids.get(original.sourceID) : undefined,parentID:index ? stockID : undefined};
      await save(this.filePath(file),item.bytes,bytes=>bytes.length===file.byteCount && hash(bytes)===file.sha256);
      const logs=[];
      for (const row of item.logs) {
        if (!validLog(row?.log)) throw Error("Invalid log in the family archive.");
        const log={...row.log,id:id()};
        log.byteCount=await save(this.logPath(log),row.bytes,bytes=>bytes.length===log.byteCount);
        logs.push(log);
      }
      if (logs.length) this.logs.set(file.id,logs);
      this.files.push(file);
    }
    if (archive.pack) {
      if (!cleanName(archive.pack.filename) || !types.has(ext(archive.pack.filename))) throw Error("Unsupported archive map pack.");
      const pack={id:id(),filename:archive.pack.filename};
      await save(this.packPath(pack),archive.pack.bytes);
      this.packs.set(stockID,pack);
    }
    return this.detail(this.file(stockID));
  }

  async handoff(file,directory,log) {
    const base=path.join(path.resolve(directory),id());
    const stock=this.file(family(file)), source=file.sourceID ? this.file(file.sourceID) : null, pack=this.packFor(file);
    const manifest={format:"mapbench-ecu-library-1",binaryPath:this.filePath(file),binaryName:file.filename,
      familyID:stock.id,fileID:file.id,review:review(file),stockPath:this.filePath(stock),
      stockSize:String(stock.byteCount),software:stock.software || "",sourcePath:source && this.filePath(source),
      sourceName:source?.name,packPath:pack && this.packPath(pack),packName:pack?.filename,logName:log?.filename};
    await fs.mkdir(directory,{recursive:true});
    const sidecar=base+".log.json";
    if (log) {
      const preview=await previewLog(this.logPath(log),log.filename);
      if (preview.rows.length<2) throw Error("Choose a delimited log with a header and data rows.");
      const data=JSON.stringify(preview.rows);
      if (Buffer.byteLength(data)>8*1024*1024) throw Error("Log preview exceeds its transfer limit.");
      await writeNew(sidecar,data);
    }
    try {return await writeNew(base+".mblibrary",JSON.stringify(manifest));}
    catch (error) {
      if (log) await fs.unlink(sidecar).catch(()=>{});
      throw error;
    }
  }
}

module.exports={Store,defaultLibrary,standardLibrary,setLibraryLocation,display,review,family,types,ext,id,stamp,cleanName,maxFamily,reviews};
