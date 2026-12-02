"use strict";

const fs=require("node:fs/promises");
const os=require("node:os");
const path=require("node:path");
const {webcrypto}=require("node:crypto");
const {promisify}=require("node:util");
const {execFile}=require("node:child_process");
const {installCanvas}=require("./svg-canvas.cjs");
const {converter}=require("./converter.cjs");
const {readFile}=require("./io.cjs");
const project=require("../web/project.js");

const sources=["core","app","project","patch","romraider","recognize","plot","revisions","library-tools"];
const menuActions=new Set(["chooseProject","createProject","chooseComparison","createPatch","choosePatch",
  "recognizeTables","chooseRevisions","showLibraryTools","saveLibraryRevision"]);
const saveActions=new Set(["export","saveMaps","savePatch","saveProject","saveLibraryReport"]);
const webRoot=path.resolve(__dirname,"../web");
const convert=promisify(execFile);

async function packJSON(file,xdfkit) {
  if (/\.json$/i.test(file)) {
    const stat=await fs.stat(file);
    if (!stat.isFile() || stat.size>project.projectMetadataLimit) throw Error("Invalid or oversized definitions file.");
    return JSON.parse(await readFile(file,project.projectMetadataLimit));
  }
  const {stdout}=await convert(converter(xdfkit),["-f","json",path.resolve(file)],{maxBuffer:project.projectMetadataLimit});
  return JSON.parse(stdout);
}

async function nativeLibraries(run,step) {
  const read=async file=>{
    const real=path.resolve(file);
    const stat=await fs.stat(real);
    if (!stat.isFile() || !stat.size || stat.size>project.projectLimit) throw Error("Invalid input: "+real);
    return fs.readFile(real);
  };
  const manifest=JSON.parse(await read(step.file));
  if (manifest.format!=="mapbench-ecu-library-1") throw Error("Invalid library handoff.");
  let pack=[];
  if (manifest.packPath) {
    pack=/\.xml$/i.test(manifest.packPath)
      ? ["romraider",manifest.packName,decodeXML(await read(manifest.packPath))]
      : ["pack",manifest.packName,await packJSON(manifest.packPath,run.xdfkit)];
  }
  const link=Object.fromEntries(["familyID","returnApp","fileID","review","stockPath","stockSize","software","sourcePath","sourceName"]
    .filter(key=>typeof manifest[key]==="string").map(key=>[key,manifest[key]]));
  const logFile=step.file.replace(/\.mblibrary$/i,".log.json");
  const log=manifest.logName ? {name:manifest.logName,rows:JSON.parse(await read(logFile))} : undefined;
  const previous=run.api.state().rom;
  await run.api.receive("libraryWorkspace",manifest.binaryName,{binary:(await read(manifest.binaryPath)).toString("base64"),pack,link,log});
  if (run.api.state().rom===previous) throw Error(run.alerts.at(-1) || "The library file was not opened. Confirm the workspace replacement first.");
}
function decodeXML(bytes) {
  const encoding=bytes[0]===0xff && bytes[1]===0xfe ? "utf-16le" :
    bytes[0]===0xfe && bytes[1]===0xff ? "utf-16be" : "utf-8";
  return new TextDecoder(encoding,{fatal:true}).decode(bytes);
}

