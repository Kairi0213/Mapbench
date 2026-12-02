"use strict";
const $ = id => document.getElementById(id);
const desk = $("desk");
const windows = new Map();
const collapsedFolders = new Set();
const state = {maps:[], categories:new Map(), rom:null, original:null, history:[], pack:"", bin:"", base:0,
  comparison:null, differences:[], mapsDirty:false, fixedAxisBaseline:[], revisions:[]};
let sequence = 0;
let projectName="";
let ecuLibraryLink=null, libraryLog=null, libraryOverlay=null, libraryReadOnly=false;
function clearLibraryLink() { ecuLibraryLink=libraryLog=libraryOverlay=null;libraryReadOnly=false; }
function requireLibraryWrite() {
  if (libraryReadOnly) throw Error("This tested revision is read-only. Choose File → Library Tools → Edit Draft Copy.");
}
let savedProject=null;
let pendingProjectSave=null;
let projectSaveToken=0;
let projectOpenToken=0;
let filterExtents=new WeakMap();
let activeScan=null;
const candidateFolder="Recognized unknown tables";
const featureLoads=new Map();

function loadFeature(name) {
  if (!featureLoads.has(name)) {
    const task=new Promise((resolve,reject)=>{
      const script=document.createElement("script");
      script.src=name+".js";
      script.onload=resolve;
      script.onerror=()=>{
        script.remove();
        featureLoads.delete(name);
        reject(Error("Could not load the "+name+" tools."));
      };
      document.head.append(script);
    });
    featureLoads.set(name,task);
  }
  return featureLoads.get(name);
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
function button(text, title, action) {
  const node = element("button",null,text);
  node.title = title;
  node.setAttribute("aria-label",title);
  node.onclick = action;
  return node;
}
function native(command, extra = {}) {
  const request={command,...extra};
  if (window.mapbenchHost) {
    window.mapbenchHost(request).catch(error=>status(String(error)));
  } else window.webkit.messageHandlers.desktop.postMessage(request);
}
function confirmAction(message,action) {
  if (window.mapbenchHost) {
    window.mapbenchHost({command:"confirm",data:message})
      .then(accepted=>{if (accepted) action();},error=>status(String(error)));
  } else if (confirm(message)) action();
}
function status(text) { $("status").textContent = text; $("status").title = text; }
function toBase64(bytes) {
  if (typeof bytes.toBase64==="function") return bytes.toBase64();
  const chunks=[];
  for(let i=0;i<bytes.length;i+=16384) chunks.push(String.fromCharCode(...bytes.subarray(i,i+16384)));
  return btoa(chunks.join(""));
}
function fromBase64(text) {
  if (typeof Uint8Array.fromBase64==="function") return Uint8Array.fromBase64(text);
  const decoded=atob(text), bytes=new Uint8Array(decoded.length);
  for (let i=0;i<bytes.length;i++) bytes[i]=decoded.charCodeAt(i);
  return bytes;
}
function hex(n,pad=0) { return n.toString(16).toUpperCase().padStart(pad,"0"); }
function title(map) { return map.description || map.id || "Map at " + map.address; }
function format(value, precision = 0) {
  return Number.isFinite(value) ? value.toFixed(Math.min(12,Math.max(0,precision))) : "—";
}
const heatStops = [[26,56,100],[24,101,99],[148,60,48]];
function heatColor(value, low, high) {
  const span = high-low;
  const ratio = !span ? 0.5 : Number.isFinite(span) ? (value-low)/span
    : (value/2-low/2)/(high/2-low/2);
  const position = Math.max(0,Math.min(1,ratio))*2;
  const segment = Math.min(1,Math.floor(position));
  const channels = heatStops[segment].map((start,i) =>
    Math.round(start+(heatStops[segment+1][i]-start)*(position-segment)));
  return "rgb("+channels.join(",")+")";
}
function heatLegend(low, high, precision, hexDigits=0) {
  const legend=element("span","heat-legend");
  const display=value=>hexDigits ? "0x"+hex(value,hexDigits) : format(value,precision);
  legend.append(element("span",null,"Min "+display(low)),
    element("span","heat-scale"),element("span",null,"Max "+display(high)));
  legend.title="Heatmap range";
  return legend;
}
function refreshComparison(affected) {
  if (affected && state.comparison) {
    for (const index of affected) {
      const map=state.maps[index];
      if (map && !map.candidate) state.differences[index]=compareMap(map,state.rom,state.comparison.bytes,state.base);
    }
    return;
  }
  state.differences=state.comparison ? state.maps.map(map =>
    map && !map.candidate ? compareMap(map,state.rom,state.comparison.bytes,state.base) : undefined) : [];
}
function mapExtents(map) {
  if (filterExtents.has(map)) return filterExtents.get(map);
  const codec=storage(map.data), start=address(map.address)-state.base, count=map.rows*map.cols;
  const rom=state.rom;
  let result=null;
  if (rom && codec && Number.isSafeInteger(start) && start>=0 && Number.isSafeInteger(count) &&
      count>0 && start+count*codec.width<=rom.length) {
    let low=Infinity, high=-Infinity;
    for (let i=0;i<count;i++) {
      const value=scaled(readRaw(rom,start+i*codec.width,codec),map.value?.conversion);
      if (!Number.isFinite(value)) continue;
      low=Math.min(low,value);
      high=Math.max(high,value);
    }
    if (Number.isFinite(low)) {
      const precision=map.value?.precision;
      const min=Number(format(low,precision)), max=Number(format(high,precision));
      result={min,max,span:Number(format(max-min,precision))};
    }
  }
  filterExtents.set(map,result);
  return result;
}
function currentMapFilters() {
  const inputs=Array.from($("map-filter-form").querySelectorAll("input"));
  return Object.fromEntries(inputs.filter(input=>input.value!=="" && input.validity.valid)
    .map(input=>[input.name,input.valueAsNumber]));
}
function matchesMapFilters(map,filters) {
  if (filters.cols!==undefined && map.cols!==filters.cols) return false;
  if (filters.rows!==undefined && map.rows!==filters.rows) return false;
  const {min,max,minSpan,maxSpan}=filters;
  if ([min,max,minSpan,maxSpan].every(value=>value===undefined)) return true;
  const range=mapExtents(map);
  return Boolean(range && (min===undefined || range.min>=min) && (max===undefined || range.max<=max) &&
    (minSpan===undefined || range.span>=minSpan) && (maxSpan===undefined || range.span<=maxSpan));
}
function refresh() {
  const query = $("search").value.trim().toLowerCase();
  const filters=currentMapFilters();
  const count=Object.keys(filters).length;
  $("filter-count").textContent=count ? count+" active" : "";
  const list = document.createDocumentFragment();
  const folders = new Map();
  let matches = 0;
  for (const [i,map] of state.maps.entries()) {
    if (!map) continue;
    if (state.comparison && state.differences[i] !== true) continue;
    if (!matchesMapFilters(map,filters)) continue;
    const category = map.candidate ? candidateFolder :
      (map.categories || []).map(id => state.categories.get(id)).filter(Boolean).join(" / ");
    if (!([title(map),map.id,map.address,category].join(" ").toLowerCase().includes(query))) continue;
    matches++;
    if (matches > 600) continue;
    const item = button("",[title(map),map.address,map.cols+" × "+map.rows].join(" · "),() => showMap(i));
    item.className = "map";
    item.setAttribute("aria-pressed",windows.has(i));
    const icon=element("span","map-icon",map.rows === 1 && map.cols === 1 ? "◇" : "▦");
    icon.setAttribute("aria-hidden","true");
    item.append(icon,element("span","map-name",title(map)),element("small",null,map.cols+"×"+map.rows));
    const folderName=category || "Uncategorized";
    const items=folders.get(folderName) || [];
    items.push(item);
    folders.set(folderName,items);
  }
  for (const [name,items] of folders) {
    const folder=element("details","map-folder");
    folder.open=Boolean(query || count) || !collapsedFolders.has(name);
    const heading=element("summary");
    heading.append(element("span","folder-name",name),element("small",null,String(items.length)));
    heading.onclick=event=>{
      event.preventDefault();
      folder.open=!folder.open;
      if (!query && !count) {
        if (folder.open) collapsedFolders.delete(name);
        else collapsedFolders.add(name);
      }
    };
    folder.append(heading,...items);
    list.append(folder);
  }
  if (!matches || matches > 600) list.append(element("p","list-note",
    matches ? "Showing the first 600 matches. Search to narrow the list." :
      (state.pack ? (state.comparison ? "No differing maps match the current view." : "No matching maps.") : "No map pack loaded.")));
  $("list").replaceChildren(list);
  $("count").textContent = matches + " / " + state.maps.filter(Boolean).length;
  $("files").textContent = [projectName,state.bin || "No binary",state.pack || "No pack",
    state.mapsDirty ? "Unsaved map definitions" : "",
    state.history.length ? state.history.length+" edits" : ""].filter(Boolean).join("  ·  ");
  $("save-maps").disabled = !state.pack && !state.mapsDirty;
  $("undo").disabled = !state.history.length;
  $("export").disabled = $("change-summary").disabled = !state.rom?.length;
  $("hex").disabled = !state.rom;
  $("comparison-controls").hidden = !state.comparison;
  const summary=$("comparison-summary");
  summary.hidden=!state.comparison;
  if (state.comparison) {
    const missing=state.differences.filter(value=>value === null).length;
    summary.textContent="Against "+state.comparison.name+(missing ? " · "+missing+" unavailable at this base" : "");
  }
  $("base-form").hidden = !state.rom;
  $("tile").disabled = !windows.size;
  desk.querySelector(".empty").hidden = windows.size > 0;
}
function focus(win) {
  for (const item of windows.values()) item.root.classList.toggle("active",item === win);
  win.root.style.zIndex = ++sequence;
}
function bounds(win, x, y, w, h) {
  w = Math.min(desk.clientWidth, Math.max(230,w));
  win.root.style.width=w+"px";
  const titleHeight=Math.max(35,win.bar.offsetHeight);
  h = Math.min(desk.clientHeight,win.minimized ? titleHeight+2 : Math.max(titleHeight+75,h));
  x = Math.min(Math.max(0,x),Math.max(0,desk.clientWidth-w));
  y = Math.min(Math.max(0,y),Math.max(0,desk.clientHeight-h));
  Object.assign(win.root.style,{left:x+"px",top:y+"px",width:w+"px",height:h+"px"});
}
function titleWidth(win) {
  const sample=element("strong","title-measure",win.label.textContent);
  win.bar.append(sample);
  const width=sample.getBoundingClientRect().width;
  sample.remove();
  return Math.ceil(width)+126;
}
function windowBounds(win) {
  const style=win.root.style;
  return [style.left,style.top,style.width,style.height].map(value=>Number.parseFloat(value));
}
function setMinimized(win,minimized) {
  if (win.minimized === minimized) return;
  const [x,y,w,h]=windowBounds(win);
  if (minimized) {
    win.expandedHeight=h;
    win.restore=null;
  }
  win.minimized=minimized;
  win.root.classList.toggle("minimized",minimized);
  win.minimize.textContent=minimized ? "+" : "−";
  const label=minimized ? "Restore minimized window" : "Minimize window";
  win.minimize.title=label;
  win.minimize.setAttribute("aria-label",label);
  bounds(win,x,y,w,minimized ? h : win.expandedHeight);
}
function tile() {
  const count = windows.size;
  if (!count) return;
  const cols = Math.min(Math.max(1,Math.floor(desk.clientWidth/240)), Math.ceil(Math.sqrt(count)));
  const rows = Math.ceil(count/cols);
  const w = Math.floor(desk.clientWidth/cols), h = Math.floor(desk.clientHeight/rows);
  let i=0;
  for (const win of windows.values()) {
    bounds(win,(i%cols)*w+4,Math.floor(i/cols)*h+4,w-8,h-8);
    i++;
  }
  if (h < 118) status("Workspace is too short to fit all open windows without overlap.");
}
function drag(handle,win,resize) {
  handle.addEventListener("pointerdown", event => {
    if (event.button !== 0 || event.target.closest("button")) return;
    event.preventDefault();
    focus(win);
    handle.setPointerCapture(event.pointerId);
    const [x,y,w,h]=windowBounds(win);
    const startX=event.clientX, startY=event.clientY;
    handle.onpointermove = e => {
      const dx=e.clientX-startX, dy=e.clientY-startY;
      if (resize) bounds(win,x,y,Math.min(w+dx,desk.clientWidth-x),Math.min(h+dy,desk.clientHeight-y));
      else bounds(win,x+dx,y+dy,w,h);
    };
    handle.onlostpointercapture = () => {handle.onpointermove=null;};
  });
}
function closeWindow(key,refreshNow=true) {
  const win=windows.get(key);
  win?.plotObserver?.disconnect();
  win?.root.remove();
  windows.delete(key);
  if (refreshNow) refresh();
}
function createWindow(key,label,width,height) {
  const existing = windows.get(key);
  if (existing) {
    existing.label.textContent=label;
    setMinimized(existing,false);
    focus(existing);
    return existing;
  }
  const root = element("article","frame"), bar = element("div","title");
  const meta = element("div","meta"), content = element("div","scroll");
  const grip = element("div","grip");
  const win = {root,bar,meta,content,label:element("strong",null,label),minimized:false,restore:null};
  win.minimize=button("−","Minimize window",()=>setMinimized(win,!win.minimized));
  bar.append(win.label,win.minimize,button("□","Maximize or restore",() => {
    setMinimized(win,false);
    if (win.restore) { bounds(win,...win.restore); win.restore=null; }
    else {
      win.restore=windowBounds(win);
      bounds(win,0,0,desk.clientWidth,desk.clientHeight);
    }
  }),button("×","Close window",() => closeWindow(key)));
  root.append(bar,meta,content,grip);
  const tools=element("div","map-window-tools");
  const isHex=key==="hex";
  win.view=isHex ? "Dump" : "Table";
  win.hexNumbers=isHex;
  win.viewButtons=new Map();
  const redraw=()=>isHex ? win.render() : drawMap(win,state.maps[win.mapIndex],typeof key !== "number");
  const views=isHex ? ["Dump","Grid","2D","3D"] : ["Table","2D","3D"];
  for (const view of views) {
    const control=button(view,view+" view",()=>{
      if (win.view===view) return;
      win.view=view;
      const [x,y,w,h]=windowBounds(win);
      if ((view==="2D" || view==="3D") && h<325) bounds(win,x,y,w,325);
      redraw();
    });
    win.viewButtons.set(view,control);
    tools.append(control);
  }
  win.format=element("select","grid-format");
  win.format.setAttribute("aria-label","Number format");
  for (const [name,label] of [["decimal","Dec"],["hex","Hex"]]) {
    const choice=element("option",null,label);
    choice.value=name;
    win.format.append(choice);
  }
  win.format.value=isHex ? "hex" : "decimal";
  win.format.hidden=true;
  win.format.onchange=()=>{
    win.hexNumbers=win.format.value==="hex";
    redraw();
  };
  tools.append(win.format);
  if (typeof key === "number") {
    win.mapIndex=key;
    win.addCandidate=button("Add to Map Pack","Add to Map Pack",()=>promoteCandidate(key));
    win.addCandidate.hidden=true;
    win.bulkEdit=button("Bulk Edit…","Bulk Edit",()=>openBulkEditor(win));
    win.bulkEdit.hidden=true;
    win.adjust=button("Interpolate…","Interpolate selected cells",()=>openAdjustEditor(win));
    win.adjust.hidden=true;
    win.inlineAdjust=createInlineAdjustment(win);
    win.restoreStock=button("Restore Stock","Restore selected cells to stock",()=>restoreStockCells(win));
    win.resampleAxis=button("Resample Axis","Resample map values when editing an axis breakpoint",()=>{
      win.resampleAxis.setAttribute("aria-pressed",String(win.resampleAxis.getAttribute("aria-pressed")!=="true"));
    });
    win.resampleAxis.setAttribute("aria-pressed","false");
    const actions=element("div","map-definition-actions");
    actions.append(win.inlineAdjust,win.adjust,win.bulkEdit,win.resampleAxis,win.restoreStock,button("Edit","Edit map definition",()=>openMapEditor(key)),
      button("Remove","Remove map definition",()=>removeMap(key)),win.addCandidate);
    tools.append(actions);
  }
  root.classList.add("map-window");
  root.insertBefore(tools,content);
  root.addEventListener("pointerdown",() => focus(win));
  desk.append(root);
  const shift = 16 + (windows.size % 10) * 28;
  bounds(win,shift,shift,Math.max(width,titleWidth(win)),height);
  windows.set(key,win);
  drag(bar,win,false);
  drag(grip,win,true);
  focus(win);
  refresh();
  return win;
}
function refreshView(win) {
  win.viewRequest=null;
  win.plotObserver?.disconnect();
  win.plotObserver=null;
  win.plotRedraw=null;
  win.format.hidden=win.view==="3D" || win.view==="Dump";
  for (const [view,control] of win.viewButtons) control.setAttribute("aria-pressed",view===win.view);
}
function plotReady(win,content,retry) {
  if (typeof renderMapPlot==="function") return true;
  const request={};
  win.viewRequest=request;
  content.replaceChildren(element("p","list-note","Loading plot…"));
  loadFeature("plot").then(()=>{
    if (win.root.isConnected && win.viewRequest===request) retry();
  },error=>{
    if (win.root.isConnected && win.viewRequest===request) {
      content.replaceChildren(element("p","list-note",error.message));
    }
  });
  return false;
}
function affectedMaps(edits) {
  let low=Infinity, high=-Infinity;
  for (const {offset,bytes,previous} of edits) {
    low=Math.min(low,offset);
    high=Math.max(high,offset+(bytes || previous).length);
  }
  const affected=new Set();
  const overlap=span=>span && span.start<high && span.start+span.length>low;
  for (const [index,map] of state.maps.entries()) {
    if (!map) continue;
    const codec=storage(map.data), axes=mapAxes(map);
    if ((codec && overlap({start:address(map.address)-state.base,length:map.rows*map.cols*codec.width})) ||
        overlap(binaryAxisSpan(axes.x,map.cols,state.base)) || overlap(binaryAxisSpan(axes.y,map.rows,state.base))) {
      affected.add(index);
      filterExtents.delete(map);
    }
  }
  return affected;
}
function updateWindows(edits) {
  const affected=edits ? affectedMaps(edits) : null;
  if (!affected) filterExtents=new WeakMap();
  refreshComparison(affected);
  for (const [key,win] of windows) {
    if (key === "hex") win.render();
    else if (!affected || affected.has(win.mapIndex)) {
      if (typeof key === "number") drawMap(win,state.maps[key]);
      else if (state.comparison) drawMap(win,state.maps[win.mapIndex],true);
    }
  }
  refresh();
}
function writeBinaryEdits(edits,message) {
  requireLibraryWrite();
  const changed=edits.filter(({offset,bytes})=>bytes.some((byte,index)=>byte!==state.rom[offset+index]));
  if (!changed.length) return [];
  const chunks=changed.map(({offset,bytes})=>({offset,previous:state.rom.slice(offset,offset+bytes.length)}));
  activeScan=null;
  for (const edit of changed) state.rom.set(edit.bytes,edit.offset);
  state.history.push({offset:chunks[0].offset,chunks});
  status(message);
  return changed;
}
function editValue(cell,value,label,apply,seed,restoreFocus) {
  if (cell.firstElementChild) return;
  const displayed=cell.textContent;
  const input = element("input");
  input.type = "text";
  input.inputMode = "decimal";
  input.setAttribute("aria-label",label);
  input.value = seed ?? (Number.isFinite(value) ? Number(value.toPrecision(12)) : "");
  let closed = false;
  function finish(commit,keyboard) {
    if (closed) return;
    closed = true;
    const rawInput = input.value.trim();
    let edits=[];
    if (commit) {
      try {
        const next=signedDecimal(rawInput);
        if (!Number.isFinite(next)) throw Error("Enter a finite numeric value.");
        edits=apply(next);
      } catch (error) { status(error.message); }
    }
    if (commit) {
      cell.textContent=displayed;
      if (!edits || edits.length) updateWindows(edits);
      restoreFocus?.();
    } else {
      cell.textContent=displayed;
      if (keyboard) cell.focus();
    }
  }
  input.onblur = () => finish(false,false);
  input.onkeydown = event => {
    if (event.key === "Enter" || event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      finish(event.key === "Enter",true);
    }
  };
  cell.replaceChildren(input);
  input.focus();
  if (seed===undefined) input.select();
}
function editorSeed(event) {
  return !event.ctrlKey && !event.metaKey && !event.altKey && /^[0-9.+−-]$/.test(event.key)
    ? event.key : undefined;
}
function bindValueEditor(cell,value,label,apply,restoreFocus) {
  cell.classList.add("editable");
  cell.tabIndex=0;
  cell.ondblclick=()=>editValue(cell,value,label,apply,undefined,restoreFocus);
  cell.onkeydown=event=>{
    if (event.target!==cell) return;
    const seed=editorSeed(event);
    if (event.key==="Enter" || event.key==="F2" || seed!==undefined) {
      event.preventDefault();
      editValue(cell,value,label,apply,seed,restoreFocus);
    }
  };
}
function gridSelectionIndices(selection,cols) {
  const firstRow=Math.min(Math.floor(selection.anchor/cols),Math.floor(selection.active/cols));
  const lastRow=Math.max(Math.floor(selection.anchor/cols),Math.floor(selection.active/cols));
  const firstCol=Math.min(selection.anchor%cols,selection.active%cols);
  const lastCol=Math.max(selection.anchor%cols,selection.active%cols);
  const indices=[];
  for (let row=firstRow;row<=lastRow;row++) {
    for (let col=firstCol;col<=lastCol;col++) indices.push(row*cols+col);
  }
  return indices;
}
function bindMapGrid(win,entries,rows,cols,map,headers) {
  const dimensions=rows+"x"+cols;
  if (win.grid?.dimensions!==dimensions) win.grid={dimensions,anchor:0,active:0};
  const selection=win.grid;
  let painted=[], dragAnchor=null, tabCell=null;
  function paint() {
    for (const index of painted) entries[index].cell.classList.remove("grid-selected","grid-active");
    painted=gridSelectionIndices(selection,cols);
    for (const index of painted) entries[index].cell.classList.add("grid-selected");
    const active=entries[selection.active].cell;
    active.classList.add("grid-active");
    if (tabCell) tabCell.tabIndex=-1;
    active.tabIndex=0;
    tabCell=active;
  }
  function move(active,anchor=active) {
    selection.active=active;
    selection.anchor=anchor;
    paint();
    entries[active].cell.focus();
  }
  for (const [axis,cells] of Object.entries(headers)) {
    for (const [index,cell] of cells.entries()) {
      cell.addEventListener("keydown",event=>{
        if (event.target!==cell) return;
        const step=axis==="x" ? {ArrowLeft:-1,ArrowRight:1}[event.key] :
          {ArrowUp:-1,ArrowDown:1}[event.key];
        if (step) {
          event.preventDefault();
          cells[Math.max(0,Math.min(cells.length-1,index+step))].focus();
        } else if (axis==="x" ? event.key==="ArrowDown" : event.key==="ArrowRight") {
          event.preventDefault();
          move(axis==="x" ? index : index*cols);
        }
      });
    }
  }
  function startEdit(index,seed) {
    if (!entries[index].editable) return;
    if (!painted.includes(index)) move(index);
    const targets=gridSelectionIndices(selection,cols).map(i=>entries[i]);
    if (targets.some(entry=>!entry.editable)) {status("Select only editable cells.");return;}
    editValue(entries[index].cell,entries[index].value,"Cell value",next=>{
      const bytes=encode(next,map.data,map.value?.conversion);
      return writeBinaryEdits(targets.map(({offset})=>({offset,bytes})),
        "Updated "+targets.length+" "+(targets.length===1 ? "cell" : "cells")+" in "+title(map));
    },seed,()=>win.content.querySelector("td.grid-active")?.focus());
  }
  for (const [index,entry] of entries.entries()) {
    const {cell}=entry;
    cell.classList.add("map-cell");
    cell.tabIndex=-1;
    cell.onpointerdown=event=>{
      if (event.button!==0 || event.target!==cell) return;
      event.preventDefault();
      dragAnchor=index;
      const endDrag=()=>{
        dragAnchor=null;
        document.removeEventListener("pointerup",endDrag);
        document.removeEventListener("pointercancel",endDrag);
      };
      document.addEventListener("pointerup",endDrag);
      document.addEventListener("pointercancel",endDrag);
      if (event.ctrlKey || event.shiftKey) move(index,selection.anchor);
      else if (painted.includes(index)) cell.focus();
      else move(index);
    };
    cell.onpointerenter=event=>{
      if (dragAnchor!==null && (event.buttons&1)) move(index,dragAnchor);
    };
    cell.ondblclick=event=>{if (event.target===cell) startEdit(index);};
    cell.onkeydown=event=>{
      if (event.target!==cell) return;
      const direction={ArrowLeft:[0,-1],ArrowRight:[0,1],ArrowUp:[-1,0],ArrowDown:[1,0]}[event.key];
      if (direction) {
        event.preventDefault();
        if (!event.ctrlKey && !event.shiftKey) {
          if (event.key==="ArrowUp" && index<cols) {headers.x[index].focus();return;}
          if (event.key==="ArrowLeft" && index%cols===0) {headers.y[Math.floor(index/cols)].focus();return;}
        }
        const row=Math.max(0,Math.min(rows-1,Math.floor(index/cols)+direction[0]));
        const col=Math.max(0,Math.min(cols-1,index%cols+direction[1]));
        move(row*cols+col,event.ctrlKey || event.shiftKey ? selection.anchor : row*cols+col);
      } else {
        const seed=editorSeed(event);
        if (entry.editable && (event.key==="Enter" || event.key==="F2" || seed!==undefined)) {
          event.preventDefault();
          startEdit(index,seed);
        }
      }
    };
  }
  paint();
}
let bulkContext=null;
function bulkTarget(map) {
  if (!map || map.candidate) return null;
  const codec=storage(map.data), start=address(map.address)-state.base;
  if (!codec || !state.rom || !Number.isSafeInteger(start) || start<0 ||
      start+map.rows*map.cols*codec.width>state.rom.length) return null;
  return {map,codec,start};
}
function openBulkEditor(win) {
  const source=bulkTarget(state.maps[win.mapIndex]);
  if (!source || !win.grid) return;
  const {rows,cols}=source.map;
  const choices=new Map();
  for (const [index,map] of state.maps.entries()) {
    if (index===win.mapIndex || map?.rows!==rows || map.cols!==cols) continue;
    const target=bulkTarget(map);
    if (target) choices.set(index,target);
  }
  if (!choices.size) {status("No other editable maps have this size.");return;}
  const indices=gridSelectionIndices(win.grid,cols);
  bulkContext={win,source,choices,indices,rom:state.rom,base:state.base};
  $("bulk-summary").textContent=title(source.map)+" · "+cols+" × "+rows+" · "+indices.length+
    (indices.length===1 ? " selected cell" : " selected cells");
  const list=$("bulk-maps");
  list.replaceChildren();
  for (const [index,{map}] of choices) {
    const label=element("label"), check=element("input");
    check.type="checkbox";
    check.name="bulkTarget";
    check.value=index;
    label.append(check,element("span",null,title(map)),element("small",null,map.address));
    list.append(label);
  }
  const field=$("bulk-form").elements.namedItem("bulkValue");
  field.value="";
  $("bulk-error").hidden=true;
  $("apply-bulk").disabled=true;
  $("bulk-editor").showModal();
  field.focus();
}
function applyBulkEdit(event) {
  event.preventDefault();
  const fields=new FormData(event.currentTarget);
  const error=$("bulk-error");
  try {
    const context=bulkContext;
    if (!context || state.rom!==context.rom || state.base!==context.base ||
        state.maps[context.win.mapIndex]!==context.source.map) {
      throw Error("The source map or binary changed. Reopen Bulk Edit.");
    }
    const indices=fields.getAll("bulkTarget").map(Number);
    if (!indices.length) throw Error("Select at least one other map.");
    const value=signedDecimal(fields.get("bulkValue"));
    if (!Number.isFinite(value)) throw Error("Enter a finite numeric value.");
    const targets=[context.source];
    for (const index of indices) {
      const target=context.choices.get(index);
      if (!target || state.maps[index]!==target.map) throw Error("A selected map changed. Reopen Bulk Edit.");
      targets.push(target);
    }
    const writes=new Map();
    for (const {map,codec,start} of targets) {
      let bytes;
      try {bytes=encode(value,map.data,map.value?.conversion);}
      catch (failure) {throw Error(title(map)+": "+failure.message);}
      for (const index of context.indices) {
        const offset=start+mapCellOffset(map,Math.floor(index/map.cols),index%map.cols,codec.width);
        for (const [i,byte] of bytes.entries()) {
          const existing=writes.get(offset+i);
          if (existing!==undefined && existing!==byte) throw Error("The selected maps overlap with conflicting byte values.");
          writes.set(offset+i,byte);
        }
      }
    }
    const edits=[];
    for (const offset of [...writes.keys()].sort((a,b)=>a-b)) {
      const last=edits[edits.length-1];
      if (last && offset===last.offset+last.bytes.length) last.bytes.push(writes.get(offset));
      else edits.push({offset,bytes:[writes.get(offset)]});
    }
    const changed=writeBinaryEdits(edits,"Bulk edit applied to "+targets.length+" maps");
    $("bulk-editor").close();
    bulkContext=null;
    if (changed.length) updateWindows(changed);
    context.win.content.querySelector("td.grid-active")?.focus();
  } catch (failure) {
    error.textContent=failure.message;
    error.hidden=false;
  }
}
let adjustContext=null;
function selectedAdjustment(win) {
  const target=bulkTarget(state.maps[win.mapIndex]);
  if (!target || !win.grid) return null;
  return {win,target,indices:gridSelectionIndices(win.grid,target.map.cols),rom:state.rom,base:state.base};
}
function createInlineAdjustment(win) {
  const form=element("form","inline-adjust");
  form.hidden=true;
  const operation=element("select");
  operation.setAttribute("aria-label","Cell adjustment operation");
  for (const [value,label] of [["multiply","Multiply"],["add","Add"],["percent","Percentage"]]) {
    const option=element("option",null,label);
    option.value=value;
    operation.append(option);
  }
  const field=element("input");
  field.placeholder="Value";
  field.inputMode="decimal";
  field.autocomplete="off";
  field.title="Press Return to apply to the selected cells";
  field.setAttribute("aria-label","Cell adjustment value");
  operation.onchange=()=>{
    field.placeholder=operation.value==="percent" ? "Change %" : "Value";
  };
  form.append(operation,field);
  form.onsubmit=event=>{
    event.preventDefault();
    try {
      const {edits}=adjustmentPlan(selectedAdjustment(win),operation.value,signedDecimal(field.value));
      if (edits.length) {
        const changed=writeBinaryEdits(edits,"Adjusted "+edits.length+" "+(edits.length===1 ? "cell" : "cells"));
        updateWindows(changed);
      } else status("No stored values changed.");
      field.value="";
      win.content.querySelector("td.grid-active")?.focus();
    } catch (error) {
      status(error.message);
      field.select();
    }
  };
  return form;
}
function interpolationWeights(values,first,last) {
  if (first===last) return [0];
  const portion=values.slice(first,last+1);
  const distance=portion.at(-1)-portion[0];
  const ordered=Number.isFinite(distance) && distance!==0 && portion.every((value,index)=>
    Number.isFinite(value) && (index===0 || (distance>0 ? value>portion[index-1] : value<portion[index-1])));
  return Array.from({length:last-first+1},(_,index)=>ordered ?
    (portion[index]-portion[0])/distance : index/(last-first));
}
function openAdjustEditor(win) {
  adjustContext=selectedAdjustment(win);
  if (!adjustContext) return;
  const {target,indices}=adjustContext;
  $("adjust-summary").textContent=title(target.map)+" · "+indices.length+
    (indices.length===1 ? " selected cell" : " selected cells");
  const form=$("adjust-form");
  form.elements.namedItem("operation").value="x";
  refreshAdjustment();
  $("adjust-editor").showModal();
  form.elements.namedItem("operation").focus();
}
function adjustmentPlan(context,operation,operand) {
  if (!context || state.rom!==context.rom || state.base!==context.base ||
      state.maps[context.win.mapIndex]!==context.target.map) {
    throw Error("The map or binary changed. Reopen Adjust.");
  }
  const {map,codec,start}=context.target;
  if (["multiply","add","percent"].includes(operation) && !Number.isFinite(operand)) {
    throw Error("Enter a finite adjustment value.");
  }
  const first=context.indices[0], last=context.indices.at(-1);
  const r0=Math.floor(first/map.cols), r1=Math.floor(last/map.cols), c0=first%map.cols, c1=last%map.cols;
  if (operation==="x" && c1-c0<2) throw Error("Select at least three columns for X interpolation.");
  if (operation==="y" && r1-r0<2) throw Error("Select at least three rows for Y interpolation.");
  if (operation==="xy" && (r0===r1 || c0===c1)) throw Error("Select a rectangle spanning multiple rows and columns.");
  const axes=mapAxes(map), conversion=map.value?.conversion;
  const at=(row,col)=>start+mapCellOffset(map,row,col,codec.width);
  const read=(row,col)=>scaled(readRaw(state.rom,at(row,col),codec),conversion);
  const xs=operation==="x" || operation==="xy" ?
    interpolationWeights(axisPoints(axes.x,map.cols,state.rom,state.base),c0,c1) : [];
  const ys=operation==="y" || operation==="xy" ?
    interpolationWeights(axisPoints(axes.y,map.rows,state.rom,state.base),r0,r1) : [];
  const mix=(a,b,t)=>a*(1-t)+b*t;
  const edits=[], examples=[];
  for (const index of context.indices) {
    const row=Math.floor(index/map.cols), col=index%map.cols, offset=at(row,col);
    const before=read(row,col);
    if (!Number.isFinite(before)) throw Error("The selection contains a non-finite value.");
    let after;
    switch(operation) {
      case "multiply": after=before*operand;break;
      case "add": after=before+operand;break;
      case "percent": after=before*(1+operand/100);break;
      case "x": after=mix(read(row,c0),read(row,c1),xs[col-c0]);break;
      case "y": after=mix(read(r0,col),read(r1,col),ys[row-r0]);break;
      case "xy": after=mix(mix(read(r0,c0),read(r0,c1),xs[col-c0]),
        mix(read(r1,c0),read(r1,c1),xs[col-c0]),ys[row-r0]);break;
      default: throw Error("Choose an adjustment operation.");
    }
    if (before===after) continue;
    let bytes;
    try {bytes=encode(after,map.data,conversion);}
    catch (error) {throw Error("Row "+(row+1)+", column "+(col+1)+": "+error.message);}
    if (!bytes.some((byte,i)=>byte!==state.rom[offset+i])) continue;
    edits.push({offset,bytes});
    if (examples.length<4) {
      const precision=map.value?.precision;
      const stored=scaled(readRaw(bytes,0,codec),conversion);
      examples.push("R"+(row+1)+" C"+(col+1)+": "+format(before,precision)+" → "+format(stored,precision));
    }
  }
  return {edits,examples};
}
function refreshAdjustment() {
  const form=$("adjust-form");
  try {
    const {edits,examples}=adjustmentPlan(adjustContext,form.elements.namedItem("operation").value);
    $("adjust-preview").textContent=edits.length ?
      edits.length+" changed "+(edits.length===1 ? "cell" : "cells")+"\n"+examples.join("\n") :
      "No stored values would change.";
    $("apply-adjust").disabled=!edits.length;
  } catch (error) {
    $("adjust-preview").textContent=error.message;
    $("apply-adjust").disabled=true;
  }
}
function applyAdjustment(event) {
  event.preventDefault();
  try {
    const {edits}=adjustmentPlan(adjustContext,event.currentTarget.elements.namedItem("operation").value);
    if (!edits.length) return;
    const {win}=adjustContext;
    const changed=writeBinaryEdits(edits,"Adjusted "+edits.length+" "+(edits.length===1 ? "cell" : "cells"));
    $("adjust-editor").close();
    adjustContext=null;
    updateWindows(changed);
    win.content.querySelector("td.grid-active")?.focus();
  } catch (error) {
    $("adjust-preview").textContent=error.message;
  }
}
function restoreStockCells(win) {
  const map=state.maps[win.mapIndex], codec=storage(map?.data);
  if (!map || !codec || !state.original || !win.grid) return;
  const start=address(map.address)-state.base;
  if (!Number.isSafeInteger(start) || start<0 || start+map.rows*map.cols*codec.width>state.original.length) return;
  const edits=gridSelectionIndices(win.grid,map.cols).map(index=>{
    const offset=start+mapCellOffset(map,Math.floor(index/map.cols),index%map.cols,codec.width);
    return {offset,bytes:state.original.subarray(offset,offset+codec.width)};
  });
  const changed=writeBinaryEdits(edits,"Restored selected cells to stock in "+title(map));
  if (changed.length) updateWindows(changed);
  else status("The selected cells already match stock.");
}

function previewAxisResampling(win,map,axes,key,index,next) {
  const rom=state.rom, base=state.base, previousEdit=state.history[state.history.length-1];
  const axis=axes[key], count=key==="x" ? map.cols : map.rows;
  const before=axisPoints(axis,count,rom,base), after=before.slice();
  const axisEdits=axis?.source==="image" ? encodeAxisEdit(axis,count,index,next,rom,base) : [];
  const codec=storage(map.data), start=address(map.address)-base;
  if (!codec || !Number.isSafeInteger(start) || start<0 || start+map.rows*map.cols*codec.width>rom.length) {
    throw Error("The map is outside the loaded binary.");
  }
  if (axisEdits.length) {
    const span=binaryAxisSpan(axis,count,base);
    const overlaps=(start,length,edit)=>edit.offset<start+length && edit.offset+edit.bytes.length>start;
    if (axisEdits.some(edit=>overlaps(start,map.rows*map.cols*codec.width,edit))) {
      throw Error("The axis overlaps the table cells.");
    }
    const otherKey=key==="x" ? "y" : "x";
    const otherAxis=binaryAxisSpan(axes[otherKey],key==="x" ? map.rows : map.cols,base);
    const shared=(otherSpan)=>otherSpan && axisEdits.some(edit=>overlaps(otherSpan.start,otherSpan.length,edit));
    if (shared(otherAxis) || state.maps.some(other=>{
      if (!other || other===map || other.candidate) return false;
      const otherAxes=mapAxes(other);
      return shared(binaryAxisSpan(otherAxes.x,other.cols,base)) || shared(binaryAxisSpan(otherAxes.y,other.rows,base));
    })) throw Error("This axis is shared. Turn resampling off to edit the shared breakpoint directly.");
    const staged=rom.slice(span.start,span.start+span.length);
    for (const edit of axisEdits) staged.set(edit.bytes,edit.offset-span.start);
    const stored=axisPoints(axis,count,staged,address(axis.address));
    for (let i=0;i<count;i++) after[i]=stored[i];
  } else after[index]=next;
  if (after.length!==count || before.length!==count) throw Error("Every breakpoint needs a value for resampling.");
  const brackets=resampleBrackets(before,after);
  const conversion=map.value?.conversion, precision=map.value?.precision ?? 0;
  const cells=[], samples=[];
  const offsetAt=(row,col)=>start+mapCellOffset(map,row,col,codec.width);
  for (let row=0;row<map.rows;row++) {
    for (let col=0;col<map.cols;col++) {
      const current=key==="x" ? col : row;
      const {left,right,weight}=brackets[current];
      if (left===current && right===current) continue;
      const read=position=>scaled(readRaw(rom,key==="x" ? offsetAt(row,position) : offsetAt(position,col),codec),conversion);
      const a=read(left), b=read(right), offset=offsetAt(row,col);
      const bytes=encode(a+(b-a)*weight,map.data,conversion);
      if (bytes.every((byte,i)=>byte===rom[offset+i])) continue;
      cells.push({offset,bytes});
      if (samples.length<12) samples.push("Row "+(row+1)+", column "+(col+1)+" · "+
        format(read(current),precision)+" → "+format(scaled(readRaw(bytes,0,codec),conversion),precision));
    }
  }
  const dialog=$("axis-resample-dialog");
  $("axis-resample-title").textContent="Resample "+key.toUpperCase()+" axis";
  $("axis-resample-description").textContent="Breakpoint "+(index+1)+" · "+before[index]+" → "+after[index]+
    " · "+cells.length+" "+(cells.length===1 ? "cell changes" : "cells change");
  $("axis-resample-samples").replaceChildren(...samples.map(sample=>element("li",null,sample)));
  $("axis-resample-more").textContent=cells.length>samples.length ? "Showing the first "+samples.length+" changed cells." : "";
  $("axis-resample-apply").onclick=()=>{
    if (state.rom!==rom || state.base!==base || state.maps[win.mapIndex]!==map ||
        state.history[state.history.length-1]!==previousEdit) {
      dialog.close();
      status("The map changed. Edit the breakpoint again to refresh the preview.");
      return;
    }
    const message="Resampled "+key.toUpperCase()+" axis in "+title(map);
    const edits=writeBinaryEdits([...axisEdits,...cells],message);
    if (!axisEdits.length) {
      const replacement={...map,...axes,[key]:{...axis,source:"editable",values:after,
        value:{...axis?.value,precision:Math.max(axis?.value?.precision ?? 0,Number.isInteger(next) ? 0 : 6)}},axisOrder:"display"};
      const mapUndo={index:win.mapIndex,before:map,after:replacement};
      state.maps[win.mapIndex]=replacement;
      state.mapsDirty=true;
      if (edits.length) state.history[state.history.length-1].mapUndo=mapUndo;
      else state.history.push({chunks:[],mapUndo});
    }
    dialog.close();
    updateWindows(axisEdits.length ? edits : undefined);
    status(message);
  };
  dialog.showModal();
  return [];
}

function drawMap(win,map,reference=false) {
  refreshView(win);
  if ((win.view==="2D" || win.view==="3D") &&
      !plotReady(win,win.content,()=>drawMap(win,typeof win.mapIndex==="number" ? state.maps[win.mapIndex] : map,reference))) return;
  if (win.addCandidate) win.addCandidate.hidden=!map.candidate || libraryReadOnly;
  win.meta.classList.remove("has-heat");
  const rom=reference ? state.comparison.bytes : state.rom;
  const otherRom=reference ? state.rom : state.comparison?.bytes;
  const {cols,rows} = map;
  const base = address(map.address) - state.base;
  const codec = storage(map.data);
  const precision = map.value?.precision;
  const hexGrid=win.view==="Table" && win.hexNumbers;
  const layoutOK = Number.isSafeInteger(rows) && Number.isSafeInteger(cols) &&
    rows > 0 && cols > 0 && rows*cols <= 50000 && cols <= 1024;
  const valid = layoutOK && rom && codec && Number.isSafeInteger(base) &&
    base >= 0 && base+rows*cols*codec.width <= rom.length;
  if (win.bulkEdit) win.bulkEdit.hidden=!valid || libraryReadOnly || map.candidate || hexGrid || win.view!=="Table";
  if (win.adjust) win.adjust.hidden=!valid || libraryReadOnly || map.candidate || hexGrid || win.view!=="Table";
  if (win.inlineAdjust) win.inlineAdjust.hidden=win.adjust.hidden;
  if (win.restoreStock) win.restoreStock.hidden=win.resampleAxis.hidden=!valid || libraryReadOnly || map.candidate || win.view!=="Table";
  const note = !rom ? "Open matching binary to see values"
    : !layoutOK || !codec ? "Unsupported map layout or cell encoding"
    : !valid ? "Outside loaded range 0x"+hex(state.base)+"–0x"+hex(state.base+rom.length-1)
        +" · Check Binary Base for a partial read"
    : map.candidate ? "Unconfirmed candidate" : win.view==="2D" ? "Address trace" : hexGrid ? "Raw hexadecimal cells"
    : reference ? "Read-only comparison" : win.view==="3D" ? "" : "Type to edit · Return to apply · Esc to cancel";
  win.meta.textContent = [map.address,cols+" × "+rows,map.value?.units,note].filter(Boolean).join("  ·  ");
  if (!layoutOK || !codec) {
    win.content.replaceChildren(element("p","list-note","This map uses an unsupported layout or cell encoding."));
    return;
  }
  if (win.view==="2D") {
    if (!valid) {
      win.content.replaceChildren(element("p","list-note",note));
      return;
    }
    const digits=codec.width*2;
    const values=Float64Array.from({length:rows*cols},(_,index)=>{
      const offset=base+index*codec.width;
      return win.hexNumbers ? readBits(rom,offset,codec) : scaled(readRaw(rom,offset,codec),map.value?.conversion);
    });
    const display=win.hexNumbers ? value=>"0x"+hex(Math.round(value),digits) : value=>format(value,precision);
    renderAddressTrace(win,{values,start:address(map.address),stride:codec.width,display});
    return;
  }
  const axes=mapAxes(map);
  const xs=axisPoints(axes.x,cols,rom,state.base), ys=axisPoints(axes.y,rows,rom,state.base);
  if (win.view==="3D") {
    if (!valid) {
      win.content.replaceChildren(element("p","list-note",note));
      return;
    }
    const values=new Float64Array(rows*cols);
    let low=Infinity, high=-Infinity;
    for (let row=0; row<rows; row++) {
      for (let col=0; col<cols; col++) {
        const offset=base+mapCellOffset(map,row,col,codec.width);
        const value=scaled(readRaw(rom,offset,codec),map.value?.conversion);
        values[row*cols+col]=value;
        if (Number.isFinite(value)) {low=Math.min(low,value);high=Math.max(high,value);}
      }
    }
    if (!Number.isFinite(low)) {
      win.content.replaceChildren(element("p","list-note","No finite values to plot."));
      return;
    }
    showHeatLegend(win,low,high,precision);
    renderMapPlot(win,map,values,xs,ys,low,high);
    return;
  }
  const table = element("table");
  const head = table.createTHead().insertRow();
  const referenceX=otherRom ? axisPoints(axes.x,cols,otherRom,state.base) : [];
  const referenceY=otherRom ? axisPoints(axes.y,rows,otherRom,state.base) : [];
  function axisLabel(value, other, axis, index, count, key) {
    const precision=axis?.value?.precision;
    const label=element("th",null,format(value,precision));
    label.dataset.axisPoint=key+index;
    label.tabIndex=-1;
    const codec=axis?.source==="image" ? storage(axis.data) : null;
    const start=address(axis?.address);
    const storedIndex=axis?.stored==="backwards" ? count-1-index : index;
    const details=[];
    if (codec && Number.isSafeInteger(start)) details.push("Axis address 0x"+hex(start+storedIndex*codec.width));
    if (Number.isFinite(value) && Number.isFinite(other) && value !== other) {
      label.classList.add("comparison-difference");
      details.push("Other binary: "+format(other,precision));
    }
    if (!reference && !libraryReadOnly && !map.candidate && Number.isFinite(value) &&
        (!axis || ["image","editable","ordinal"].includes(axis.source))) {
      const axisName=key.toUpperCase()+" axis";
      details.push("Type or press Return to edit "+axisName);
      bindValueEditor(label,value,axisName+" value",next=>{
        if (next===value) return [];
        if (win.resampleAxis?.getAttribute("aria-pressed")==="true") {
          return previewAxisResampling(win,map,axes,key,index,next);
        }
        if (axis?.source==="image") {
          const edits=encodeAxisEdit(axis,count,index,next,state.rom,state.base);
          return writeBinaryEdits(edits,"Updated "+axisName+" for "+title(map));
        }
        const values=axisPoints(axis,count,state.rom,state.base).slice();
        values[index]=next;
        const precision=Math.max(axis?.value?.precision ?? 0,Number.isInteger(next) ? 0 : 6);
        state.maps[win.mapIndex]={...map,...axes,[key]:{...axis,source:"editable",values,
          value:{...axis?.value,precision}},axisOrder:"display"};
        state.mapsDirty=true;
        status("Updated "+axisName+" for "+title(map)+" · Save Maps to keep the definition");
      },()=>win.content.querySelector('[data-axis-point="'+key+index+'"]')?.focus());
    }
    if (details.length) label.title=details.join(" · ");
    return label;
  }
  const axisUnits = [axes.y,axes.x].map(axis=>axis?.value?.units || axis?.value?.description || "").filter(Boolean).join(" / ");
  head.append(element("th",null,axisUnits || "Y / X"));
  const headers={x:[],y:[]};
  for (let c=0; c<cols; c++) {
    const header=axisLabel(xs[c],referenceX[c],axes.x,c,cols,"x");
    head.append(header);
    headers.x.push(header);
  }
  const body = table.createTBody();
  const heatCells = [];
  const entries=[];
  const visits=libraryOverlay && libraryOverlay.mapIndex===win.mapIndex && !reference ? libraryOverlayCounts(cols,rows,xs,ys) : null;
  let low=Infinity, high=-Infinity;
  for (let r=0; r<rows; r++) {
    const row=body.insertRow();
    const header=axisLabel(ys[r],referenceY[r],axes.y,r,rows,"y");
    row.append(header);
    headers.y.push(header);
    for (let c=0; c<cols; c++) {
      const offset=base+mapCellOffset(map,r,c,codec.width);
      const raw=valid ? readRaw(rom,offset,codec) : NaN;
      const value=scaled(raw,map.value?.conversion);
      const cell=row.insertCell();
      const editable=Boolean(valid && Number.isFinite(value) && !reference && !libraryReadOnly && !hexGrid && !map.candidate);
      entries.push({cell,offset,value,editable});
      if (editable) cell.classList.add("editable");
      const bits=valid && hexGrid ? readBits(rom,offset,codec) : NaN;
      cell.textContent = Number.isFinite(bits) ? "0x"+hex(bits,codec.width*2) : format(value,precision);
      if (!valid || (!Number.isFinite(value) && !hexGrid)) continue;
      cell.classList.add("heat-cell");
      const heat=hexGrid ? bits : value;
      heatCells.push({cell,value:heat});
      low=Math.min(low,heat);
      high=Math.max(high,heat);
      cell.title = "Map address 0x"+hex(offset+state.base)+" · file offset 0x"+hex(offset)+" · raw "+raw;
      if (visits?.[r*cols+c]) {
        cell.dataset.logVisits=String(visits[r*cols+c]);
        cell.title+=" · "+visits[r*cols+c]+" log samples";
      }
      if (otherRom && compareBytes(rom,otherRom,offset,codec.width)) {
        cell.classList.add("comparison-difference");
        const other=readRaw(otherRom,offset,codec);
        const otherValue=hexGrid ? "0x"+hex(readBits(otherRom,offset,codec),codec.width*2) :
          format(scaled(other,map.value?.conversion),precision);
        cell.title+=" · other binary "+otherValue;
      }
      if (reference) continue;
      cell.classList.toggle("changed",compareBytes(rom,state.original,offset,codec.width));
    }
  }
  if (heatCells.length) {
    for (const {cell,value} of heatCells) cell.style.backgroundColor=heatColor(value,low,high);
    showHeatLegend(win,low,high,precision,hexGrid ? codec.width*2 : 0);
  }
  const {scrollLeft,scrollTop} = win.content;
  bindMapGrid(win,entries,rows,cols,map,headers);
  win.content.replaceChildren(table);
  win.content.scrollTo(scrollLeft,scrollTop);
}
function showHeatLegend(win,low,high,precision,hexDigits=0) {
  const details=element("span","map-meta",win.meta.textContent);
  details.title=details.textContent;
  win.meta.classList.add("has-heat");
  win.meta.replaceChildren(details,heatLegend(low,high,precision,hexDigits));
}
function showMap(i) {
  const map=state.maps[i];
  const name=title(map);
  const width=Math.min(830,95+map.cols*72), height=Math.min(560,135+map.rows*25);
  if (state.comparison && state.differences[i] === true) {
    const primary=createWindow(i,"Primary · "+name,width,height);
    const reference=createWindow("reference:"+i,"Comparison · "+name,width,height);
    reference.mapIndex=i;
    primary.restore=reference.restore=null;
    const primaryWidth=Math.max(230,titleWidth(primary))+8;
    const referenceWidth=Math.max(230,titleWidth(reference))+8;
    const middle=Math.floor(desk.clientWidth/2);
    const half=primaryWidth+referenceWidth <= desk.clientWidth
      ? Math.max(primaryWidth,Math.min(middle,desk.clientWidth-referenceWidth)) : middle;
    bounds(primary,4,4,half-8,height);
    bounds(reference,half+4,4,desk.clientWidth-half-8,height);
    drawMap(primary,map);
    drawMap(reference,map,true);
    focus(primary);
    primary.content.querySelector("td.grid-active")?.focus();
    return;
  }
  if (windows.has(i)) {
    const win=windows.get(i);
    setMinimized(win,false);
    focus(win);
    win.content.querySelector("td.grid-active")?.focus();
    return;
  }
  const win=createWindow(i,name,width,height);
  drawMap(win,map);
  win.content.querySelector("td.grid-active")?.focus();
}
function showHex(offset) {
  const target=Number.isInteger(offset) ? offset : null;
  if (windows.has("hex")) {
    setMinimized(windows.get("hex"),false);
    const current=windows.get("hex");
    focus(current);
    if (target!==null) current.revealOffset(target);
    return;
  }
  const win=createWindow("hex","Binary hex view",690,490);
  win.meta.classList.add("has-heat");
  const form=element("form","hex-controls"), input=element("input"), label=element("label",null,"File offset (hex)");
  input.id="hex-address";
  label.htmlFor=input.id;
  input.value="0";
  const go=element("button",null,"Go");
  const pre=element("pre","hex-content");
  const page=element("div","hex-page");
  win.content.classList.add("hex-workspace");
  const word=element("select","trace-control");
  const widths=[["8","8-bit"],["16le","16-bit LE"],["16be","16-bit BE"],["32le","32-bit LE"],["32be","32-bit BE"]];
  for (const [value,label] of widths) {
    const option=element("option",null,label);
    option.value=value;
    word.append(option);
  }
  word.value="16le";
  word.setAttribute("aria-label","Trace word width and byte order");
  const length=element("select","trace-control");
  for (const size of [256,512,1024,4096]) {
    const option=element("option",null,size+" bytes");
    option.value=size;
    length.append(option);
  }
  length.value="1024";
  length.setAttribute("aria-label","Trace page size");
  word.onchange=length.onchange=()=>win.render();
  const pageLength=()=>win.view==="2D" ? Number(length.value) : 256;
  const previous=button("‹","Previous page",()=>jump(-pageLength()));
  const next=button("›","Next page",()=>jump(pageLength()));
  previous.type=next.type="button";
  form.append(label,input,go,previous,next,word,length);
  win.content.append(form,page);
  let start=0;
  function jump(delta) {
    start=Math.min(state.rom.length-1,Math.max(0,start+delta));
    input.value=hex(start);
    win.render();
  }
  win.revealOffset=offset=>{
    start=offset;
    win.view="Dump";
    win.hexNumbers=true;
    win.format.value="hex";
    jump(0);
  };
  form.onsubmit=e=>{
    e.preventDefault();
    const offset=address("0x"+input.value.trim().replace(/^0x/i,""));
    if (!Number.isSafeInteger(offset) || offset>=state.rom.length) {status("Address is outside the binary.");return;}
    start=offset;
    jump(0);
  };
  win.render=()=>{
    refreshView(win);
    if ((win.view==="2D" || win.view==="3D") && !plotReady(win,page,win.render)) return;
    start=Math.min(start,state.rom.length-1);
    input.value=hex(start);
    const trace=win.view==="2D";
    word.hidden=length.hidden=!trace;
    const bytes=state.rom.subarray(start,start+pageLength());
    const digits=win.view==="3D" || win.hexNumbers ? 2 : 0;
    const info=element("span","map-meta",state.bin+"  ·  "+state.rom.length.toLocaleString()+" bytes  ·  0x"+
      hex(start)+"–0x"+hex(start+bytes.length-1));
    win.meta.replaceChildren(info);
    if (!trace) win.meta.append(heatLegend(0,255,0,win.view==="Dump" ? 2 : digits));
    previous.disabled=start===0;
    next.disabled=start+bytes.length>=state.rom.length;
    if (trace) {
      const bits=Number.parseInt(word.value,10);
      const codec=storage({bits,endian:word.value.endsWith("be") ? "big" : "little"});
      const stride=codec.width;
      const values=Array.from({length:Math.floor(bytes.length/stride)},(_,index)=>readRaw(bytes,index*stride,codec));
      const regions=[];
      for (const map of state.maps) {
        if (!map) continue;
        const width=storage(map.data)?.width;
        const offset=address(map.address)-state.base;
        const end=offset+map.rows*map.cols*width;
        if (Number.isSafeInteger(offset) && Number.isSafeInteger(end) && end>offset &&
            end>start && offset<start+bytes.length) {
          regions.push({start:offset,end,name:title(map)});
        }
      }
      const display=win.hexNumbers ? value=>"0x"+hex(Math.round(value),stride*2) : value=>format(value);
      renderAddressTrace(win,{values,start,stride,display,regions,container:page,axisName:"File offset"});
      return;
    }
    if (win.view==="3D") {
      const cols=Math.min(16,bytes.length), rows=Math.ceil(bytes.length/cols);
      const values=Float64Array.from({length:cols*rows},(_,index)=>bytes[index] ?? NaN);
      const columns=Array.from({length:cols},(_,index)=>index);
      const lines=Array.from({length:rows},(_,index)=>start+index*16);
      renderMapPlot(win,{cols,rows,x:{value:{description:"Column"}},y:{value:{description:"File offset"}},
        value:{units:"Byte"}},values,columns,lines,0,255,page);
      return;
    }
    if (win.view==="Grid") {
      const table=element("table","value-grid hex-grid");
      table.setAttribute("aria-label","Binary byte grid");
      const head=table.createTHead().insertRow();
      head.append(element("th",null,"Offset"));
      for (let col=0; col<16; col++) head.append(element("th",null,"+"+hex(col,1)));
      const body=table.createTBody();
      for (let row=0; row<bytes.length; row+=16) {
        const line=body.insertRow();
        line.append(element("th",null,hex(start+row,8)));
        for (let col=0; col<16; col++) {
          const offset=row+col;
          const cell=line.insertCell();
          if (offset>=bytes.length) {cell.textContent="—";continue;}
          const value=bytes[offset];
          cell.textContent=win.hexNumbers ? hex(value,2) : String(value);
          cell.className="heat-cell";
          cell.style.backgroundColor=heatColor(value,0,255);
          cell.title="File offset 0x"+hex(start+offset)+" · 0x"+hex(value,2)+" · "+value;
        }
      }
      page.replaceChildren(table);
      return;
    }
    const lines=document.createDocumentFragment();
    for(let offset=0;offset<bytes.length;offset+=16){
      const row=Array.from(bytes.subarray(offset,offset+16));
      lines.append(hex(start+offset,8)+"  ");
      for (const value of row) {
        const byte=element("span","hex-byte",hex(value,2));
        byte.style.backgroundColor=heatColor(value,0,255);
        lines.append(byte," ");
      }
      lines.append(" ".repeat((16-row.length)*3+1)+
        row.map(v=>v>=32&&v<=126?String.fromCharCode(v):".").join("")+"\n");
    }
    pre.replaceChildren(lines);
    page.replaceChildren(pre);
  };
  if (target!==null) win.revealOffset(target);
  else win.render();
}
function dropMapWindows() {
  for (const key of Array.from(windows.keys())) if (key !== "hex") closeWindow(key);
}
function clearComparison() {
  state.comparison=null;
  for (const [key,win] of windows) {
    if (typeof key === "string" && key.startsWith("reference:")) closeWindow(key);
    if (typeof key === "number") win.root.querySelector(".title strong").textContent=title(state.maps[key]);
  }
}
function setBase(value) {
  const base=address(value);
  const next=Number.isSafeInteger(base) && base>=0 && base<=0xffffffff ? base : 0;
  if (state.base!==next) {
    activeScan=null;
    discardCandidates();
  }
  state.base=next;
  $("base").value="0x"+hex(state.base);
}
function discardCandidates() {
  for (const [index,map] of state.maps.entries()) {
    if (!map?.candidate) continue;
    closeWindow(index,false);
    state.maps[index]=null;
  }
}
function folderIdFor(name) {
  const existing=Array.from(state.categories).find(([,label])=>label===name);
  if (existing) return existing[0];
  let id=0;
  while (state.categories.has(id)) id++;
  state.categories.set(id,name);
  return id;
}
function promoteCandidate(index) {
  if (libraryReadOnly) {status("This tested revision is read-only.");return;}
  const candidate=state.maps[index];
  if (!candidate?.candidate) return;
  activeScan=null;
  const map={...candidate,categories:candidate.categories?.length ? candidate.categories : [folderIdFor("Recognized tables")]};
  delete map.candidate;
  state.maps[index]=map;
  state.pack=state.pack || "Untitled maps";
  state.mapsDirty=true;
  updateWindows();
  status("Added "+title(map)+" to the map pack");
}
async function scanForUnknownTables() {
  if (!state.rom || activeScan || state.comparison) return;
  const scan={};
  activeScan=scan;
  refresh();
  status("Scanning the binary for candidate tables…");
  try {
    if (typeof recognizeTables!=="function") await loadFeature("recognize");
    if (activeScan!==scan) return;
    const results=await recognizeTables(state.rom.slice(),state.maps.slice(),state.base,()=>activeScan===scan);
    if (activeScan!==scan) return;
    discardCandidates();
    state.maps.push(...results);
    collapsedFolders.delete(candidateFolder);
    status(results.length ? "Found "+results.length+" candidate "+(results.length===1 ? "table" : "tables") :
      "No candidate tables found outside the map pack.");
  } catch {
    if (activeScan===scan) status("The table scan could not be completed.");
  } finally {
    if (activeScan===scan) {
      activeScan=null;
      refresh();
    }
  }
}

let editingMap=null;
const definitionTabs=Array.from(document.querySelectorAll("[data-definition-tab]"));
const axisPanels=new Map();
function initializeAxisPanels() {
  if (axisPanels.size) return;
  for (const key of ["x","y"]) {
    const panel=$("map-"+key+"-fields");
    panel.append($("axis-fields").content.cloneNode(true));
    const fields=Array.from(panel.querySelectorAll("[name]"));
    const byName=new Map(fields.map(field=>[field.name,field]));
    for (const field of fields) field.name=key+"_"+field.name;
    const syncSource=()=>{
      for (const label of panel.querySelectorAll("[data-source]")) {
        label.hidden=label.dataset.source!==byName.get("source").value;
      }
    };
    byName.get("source").onchange=syncSource;
    axisPanels.set(key,{fields:byName,syncSource,original:null,initial:{}});
  }
}
function showDefinitionTab(key) {
  for (const tab of definitionTabs) {
    const active=tab.dataset.definitionTab===key;
    tab.setAttribute("aria-pressed",active);
    $(tab.getAttribute("aria-controls")).hidden=!active;
  }
}
for (const tab of definitionTabs) tab.onclick=()=>showDefinitionTab(tab.dataset.definitionTab);

function storageType(data,fallback) {
  return data ? (data.float ? "f" : data.signed ? "s" : "u")+data.bits : fallback;
}
function dataEncoding(type,endian) {
  return {bits:Number(type.slice(1)),endian,signed:type.startsWith("s"),float:type.startsWith("f")};
}
function signedDecimal(text) {
  const normalized=text.trim().replace(/−/g,"-");
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(normalized)) return NaN;
  return Number(normalized);
}
function refreshScalingFormulas() {
  const fields=$("map-form").elements;
  for (const [id,prefix] of [["map-cell-fields",""],["map-x-fields","x_"],["map-y-fields","y_"]]) {
    const factor=signedDecimal(fields.namedItem(prefix+"factor").value);
    const offset=signedDecimal(fields.namedItem(prefix+"offset").value);
    const reciprocal=fields.namedItem(prefix+"reciprocal").checked;
    const multiplier=Number.isFinite(factor) ? String(factor).replace(/^-/,"−") : "factor";
    const shift=Number.isFinite(offset) ? (offset<0 ? " − " : " + ")+Math.abs(offset) : " + offset";
    const expression=reciprocal ? multiplier+" ÷ raw" : "raw × "+multiplier;
    $(id).querySelector("[data-scaling-formula]").textContent="Displayed = "+expression+shift;
  }
}
$("map-form").addEventListener("input",refreshScalingFormulas);
function axisInputs(panel) {
  return Object.fromEntries(Array.from(panel.fields,([name,field])=>
    [name,field.type==="checkbox" ? field.checked : field.value.trim()]));
}
function loadAxisEditor(key,axis) {
  const panel=axisPanels.get(key);
  const value=axis?.value;
  const source=axis ? (["image","editable","ordinal"].includes(axis.source) ? axis.source : "unknown") : "ordinal";
  const settings={
    source,description:value?.description || "",units:value?.units || "",
    precision:Math.min(12,Math.max(0,value?.precision ?? 2)),
    address:axis?.address || "0x"+hex(state.base),
    type:storageType(axis?.data,"u16"),endian:axis?.data?.endian || "little",
    stored:axis?.stored || "absolute",factor:value?.conversion?.factor ?? 1,
    offset:value?.conversion?.offset ?? 0,values:axis?.values?.join(", ") || ""
  };
  for (const [name,setting] of Object.entries(settings)) panel.fields.get(name).value=setting;
  panel.fields.get("source").querySelector('[value="unknown"]').disabled=source!=="unknown";
  panel.fields.get("reciprocal").checked=Boolean(value?.conversion?.reciprocal);
  panel.original=axis;
  panel.initial=axisInputs(panel);
  panel.syncSource();
}
function readAxisDefinition(key,count,oldCount) {
  const panel=axisPanels.get(key);
  const options=axisInputs(panel);
  const unchanged=Object.keys(options).every(name=>options[name]===panel.initial[name]);
  if (unchanged && (options.source!=="editable" || count===oldCount)) {
    return {axis:panel.original,changed:false};
  }
  const precision=Number(options.precision);
  if (!options.precision || !Number.isInteger(precision) || precision<0 || precision>12) {
    throw Error("Enter between 0 and 12 decimal places for this axis.");
  }
  const value={...panel.original?.value,description:options.description,units:options.units,precision};
  if (options.source==="image") {
    const start=address("0x"+options.address.replace(/^0x/i,""));
    const data=dataEncoding(options.type,options.endian);
    const layout=storage(data);
    if (!layout || !Number.isSafeInteger(start) || start<0 || start+count*layout.width>0x100000000) {
      throw Error("Enter a valid hexadecimal address and encoding for this axis.");
    }
    const factor=signedDecimal(options.factor), offset=signedDecimal(options.offset);
    if (!Number.isFinite(factor) || !Number.isFinite(offset)) {
      throw Error("Enter a finite scale factor and value offset for this axis.");
    }
    value.conversion={factor,offset,reciprocal:options.reciprocal};
    const previous=panel.original?.source==="image" ? panel.original : {};
    return {axis:{...previous,source:"image",address:"0x"+hex(start),data,stored:options.stored,value},changed:true};
  }
  if (options.source==="editable") {
    const values=options.values ? options.values.split(/[\s,]+/).map(Number) : [];
    if (values.length!==count || !values.every(Number.isFinite)) {
      throw Error("Enter exactly "+count+" numeric values for this axis.");
    }
    return {axis:{source:"editable",value,values},changed:true};
  }
  if (options.source==="unknown") return {axis:{...panel.original,value},changed:true};
  return {axis:{source:"ordinal",value},changed:true};
}
function openMapEditor(index=null) {
  if (libraryReadOnly) {status("This tested revision is read-only.");return;}
  initializeAxisPanels();
  const map=state.maps[index];
  const values=map?.value;
  const codec=map?.data;
  const form=$("map-form");
  editingMap=index;
  $("map-editor-title").textContent=map ? "Edit map definition" : "Add map definition";
  const fields={
    name:map ? title(map) : "",address:map?.address ?? "0x"+hex(state.base),
    folder:state.categories.get(map?.categories?.[0]) ?? "",cols:map?.cols ?? 1,rows:map?.rows ?? 1,
    type:storageType(codec,"u16"),
    endian:codec?.endian || "little",layout:map?.inverse ? "columns" : "rows",units:values?.units || "",
    factor:values?.conversion?.factor ?? 1,offset:values?.conversion?.offset ?? 0,
    precision:Math.min(12,Math.max(0,values?.precision ?? 2))
  };
  for (const [key,value] of Object.entries(fields)) form.elements.namedItem(key).value=value;
  form.elements.namedItem("reciprocal").checked=Boolean(values?.conversion?.reciprocal);
  const axes=map ? mapAxes(map) : {};
  loadAxisEditor("x",axes.x);
  loadAxisEditor("y",axes.y);
  refreshScalingFormulas();
  showDefinitionTab("map");
  const folders=Array.from(new Set(state.categories.values()),name=>{
    const option=element("option");
    option.value=name;
    return option;
  });
  $("map-folder-options").replaceChildren(...folders);
  $("map-form-error").hidden=true;
  $("map-editor").showModal();
  form.elements.namedItem("name").focus();
}
function removeMap(index) {
  if (libraryReadOnly) {status("This tested revision is read-only.");return;}
  const map=state.maps[index];
  if (!map) return;
  confirmAction("Remove “"+title(map)+"” from the map list?",()=>{
    if (state.maps[index]!==map) return;
    activeScan=null;
    closeWindow(index,false);
    if (windows.has("reference:"+index)) closeWindow("reference:"+index,false);
    state.maps[index]=null;
    if (!map.candidate) state.mapsDirty=true;
    updateWindows();
    status("Removed "+title(map));
  });
}
function saveMapDefinition(event) {
  event.preventDefault();
  const data=new FormData(event.currentTarget);
  const name=data.get("name").trim(), folder=data.get("folder").trim();
  const start=address("0x"+data.get("address").trim().replace(/^0x/i,""));
  const rows=Number(data.get("rows")), cols=Number(data.get("cols"));
  const encoding=dataEncoding(data.get("type"),data.get("endian"));
  const codec=storage(encoding);
  const factor=signedDecimal(data.get("factor")), offset=signedDecimal(data.get("offset"));
  const precision=Number(data.get("precision"));
  const error=$("map-form-error");
  function fail(text,section) {
    showDefinitionTab(section);
    error.textContent=text;
    error.hidden=false;
  }
  let message="";
  if (!name) message="Enter a map name.";
  else if (!codec) message="Choose a supported cell type and byte order.";
  else if (!Number.isSafeInteger(start) || start<0 || start+rows*cols*codec.width>0x100000000) {
    message="The map must fit within the 32-bit address range.";
  } else if (!Number.isSafeInteger(rows) || !Number.isSafeInteger(cols) ||
             cols<1 || cols>1024 || rows<1 || rows*cols>50000) {
    message="Choose at least one row and column, with no more than 1,024 columns and 50,000 cells.";
  } else if (!data.get("precision") ||
             !Number.isFinite(factor) || !Number.isFinite(offset) || !Number.isInteger(precision) ||
             precision<0 || precision>12) {
    message="Enter a finite factor and offset and between 0 and 12 decimal places.";
  }
  if (message) {fail(message,"map");return;}

  const index=editingMap ?? state.maps.length;
  const old=state.maps[index];
  const axes={};
  for (const [key,count,previousCount] of [["x",cols,old?.cols],["y",rows,old?.rows]]) {
    try {axes[key]=readAxisDefinition(key,count,previousCount);}
    catch (validation) {fail(validation.message,key);return;}
  }
  let categories=old?.categories || [];
  if (folder!==(state.categories.get(categories[0]) || "")) {
    categories=folder ? [folderIdFor(folder)] : [];
  }
  const value={...old?.value,units:data.get("units").trim(),precision,
    conversion:{factor,offset,reciprocal:data.has("reciprocal")}};
  const axisUpdates=axes.x.changed || axes.y.changed ? {x:axes.x.axis,y:axes.y.axis,axisOrder:"display"} : {};
  state.maps[index]={...old,...axisUpdates,description:name,address:"0x"+hex(start),rows,cols,categories,
    shape:rows===1 && cols===1 ? "value" : rows===1 || cols===1 ? "1d" : "2d",
    inverse:data.get("layout")==="columns",data:encoding,value};
  activeScan=null;
  if (!old?.candidate) {
    state.pack=state.pack || "Untitled maps";
    state.mapsDirty=true;
  }
  $("map-editor").close();
  updateWindows();
  if (old) {
    const primary=windows.get(index), reference=windows.get("reference:"+index);
    if (primary) {
      primary.label.textContent=reference ? "Primary · "+name : name;
      if (!reference) {
        const [x,y,w,h]=windowBounds(primary);
        bounds(primary,x,y,Math.max(w,titleWidth(primary)),h);
      }
    }
    if (reference) reference.label.textContent="Comparison · "+name;
  } else showMap(index);
  status((old ? "Updated " : "Added ")+name);
}
function patchResult(source) {
  return source==="comparison" ? state.comparison?.bytes : state.rom;
}
function changedPatchTables(result) {
  const tables=new Map();
  if (!result || result.length!==state.original?.length) return tables;
  for (const [index,map] of state.maps.entries()) {
    if (!map || map.candidate) continue;
    const codec=storage(map.data);
    const axes=mapAxes(map);
    const spans=[
      codec && {start:address(map.address)-state.base,length:map.cols*map.rows*codec.width},
      binaryAxisSpan(axes.x,map.cols,state.base),
      binaryAxisSpan(axes.y,map.rows,state.base)
    ].filter(span=>span && compareBytes(state.original,result,span.start,span.length)===true);
    if (spans.length) tables.set(index,{map,spans});
  }
  return tables;
}
function refreshPatchTables() {
  const source=$("patch-form").elements.namedItem("result").value;
  const result=patchResult(source);
  const list=$("patch-tables");
  const tables=changedPatchTables(result);
  list.replaceChildren();
  for (const [index,{map}] of tables) {
    const entry=element("label"), check=element("input");
    check.type="checkbox";
    check.name="table";
    check.value=index;
    entry.append(check,element("span",null,title(map)),element("small",null,map.address));
    list.append(entry);
  }
  if (!tables.size) {
    const message=!state.maps.some(map=>map && !map.candidate) ? "Import or add map definitions first."
      : result?.length!==state.original?.length ? "The source and result must be the same size."
      : "No changed table cells or binary-backed axes at the current Binary Base.";
    list.append(element("p","patch-help",message));
  }
  $("save-patch").disabled=true;
  $("patch-error").hidden=true;
}
function openPatchEditor() {
  if (!state.original) {alert("Open a binary to create a patch.");return;}
  if (typeof findSoftwareNumbers!=="function") {
    loadFeature("patch").then(openPatchEditor,error=>status(error.message));
    return;
  }
  const editor=$("patch-editor");
  if (editor.open) return;
  const fields=$("patch-form").elements;
  const result=fields.namedItem("result");
  const detected=findSoftwareNumbers(state.original);
  fields.namedItem("patchName").value="";
  fields.namedItem("software").value=detected.length===1 ? detected[0] : "";
  $("patch-software-options").replaceChildren(...detected.slice(0,20).map(value=>{
    const option=element("option");
    option.value=value;
    return option;
  }));
  $("patch-software-status").textContent=detected.length===1 ? "Detected in the original binary." :
    detected.length ? "Multiple possible SW numbers found. Select or enter the correct one." :
      "No recognized SW number found. Enter it manually.";
  result.querySelector('[value="comparison"]').disabled=!state.comparison;
  result.value=state.comparison && !state.history.length ? "comparison" : "edited";
  refreshPatchTables();
  editor.showModal();
}
async function savePatch(event) {
  event.preventDefault();
  const fields=new FormData(event.currentTarget);
  const submit=$("save-patch"), error=$("patch-error");
  submit.disabled=true;
  error.hidden=true;
  try {
    const result=patchResult(fields.get("result"));
    const name=fields.get("patchName").trim();
    if (!name) throw Error("Enter a patch name.");
    if (!state.original || !result) throw Error("Open the source and result binaries first.");
    const tables=changedPatchTables(result);
    const selection=fields.getAll("table").map(index=>tables.get(Number(index))).filter(Boolean);
    if (!selection.length) throw Error("Select at least one changed table.");
    const masked=state.original.slice();
    for (const {spans} of selection) {
      for (const {start,length} of spans) masked.set(result.subarray(start,start+length),start);
    }
    const patch=await buildPatch(state.original,masked,fields.get("software").trim(),name);
    $("patch-editor").close();
    status(patch.embedded ? "Patch checks embedded SW "+patch.software : "Patch requires the exact source binary");
    const filename=patch.name.replace(/\.mbpatch$/i,"").replace(/[\\/:*?"<>|]/g,"-").replace(/\.+$/,"").trim() || "Patch";
    native("savePatch",{name:filename+".mbpatch",data:toBase64(patch.bytes)});
  } catch (failure) {
    error.textContent=failure.message;
    error.hidden=false;
  } finally {
    submit.disabled=!$("patch-tables").querySelector("input:checked");
  }
}
async function applyPatchFile(name,data) {
  if (libraryReadOnly) {status("This tested revision is read-only.");return;}
  if (!state.rom) {alert("Open the target binary first.");return;}
  const original=state.rom;
  const snapshot=original.slice();
  try {
    if (typeof parsePatch!=="function") await loadFeature("patch");
    const patch=await parsePatch(fromBase64(data));
    await verifyPatch(patch,snapshot,state.original);
    if (state.rom!==original || !bytesEqual(state.rom,snapshot)) {
      throw Error("The open binary changed during patch verification. Try again.");
    }
    activeScan=null;
    const chunks=patch.ranges.map(({start,before})=>({offset:start,previous:before}));
    for (const {start,after} of patch.ranges) state.rom.set(after,start);
    const label=patch.name || name;
    state.history.push({patch:label,chunks});
    updateWindows(chunks);
    status("Applied "+label+" · SW "+patch.software+" · "+patch.changed.toLocaleString()+" changed bytes");
  } catch (failure) {
    status(failure.message);
    alert(failure.message);
  }
}
function projectMetadata(includeRevisions=true) {
  const objects=[], fixedAxisOriginals=[];
  for (const [index,map] of state.maps.entries()) {
    if (!map || map.candidate) continue;
    const baseline=state.fixedAxisBaseline[index] || [null,null];
    if (fixedAxes(map).some((axis,dimension)=>!sameFixedAxis(baseline[dimension],axis))) {
      fixedAxisOriginals.push([objects.length,baseline]);
    }
    objects.push(map);
  }
  return {
    format:"mapbench-project-1",
    binaryName:state.bin,
    mapPackName:state.pack,
    binaryBase:state.base,
    objects,
    ...(includeRevisions && state.revisions.length ? {revisions:state.revisions} : {}),
    ...(fixedAxisOriginals.length ? {fixedAxisOriginals} : {}),
    categories:Array.from(state.categories,([id,name])=>({id,name}))
  };
}
function projectCheckpoint(metadata) {
  return {rom:state.rom,edit:state.history[state.history.length-1],metadata:JSON.stringify(metadata)};
}
function projectMatches(checkpoint) {
  return checkpoint?.rom===state.rom && checkpoint.edit===state.history[state.history.length-1] &&
    checkpoint.metadata===JSON.stringify(projectMetadata());
}
function chooseProject() {
  const open=()=>native("openProject");
  const dirty=savedProject ? !projectMatches(savedProject) : state.mapsDirty || state.history.length || state.revisions.length;
  if (dirty) confirmAction("Discard unsaved workspace changes?",open);
  else open();
}
async function saveProject() {
  if (!state.rom) {alert("Open a binary before saving a project.");return;}
  try {
    const rom=state.rom;
    if (typeof encodeProject!=="function") await loadFeature("project");
    if (rom!==state.rom) return;
    const metadata=projectMetadata();
    const checkpoint=projectCheckpoint(metadata);
    const token=++projectSaveToken;
    status("Preparing project…");
    const bytes=await encodeProject(metadata,state.original,rom);
    if (token!==projectSaveToken || rom!==state.rom) return;
    const name=projectName || (state.bin.replace(/\.[^./]+$/,"") || "Mapbench")+".mbproject";
    pendingProjectSave={token,checkpoint};
    status("Choose where to save the project.");
    native("saveProject",{name,data:toBase64(bytes),projectToken:token});
  } catch (error) {
    status(error.message);
    alert(error.message);
  }
}
async function openProject(name,data) {
  const token=++projectOpenToken;
  const previous=state.rom;
  try {
    if (typeof decodeProject!=="function") await loadFeature("project");
    status("Checking project…");
    const {metadata,original,working}=await decodeProject(fromBase64(data));
    if (token!==projectOpenToken || previous!==state.rom) return;
    activeScan=null;
    for (const key of windows.keys()) closeWindow(key,false);
    Object.assign(state,{
      original,rom:working,bin:metadata.binaryName,pack:metadata.mapPackName,
      comparison:null,differences:[],romIdentity:null,history:[],maps:metadata.objects,revisions:metadata.revisions || [],
      categories:new Map(metadata.categories.map(({id,name})=>[id,name])),mapsDirty:false
    });
    state.fixedAxisBaseline=state.maps.map(fixedAxes);
    for (const [index,axes] of metadata.fixedAxisOriginals || []) state.fixedAxisBaseline[index]=axes;
    setBase(metadata.binaryBase);
    collapsedFolders.clear();
    $("search").value="";
    projectName=name;
    clearLibraryLink();
    pendingProjectSave=null;
    savedProject=projectCheckpoint(projectMetadata());
    updateWindows();
    status("Opened project "+name);
  } catch (error) {
    if (token!==projectOpenToken) return;
    status(error.message);
    alert(error.message);
  }
}
async function chooseRevisions() {
  if (!state.rom?.length) {alert("Open a binary or project before creating a revision.");return;}
  try {
    if (typeof encodeProject!=="function") await loadFeature("project");
    if (typeof openProjectRevisions!=="function") await loadFeature("revisions");
    if (state.rom?.length) openProjectRevisions();
  } catch (error) {status(error.message);alert(error.message);}
}
function validIncomingPack(pack) {
  return Array.isArray(pack?.objects) && pack.objects.every(map=>map && typeof map==="object" &&
    (!map.categories || Array.isArray(map.categories))) &&
    Array.isArray(pack.categories || []) &&
    (pack.categories || []).every(category=>category && typeof category.name==="string");
}
let libraryOpenToken=0;
async function openLibraryWorkspace(name,payload) {
  const token=++libraryOpenToken, previous=state.rom;
  try {
    const bytes=fromBase64(payload.binary);
    if (!bytes.length) throw Error("The library binary is empty.");
    const [kind,packName,definition]=payload.pack;
    let pack=kind==="pack" ? definition : {objects:[],categories:[]};
    if (kind==="romraider") {
      if (typeof readRomRaider!=="function") await loadFeature("romraider");
      pack=readRomRaider(definition,bytes);
      if (pack.warnings.length) pack.importDiagnostic=pack.warnings.join("\n");
    }
    if (!validIncomingPack(pack)) throw Error("The attached map pack contains invalid definitions.");
    if (token!==libraryOpenToken || previous!==state.rom) return;
    const load=()=>{
      if (token!==libraryOpenToken || previous!==state.rom) return;
      projectOpenToken++;
      activeScan=null;
      for (const key of windows.keys()) closeWindow(key,false);
      Object.assign(state,{
        original:bytes.slice(),rom:bytes,bin:name,pack:"",romIdentity:null,
        comparison:null,differences:[],history:[],revisions:[],maps:[],categories:new Map(),
        mapsDirty:false,fixedAxisBaseline:[]
      });
      projectName="";
      clearLibraryLink();
      ecuLibraryLink=payload.link || null;
      libraryLog=payload.log || null;
      libraryReadOnly=ecuLibraryLink?.review==="Tested";
      savedProject=null;
      pendingProjectSave=null;
      receive("pack",packName || "",pack);
      status("Opened from ECU File Library · "+name+(packName ? " · "+packName : "")+(libraryReadOnly ? " · Tested, read-only" : ""));
      if (libraryLog || libraryReadOnly || (Number(ecuLibraryLink?.stockSize)>0 && Number(ecuLibraryLink.stockSize)!==bytes.length)) {
        showLibraryTools();
      }
    };
    const dirty=savedProject ? !projectMatches(savedProject) : state.mapsDirty || state.history.length || state.revisions.length;
    if (dirty) confirmAction("Discard unsaved workspace changes and open the library file?",load);
    else load();
  } catch (error) {
    status(error.message);
    alert(error.message);
  }
}
async function showLibraryTools() {
  if (!ecuLibraryLink) { alert("Open a file from ECU File Library first."); return; }
  try {
    if (typeof openLibraryTools!=="function") await loadFeature("library-tools");
    if (ecuLibraryLink) openLibraryTools();
  } catch (error) {status(error.message);}
}
function receive(type,a,b) {
  if (type==="showLibraryTools") return showLibraryTools();
  if (type==="libraryComparison") {
    if (ecuLibraryLink?.fileID!==b.fileID) return;
    return receive("comparison",a,b.data);
  }
  if (type==="libraryWorkspace") return openLibraryWorkspace(a,b);
  if (type==="saveLibraryRevision") {
    if (!ecuLibraryLink || !state.rom?.length) {alert("Open a binary from ECU File Library to save a revision back to its stock family.");return;}
    const form=$("library-revision-form");
    form.elements.namedItem("name").value=state.bin.replace(/\.[^./]+$/,"").slice(0,110)+" edited";
    form.elements.namedItem("notes").value="";
    $("library-revision-dialog").showModal();
    return;
  }
  if (type==="chooseRevisions") return chooseRevisions();
  if (type==="chooseProject") {chooseProject();return;}
  if (type==="createProject") {return saveProject();}
  if (type==="project") {return openProject(a,b);}
  if (type==="projectSaved") {
    if (pendingProjectSave?.token!==b || pendingProjectSave.checkpoint.rom!==state.rom) return;
    savedProject=pendingProjectSave.checkpoint;
    pendingProjectSave=null;
    projectName=a;
    if (projectMatches(savedProject)) state.mapsDirty=false;
    status("Saved project "+a);
    refresh();
    return;
  }
  if (type==="romraider") {
    if (typeof readRomRaider!=="function") {
      loadFeature("romraider").then(()=>receive(type,a,b),error=>{status(error.message);alert(error.message);});
      return;
    }
    try {
      const pack=readRomRaider(b,state.original);
      receive("pack",a,pack);
      if (pack.warnings.length) {
        alert("Skipped "+pack.warnings.length+" RomRaider tables:\n"+pack.warnings.slice(0,6).join("\n"));
      }
    } catch (error) {status(error.message);alert(error.message);}
    return;
  }
  if (type==="recognizeTables") {
    if (!state.rom) alert("Open a binary before recognizing tables.");
    else if (state.comparison) alert("Clear the comparison before recognizing tables.");
    else scanForUnknownTables();
    return;
  }
  if (type==="chooseComparison") {
    if (!state.rom) alert("Open the primary binary first.");
    else native("openComparison");
    return;
  }
  if (type==="createPatch") {openPatchEditor();return;}
  if (type==="choosePatch") {
    if (!state.rom) alert("Open the target binary first.");
    else native("openPatch");
    return;
  }
  if (type==="patch") {applyPatchFile(a,b);return;}
  if (type === "theme") {
    applyTheme(a);
    for (const win of windows.values()) win.plotRedraw?.();
    return;
  }
  if (type === "pack") {
    if (!validIncomingPack(b)) {
      status("This file contains invalid map definitions.");
      return;
    }
    activeScan=null;
    dropMapWindows();
    state.pack=a;
    state.romIdentity=b.identity || null;
    const savedBase=/^Mapbench Binary Base (0x[0-9A-F]+)$/i.exec(b.project?.version || "")?.[1];
    state.maps=b.objects.map(map=>{
      if (!savedBase) return map;
      const restored={...map,axisOrder:"display"};
      for (const [key,count] of [["x",map.cols],["y",map.rows]]) {
        const axis=map[key];
        if (axis?.source==="editable" && Number.isInteger(count) && count>0 && count<=50000) {
          restored[key]={...axis,values:Array.from({length:count},(_,i)=>axis.values?.[i] ?? 0)};
        }
      }
      return restored;
    });
    state.fixedAxisBaseline=state.maps.map(fixedAxes);
    state.mapsDirty=false;
    setBase(b.binaryBase ?? savedBase);
    state.categories=new Map((b.categories || []).map(category=>[category.id,category.name]));
    collapsedFolders.clear();
    $("search").value="";
    updateWindows();
    status("Imported "+state.maps.length.toLocaleString()+" maps · Binary Base 0x"+hex(state.base));
    if (b.importDiagnostic) alert("Import notes:\n"+b.importDiagnostic.trim().split("\n").slice(0,6).join("\n"));
  } else if (type === "binary") {
    const bytes=fromBase64(b);
    if (state.romIdentity && !matchesRomRaider(state.romIdentity,bytes)) {
      const message="The selected binary does not match the open RomRaider definition.";
      status(message);
      alert(message);
      return;
    }
    activeScan=null;
    discardCandidates();
    state.rom=bytes;
    state.original=state.rom.slice();
    state.bin=a;
    clearLibraryLink();
    state.revisions=[];
    projectName="";
    savedProject=null;
    pendingProjectSave=null;
    state.history=[];
    clearComparison();
    status("Opened "+a);
    updateWindows();
  } else if (type === "comparison") {
    if (!state.rom) return;
    activeScan=null;
    state.comparison={name:a,bytes:fromBase64(b)};
    updateWindows();
    status("Comparing against "+a+" at the same binary base");
  } else if (type === "mapsSaved") {
    state.pack=a;
    state.mapsDirty=false;
    status("Saved "+a);
  } else {
    status(a);
    if (type === "error") alert(a);
  }
  refresh();
}
$("search").oninput=refresh;
$("map-filter-form").oninput=refresh;
$("map-filter-form").onsubmit=event=>event.preventDefault();
$("map-filter-form").onreset=()=>queueMicrotask(refresh);
function applyTheme(theme) {
  document.documentElement.dataset.theme=["light","dark","terminal","midnight","drafting"].includes(theme) ? theme : "dark";
}
applyTheme(window.mapbenchTheme);
$("bin").onclick=()=>{
  const edited=savedProject ? savedProject.edit!==state.history[state.history.length-1] : state.history.length;
  if (edited || (state.revisions.length && !projectMatches(savedProject))) confirmAction("Discard unsaved binary edits or revisions?",()=>native("openBIN"));
  else native("openBIN");
};
$("kp").onclick=()=>{
  if (state.mapsDirty) confirmAction("Discard unsaved map definitions?",()=>native("openKP"));
  else native("openKP");
};
$("new-map").onclick=()=>openMapEditor();
$("cancel-map").onclick=()=>$("map-editor").close();
$("map-form").onsubmit=saveMapDefinition;
$("patch-form").onsubmit=savePatch;
$("patch-form").elements.namedItem("result").onchange=refreshPatchTables;
$("patch-tables").onchange=()=>{
  $("save-patch").disabled=!$("patch-tables").querySelector("input:checked");
};
$("cancel-patch").onclick=()=>$("patch-editor").close();
$("bulk-form").onsubmit=applyBulkEdit;
$("bulk-maps").onchange=()=>{
  $("apply-bulk").disabled=!$("bulk-maps").querySelector("input:checked");
};
$("cancel-bulk").onclick=()=>$("bulk-editor").close();
$("adjust-form").oninput=refreshAdjustment;
$("adjust-form").onchange=refreshAdjustment;
$("adjust-form").onsubmit=applyAdjustment;
$("cancel-adjust").onclick=()=>$("adjust-editor").close();
function exportKPAxis(axis,count) {
  if (!axis) return undefined;
  if (axis.source==="image") return {...axis,stored:axis.stored || "absolute"};
  if (axis.source!=="editable") return axis;
  const values=axis.values || [];
  if (values.length!==count || !values.every(Number.isFinite)) throw Error("Its fixed axis does not have the expected number of values.");
  let min=Infinity,max=-Infinity;
  for (const value of values) {min=Math.min(min,value);max=Math.max(max,value);}
  const precision=Math.max(0,Math.min(12,axis.value?.precision ?? 0));
  const factor=10**Math.max(-12,Math.ceil(Math.log10((max-min)/0xffffffff)));
  if (!Number.isFinite(factor) || values.some(value=>
    (min+Math.round((value-min)/factor)*factor).toFixed(precision)!==value.toFixed(precision))) {
    throw Error("Its fixed axis values cannot be represented at the current precision.");
  }
  return {...axis,stored:"",data:{bits:32,endian:"little"},value:{...axis.value,precision,
    conversion:{factor,offset:min}}};
}
function exportKPMap(map) {
  const {x,y}=mapAxes(map);
  const fixed=x?.source==="editable" || y?.source==="editable";
  const inverse=Boolean(map.inverse && !(fixed && (map.rows===1 || map.cols===1)));
  const shape=map.rows>1 ? "2d" : map.shape || (map.cols>1 ? "1d" : "value");
  try {
    const definition={...map,id:map.id || "",shape,inverse,
      x:exportKPAxis(x,inverse ? map.rows : map.cols),
      y:exportKPAxis(y,inverse ? map.cols : map.rows)};
    delete definition.axisOrder;
    return definition;
  } catch (error) {throw Error(title(map)+": "+error.message);}
}
$("save-maps").onclick=()=>{
  try {
    const name=state.pack.replace(/\.(kp|json|xml|xdf|a2l|dam|damos)$/i,"");
    const document={schema:"xdfkit-model/1",project:{name:"Mapbench",version:"Mapbench Binary Base 0x"+hex(state.base)},
      objects:state.maps.filter(map=>map && !map.candidate).map(exportKPMap),
      categories:Array.from(state.categories,([id,name])=>({id,name}))};
    native("saveMaps",{name:name+".kp",data:JSON.stringify(document)});
  } catch (error) {
    status(error.message);
    alert(error.message);
  }
};
$("clear-compare").onclick=()=>{
  clearComparison();
  updateWindows();
  status("Comparison cleared");
};
$("base-form").onsubmit=event=>{
  event.preventDefault();
  if (!state.rom) return;
  const value=$("base").value.trim().replace(/^0x/i,"");
  if (!/^[0-9a-f]{1,8}$/i.test(value)) {
    status("Enter a hexadecimal binary base, such as 0x70000.");
    return;
  }
  const base=address("0x"+value);
  if (base+state.rom.length > 0x100000000) {
    status("Binary range exceeds the 32-bit map address space.");
    return;
  }
  setBase(base);
  updateWindows();
  status("Binary covers 0x"+hex(base)+"–0x"+hex(base+state.rom.length-1));
};
$("tile").onclick=tile;
$("hex").onclick=showHex;
$("undo").onclick=()=>{
  const edit=state.history.pop();
  if (!edit) return;
  activeScan=null;
  for (const chunk of edit.chunks || [edit]) state.rom.set(chunk.previous,chunk.offset);
  if (edit.mapUndo) {
    const {index,before,after}=edit.mapUndo;
    if (state.maps[index]===after) {
      state.maps[index]=before;
      state.mapsDirty=true;
      status("Undid axis resampling in "+title(before));
    } else status("Restored bytes. The map definition has changed since resampling.");
    updateWindows();
  } else {
    status(edit.patch ? "Undid patch "+edit.patch : "Undid edit at 0x"+hex(edit.offset));
    updateWindows(edit.chunks || [edit]);
  }
};
$("library-revision-cancel").onclick=()=>$("library-revision-dialog").close();
$("library-revision-form").onsubmit=async event=>{
  event.preventDefault();
  if (!ecuLibraryLink || !state.rom?.length) return;
  const fields=new FormData(event.currentTarget), name=fields.get("name").trim(), notes=fields.get("notes");
  if (!name) return;
  const link=ecuLibraryLink, rom=state.rom;
  try {
    if (typeof libraryReport!=="function") await loadFeature("library-tools");
    if (ecuLibraryLink!==link || state.rom!==rom) return;
    $("library-revision-dialog").close();
    native("sendLibraryRevision",{...link,name,notes,report:libraryReport(name,notes),data:toBase64(rom)});
  } catch (error) {status(error.message);alert(error.message);}
};
$("axis-resample-cancel").onclick=()=>$("axis-resample-dialog").close();
if ($("project-revisions")) $("project-revisions").onclick=chooseRevisions;
$("change-summary").onclick=$("export").onclick=openChangeSummary;
$("change-summary-close").onclick=()=>$("change-summary-dialog").close();
$("change-summary-export").onclick=()=>{
  if (!state.rom?.length) return;
  $("change-summary-dialog").close();
  native("export",{data:toBase64(state.rom),name:state.bin.replace(/\.[^.]+$/,"")+"-edited.bin"});
};
function openChangeSummary() {
  if (!state.rom?.length) return;
  const dialog=$("change-summary-dialog");
  const result=summarizeChanges(state.original,state.rom,state.maps,state.base,state.fixedAxisBaseline);
  const bytes=count=>count.toLocaleString()+" "+(count===1 ? "byte" : "bytes");
  $("change-summary-overview").textContent=bytes(result.total)+" changed · "+
    result.changedMaps.length.toLocaleString()+" affected "+(result.changedMaps.length===1 ? "map" : "maps")+
    " · "+bytes(result.unmapped)+" outside map definitions";
  const maps=$("change-summary-maps"), ranges=$("change-summary-ranges");
  maps.replaceChildren();
  for (const entry of result.changedMaps.slice(0,300)) {
    const {index,cells,xBytes,yBytes,fixedX,fixedY}=entry, map=state.maps[index];
    const details=[
      cells ? "Cells · "+bytes(cells) : "",
      xBytes ? "X axis · "+bytes(xBytes) : "",
      yBytes ? "Y axis · "+bytes(yBytes) : "",
      fixedX ? "X axis · fixed values changed" : "",
      fixedY ? "Y axis · fixed values changed" : ""
    ].filter(Boolean);
    const jump=button(title(map),"Open "+title(map),()=>{
      dialog.close();
      showMap(index);
    });
    jump.append(element("small",null,details.join("  |  ")));
    maps.append(jump);
  }
  $("change-summary-map-note").textContent=result.changedMaps.length>300
    ? "Showing 300 of "+result.changedMaps.length.toLocaleString()+" affected maps." : "";
  $("change-summary-map-section").hidden=!result.changedMaps.length;
  ranges.replaceChildren();
  for (const {start,end} of result.ranges) {
    const label="0x"+hex(start)+(end>start+1 ? "–0x"+hex(end-1) : "");
    const jump=button(label,"Open file offset "+label,()=>{
      dialog.close();
      showHex(start);
    });
    jump.append(element("small",null,bytes(end-start)));
    ranges.append(jump);
  }
  $("change-summary-range-note").textContent=result.rangeCount>result.ranges.length
    ? "Showing the first "+result.ranges.length+" of "+result.rangeCount.toLocaleString()+" ranges." : "";
  $("change-summary-range-section").hidden=!result.rangeCount;
  $("change-summary-axis-note").hidden=!result.changedMaps.some(map=>map.fixedX || map.fixedY);
  $("change-summary-overlap-note").hidden=!result.changedMaps.length;
  dialog.showModal();
}

function fitWorkspaceWindows() {
  for (const win of windows.values()) {
    if (win.restore) bounds(win,0,0,desk.clientWidth,desk.clientHeight);
    else bounds(win,...windowBounds(win));
  }
}
const mapsSidebar=$("maps-sidebar"), mapsResize=$("maps-resize"), workspace=mapsResize.parentElement;
const mapsMinWidth=185;
let mapsPreferredWidth=null, mapsDrag=null;
function resizeMapsSidebar() {
  const maxWidth=Math.max(mapsMinWidth,Math.min(580,Math.floor(workspace.clientWidth*0.55)));
  if (mapsPreferredWidth===null) workspace.style.removeProperty("--maps-width");
  else workspace.style.setProperty("--maps-width",Math.max(mapsMinWidth,Math.min(maxWidth,mapsPreferredWidth))+"px");
  mapsResize.setAttribute("aria-valuemin",String(mapsMinWidth));
  mapsResize.setAttribute("aria-valuemax",String(maxWidth));
  mapsResize.setAttribute("aria-valuenow",String(mapsSidebar.offsetWidth));
  fitWorkspaceWindows();
}
mapsResize.onpointerdown=event=>{
  if (event.button!==0 || mapsDrag) return;
  event.preventDefault();
  mapsResize.focus();
  mapsResize.setPointerCapture(event.pointerId);
  mapsDrag={id:event.pointerId,x:event.clientX,width:mapsSidebar.offsetWidth};
  mapsResize.classList.add("dragging");
};
mapsResize.onpointermove=event=>{
  if (!mapsDrag || event.pointerId!==mapsDrag.id) return;
  mapsPreferredWidth=mapsDrag.width+event.clientX-mapsDrag.x;
  resizeMapsSidebar();
};
mapsResize.onlostpointercapture=()=>{
  mapsDrag=null;
  mapsResize.classList.remove("dragging");
};
mapsResize.ondblclick=()=>{
  mapsPreferredWidth=null;
  resizeMapsSidebar();
};
mapsResize.onkeydown=event=>{
  const width=mapsSidebar.offsetWidth, step=event.shiftKey ? 40 : 10;
  const widths={ArrowLeft:width-step,ArrowRight:width+step,Home:mapsMinWidth,End:580};
  if (!(event.key in widths)) return;
  event.preventDefault();
  mapsPreferredWidth=widths[event.key];
  resizeMapsSidebar();
};
window.addEventListener("resize",resizeMapsSidebar);
resizeMapsSidebar();
refresh();

window.desktopEvents?.onMessage(receive);
