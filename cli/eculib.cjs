#!/usr/bin/env node
"use strict";

const fs=require("node:fs");
const path=require("node:path");
const {spawn}=require("node:child_process");
const {readFile,writeNew}=require("./io.cjs");
const {previewLog,compareLogs}=require("./logs.cjs");
const {Store,defaultLibrary,display,review,family,types,ext,id,stamp,cleanName,maxFamily,reviews}=require("./library-store.cjs");

const commands={
  capabilities:"",list:"",show:"<file-id>",find:"<query> [status]",compatibility:"<file-id>",
  "add-stock":"<binary>","add-revision":"<stock-id> <binary> [source-id]",
  "save-revision":"<source-id> <binary> <details.json>",update:"<file-id> <details.json>",
  "attach-pack":"<stock-id> <pack>","export-pack":"<file-id> <output>",
  "attach-log":"<file-id> <log>","read-log":"<file-id> <log-id>","export-log":"<file-id> <log-id> <output>",
  "compare-logs":"<file-id> <log-id> <file-id> <log-id> [x y]",
  export:"<file-id> <output>","export-family":"<stock-id> <archive>",
  "import-family":"<archive>",report:"<file-id>","export-report":"<file-id> <output>",
  handoff:"<file-id> <directory> [log-id]",launch:"<file-id> <Mapbench.app> [log-id]"
};
const usage=()=>["ECU File Library CLI",...Object.entries(commands).map(([name,args])=>`  eculib [--portable] [--library DIRECTORY] ${name} ${args}`.trimEnd())].join("\n");
const mutations=new Set(["add-stock","add-revision","save-revision","update","attach-pack","attach-log","import-family"]);

async function details(file) {
  const values=JSON.parse(await readFile(file,1024*1024));
  const fields=["name","notes","vehicle","ecu","software","review","report"];
  if (!values || typeof values!=="object" || Array.isArray(values) ||
      fields.some(key=>values[key]!=null && typeof values[key]!=="string")) throw Error("Invalid file details JSON.");
  return values;
}

