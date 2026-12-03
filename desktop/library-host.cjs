"use strict";

const {dialog}=require("electron");
const fs=require("node:fs/promises");
const os=require("node:os");
const path=require("node:path");
const {runPortable}=require("../cli/eculib.cjs");
const {Store,family,review}=require("../cli/library-store.cjs");
const {previewLog}=require("../cli/logs.cjs");

const filters={
  binary:{name:"ECU binary",extensions:["*"]},
  pack:{name:"Map definitions",extensions:["kp","json","xml","xdf","a2l","dam","damos"]},
  log:{name:"Log files",extensions:["csv","tsv","log","txt"]},
  archive:{name:"ECU family archive",extensions:["ecufamily"]},
  report:{name:"Text report",extensions:["txt"]}
};

async function pick(win,title,kind) {
  const result=await dialog.showOpenDialog(win,{title,properties:["openFile"],filters:[filters[kind],{name:"All files",extensions:["*"]}]});
  return result.canceled ? null : result.filePaths[0];
}

async function save(win,title,name,kind) {
  const result=await dialog.showSaveDialog(win,{title,defaultPath:path.basename(name),filters:[filters[kind]]});
  return result.canceled ? null : result.filePath;
}

async function withTemporary(operation) {
  const folder=await fs.mkdtemp(path.join(os.tmpdir(),"mapbench-desktop-"));
  try {return await operation(folder);}
  finally {await fs.rm(folder,{recursive:true,force:true});}
}

async function libraryLink(id,logID,libraryRoot) {
  const store=new Store(libraryRoot);
  await store.load();
  const file=store.file(id), stock=store.file(family(file));
  const source=file.sourceID ? store.file(file.sourceID) : null, pack=store.packFor(file);
  const log=logID ? store.log(file,logID) : null;
  let overlay;
  if (log) {
    const preview=await previewLog(store.logPath(log),log.filename);
    if (preview.rows.length<2) throw Error("Choose a delimited log with a header and data rows.");
    if (Buffer.byteLength(JSON.stringify(preview.rows))>8*1024*1024) throw Error("The log preview exceeds its transfer limit.");
    overlay={name:log.filename,rows:preview.rows};
  }
  return {
    libraryRoot, fileID:file.id,familyID:stock.id,binaryName:file.filename,binaryPath:store.filePath(file),review:review(file),
    stockPath:store.filePath(stock),stockSize:String(stock.byteCount),software:stock.software || "",
    sourcePath:source && store.filePath(source),sourceName:source?.name,
    packPath:pack && store.packPath(pack),packName:pack?.filename,overlay
  };
}

async function handleLibrary({win,libraryRoot},request,openEditor) {
  const {command,id,logID}=request;
  const run=(command,args)=>runPortable(command,args,libraryRoot);
  switch (command) {
    case "list": return run("list",[]);
    case "show":
    case "compatibility":
    case "report": return run(command,[id]);
    case "read-log": return run(command,[id,logID]);
    case "compare-logs": return run(command,[id,logID,request.otherID,request.otherLogID,
      ...(typeof request.x==="string" && typeof request.y==="string" ? [request.x,request.y] : [])]);
    case "add-stock":
    case "add-revision":
    case "attach-pack":
    case "attach-log":
    case "import-family": {
      const kind={"attach-pack":"pack","attach-log":"log","import-family":"archive"}[command] || "binary";
      const title={"add-stock":"Add Stock","add-revision":"Add Revision","attach-pack":"Attach Map Pack",
        "attach-log":"Attach Log","import-family":"Import Family"}[command];
      const input=await pick(win,title,kind);
      if (!input) return null;
      const args=id ? [id,input] : [input];
      if (command==="add-revision" && request.sourceID) args.push(request.sourceID);
      return run(command,args);
    }
    case "update":
      return withTemporary(async folder=>{
        const details=path.join(folder,"details.json");
        await fs.writeFile(details,JSON.stringify(request.details),{mode:0o600});
        return run(command,[id,details]);
      });
    case "export":
    case "export-family":
    case "export-pack":
    case "export-log":
    case "export-report": {
      const entry=await run("show",[id]);
      const log=entry.logs.find(item=>item.id===logID);
      const [kind,name]={
        export:["binary",entry.file.filename],
        "export-family":["archive",entry.file.name+".ecufamily"],
        "export-pack":["pack",entry.mapPack?.filename],
        "export-log":["log",log?.filename],
        "export-report":["report",entry.file.name+"-report.txt"]
      }[command];
      if (!name) throw Error("There is no attachment to export.");
      const destination=await save(win,"Export "+filters[kind].name,name,kind);
      if (!destination) return null;
      return run(command,command==="export-log" ? [id,logID,destination] : [id,destination]);
    }
    case "open-mapbench":
      await openEditor(await libraryLink(id,logID,libraryRoot));
      return true;
    default: throw Error("Unknown library operation.");
  }
}

module.exports={handleLibrary,withTemporary};
