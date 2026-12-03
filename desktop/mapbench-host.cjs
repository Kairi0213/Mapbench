"use strict";

const {dialog}=require("electron");
const fs=require("node:fs/promises");
const path=require("node:path");
const {promisify}=require("node:util");
const {execFile}=require("node:child_process");
const {readFile,writeIndex}=require("../cli/io.cjs");
const {packJSON,decodeXML,converter}=require("../cli/converter.cjs");
const {runPortable}=require("../cli/eculib.cjs");
const {projectImageLimit,projectLimit,projectMetadataLimit}=require("../web/project.js");
const {withTemporary}=require("./library-host.cjs");

const convert=promisify(execFile);
const packTypes=["kp","json","xml","xdf","a2l","dam","damos"];
const filters={
  binary:{name:"ECU binary",extensions:["*"]},
  patch:{name:"Mapbench patch",extensions:["mbpatch"]},
  project:{name:"Mapbench project",extensions:["mbproject"]},
  pack:{name:"Map definitions",extensions:packTypes},
  maps:{name:"WinOLS map pack",extensions:["kp"]},
  report:{name:"Text report",extensions:["txt"]}
};
const openActions={
  openBIN:["binary","Open Binary"],openComparison:["binary","Compare Binary"],
  openKP:["pack","Import Map Definitions"],openProject:["project","Open Project"],openPatch:["patch","Apply Patch"]
};
const saveActions={
  export:["binary","Export Binary"],saveMaps:["maps","Save Maps"],savePatch:["patch","Export Patch"],
  saveProject:["project","Save Project"],saveLibraryReport:["report","Export Revision Report"]
};
const own=(record,key)=>Object.hasOwn(record,key);

async function packPayload(file,name) {
  const extension=path.extname(file).toLowerCase().slice(1);
  if (!packTypes.includes(extension)) throw Error("Unsupported map definition format.");
  if (extension==="xml") return ["romraider",name,decodeXML(await readFile(file,projectMetadataLimit))];
  const pack=await packJSON(file);
  if (!Array.isArray(pack.categories)) pack.categories=[];
  return ["pack",name,pack];
}

async function binary(file,limit=projectImageLimit) {
  const bytes=await readFile(file,limit);
  if (!bytes.length) throw Error("The selected file is empty.");
  return bytes.toString("base64");
}

async function workspaceFor(link) {
  const {fileID,familyID,review,stockPath,stockSize,software,sourcePath,sourceName}=link;
  const pack=link.packPath ? await packPayload(link.packPath,link.packName) : [];
  return {name:link.binaryName,payload:{binary:await binary(link.binaryPath),pack,
    link:{fileID,familyID,review,stockPath,stockSize,software,sourcePath,sourceName},log:link.overlay}};
}

async function saveRevision(link,request) {
  if (link?.fileID!==request.fileID || !link || typeof request.name!=="string" || typeof request.notes!=="string" ||
      typeof request.report!=="string") throw Error("Open a library file before saving a revision.");
  return withTemporary(async folder=>{
    const file=path.join(folder,"working.bin"), details=path.join(folder,"revision.json");
    await fs.writeFile(file,decode(request.data,projectImageLimit),{mode:0o600});
    await fs.writeFile(details,JSON.stringify({name:request.name,notes:request.notes,report:request.report}),{mode:0o600});
    return runPortable("save-revision",[link.fileID,file,details],link.libraryRoot);
  });
}

function decode(data,limit) {
  if (typeof data!=="string" || data.length>4*Math.ceil(limit/3)) throw Error("Invalid or oversized export data.");
  const bytes=Buffer.from(data,"base64");
  if (!bytes.length || bytes.length>limit) throw Error("Invalid or empty export.");
  return bytes;
}

async function handleMapbench(state,request,send,refreshLibrary) {
  const {command}=request;
  const {win,link}=state;
  if (own(openActions,command)) {
    const [kind,title]=openActions[command];
    const choice=await dialog.showOpenDialog(win,{title,properties:["openFile"],filters:[filters[kind],{name:"All files",extensions:["*"]}]});
    if (choice.canceled) return;
    const file=choice.filePaths[0],name=path.basename(file);
    if (kind==="pack") send(...await packPayload(file,name));
    else send(command==="openComparison" ? "comparison" : kind,name,await binary(file,kind==="binary" ? projectImageLimit : projectLimit));
    return;
  }
  if (own(saveActions,command)) {
    const [kind,title]=saveActions[command];
    const choice=await dialog.showSaveDialog(win,{title,defaultPath:path.basename(request.name),filters:[filters[kind]]});
    if (choice.canceled) return;
    const output=choice.filePath;
    let bytes;
    if (command==="saveMaps") {
      if (typeof request.data!=="string" || Buffer.byteLength(request.data)>projectMetadataLimit) throw Error("Definitions exceed the export limit.");
      bytes=await withTemporary(async folder=>{
        const input=path.join(folder,"maps.json"), result=path.join(folder,"maps.kp");
        await fs.writeFile(input,request.data,{mode:0o600});
        await convert(converter(),["-f","kp",input,result],{windowsHide:true,maxBuffer:projectMetadataLimit});
        return readFile(result,projectMetadataLimit);
      });
    } else bytes=decode(request.data,projectLimit);
    await writeIndex(output,bytes);
    const name=path.basename(output);
    if (command==="saveProject") send("projectSaved",name,request.projectToken);
    else if (command==="saveMaps") send("mapsSaved",name);
    else send("status","Exported "+name);
    return;
  }
  switch (command) {
    case "alert":
      await dialog.showMessageBox(win,{message:String(request.data),type:"info"});
      return;
    case "confirm": {
      const result=await dialog.showMessageBox(win,{message:String(request.data),type:"question",buttons:["Cancel","Continue"],defaultId:0,cancelId:0});
      return result.response===1;
    }
    case "loadLibraryComparison":
      if (!link || link.fileID!==request.fileID || !request.data ||
          ![link.stockPath,link.sourcePath].includes(request.data)) throw Error("This comparison does not belong to the library file.");
      send("libraryComparison",request.name,{fileID:link.fileID,data:await binary(request.data)});
      return;
    case "sendLibraryRevision": {
      const [saved]=await saveRevision(link,request);
      send("status","Saved Library revision "+saved.name);
      refreshLibrary();
      return;
    }
    default: throw Error("Unknown Mapbench operation.");
  }
}

module.exports={handleMapbench,workspaceFor};