async function boot() {
  let JSDOM, VirtualConsole;
  try { ({JSDOM,VirtualConsole}=require("jsdom")); }
  catch { throw Error("Headless sessions require jsdom. Run npm ci in the cli directory."); }
  const read=name=>fs.readFile(path.join(webRoot,name),"utf8");
  const [html,css,...scripts]=await Promise.all([read("index.html"),read("style.css"),...sources.map(name=>read(name+".js"))]);
  const alerts=[], consoleChannel=new VirtualConsole();
  consoleChannel.on("jsdomError",error=>alerts.push(error.message));
  const {window}=new JSDOM(html,{runScripts:"outside-only",pretendToBeVisual:true,virtualConsole:consoleChannel});
  const style=window.document.createElement("style");
  style.textContent=css;
  window.document.head.append(style);
  window.TextEncoder=TextEncoder;
  window.TextDecoder=TextDecoder;
  Object.defineProperty(window.crypto,"subtle",{value:webcrypto.subtle});
  window.HTMLElement.prototype.scrollTo=function(){};
  const capture=new Map();
  window.HTMLElement.prototype.setPointerCapture=function(id){capture.set(id,this);};
  window.HTMLElement.prototype.hasPointerCapture=function(id){return capture.get(id)===this;};
  window.HTMLElement.prototype.releasePointerCapture=function(id){
    if (capture.get(id)!==this) return;
    capture.delete(id);
    const event=new window.Event("lostpointercapture",{bubbles:true});
    Object.defineProperty(event,"pointerId",{value:id});
    this.dispatchEvent(event);
  };
  const computed=window.getComputedStyle.bind(window);
  window.getComputedStyle=element=>{
    const style=computed(element);
    if (element.localName!=="canvas") return style;
    const value=style.getPropertyValue.bind(style);
    style.getPropertyValue=key=>value(key) || (key.startsWith("--") ? computed(window.document.documentElement).getPropertyValue(key) : "");
    return style;
  };
  window.HTMLElement.prototype.scrollIntoView=function(){};
  window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  window.HTMLDialogElement.prototype.close=function(){this.open=false;};
  Object.defineProperties(window.HTMLCanvasElement.prototype,{clientWidth:{get:()=>800},clientHeight:{get:()=>400}});
  for (const [selector,width,height] of [["#desk",1040,700],["main",1300,700]]) {
    Object.defineProperties(window.document.querySelector(selector),{clientWidth:{value:width},clientHeight:{value:height}});
  }
  const draw=installCanvas(window), requests=[];
  let confirmed=false;
  window.confirm=()=>confirmed;
  window.alert=message=>alerts.push(String(message));
  window.webkit={messageHandlers:{desktop:{postMessage:request=>requests.push(request)}}};
  const api=window.eval(scripts.join("\n")+`
    ({
      receive, showMap, showHex, tile, scanForUnknownTables, promoteCandidate, clearComparison, applyPatchFile, openBulkEditor, restoreStockCells,
      openMapEditor, removeMap, setBase, updateWindows, mapExtents, chooseRevisions,
      metadata:()=>projectMetadata(), state:()=>state, windows:()=>windows,
      adjustment:(map,range,operation,value)=>{
        const target=bulkTarget(state.maps[map]);
        if (!target) throw Error("The map is not writable at this Binary Base.");
        const {rows,cols}=target.map;
        const [r0,c0,r1,c1]=range;
        if (![r0,c0,r1,c1].every(Number.isInteger) || r0<0 || c0<0 || r1<r0 || c1<c0 || r1>=rows || c1>=cols)
          throw Error("Select a valid rectangular cell range.");
        const indices=gridSelectionIndices({anchor:r0*cols+c0,active:r1*cols+c1},cols);
        const plan=adjustmentPlan({win:{mapIndex:map},target,indices,rom:state.rom,base:state.base},operation,value);
        const edits=writeBinaryEdits(plan.edits,"Adjusted "+title(target.map));
        if (edits.length) updateWindows(edits);
        return {changedCells:edits.length,examples:plan.examples};
      },
      summary:()=>summarizeChanges(state.original,state.rom,state.maps,state.base,state.fixedAxisBaseline),
      software:()=>findSoftwareNumbers(state.rom),
      compare:()=>state.differences,
      report:libraryReport, libraryCompatibility,
      libraryLink:()=>ecuLibraryLink,
      clearOverlay:()=>{libraryOverlay=null;updateWindows();},
      project:()=>({metadata:projectMetadata(),original:state.original,working:state.rom})
    })`);
  return {window,draw,requests,alerts,api,capture,pointers:new Map(),confirm:value=>{confirmed=value;}};
}

