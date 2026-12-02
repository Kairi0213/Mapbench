#!/usr/bin/env node
"use strict";

const path=require("node:path");
const {readFile,writeNew}=require("./io.cjs");
const {converter}=require("./converter.cjs");
const {promisify}=require("node:util");
const {execFile}=require("node:child_process");
const core=require("../web/core.js");
const project=require("../web/project.js");

const commands={
  run:"<workflow.json>",
  capabilities:"",
  create:"<binary> <project-out> [definitions.json] [base-hex]",
  "convert-pack":"<pack> <json-out> [xdfkit-executable]",
  info:"<project>",
  maps:"<project>",
  map:"<project> <map-index>",
  changes:"<project>",
  edit:"<project> <edits.json> <project-out>",
  export:"<project> <binary-out> [original|working]",
  "save-revision":"<project> <name> <project-out>",
  "restore-revision":"<project> <name> <project-out>"
};
const usage=()=>["Mapbench CLI",...Object.entries(commands).map(([name,args])=>"  mapbench "+name+" "+args)].join("\n");
function arity(args,min,max=min) {
  if (args.length<min || args.length>max) throw Error("Incorrect argument count. Run mapbench --help.");
}
async function readProject(file) {
  return project.decodeProject(new Uint8Array(await readFile(file,project.projectLimit)));
}
async function writeProject(file,metadata,original,working) {
  return writeNew(file,await project.encodeProject(metadata,original,working));
}
const parseJSON=bytes=>JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));
const label=(map,index)=>map.description || map.name || "Map "+index;
function layout(doc,index) {
  if (!Number.isInteger(index) || index<0 || index>=doc.metadata.objects.length) throw Error("Unknown map index.");
  const map=doc.metadata.objects[index], codec=core.storage(map.data);
  const offset=core.address(map.address)-doc.metadata.binaryBase;
  if (!codec || !Number.isSafeInteger(offset) || offset<0 || !Number.isInteger(map.rows) ||
      !Number.isInteger(map.cols) || map.rows<1 || map.cols<1 || map.rows*map.cols>50000 ||
      offset+map.rows*map.cols*codec.width>doc.working.length) throw Error("Map layout is unsupported or outside the binary.");
  return {map,codec,offset};
}
function axesFor(doc,map) {
  const {x,y}=core.mapAxes(map);
  return Object.fromEntries([["x",x,map.cols],["y",y,map.rows]].map(([key,axis,count])=>{
    const span=core.binaryAxisSpan(axis,count,doc.metadata.binaryBase);
    if (axis?.source==="image" && (!span || !Number.isSafeInteger(span.start) ||
        span.start<0 || span.start+span.length>doc.working.length)) return [key,null];
    return [key,core.axisPoints(axis,count,doc.working,doc.metadata.binaryBase)];
  }));
}
function editCells(doc,edits) {
  if (!Array.isArray(edits) || !edits.length || edits.length>50000) throw Error("Provide between 1 and 50,000 cell edits.");
  const writes=new Map();
  for (const edit of edits) {
    if (!edit || typeof edit!=="object") throw Error("Each edit must be an object.");
    const {map,codec,offset}=layout(doc,edit.map);
    const {row,column,value}=edit;
    if (!Number.isInteger(row) || !Number.isInteger(column) || row<0 || row>=map.rows ||
        column<0 || column>=map.cols || !Number.isFinite(value)) throw Error("Invalid cell coordinates or value.");
    const start=offset+core.mapCellOffset(map,row,column,codec.width);
    for (const [i,byte] of core.encode(value,map.data,map.value?.conversion).entries()) {
      if (writes.has(start+i) && writes.get(start+i)!==byte) throw Error("Edits conflict at file offset "+(start+i)+".");
      writes.set(start+i,byte);
    }
  }
  let changedBytes=0;
  for (const [offset,byte] of writes) {
    if (doc.working[offset]!==byte) changedBytes++;
    doc.working[offset]=byte;
  }
  return changedBytes;
}
function definitions(pack,base) {
  const marker=/^Mapbench Binary Base (0x[0-9a-f]+)$/i.exec(pack.project?.version || "")?.[1];
  const value=base ?? pack.binaryBase ?? marker ?? 0;
  const binaryBase=/^[0-9a-f]+$/i.test(base ?? "") ? Number("0x"+base) : core.address(value);
  const objects=pack.objects?.map(map=>{
    if (!marker || !map) return map;
    const restored={...map,axisOrder:"display"};
    for (const [key,count] of [["x",map.cols],["y",map.rows]]) {
      const axis=map[key];
      if (axis?.source==="editable" && Number.isInteger(count) && count>0 && count<=50000) {
        restored[key]={...axis,values:Array.from({length:count},(_,i)=>axis.values?.[i] ?? 0)};
      }
    }
    return restored;
  });
  return {binaryBase,objects,categories:pack.categories ?? []};
}
async function main(command,args) {
  switch (command) {
    case "capabilities": {
      arity(args,0);
      const {actions,menuActions,saveActions}=require("./session.cjs");
      return {commands,actions,menuActions,saveActions,fileKinds:["binary","project","pack","comparison","patch","library"]};
    }
    case "run":
      arity(args,1);
      return require("./session.cjs").execute(parseJSON(await readFile(args[0],project.projectMetadataLimit)),writeNew);
    case "convert-pack": {
      arity(args,2,3);
      const {stdout}=await promisify(execFile)(converter(args[2]),["-f","json",path.resolve(args[0])],
        {maxBuffer:project.projectMetadataLimit,encoding:"buffer"});
      return writeNew(args[1],stdout);
    }
    case "create": {
      arity(args,2,4);
      const original=new Uint8Array(await readFile(args[0],project.projectImageLimit));
      const pack=args[2] ? parseJSON(await readFile(args[2],project.projectMetadataLimit)) : {objects:[]};
      const metadata={format:"mapbench-project-1",binaryName:path.basename(args[0]),mapPackName:args[2] ? path.basename(args[2]) : "",
        ...definitions(pack,args[3])};
      return writeProject(args[1],metadata,original,original);
    }
    case "info": {
      arity(args,1);
      const {metadata,original}=await readProject(args[0]);
      const {binaryName,mapPackName,binaryBase,objects,revisions}=metadata;
      return {binaryName,mapPackName,binaryBase,bytes:original.length,maps:objects.length,revisions:revisions?.map(revision=>revision.name) ?? []};
    }
    case "maps": {
      arity(args,1);
      const {metadata}=await readProject(args[0]);
      return metadata.objects.map((map,index)=>({index,name:label(map,index),address:map.address,rows:map.rows,columns:map.cols}));
    }
    case "map": {
      arity(args,2);
      const doc=await readProject(args[0]), index=/^\d+$/.test(args[1]) ? Number(args[1]) : -1;
      const {map,codec,offset}=layout(doc,index);
      const values=Array.from({length:map.rows},(_,r)=>Array.from({length:map.cols},(_,c)=>
        core.scaled(core.readRaw(doc.working,offset+core.mapCellOffset(map,r,c,codec.width),codec),map.value?.conversion)));
      return {index,name:label(map,index),address:map.address,axes:axesFor(doc,map),values};
    }
    case "changes": {
      arity(args,1);
      const {metadata,original,working}=await readProject(args[0]);
      const fixed=metadata.objects.map(core.fixedAxes);
      for (const [index,axes] of metadata.fixedAxisOriginals || []) fixed[index]=axes;
      return core.summarizeChanges(original,working,metadata.objects,metadata.binaryBase,fixed);
    }
    case "edit": {
      arity(args,3);
      const doc=await readProject(args[0]);
      const changedBytes=editCells(doc,parseJSON(await readFile(args[1],project.projectMetadataLimit)));
      return {...await writeProject(args[2],doc.metadata,doc.original,doc.working),changedBytes};
    }
    case "export": {
      arity(args,2,3);
      const which=args[2] || "working";
      if (!["working","original"].includes(which)) throw Error("Choose original or working.");
      const doc=await readProject(args[0]);
      return writeNew(args[1],doc[which]);
    }
    case "save-revision": {
      arity(args,3);
      const {metadata,original,working}=await readProject(args[0]);
      const {revisions=[],...workspace}=metadata;
      const revision={name:args[1].trim(),workspace,delta:project.packRevisionDelta(original,working)};
      return writeProject(args[2],{...workspace,revisions:[...revisions,revision]},original,working);
    }
    case "restore-revision": {
      arity(args,3);
      const {metadata,original}=await readProject(args[0]);
      const revision=metadata.revisions?.find(item=>item.name===args[1]);
      if (!revision) throw Error("Revision not found: "+args[1]);
      return writeProject(args[2],{...revision.workspace,revisions:metadata.revisions},
        original,project.unpackRevisionDelta(original,revision.delta));
    }
    default: throw Error("Unknown command. Run mapbench --help.");
  }
}

const [command,...args]=process.argv.slice(2);
if (!command || command==="--help" || command==="help") console.log(usage());
else main(command,args).then(result=>console.log(JSON.stringify(result))).catch(error=>{
  console.error(JSON.stringify({error:error.message,code:error.code || "MAPBENCH_ERROR"}));
  process.exitCode=1;
});
