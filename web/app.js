"use strict";
const $ = id => document.getElementById(id);
const desk = $("desk");
const windows = new Map();
const collapsedFolders = new Set();
const state = {maps:[], categories:new Map(), rom:null, original:null, history:[], pack:"", bin:"", demo:false, base:0,
  comparison:null, differences:[]};
let sequence = 0;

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
  window.webkit.messageHandlers.desktop.postMessage({command,...extra});
}
function status(text) { $("status").textContent = text; $("status").title = text; }
function hex(n,pad=0) { return n.toString(16).toUpperCase().padStart(pad,"0"); }
function title(map) { return map.description || map.id || "Map at " + map.address; }
function format(value, precision = 0) {
  return Number.isFinite(value) ? value.toFixed(Math.min(12,Math.max(0,precision))) : "—";
}
const heatStops = [[57,56,53],[90,76,49],[137,67,42]];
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
function heatLegend(low, high, precision) {
  const legend=element("span","heat-legend");
  legend.append(element("span",null,"Min "+format(low,precision)),
    element("span","heat-scale"),element("span",null,"Max "+format(high,precision)));
  legend.title="Heatmap range";
  return legend;
}
function refreshComparison() {
  state.differences=state.comparison ? state.maps.map(map =>
    compareMap(map,state.rom,state.comparison.bytes,state.base)) : [];
}
function refresh() {
  const query = $("search").value.trim().toLowerCase();
  const list = document.createDocumentFragment();
  const folders = new Map();
  let matches = 0;
  for (const [i,map] of state.maps.entries()) {
    if (state.comparison && state.differences[i] !== true) continue;
    const category = (map.categories || []).map(id => state.categories.get(id)).filter(Boolean).join(" / ");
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
    folder.open=Boolean(query) || !collapsedFolders.has(name);
    const heading=element("summary");
    heading.append(element("span","folder-name",name),element("small",null,String(items.length)));
    heading.onclick=event=>{
      event.preventDefault();
      folder.open=!folder.open;
      if (!query) {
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
  $("count").textContent = matches + " / " + state.maps.length;
  $("files").textContent = [state.bin || "No binary",state.pack || "No pack",
    state.history.length ? state.history.length+" edits" : ""].filter(Boolean).join("  ·  ");
  $("undo").disabled = !state.history.length;
  $("export").disabled = !state.rom || state.demo;
  $("hex").disabled = !state.rom;
  $("compare").disabled = !state.rom || state.demo;
  $("clear-compare").hidden = !state.comparison;
  const summary=$("comparison-summary");
  summary.hidden=!state.comparison;
  if (state.comparison) {
    const missing=state.differences.filter(value=>value === null).length;
    summary.textContent="Against "+state.comparison.name+(missing ? " · "+missing+" unavailable at this base" : "");
  }
  $("base-form").hidden = !state.rom || state.demo;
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
function closeWindow(key) {
  windows.get(key)?.root.remove();
  windows.delete(key);
  refresh();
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
function updateWindows() {
  refreshComparison();
  for (const [key,win] of windows) {
    if (key === "hex") win.render();
    else if (typeof key === "number") drawMap(win,state.maps[key]);
    else if (state.comparison) drawMap(win,state.maps[win.mapIndex],true);
  }
  refresh();
}
function editCell(cell, map, offset, value) {
  if (cell.firstElementChild) return;
  const input = element("input");
  input.type = "text";
  input.inputMode = "decimal";
  input.setAttribute("aria-label","Cell value");
  input.value = Number.isFinite(value) ? Number(value.toPrecision(12)) : "";
  let closed = false;
  function finish(commit) {
    if (closed) return;
    closed = true;
    const rawInput = input.value.trim();
    if (commit) {
      try {
        if (!rawInput || !Number.isFinite(Number(rawInput))) throw Error("Enter a finite numeric value.");
        const bytes = encode(Number(rawInput),map.data,map.value?.conversion);
        const previous = state.rom.slice(offset,offset+bytes.length);
        if (bytes.some((byte,i) => byte !== previous[i])) {
          state.rom.set(bytes,offset);
          state.history.push({offset,previous});
          status("Updated "+title(map)+" at file offset 0x"+hex(offset));
        }
      } catch (error) { status(error.message); }
    }
    updateWindows();
  }
  input.onblur = () => finish(false);
  input.onkeydown = event => {
    if (event.key === "Enter" || event.key === "Escape") {
      event.preventDefault();
      finish(event.key === "Enter");
    }
  };
  cell.replaceChildren(input);
  input.focus();
  input.select();
}
function drawMap(win,map,reference=false) {
  win.meta.classList.remove("has-heat");
  const rom=reference ? state.comparison.bytes : state.rom;
  const otherRom=reference ? state.rom : state.comparison?.bytes;
  const {cols,rows} = map;
  const base = address(map.address) - state.base;
  const codec = storage(map.data);
  const precision = map.value?.precision;
  const layoutOK = Number.isSafeInteger(rows) && Number.isSafeInteger(cols) &&
    rows > 0 && cols > 0 && rows*cols <= 50000 && cols <= 1024;
  const valid = layoutOK && rom && codec && Number.isSafeInteger(base) &&
    base >= 0 && base+rows*cols*codec.width <= rom.length;
  const note = !rom ? "Open matching binary to see values"
    : !layoutOK || !codec ? "Unsupported map layout or cell encoding"
    : !valid ? "Outside loaded range 0x"+hex(state.base)+"–0x"+hex(state.base+rom.length-1)
        +" · Check Binary Base for a partial read"
    : reference ? "Read-only comparison" : "Double-click a cell to edit · Return to apply";
  win.meta.textContent = [map.address,cols+" × "+rows,map.value?.units,note].filter(Boolean).join("  ·  ");
  if (!layoutOK || !codec) {
    win.content.replaceChildren(element("p","list-note","This map uses an unsupported layout or cell encoding."));
    return;
  }
  const table = element("table");
  const head = table.createTHead().insertRow();
  const axes=mapAxes(map);
  const xs=axisPoints(axes.x,cols,rom,state.base), ys=axisPoints(axes.y,rows,rom,state.base);
  const referenceX=otherRom ? axisPoints(axes.x,cols,otherRom,state.base) : [];
  const referenceY=otherRom ? axisPoints(axes.y,rows,otherRom,state.base) : [];
  function axisLabel(value, reference, axis) {
    const precision=axis?.value?.precision;
    const label=element("th",null,format(value,precision));
    if (Number.isFinite(value) && Number.isFinite(reference) && value !== reference) {
      label.classList.add("comparison-difference");
      label.title="Other binary: "+format(reference,precision);
    }
    return label;
  }
  const axisUnits = [axes.y?.value?.units,axes.x?.value?.units].filter(Boolean).join(" / ");
  head.append(element("th",null,axisUnits || "Y / X"));
  for (let c=0; c<cols; c++) head.append(axisLabel(xs[c],referenceX[c],axes.x));
  const body = table.createTBody();
  const heatCells = [];
  let low=Infinity, high=-Infinity;
  for (let r=0; r<rows; r++) {
    const row=body.insertRow();
    row.append(axisLabel(ys[r],referenceY[r],axes.y));
    for (let c=0; c<cols; c++) {
      const offset=base+mapCellOffset(map,r,c,codec.width);
      const raw=valid ? readRaw(rom,offset,codec) : NaN;
      const value=scaled(raw,map.value?.conversion);
      const cell=row.insertCell();
      cell.textContent = format(value,precision);
      if (!valid || !Number.isFinite(value)) continue;
      cell.classList.add("heat-cell");
      heatCells.push({cell,value});
      low=Math.min(low,value);
      high=Math.max(high,value);
      cell.title = "Map address 0x"+hex(offset+state.base)+" · file offset 0x"+hex(offset)+" · raw "+raw;
      if (otherRom && compareBytes(rom,otherRom,offset,codec.width)) {
        cell.classList.add("comparison-difference");
        const other=readRaw(otherRom,offset,codec);
        cell.title+=" · other binary "+format(scaled(other,map.value?.conversion),precision);
      }
      if (reference) continue;
      cell.classList.add("editable");
      cell.tabIndex = 0;
      cell.classList.toggle("changed",compareBytes(rom,state.original,offset,codec.width));
      cell.ondblclick = () => editCell(cell,map,offset,value);
      cell.onkeydown = e => {
        if (e.key === "Enter" && e.target === cell) editCell(cell,map,offset,value);
      };
    }
  }
  if (heatCells.length) {
    for (const {cell,value} of heatCells) cell.style.backgroundColor=heatColor(value,low,high);
    const details=element("span","map-meta",win.meta.textContent);
    details.title=details.textContent;
    win.meta.classList.add("has-heat");
    win.meta.replaceChildren(details,heatLegend(low,high,precision));
  }
  const {scrollLeft,scrollTop} = win.content;
  win.content.replaceChildren(table);
  win.content.scrollTo(scrollLeft,scrollTop);
}
function showMap(i) {
  const map=state.maps[i];
  const name=title(map);
  const width=Math.min(830,95+map.cols*72), height=Math.min(560,102+map.rows*25);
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
    return;
  }
  if (windows.has(i)) {
    setMinimized(windows.get(i),false);
    focus(windows.get(i));
    return;
  }
  const win=createWindow(i,name,width,height);
  drawMap(win,map);
}
function showHex() {
  if (windows.has("hex")) {
    setMinimized(windows.get("hex"),false);
    focus(windows.get("hex"));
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
  const previous=button("‹","Previous 256 bytes",()=>jump(-256));
  const next=button("›","Next 256 bytes",()=>jump(256));
  previous.type=next.type="button";
  form.append(label,input,go,previous,next);
  win.content.append(form,pre);
  let start=0;
  function jump(delta) {
    start=Math.min(Math.floor((state.rom.length-1)/16)*16,Math.max(0,start+delta));
    input.value=hex(start);
    win.render();
  }
  form.onsubmit=e=>{
    e.preventDefault();
    const offset=address("0x"+input.value.trim().replace(/^0x/i,""));
    if (!Number.isSafeInteger(offset) || offset>=state.rom.length) {status("Address is outside the binary.");return;}
    start=offset;
    jump(0);
  };
  win.render=()=>{
    start=Math.min(start,state.rom.length-1);
    const lines=document.createDocumentFragment();
    for(let offset=start;offset<Math.min(start+256,state.rom.length);offset+=16){
      const bytes=Array.from(state.rom.subarray(offset,offset+16));
      lines.append(hex(offset,8)+"  ");
      for (const value of bytes) {
        const byte=element("span","hex-byte",hex(value,2));
        byte.style.backgroundColor=heatColor(value,0,255);
        lines.append(byte," ");
      }
      lines.append(" ".repeat((16-bytes.length)*3+1)+
        bytes.map(v=>v>=32&&v<=126?String.fromCharCode(v):".").join("")+"\n");
    }
    pre.replaceChildren(lines);
    win.meta.replaceChildren(element("span","map-meta",state.bin+"  ·  "+state.rom.length.toLocaleString()+" bytes"),
      heatLegend(0,255,0));
    previous.disabled=start===0;
    next.disabled=start+256>=state.rom.length;
  };
  win.render();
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
function acceptReplacement() {
  return !state.history.length || state.demo || confirm("Discard edits to the open binary?");
}
function demo() {
  if (!acceptReplacement()) return;
  for (const key of Array.from(windows.keys())) closeWindow(key);
  const data={bits:16,endian:"little"};
  const value={units:"%",precision:1,conversion:{factor:.1,offset:0}};
  const rpm={source:"editable",values:[1000,1500,2000,2500,3000,3500,4000,4500],value:{units:"rpm"}};
  const load={source:"editable",values:[10,20,30,40,50,60],value:{units:"load %"}};
  state.rom=new Uint8Array(512);
  const view=new DataView(state.rom.buffer);
  for(let i=0;i<48;i++) view.setUint16(32+i*2,110+Math.floor(i/8)*64+(i%8)*31,true);
  for(let i=0;i<8;i++) view.setUint16(192+i*2,420+i*42,true);
  state.original=state.rom.slice();
  state.history=[];
  state.base=0;
  state.comparison=null;
  state.differences=[];
  state.demo=true;
  state.bin="Synthetic ROM";
  state.pack="Demo pack";
  state.categories=new Map([[1,"Examples"]]);
  collapsedFolders.clear();
  state.maps=[
    {id:"demo_grid",description:"Load × speed",address:"0x20",rows:6,cols:8,data,value,x:rpm,y:load,categories:[1]},
    {id:"demo_curve",description:"Speed curve",address:"0xC0",rows:1,cols:8,data,value,x:rpm,categories:[1]}
  ];
  $("search").value="";
  showMap(0);
  showMap(1);
  tile();
  status("Demo loaded · Double-click a cell and press Return to apply");
}
function receive(type,a,b) {
  if (type === "pack") {
    dropMapWindows();
    if (state.demo) {
      closeWindow("hex");
      Object.assign(state,{rom:null,original:null,bin:"",history:[],demo:false});
    }
    state.pack=a;
    state.maps=b.objects;
    state.categories=new Map(b.categories.map(category=>[category.id,category.name]));
    collapsedFolders.clear();
    $("search").value="";
    refreshComparison();
    status("Imported "+state.maps.length.toLocaleString()+" maps from "+a);
  } else if (type === "binary") {
    if (state.demo) {
      dropMapWindows();
      Object.assign(state,{maps:[],categories:new Map(),pack:"",demo:false});
    }
    state.rom=Uint8Array.from(atob(b),char=>char.charCodeAt(0));
    state.original=state.rom.slice();
    state.bin=a;
    state.history=[];
    state.base=0;
    clearComparison();
    $("base").value="0x0";
    status("Opened "+a);
    updateWindows();
  } else if (type === "comparison") {
    if (!state.rom || state.demo) return;
    state.comparison={name:a,bytes:Uint8Array.from(atob(b),char=>char.charCodeAt(0))};
    updateWindows();
    status("Comparing against "+a+" at the same binary base");
  } else {
    status(a);
    if (type === "error") alert(a);
  }
  refresh();
}
$("search").oninput=refresh;
const preferencesTab=$("preferences-tab");
preferencesTab.onclick=()=>{
  const open=$("preferences").hidden;
  $("preferences").hidden=!open;
  $("workspace").hidden=open;
  $("workspace-tools").hidden=open;
  preferencesTab.setAttribute("aria-pressed",open);
  preferencesTab.textContent=open ? "Workspace" : "Preferences";
  if (open) $("preferences-heading").focus();
  else {
    window.dispatchEvent(new Event("resize"));
    preferencesTab.focus();
  }
};
const themeInputs=Array.from(document.querySelectorAll('input[name="theme"]'));
function applyTheme(theme) {
  document.documentElement.dataset.theme=theme;
  for (const input of themeInputs) input.checked=input.value===theme;
}
applyTheme(window.mapbenchTheme === "light" ? "light" : "dark");
for (const input of themeInputs) {
  input.onchange=()=>{
    if (!input.checked) return;
    applyTheme(input.value);
    native("setTheme",{theme:input.value});
  };
}
$("bin").onclick=()=>{if(acceptReplacement()) native("openBIN");};
$("kp").onclick=()=>native("openKP");
$("compare").onclick=()=>native("openComparison");
$("clear-compare").onclick=()=>{
  clearComparison();
  updateWindows();
  status("Comparison cleared");
};
$("base-form").onsubmit=event=>{
  event.preventDefault();
  if (!state.rom || state.demo) return;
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
  state.base=base;
  $("base").value="0x"+hex(base);
  updateWindows();
  status("Binary covers 0x"+hex(base)+"–0x"+hex(base+state.rom.length-1));
};
$("demo").onclick=$("start").onclick=demo;
$("tile").onclick=tile;
$("hex").onclick=showHex;
$("undo").onclick=()=>{
  const edit=state.history.pop();
  if (!edit) return;
  state.rom.set(edit.previous,edit.offset);
  status("Undid edit at 0x"+hex(edit.offset));
  updateWindows();
};
$("export").onclick=()=>{
  if (!state.rom || state.demo) return;
  const chunks=[];
  for(let i=0;i<state.rom.length;i+=16384) chunks.push(String.fromCharCode(...state.rom.subarray(i,i+16384)));
  native("export",{data:btoa(chunks.join("")),name:state.bin.replace(/\.[^.]+$/,"")+"-edited.bin"});
};
window.addEventListener("resize",()=>{
  if ($("workspace").hidden) return;
  for(const win of windows.values()) {
    if (win.restore) bounds(win,0,0,desk.clientWidth,desk.clientHeight);
    else bounds(win,...windowBounds(win));
  }
});
refresh();
