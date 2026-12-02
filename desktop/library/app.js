"use strict";

const $=id=>document.getElementById(id);
const call=(command,fields={})=>window.libraryHost({command,...fields});
const list=$("families"), detail=$("detail"), sheet=$("sheet"), content=$("sheet-content");
const expanded=new Set();
let files=[], selected=null, selectionVersion=0, busy=false, refreshPending=false;

function el(tag,text,className) {
  const node=document.createElement(tag);
  if (text!==undefined) node.textContent=text;
  if (className) node.className=className;
  return node;
}
function button(label,action,className) {
  const node=el("button",label,className);
  node.type="button";
  node.onclick=action;
  return node;
}
function notice(text) {
  $("status").textContent=text;
  $("status").title=text;
}
function errorText(error) {
  return String(error.message || error).replace(/^Error invoking remote method '[^']+': (Error: )?/,"");
}
async function act(task) {
  if (busy) return;
  busy=true;
  $("sheet-error").textContent="";
  try {await task();}
  catch (error) {
    const message=errorText(error);
    notice(message);
    if (sheet.open) $("sheet-error").textContent=message;
  } finally {
    busy=false;
    if (refreshPending) {
      refreshPending=false;
      void act(()=>refresh());
    }
  }
}
function dialog(title,...nodes) {
  $("sheet-title").textContent=title;
  content.replaceChildren(...nodes);
  $("sheet-error").textContent="";
  if (!sheet.open) sheet.showModal();
}
const family=file=>file?.parentID || file?.id;
const status=file=>file.parentID ? file.review || "Draft" : "Stock";

function row(file,childCount,open,forced) {
  const node=el("div",undefined,"family-row"+(file.parentID ? " child" : "")+(selected===file.id ? " selected" : ""));
  if (childCount) {
    const toggle=button(open ? "▾" : "▸",()=>{
      if (expanded.has(file.id)) expanded.delete(file.id);
      else expanded.add(file.id);
      renderTree();
      list.querySelector('[data-family="'+file.id+'"]')?.focus();
    },"toggle");
    toggle.dataset.family=file.id;
    toggle.setAttribute("aria-expanded",String(open));
    toggle.setAttribute("aria-label",(open ? "Collapse " : "Expand ")+file.name);
    toggle.disabled=forced;
    node.append(toggle);
  } else node.append(el("span","","spacer"));
  const entry=button("",()=>{
    if (!file.parentID) expanded.add(file.id);
    select(file.id);
    list.querySelector('[data-file="'+file.id+'"]')?.focus();
  },"entry");
  entry.dataset.file=file.id;
  entry.setAttribute("aria-pressed",String(selected===file.id));
  const icon=el("span",file.parentID ? "▤" : "▱","icon");
  icon.setAttribute("aria-hidden","true");
  entry.append(icon,el("span",file.name,"label"));
  if (childCount) entry.append(el("span",childCount,"muted"));
  node.append(entry);
  return node;
}
function renderTree() {
  const query=$("search").value.trim().toLocaleLowerCase(), review=$("review-filter").value;
  const results=new Map();
  for (const file of files) {
    const key=family(file);
    if (!results.has(key)) results.set(key,[]);
    if (file.parentID) results.get(key).push(file);
  }
  const matches=file=>[file.name,file.filename,file.notes,file.vehicle,file.ecu,file.software]
    .some(field=>String(field ?? "").toLocaleLowerCase().includes(query));
  const parents=files.filter(file=>!file.parentID).sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true}));
  const visible=[];
  for (const stock of parents) {
    const children=results.get(stock.id).filter(file=>(!review || status(file)===review) && (matches(stock) || matches(file)));
    if (review ? !children.length : !matches(stock) && !children.length) continue;
    const forced=Boolean(query || review), open=forced || expanded.has(stock.id);
    visible.push(row(stock,children.length,open,forced));
    if (open) visible.push(...children.map(file=>row(file)));
  }
  list.replaceChildren(...(visible.length ? visible : [el("p",files.length ? "No files match your search." : "No stock files yet.","muted")]));
  $("counts").textContent=parents.length+" stock  ·  "+(files.length-parents.length)+" revisions";
  $("add-revision").disabled=!selected;
  $("export-family").disabled=!selected;
}

