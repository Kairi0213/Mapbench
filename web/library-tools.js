"use strict";

const libraryTools=$("library-tools-dialog");
const logTools=$("library-log-controls");
const channelFields=["library-log-x","library-log-y","library-log-time"];

function librarySpanOK(span,length) {
  return span && Number.isSafeInteger(span.start) && span.start>=0 && Number.isSafeInteger(span.length) &&
    span.length>0 && span.start+span.length<=length;
}

function libraryCompatibility(ids) {
  const link=ecuLibraryLink || {};
  const notes=[];
  if (Number(link.stockSize)>0 && Number(link.stockSize)!==state.rom.length) {
    notes.push("Binary size differs from the stock file. Verify the software and read range.");
  }
  let cells=0, axes=0, checked=0;
  for (const map of state.maps) {
    if (!map || map.candidate) continue;
    checked++;
    const width=storage(map.data)?.width;
    if (!librarySpanOK({start:address(map.address)-state.base,length:map.rows*map.cols*width},state.rom.length)) cells++;
    const {x,y}=mapAxes(map);
    for (const [axis,count] of [[x,map.cols],[y,map.rows]]) {
      if (axis?.source==="image" && !librarySpanOK(binaryAxisSpan(axis,count,state.base),state.rom.length)) axes++;
    }
  }
  notes.push(checked ? `Binary Base 0x${hex(state.base)} · ${checked} maps checked · ${cells} unreadable tables · ${axes} unreadable axes.`
    : "No map definitions loaded.");
  if (cells || axes) notes.push("Check Binary Base and map-pack compatibility before editing.");
  if (link.software) {
    const expected=link.software.trim();
    const found=ids?.find(id=>id.toLowerCase()===expected.toLowerCase());
    notes.push(found ? "Stock software number detected: "+expected :
      ids?.length ? "Expected software "+expected+" was not among the detected IDs: "+ids.slice(0,5).join(", ")+". Verify the match." :
      "Stock software "+expected+" could not be verified automatically.");
  }
  return notes;
}

async function renderLibraryCompatibility() {
  const link=ecuLibraryLink, rom=state.rom;
  const render=ids=>$("library-compatibility").replaceChildren(...libraryCompatibility(ids).map(line=>element("li",null,line)));
  render();
  if (!link.software) return;
  try {
    if (typeof findSoftwareNumbers!=="function") await loadFeature("patch");
    if (link===ecuLibraryLink && rom===state.rom) render(findSoftwareNumbers(rom));
  } catch { /* The unverified status already explains the result. */ }
}

function openLibraryTools() {
  $("library-review-status").textContent=ecuLibraryLink.review==="Tested"
    ? (libraryReadOnly ? "Tested revision · read-only" : "Editing a new draft based on a tested revision")
    : (ecuLibraryLink.review || "Library file");
  $("library-draft").hidden=!libraryReadOnly;
  $("library-compare-source").disabled=!ecuLibraryLink.sourcePath;
  $("library-compare-stock").disabled=!ecuLibraryLink.stockPath;
  const rows=libraryLog?.rows, header=Array.isArray(rows?.[0]) ? rows[0] : [];
  logTools.hidden=header.length<2;
  if (!logTools.hidden) {
    $("library-log-name").textContent=libraryLog.name;
    const maps=$("library-log-map");
    const selected=[...windows.values()].find(win=>win.root.classList.contains("active") && Number.isInteger(win.mapIndex));
    maps.replaceChildren(...state.maps.flatMap((map,index)=>map && !map.candidate ? [new Option(title(map),String(index))] : []));
    const preferred=libraryOverlay?.mapIndex ?? selected?.mapIndex;
    if (preferred!==undefined && [...maps.options].some(option=>Number(option.value)===preferred)) maps.value=String(preferred);
    for (const [fieldIndex,id] of channelFields.entries()) {
      const field=$(id);
      field.replaceChildren();
      if (fieldIndex===2) field.append(new Option("Sample number",""));
      header.slice(0,200).forEach((value,index)=>field.append(new Option(String(value || "Column "+(index+1)),String(index))));
    }
    $("library-log-x").selectedIndex=0;
    $("library-log-y").selectedIndex=1;
    const time=header.findIndex(name=>typeof name==="string" && /time/i.test(name));
    $("library-log-time").value=time>=0 && time<200 ? String(time) : "";
  }
  $("library-log-clear").disabled=!libraryOverlay;
  $("library-log-error").textContent="";
  renderLibraryCompatibility();
  if (!libraryTools.open) libraryTools.showModal();
}

function nearestLibraryPoint(points,value) {
  let index=-1, distance=Infinity;
  for (const [i,point] of points.entries()) {
    const delta=Math.abs(point-value);
    if (delta<distance) {index=i;distance=delta;}
  }
  return index;
}

function libraryOverlayCounts(cols,rows,xs,ys,overlay=libraryOverlay) {
  if (!overlay) return null;
  if (xs.length!==cols || ys.length!==rows) return null;
  const extent=points=>points.reduce(([min,max],point)=>[Math.min(min,point),Math.max(max,point)],[Infinity,-Infinity]);
  const [xmin,xmax]=extent(xs), [ymin,ymax]=extent(ys);
  if (![xmin,xmax,ymin,ymax].every(Number.isFinite)) return null;
  const counts=new Uint32Array(cols*rows);
  const xCache=new Map(), yCache=new Map();
  function locate(value,axis,cache) {
    if (!cache.has(value)) cache.set(value,nearestLibraryPoint(axis,value));
    return cache.get(value);
  }
  for (const [x,y] of overlay.samples) {
    if ((cols>1 && (x<xmin || x>xmax)) || (rows>1 && (y<ymin || y>ymax))) continue;
    const c=locate(x,xs,xCache), r=locate(y,ys,yCache);
    if (c>=0 && r>=0) counts[r*cols+c]++;
  }
  return counts;
}