function node(run,step) {
  if (typeof step.selector!=="string") throw Error("This action requires a CSS selector.");
  const found=run.window.document.querySelectorAll(step.selector);
  const position=step.index ?? 0;
  if (!Number.isInteger(position) || position<0 || !found[position]) throw Error("Selector matched no element: "+step.selector);
  return found[position];
}
function inspect(run,step) {
  const found=step.selector ? [...run.window.document.querySelectorAll(step.selector)] : [];
  const doc=run.window.document, state=run.api.state();
  if (!step.selector) return {status:doc.querySelector("#status").textContent,files:doc.querySelector("#files").textContent,
    dialogs:[...doc.querySelectorAll("dialog[open]")].map(dialog=>dialog.id),
    maps:state.maps.flatMap((map,index)=>map ? [{index,name:map.description || map.id,address:map.address,candidate:!!map.candidate}] : []),
    windows:[...run.api.windows()].map(([key,win])=>({key,title:win.label.textContent,view:win.view,minimized:win.minimized})),
    requests:run.requests.map(({command,name})=>({command,name})),alerts:run.alerts.slice()};
  return found.slice(0,1000).map(element=>({tag:element.localName,id:element.id,text:element.textContent.trim(),
    value:element.value,checked:element.checked,disabled:element.disabled,hidden:element.hidden,
    attributes:Object.fromEntries([...element.attributes].map(attribute=>[attribute.name,attribute.value]))}));
}

function selectRectangle(run,step) {
  actions.openMap(run,step);
  const win=run.api.windows().get(step.map), map=run.api.state().maps[step.map];
  if (!win?.grid || win.view!=="Table" || !win.content.querySelector(".map-cell.editable")) throw Error("Open an editable map in Table view.");
  if (!Array.isArray(step.range) || step.range.length!==4 || !step.range.every(Number.isInteger)) {
    throw Error("Pass the rectangle as [first row, first column, last row, last column].");
  }
  const [r0,c0,r1,c1]=step.range;
  if (r0<0 || c0<0 || r1<r0 || c1<c0 || r1>=map.rows || c1>=map.cols) throw Error("The selection is outside the map.");
  win.grid.anchor=r0*map.cols+c0;
  win.grid.active=r1*map.cols+c1;
  run.api.updateWindows();
  return win;
}

async function saveRequest(run,step,writeNew) {
  if (!saveActions.has(step.command) && step.command!=="sendLibraryRevision") throw Error("That request cannot be saved as a file.");
  const index=run.requests.findLastIndex(request=>request.command===step.command);
  if (index<0) throw Error("No pending "+step.command+" request.");
  const request=run.requests[index];
  let bytes=Buffer.from(request.data,"base64");
  if (step.command==="saveMaps") {
    const folder=await fs.mkdtemp(path.join(os.tmpdir(),"mapbench-cli-"));
    try {
      const file=path.join(folder,"pack.json");
      await fs.writeFile(file,request.data);
      const output=path.join(folder,"pack.kp");
      await convert(converter(run.xdfkit),["-f","kp",file,output],{maxBuffer:project.projectImageLimit});
      bytes=await fs.readFile(output);
    } finally { await fs.rm(folder,{recursive:true,force:true}); }
  }
  const result=await writeNew(step.file,bytes);
  run.requests.splice(index,1);
  if (step.command==="saveProject") run.api.receive("projectSaved",path.basename(step.file),request.projectToken);
  if (step.command==="saveMaps") run.api.receive("mapsSaved",path.basename(step.file));
  if (step.command==="sendLibraryRevision") return {...result,revision:{
    familyID:request.familyID,sourceID:request.fileID,name:request.name,notes:request.notes,report:request.report
  }};
  return result;
}