async function refresh(preferred=selected) {
  files=await call("list");
  const file=files.find(item=>item.id===preferred);
  if (file?.parentID) expanded.add(file.parentID);
  await select(file?.id ?? null);
}
async function select(id) {
  selected=id;
  const version=++selectionVersion;
  renderTree();
  if (!id) {
    const empty=el("div",undefined,"empty");
    empty.append(el("h2","Select a file"),el("p","Choose a stock file or revision from the sidebar.","muted"));
    detail.replaceChildren(empty);
    return;
  }
  detail.replaceChildren(el("p","Loading file details…","muted"));
  try {
    const data=await call("show",{id});
    if (version===selectionVersion) renderDetail(data);
  } catch (error) {
    if (version===selectionVersion) {
      detail.replaceChildren(el("p",errorText(error)));
      notice(errorText(error));
    }
  }
}
function card(title) {
  const section=el("section",undefined,"card");
  if (title) section.append(el("h3",title));
  return section;
}
function actionRow(...actions) {
  const node=el("div",undefined,"actions");
  node.append(...actions);
  return node;
}
function exportButton(label,command,id,logID) {
  return button(label,()=>act(async ()=>{
    const result=await call(command,{id,logID});
    if (result) notice("Exported "+result.path);
  }));
}
function editFile(file) {
  const form=el("form",undefined,"editor");
  const fields={};
  function field(key,label,value,type="input") {
    const caption=el("label",label), input=el(type);
    if (type==="select") for (const review of ["Draft","Tested","Archived"]) input.append(new Option(review,review));
    input.value=value || "";
    input.dataset.key=key;
    if (key==="name") {input.required=true; input.maxLength=120;}
    if (key==="notes") input.maxLength=4000;
    fields[key]=input;
    caption.append(input);
    form.append(caption);
  }
  field("name","Name",file.name);
  if (file.parentID) field("review","Review status",status(file),"select");
  else {
    field("vehicle","Vehicle",file.vehicle);
    field("ecu","ECU",file.ecu);
    field("software","Software number",file.software);
  }
  field("notes","Notes",file.notes,"textarea");
  const submit=el("button","Save Details","primary");
  form.append(submit);
  form.onsubmit=event=>{
    event.preventDefault();
    void act(async ()=>{
      const changes=Object.fromEntries(Object.entries(fields).map(([key,input])=>[key,input.value]));
      await call("update",{id:file.id,details:changes});
      sheet.close();
      await refresh(file.id);
      notice("Saved file details.");
    });
  };
  dialog("Edit Details",form);
}

function logPreview(file,log) {
  return act(async ()=>{
    const {rows,text,limited}=await call("read-log",{id:file.id,logID:log.id});
    const wrapper=el("div",undefined,"table-wrap");
    if (rows.length) {
      const table=el("table"), body=el("tbody"), head=el("thead"), columns=Math.min(80,rows[0].length);
      rows.slice(0,501).forEach((values,index)=>{
        const tr=el("tr");
        for (let col=0;col<columns;col++) tr.append(el(index ? "td" : "th",values[col] || ""));
        (index ? body : head).append(tr);
      });
      table.append(head,body);
      wrapper.append(table);
    } else wrapper.append(el("pre",text.slice(0,100000)));
    dialog(log.filename,exportButton("Export Log…","export-log",file.id,log.id),
      el("p",limited || rows.length>501 || rows[0]?.length>80 || (!rows.length && text.length>100000) ? "Preview is limited. Export the log for all samples." : "", "muted"),wrapper);
  });
}