function libraryReport(name,notes) {
  const summary=summarizeChanges(state.original,state.rom,state.maps,state.base,state.fixedAxisBaseline);
  const lines=["Mapbench Revision Report",name,
    "Source: "+state.bin,"Software: "+(ecuLibraryLink?.software || "Not recorded"),
    "Binary Base: 0x"+hex(state.base),notes ? "Notes: "+notes : "",
    `${summary.total} changed bytes, ${summary.unmapped} unmapped bytes, ${summary.changedMaps.length} affected maps.`,""];
  let samples=0;
  for (const entry of summary.changedMaps.slice(0,250)) {
    const map=state.maps[entry.index], start=address(map.address)-state.base, codec=storage(map.data);
    lines.push(title(map).slice(0,150)+" · "+map.address+
      ` · cells ${entry.cells} bytes · X ${entry.xBytes} bytes · Y ${entry.yBytes} bytes`);
    const value=(bytes,offset)=>format(scaled(readRaw(bytes,offset,codec),map.value?.conversion),map.value?.precision ?? 0);
    if (codec && entry.cells && samples<250 && librarySpanOK({start,length:map.rows*map.cols*codec.width},state.rom.length)) {
      for (let r=0;r<map.rows && samples<250;r++) for (let c=0;c<map.cols && samples<250;c++) {
        const offset=start+mapCellOffset(map,r,c,codec.width);
        if (!compareBytes(state.original,state.rom,offset,codec.width)) continue;
        lines.push(`  Row ${r+1}, column ${c+1}: ${value(state.original,offset)} → ${value(state.rom,offset)}`);
        samples++;
      }
    }
    const axes=mapAxes(map);
    for (const [key,index,count,changed] of [["x",0,map.cols,entry.xBytes || entry.fixedX],["y",1,map.rows,entry.yBytes || entry.fixedY]]) {
      if (!changed || samples>=250 || !Number.isSafeInteger(count) || count>50000) continue;
      const axis=axes[key], baseline=state.fixedAxisBaseline[entry.index]?.[index];
      const before=axis?.source==="image" ? axisPoints(axis,count,state.original,state.base) : baseline || [];
      const after=axisPoints(axis,count,state.rom,state.base);
      for (let i=0;i<Math.max(before.length,after.length) && samples<250;i++) {
        if (Object.is(before[i],after[i])) continue;
        const precision=axis?.value?.precision ?? 0;
        lines.push(`  ${key.toUpperCase()} axis ${i+1}: ${format(before[i],precision)} → ${format(after[i],precision)}`);
        samples++;
      }
    }
  }
  if (samples>=250 || summary.changedMaps.length>250) lines.push("Detail limited to 250 value changes and 250 affected maps.");
  return lines.join("\n");
}

$("library-tools-close").onclick=()=>libraryTools.close();
$("library-draft").onclick=()=>{
  libraryReadOnly=false;
  libraryTools.close();
  updateWindows();
  status("Editing a draft copy · Save as Library Revision to keep it.");
};
for (const [key,label] of [["source","Source revision"],["stock","Stock file"]]) {
  $("library-compare-"+key).onclick=()=>{
    const path=ecuLibraryLink[key+"Path"];
    if (!path) return;
    libraryTools.close();
    native("loadLibraryComparison",{data:path,fileID:ecuLibraryLink.fileID,name:key==="stock" ? label : ecuLibraryLink.sourceName || label});
  };
}
$("library-export-report").onclick=()=>{
  native("saveLibraryReport",{name:(state.bin.replace(/\.[^./]+$/,"") || "Mapbench")+"-report.txt",
    data:toBase64(new TextEncoder().encode(libraryReport(state.bin,"")))});
};
$("library-log-clear").onclick=()=>{
  libraryOverlay=null;
  libraryTools.close();
  updateWindows();
  status("Cleared log overlay.");
};
$("library-log-apply").onclick=()=>{
  const number=input=>{
    const text=String(input ?? "").trim();
    return text ? Number(text.replace(",",".")) : NaN;
  };
  const [x,y,t]=channelFields.map(id=>$(id).value);
  const mapValue=$("library-log-map").value;
  if (!mapValue || !state.maps[Number(mapValue)]) { $("library-log-error").textContent="Load a map pack and choose a map.";return; }
  const from=$("library-log-start").value.trim(), to=$("library-log-end").value.trim();
  const min=from ? number(from) : -Infinity, max=to ? number(to) : Infinity;
  if (x===y || Number.isNaN(min) || Number.isNaN(max) || min>max) {
    $("library-log-error").textContent="Choose distinct channels and a valid range.";
    return;
  }
  const samples=[];
  for (const [index,row] of libraryLog.rows.slice(1).entries()) {
    if (!Array.isArray(row)) continue;
    const time=t==="" ? index+1 : number(row[t]), a=number(row[x]), b=number(row[y]);
    if (Number.isFinite(time) && time>=min && time<=max && Number.isFinite(a) && Number.isFinite(b)) samples.push([a,b]);
  }
  if (!samples.length) {
    $("library-log-error").textContent="No valid samples match these channels and range.";
    return;
  }
  $("library-log-error").textContent="";
  libraryOverlay={samples,mapIndex:Number(mapValue)};
  libraryTools.close();
  updateWindows();
  showMap(libraryOverlay.mapIndex);
  status("Log overlay: "+samples.length+" samples · open a map with matching axis units.");
};