async function execute(store,command,args) {
  function count(min,max=min) {
    if (args.length<min || args.length>max) throw Error("Incorrect argument count. Run eculib --help.");
  }
  const file=index=>store.file(args[index]);
  const log=(owner,index)=>store.log(owner,args[index]);
  const pack=owner=>{
    const value=store.packFor(owner);
    if (!value) throw Error("This family has no map pack.");
    return value;
  };
  switch (command) {
    case "list": count(0);return store.files.map(display);
    case "show": count(1);return store.detail(file(0));
    case "find": {
      count(1,2);
      const [query,status]=args;
      if (status && !reviews.includes(status)) throw Error("Unknown review status.");
      const text=query.toLocaleLowerCase();
      return store.files.filter(item=>{
        if (status && review(item)!==status) return false;
        const stock=store.file(family(item));
        return [item.name,item.filename,item.notes,stock.vehicle,stock.ecu,stock.software]
          .some(value=>String(value ?? "").toLocaleLowerCase().includes(text));
      }).map(item=>store.detail(item));
    }
    case "compatibility": {
      count(1);
      const item=file(0), stock=store.file(family(item)), recordedSoftware=stock.software?.trim() || undefined;
      const softwareTextFound=recordedSoftware ? (await readFile(store.filePath(item),maxFamily)).includes(Buffer.from(recordedSoftware)) : undefined;
      return {sizeMatchesStock:item.byteCount===stock.byteCount,mapPack:store.packFor(item)?.filename,recordedSoftware,softwareTextFound};
    }
    case "add-stock": count(1);return [await store.add(args[0])];
    case "add-revision": count(2,3);return [await store.add(args[1],file(0),args.length===3 ? file(2) : undefined)];
    case "save-revision": {
      count(3);
      const source=file(0), values=await details(args[2]);
      if (!values.name?.trim()) throw Error("Enter a revision name.");
      if (values.review && values.review!=="Draft") throw Error("New revisions start as Draft. Use update to review them.");
      return [await store.add(args[1],store.file(family(source)),source,values)];
    }
    case "update": {
      count(2);
      const entry=file(0), values=await details(args[1]);
      if (values.name?.trim()==="" || values.name?.length>120 || values.notes?.length>4000) throw Error("Invalid name or notes.");
      if (entry.parentID && ["vehicle","ecu","software"].some(key=>values[key]!=null)) {
        throw Error("Update vehicle, ECU, and software on the stock family.");
      }
      if (values.review!=null && (!entry.parentID || !reviews.slice(1).includes(values.review))) throw Error("Invalid review status for this file.");
      for (const key of ["name","notes","vehicle","ecu","software","review"]) {
        if (values[key]!=null) entry[key]=key==="name" ? values[key].trim() : values[key];
      }
      return store.detail(entry);
    }
    case "attach-pack": {
      count(2);
      const stock=file(0), filename=path.basename(args[1]);
      if (stock.parentID) throw Error("Attach map packs to the stock family.");
      if (!cleanName(filename) || !types.has(ext(filename))) throw Error("Unsupported map pack.");
      return store.attachPack(stock,args[1],filename);
    }
    case "export-pack": count(2);return writeNew(args[1],await readFile(store.packPath(pack(file(0))),maxFamily));
    case "attach-log": {
      count(2);
      const owner=file(0), filename=path.basename(args[1]), bytes=await readFile(args[1],maxFamily);
      if (!cleanName(filename)) throw Error("Invalid log filename.");
      const log={id:id(),filename,byteCount:bytes.length,importedAt:stamp()};
      await store.store(store.logPath(log),bytes);
      store.logs.set(owner.id,[...store.logsFor(owner),log]);
      return [display(log)];
    }
    case "read-log": {
      count(2);
      const item=log(file(0),1);
      return previewLog(store.logPath(item),item.filename);
    }
    case "export-log": count(3);return writeNew(args[2],await readFile(store.logPath(log(file(0),1)),maxFamily));
    case "compare-logs": {
      count(4,6);
      if (args.length===5) throw Error("Choose both the horizontal channel and signal.");
      const a=file(0), b=file(2), one=log(a,1), two=log(b,3);
      if (family(a)!==family(b) || one.id===two.id) throw Error("Choose two different logs from the same stock family.");
      return compareLogs(await previewLog(store.logPath(one),one.filename),
        await previewLog(store.logPath(two),two.filename),args[4],args[5]);
    }
    case "export": count(2);return writeNew(args[1],await readFile(store.filePath(file(0)),maxFamily));
    case "export-family": count(2);return store.exportFamily(file(0),args[1]);
    case "import-family": count(1);return store.importFamily(args[0]);
    case "report":
    case "export-report": {
      count(command==="report" ? 1 : 2);
      const {report}=file(0);
      if (!report) throw Error("No revision report is attached to this file.");
      return command==="report" ? {report} : writeNew(args[1],report);
    }
    case "handoff": count(2,3);return store.handoff(file(0),args[1],args.length===3 ? log(file(0),2) : undefined);
    case "launch": throw Error("Opening the local macOS app requires the native eculib. For automation, use handoff and mapbench run.");
    default: throw Error("Unknown command. Run eculib --help.");
  }
}

async function main(args) {
  const portable=args[0]==="--portable";
  if (portable) args.shift();
  const native=process.platform==="darwin" && process.arch==="arm64" && !portable &&
    [process.env.ECULIB_NATIVE,path.resolve(__dirname,"../macos/eculib"),path.resolve(__dirname,"../dist/ecu-library/eculib")]
      .find(file=>file && fs.existsSync(file));
  if (native) {
    return new Promise((resolve,reject)=>{
      const child=spawn(native,args,{stdio:"inherit"});
      child.on("error",reject);
      child.on("exit",(code,signal)=>{process.exitCode=code ?? (signal ? 1 : 0);resolve();});
    });
  }
  let root;
  if (args[0]==="--library") {
    if (args.length<2 || !args[1]) throw Error("Specify the library directory.");
    root=args[1];
    args.splice(0,2);
  }
  const command=args.shift();
  if (!command || command==="--help" || command==="help") {console.log(usage());return;}
  if (!Object.hasOwn(commands,command)) throw Error("Unknown command. Run eculib --help.");
  root ??= defaultLibrary();
  if (command==="capabilities") {
    if (args.length) throw Error("Run eculib capabilities without arguments.");
    console.log(JSON.stringify({commands:Object.keys(commands).filter(name=>name!=="launch"),reviewStatuses:reviews,
      backend:"portable",platform:process.platform,defaultLibrary:root}));
    return;
  }
  console.log(JSON.stringify(await runPortable(command,args,root)));
}

async function runPortable(command,args,root=defaultLibrary()) {
  const store=new Store(root);
  if (mutations.has(command)) return store.mutate(()=>execute(store,command,args));
  await store.load();
  return execute(store,command,args);
}

module.exports={runPortable};
if (require.main===module) main(process.argv.slice(2)).catch(error=>{
  console.error(JSON.stringify({error:error.message,code:error.code || "ECULIB_ERROR"}));
  process.exitCode=1;
});