function drawTrace(canvas,data) {
  const context=canvas.getContext("2d"), {width,height}=canvas;
  context.clearRect(0,0,width,height);
  let xMin=Infinity,xMax=-Infinity,yMin=Infinity,yMax=-Infinity;
  for (const trace of [data.before,data.after]) for (const [x,y] of trace) {
    xMin=Math.min(xMin,x); xMax=Math.max(xMax,x);
    yMin=Math.min(yMin,y); yMax=Math.max(yMax,y);
  }
  if (![xMin,xMax,yMin,yMax].every(Number.isFinite)) return;
  context.strokeStyle="#626268";
  context.strokeRect(54,13,width-70,height-51);
  context.fillStyle="#e1dfde";
  context.font="12px system-ui";
  context.textAlign="left";
  context.fillText(yMax.toPrecision(4),4,22);
  context.fillText(yMin.toPrecision(4),4,height-38);
  context.fillText(xMin.toPrecision(4),54,height-19);
  context.textAlign="right";
  context.fillText(xMax.toPrecision(4),width-16,height-19);
  for (const [points,color] of [[data.before,"#f0b366"],[data.after,"#7ddbe7"]]) {
    context.beginPath();
    context.strokeStyle=color;
    context.lineWidth=1.5;
    points.forEach(([x,y],i)=>{
      const px=54+(x-xMin)/(xMax-xMin || 1)*(width-70);
      const py=height-38-(y-yMin)/(yMax-yMin || 1)*(height-51);
      if (i===0) context.moveTo(px,py);
      else context.lineTo(px,py);
    });
    context.stroke();
  }
}

function compareFamilyLogs(stockID) {
  return act(async ()=>{
    const entries=await Promise.all(files.filter(item=>family(item)===stockID).map(item=>call("show",{id:item.id})));
    const logs=entries.flatMap(({file,logs:attached})=>attached.map(log=>({file,log})));
    if (logs.length<2) return dialog("Compare Logs",el("p","Attach at least two logs to this stock family."));
    const controls=el("div",undefined,"actions"), signals=el("div",undefined,"actions"), hint=el("p","","muted");
    const canvas=el("canvas");
    Object.assign(canvas,{width:720,height:340});
    canvas.setAttribute("aria-label","Before and after log traces");
    function options(label,values,action) {
      const select=el("select");
      select.setAttribute("aria-label",label);
      for (const [name,value] of values) select.append(new Option(name,value));
      select.onchange=action;
      return select;
    }
    function pair() {
      const a=logs[Number(before.value)], b=logs[Number(after.value)];
      return {id:a.file.id,logID:a.log.id,otherID:b.file.id,otherLogID:b.log.id};
    }
    async function updateChannels() {
      signals.replaceChildren();
      canvas.hidden=true;
      hint.textContent="";
      if (before.value===after.value) {hint.textContent="Choose two different logs.";return;}
      const {channels}=await call("compare-logs",pair());
      if (channels.length<2) {hint.textContent="Choose logs with two shared numeric channels.";return;}
      const choices=channels.map(channel=>[channel,channel]);
      const plot=async ()=>{
        canvas.hidden=true;
        if (x.value===y.value) {hint.textContent="Choose distinct horizontal and signal channels.";return;}
        const data=await call("compare-logs",{...pair(),x:x.value,y:y.value});
        hint.textContent="Amber: Before · Cyan: After"+(data.limited ? " · Preview window only" : "");
        canvas.hidden=false;
        drawTrace(canvas,data);
      };
      const x=options("Horizontal channel",choices,()=>act(plot)), y=options("Signal channel",choices,()=>act(plot));
      x.value=channels.find(channel=>/time/i.test(channel)) || channels[0];
      y.value=channels.find(channel=>channel!==x.value);
      signals.append(el("span","Horizontal"),x,el("span","Signal"),y);
      await plot();
    }
    const names=logs.map(({file,log},i)=>[file.name+" · "+log.filename,i]);
    const before=options("Before log",names,()=>act(updateChannels)), after=options("After log",names,()=>act(updateChannels));
    after.selectedIndex=1;
    controls.append(el("span","Before"),before,el("span","After"),after);
    dialog("Compare Logs",controls,signals,hint,canvas);
    await updateChannels();
  });
}