const actions={
  open:async (run,step)=>{
    const basename=path.basename(step.file), kind=step.kind;
    if (kind==="library") return nativeLibraries(run,step);
    if (kind==="pack") {
      const previous=run.api.state().maps;
      if (/\.xml$/i.test(step.file)) await run.api.receive("romraider",basename,decodeXML(await readFile(step.file,project.projectMetadataLimit)));
      else await run.api.receive("pack",basename,await packJSON(step.file,run.xdfkit));
      if (run.api.state().maps===previous) throw Error(run.alerts.at(-1) || "The map pack could not be imported.");
      return;
    }
    if (!["binary","comparison","patch","project"].includes(kind)) throw Error("Unknown file kind.");
    const stat=await fs.stat(step.file);
    if (!stat.isFile() || !stat.size || stat.size>project.projectLimit) throw Error("Invalid or oversized input file.");
    const payload=(await fs.readFile(step.file)).toString("base64");
    if (kind==="patch") {
      const alerts=run.alerts.length;
      await run.api.applyPatchFile(basename,payload);
      if (run.alerts.length>alerts || run.api.libraryLink()?.review==="Tested" &&
          /read-only/.test(run.window.document.querySelector("#status").textContent)) {
        throw Error(run.alerts.length>alerts ? run.alerts.at(-1) : run.window.document.querySelector("#status").textContent);
      }
      return;
    }
    const previous=run.api.state().rom;
    await run.api.receive(kind,basename,payload);
    if ((kind==="binary" || kind==="project") && run.api.state().rom===previous) {
      throw Error(run.alerts.at(-1) || "The binary or project was not opened.");
    }
    if (kind==="comparison" && run.api.state().comparison?.name!==basename) throw Error("Open a primary binary before comparing.");
  },
  menu:(run,step)=>{
    if (!menuActions.has(step.command)) throw Error("Unknown menu command.");
    if (step.command==="recognizeTables") return run.api.scanForUnknownTables();
    return run.api.receive(step.command);
  },
  inspect,
  expect:(run,step)=>{
    const text=step.selector ? node(run,step).textContent : run.window.document.querySelector("#status").textContent;
    if (typeof step.includes!=="string" || !text.includes(step.includes)) throw Error("Expected text was not found: "+step.includes);
  },
  click:(run,step)=>node(run,step).click(),
  doubleClick:(run,step)=>node(run,step).dispatchEvent(new run.window.MouseEvent("dblclick",{bubbles:true})),
  fill:(run,step)=>{
    const element=node(run,step);
    if (typeof step.checked==="boolean") element.checked=step.checked;
    else if ("value" in element) element.value=String(step.value);
    else throw Error("This element has no value.");
    for (const event of ["input","change"]) element.dispatchEvent(new run.window.Event(event,{bubbles:true}));
  },
  submit:async (run,step)=>{
    const form=node(run,step);
    if (form.localName!=="form" || typeof form.onsubmit!=="function") throw Error("Choose a Mapbench form.");
    await form.onsubmit({currentTarget:form,target:form,preventDefault(){}});
  },
  pointer:(run,step)=>{
    const eventType=step.event;
    if (!["pointerdown","pointermove","pointerup","pointercancel","pointerenter","pointerleave","lostpointercapture"].includes(eventType)) {
      throw Error("Choose a supported pointer event.");
    }
    const pointerId=step.pointerId ?? 1, coordinates=run.pointers.get(pointerId) ?? [0,0];
    const x=step.x ?? 0, y=step.y ?? 0;
    const target=run.capture.get(pointerId) || node(run,step);
    const event=new run.window.MouseEvent(eventType,{bubbles:true,cancelable:true,button:step.button ?? 0,
      buttons:step.buttons ?? (eventType==="pointerup" ? 0 : 1),clientX:x,clientY:y});
    Object.defineProperties(event,{
      pointerId:{value:pointerId},movementX:{value:x-coordinates[0]},movementY:{value:y-coordinates[1]}
    });
    target.dispatchEvent(event);
    if (eventType==="pointerup" || eventType==="pointercancel") {
      run.capture.get(pointerId)?.releasePointerCapture(pointerId);
      run.pointers.delete(pointerId);
    } else run.pointers.set(pointerId,[x,y]);
  },
  key:(run,step)=>node(run,step).dispatchEvent(new run.window.KeyboardEvent("keydown",{
    key:step.key,shiftKey:!!step.shift,ctrlKey:!!step.control,metaKey:!!step.meta,bubbles:true,cancelable:true
  })),
  openMap:(run,step)=>{
    if (!Number.isInteger(step.map) || !run.api.state().maps[step.map]) throw Error("Unknown map index.");
    run.api.showMap(step.map);
  },
  adjust:(run,step)=>{
    if (!Array.isArray(step.range) || step.range.length!==4) throw Error("Pass the rectangle as [first row, first column, last row, last column].");
    return run.api.adjustment(step.map,step.range,step.operation,step.value);
  },
  selectRectangle:(run,step)=>{selectRectangle(run,step);},
  bulkEdit:async (run,step)=>{
    const targets=step.targets;
    if (!Array.isArray(targets) || !targets.length || !targets.every(Number.isInteger) || !Number.isFinite(step.value)) {
      throw Error("Specify target map indexes and a finite value.");
    }
    const win=selectRectangle(run,step);
    run.api.openBulkEditor(win);
    const dialog=run.window.document.querySelector("#bulk-editor"), form=dialog.querySelector("form");
    if (!dialog.open) throw Error("No other editable maps have this size.");
    const available=[...form.querySelectorAll('[name="bulkTarget"]')];
    if (!targets.every(index=>available.some(input=>Number(input.value)===index))) throw Error("A target map is unavailable.");
    for (const input of available) input.checked=targets.includes(Number(input.value));
    form.elements.namedItem("bulkValue").value=String(step.value);
    await form.onsubmit({currentTarget:form,target:form,preventDefault(){}});
    if (dialog.open) throw Error(dialog.querySelector("#bulk-error").textContent);
  },
  restoreStock:(run,step)=>run.api.restoreStockCells(selectRectangle(run,step)),
  undo:run=>run.window.document.querySelector("#undo").click(),
  editAxis:(run,step)=>{
    if (!["x","y"].includes(step.axis) || !Number.isInteger(step.point) || step.point<0 || !Number.isFinite(step.value)) {
      throw Error("Specify an axis, breakpoint index, and finite value.");
    }
    actions.openMap(run,step);
    const win=run.api.windows().get(step.map);
    const cell=win?.content.querySelector('[data-axis-point="'+step.axis+step.point+'"].editable');
    if (!cell) throw Error("Axis breakpoint is unavailable for editing. Use the table view and an editable axis.");
    const toggle=win.resampleAxis;
    if ((toggle.getAttribute("aria-pressed")==="true")!==Boolean(step.resample)) toggle.click();
    cell.dispatchEvent(new run.window.MouseEvent("dblclick",{bubbles:true}));
    const input=cell.querySelector("input");
    input.value=String(step.value);
    input.dispatchEvent(new run.window.KeyboardEvent("keydown",{key:"Enter",bubbles:true,cancelable:true}));
    const dialog=run.window.document.querySelector("#axis-resample-dialog");
    if (dialog.open) {
      const preview=dialog.textContent.trim();
      if (step.apply===true) dialog.querySelector("#axis-resample-apply").click();
      return {preview,applied:step.apply===true};
    }
    return {status:run.window.document.querySelector("#status").textContent};
  },
  hex:(run,step)=>run.api.showHex(step.offset),
  tile:run=>run.api.tile(),
  editDefinition:(run,step)=>run.api.openMapEditor(step.map ?? null),
  removeDefinition:(run,step)=>run.api.removeMap(step.map),
  promoteCandidate:(run,step)=>run.api.promoteCandidate(step.map),
  base:(run,step)=>{
    const value=typeof step.value==="number" ? step.value : /^0x[0-9a-f]+$/i.test(step.value) ? Number(step.value) : NaN;
    if (!Number.isSafeInteger(value) || value<0 || value>0xffffffff) throw Error("Use a valid Binary Base.");
    run.api.setBase(value);
    run.api.updateWindows();
  },
  theme:(run,step)=>run.api.receive("theme",step.name),
  approve:(run,step)=>run.confirm(step.value===true),
  summary:run=>run.api.summary(),
  software:run=>run.api.software(),
  compare:run=>run.api.compare(),
  compatibility:run=>{
    if (!run.api.state().rom) throw Error("Open a binary or project first.");
    return run.api.libraryCompatibility(run.api.software());
  },
  clearOverlay:run=>run.api.clearOverlay(),
  loadComparison:async run=>{
    const index=run.requests.findLastIndex(request=>request.command==="loadLibraryComparison");
    if (index<0) throw Error("Choose a library source or stock comparison first.");
    const request=run.requests[index];
    const stat=await fs.stat(request.data);
    if (!stat.isFile() || !stat.size || stat.size>project.projectImageLimit) throw Error("Invalid comparison file.");
    const bytes=await fs.readFile(request.data);
    run.api.receive("libraryComparison",request.name,{fileID:request.fileID,data:bytes.toString("base64")});
    run.requests.splice(index,1);
    return run.api.compare();
  },
  report:(run,step)=>run.api.report(step.name || "Mapbench",step.notes || ""),
  saveLibraryDraft:async (run,step)=>{
    const link=run.api.libraryLink(), {working}=run.api.project();
    if (!link?.fileID || !working?.length || typeof step.name!=="string" || !step.name.trim()) {
      throw Error("Open a library handoff and supply a revision name.");
    }
    const notes=String(step.notes || ""), name=step.name.trim();
    const folder=await fs.mkdtemp(path.join(os.tmpdir(),"mapbench-draft-"));
    try {
      const binary=path.join(folder,"revision.bin"), details=path.join(folder,"details.json");
      await fs.writeFile(binary,working,{mode:0o600});
      await fs.writeFile(details,JSON.stringify({name,notes,report:run.api.report(name,notes)}),{mode:0o600});
      const args=[path.join(__dirname,"eculib.cjs")];
      if (step.portable) args.push("--portable");
      if (step.library) args.push("--library",step.library);
      args.push("save-revision",link.fileID,binary,details);
      const {stdout}=await convert(process.execPath,args,{maxBuffer:1024*1024});
      return JSON.parse(stdout);
    } catch (error) {
      let message;
      try { message=JSON.parse(error.stderr).error; } catch { /* Use the process error. */ }
      throw message ? new Error(message,{cause:error}) : error;
    } finally {await fs.rm(folder,{recursive:true,force:true});}
  },
  save:saveRequest,
  saveWorkspace:async (run,step,writeNew)=>{
    const {metadata,original,working}=run.api.project();
    if (!original) throw Error("Open a binary or project first.");
    return writeNew(step.file,await project.encodeProject(metadata,original,working));
  },
  plot:async (run,step,writeNew)=>{
    const svg=run.draw(node(run,step));
    if (!svg) throw Error("Select a rendered map or hex canvas.");
    return step.file ? writeNew(step.file,Buffer.from(svg)) : svg;
  }
};

async function execute(workflow,writeNew) {
  if (!workflow || !Array.isArray(workflow.steps) || workflow.steps.length>10000) throw Error("Expected a workflow with up to 10,000 steps.");
  const run=await boot();
  run.xdfkit=workflow.xdfkit;
  const results=[];
  try {
    for (const [index,step] of workflow.steps.entries()) {
      if (!step || !Object.hasOwn(actions,step.action)) throw Error("Unknown action at step "+(index+1)+".");
      try {
        const result=await actions[step.action](run,step,writeNew);
        if (result!==undefined) results.push({step:index+1,action:step.action,result});
      } catch (error) { throw Error("Step "+(index+1)+" ("+step.action+"): "+error.message); }
    }
    return {results,workspace:inspect(run,{})};
  } finally {run.window.close();}
}

module.exports={execute,actions:Object.keys(actions),menuActions:[...menuActions],saveActions:[...saveActions,"sendLibraryRevision"]};