function renderDetail({file,logs,mapPack,duplicates,reviewStatus}) {
  const stock=files.find(item=>item.id===family(file)) || file;
  const parent=file.parentID && file.parentID!==file.id ? stock : null;
  const source=files.find(item=>item.id===file.sourceID);
  const title=el("h2",file.name);
  const subtitle=parent ? button("↳ "+parent.name,()=>select(parent.id),"link") :
    el("p","Stock file · "+files.filter(item=>item.parentID===file.id).length+" revisions","muted");
  const metadata=card(), fields=el("dl");
  for (const [label,value] of Object.entries({
    "Original filename":file.filename,"Review status":reviewStatus,"Derived from":source?.name,
    "Stock size check":parent && (file.byteCount===parent.byteCount ? "Same size as stock" : "Different size from stock"),
    Vehicle:stock.vehicle,ECU:stock.ecu,"Software number":stock.software,
    "File size":file.byteCount.toLocaleString()+" bytes",
    "Identical binaries":duplicates.map(id=>files.find(item=>item.id===id)?.name).filter(Boolean).join(", ")
  })) if (value) fields.append(el("dt",label),el("dd",value));
  metadata.append(fields);
  const open=(logID)=>act(async ()=>{
    await call("open-mapbench",{id:file.id,logID});
    notice("Opened "+file.name+" in Mapbench.");
  });
  const commands=card();
  commands.append(actionRow(button("Open in Mapbench",()=>open(),"primary"),button("Edit Details…",()=>editFile(file)),
    exportButton("Export Binary…","export",file.id),button("Check Compatibility…",()=>act(async ()=>{
      const data=await call("compatibility",{id:file.id});
      dialog("Compatibility Check",el("p",data.sizeMatchesStock ? "Binary size matches stock." : "Binary size differs from stock."),
        el("p",data.mapPack ? "Inherited map pack: "+data.mapPack : "No map pack attached."),
        el("p",data.recordedSoftware ? data.softwareTextFound ? "Recorded software text found: "+data.recordedSoftware :
          "Recorded software text could not be verified: "+data.recordedSoftware : "No software number recorded."));
    }))));
  if (file.report) commands.append(actionRow(button("Revision Report…",()=>act(async ()=>{
    const {report}=await call("report",{id:file.id});
    dialog("Revision Report",exportButton("Export Report…","export-report",file.id),el("pre",report));
  }))));
  const pack=card("Map Pack");
  pack.append(el("p",mapPack ? mapPack.filename+(parent ? " · inherited from stock" : "") : "No map pack attached.","muted"),
    actionRow(button(parent || mapPack ? "Replace Family Pack…" : "Attach Map Pack…",()=>act(async ()=>{
      if (await call("attach-pack",{id:stock.id})) {await refresh(file.id); notice("Updated the shared map pack.");}
    }))));
  if (mapPack) pack.querySelector(".actions").append(exportButton("Export Pack…","export-pack",file.id));
  const logCard=card("Logs");
  if (!logs.length) logCard.append(el("p","No logs attached to this file.","muted"));
  for (const log of logs) {
    const entry=el("div",undefined,"log-row");
    entry.append(el("span",log.filename),button("View",()=>logPreview(file,log)),button("Mapbench…",()=>open(log.id)),exportButton("Export…","export-log",file.id,log.id));
    logCard.append(entry);
  }
  logCard.append(actionRow(button("Attach Log…",()=>act(async ()=>{
    if (await call("attach-log",{id:file.id})) {await refresh(file.id); notice("Attached the log.");}
  })),button("Compare Family Logs…",()=>compareFamilyLogs(stock.id))));
  const notes=card("Notes");
  notes.append(el("p",file.notes || "No notes.","description"));
  detail.replaceChildren(title,subtitle,metadata,commands,pack,logCard,notes);
}

$("search").oninput=renderTree;
$("review-filter").onchange=renderTree;
$("close-sheet").onclick=()=>sheet.close();
$("add-stock").onclick=()=>act(async ()=>{
  const result=await call("add-stock");
  if (result) {await refresh(result[0].id); notice("Added stock file.");}
});
$("add-revision").onclick=()=>act(async ()=>{
  const file=files.find(item=>item.id===selected);
  if (!file) return;
  const result=await call("add-revision",{id:family(file),sourceID:file.id});
  if (result) {await refresh(result[0].id); notice("Added revision to its stock family.");}
});
$("import-family").onclick=()=>act(async ()=>{
  $("import-family").closest("details").open=false;
  const result=await call("import-family");
  if (result) {await refresh(result.file.id); notice("Imported stock family.");}
});
$("export-family").onclick=()=>act(async ()=>{
  $("export-family").closest("details").open=false;
  const file=files.find(item=>item.id===selected);
  if (!file) return;
  const result=await call("export-family",{id:family(file)});
  if (result) notice("Exported "+result.path);
});
window.desktopEvents.onMessage(type=>{
  if (type==="libraryChanged") {
    if (busy) refreshPending=true;
    else void act(()=>refresh());
  }
});
void act(()=>refresh());
