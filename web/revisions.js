"use strict";

const revisionDialog=$("revisions-dialog");
const revisionList=$("revision-list");
const revisionAgainst=$("revision-against");
const revisionMap=$("revision-map");
const revisionReport=$("revision-report");

function revisionOptions(select,entries,selected) {
  select.replaceChildren(...entries.map(([value,label])=>{
    const option=element("option",null,label);
    option.value=value;
    return option;
  }));
  if ([...select.options].some(option=>option.value===selected)) select.value=selected;
}
function selectedRevision() {
  return state.revisions[Number(revisionList.value)];
}
function matchingRevisionMap(map,revision) {
  const offset=address(map.address)-state.base;
  const matches=revision.workspace.objects.filter(source=>address(source.address)-revision.workspace.binaryBase===offset &&
    source.cols===map.cols && source.rows===map.rows && Boolean(source.inverse)===Boolean(map.inverse));
  return matches.length===1 ? matches[0] : null;
}
function revisionSection(map,source,revision,key) {
  const base=revision.workspace.binaryBase;
  if (key==="cells") {
    const current=storage(map.data), older=storage(source.data);
    if (!current || !older || current.method!==older.method || current.little!==older.little) return null;
    return {start:address(map.address)-state.base,length:map.cols*map.rows*current.width};
  }
  const axis=mapAxes(map)[key], olderAxis=mapAxes(source)[key], count=key==="x" ? map.cols : map.rows;
  if (axis?.source==="editable" && olderAxis?.source==="editable" && Array.isArray(olderAxis.values)) {
    return {axis:{...axis,values:olderAxis.values.slice()}};
  }
  const current=binaryAxisSpan(axis,count,state.base), older=binaryAxisSpan(olderAxis,count,base);
  if (!current || !older || current.start!==older.start || current.length!==older.length ||
      storage(axis.data).method!==storage(olderAxis.data).method ||
      storage(axis.data).little!==storage(olderAxis.data).little || axis.stored!==olderAxis.stored) return null;
  return current;
}
function validRevisionSection(section) {
  return section && (section.axis || (Number.isSafeInteger(section.start) &&
    Number.isSafeInteger(section.length) && section.start>=0 && section.length>0 &&
    section.start+section.length<=state.rom.length));
}
function revisionMapSections() {
  const revision=selectedRevision(), map=state.maps[Number(revisionMap.value)];
  const source=map && revision && matchingRevisionMap(map,revision);
  if (!source) return [];
  return [["cells","Map cells"],["x","X axis"],["y","Y axis"]]
    .map(([key,label])=>({key,label,section:revisionSection(map,source,revision,key)}))
    .filter(({section})=>validRevisionSection(section));
}
function refreshRevisionSections() {
  const sections=revisionMapSections();
  revisionOptions($("revision-section"),sections.map(({key,label})=>[key,label]),$("revision-section").value);
  $("revision-restore-section").disabled=!sections.length;
}
function refreshRevisions(selected=revisionList.value) {
  const entries=state.revisions.map(({name},index)=>[String(index),name]);
  revisionOptions(revisionList,entries,selected);
  revisionOptions(revisionAgainst,[["working","Current workspace"],...entries.filter(([key])=>key!==revisionList.value)],revisionAgainst.value);
  const revision=selectedRevision();
  $("revision-actions").hidden=!revision;
  $("revision-create").disabled=state.revisions.length>=projectRevisionLimit;
  revisionOptions(revisionMap,state.maps.flatMap((map,index)=>
    map && !map.candidate && revision && matchingRevisionMap(map,revision) ? [[String(index),title(map)]] : []),revisionMap.value);
  refreshRevisionSections();
  revisionReport.replaceChildren();
}
function revisionError(error) {
  revisionReport.textContent=error.message;
}
function openProjectRevisions() {
  refreshRevisions();
  revisionDialog.showModal();
}
$("revision-create-form").onsubmit=event=>{
  event.preventDefault();
  try {
    const input=$("revision-name"), name=input.value.trim();
    if (!name) throw Error("Enter a revision name.");
    if (state.revisions.some(revision=>revision.name.toLowerCase()===name.toLowerCase())) {
      throw Error("Choose a unique revision name.");
    }
    const workspace=JSON.parse(JSON.stringify(projectMetadata(false)));
    const revision={name,workspace,delta:packRevisionDelta(state.original,state.rom)};
    const revisions=[...state.revisions,revision];
    const metadata={...workspace,revisions};
    validateProjectMetadata(metadata,state.rom.length);
    checkProjectMetadataSize(metadata);
    state.revisions=revisions;
    input.value="";
    refreshRevisions(String(revisions.length-1));
    status("Created revision "+name+" · Save Project to keep it");
  } catch (error) {revisionError(error);}
};
revisionList.onchange=()=>refreshRevisions();
revisionMap.onchange=refreshRevisionSections;
$("revision-close").onclick=()=>revisionDialog.close();
$("revision-compare").onclick=()=>{
  try {
    const revision=selectedRevision();
    const reference=unpackRevisionDelta(state.original,revision.delta);
    if (revisionAgainst.value==="working") {
      if (state.base!==revision.workspace.binaryBase) throw Error("Select the same Binary Base before opening side-by-side maps.");
      revisionDialog.close();
      receive("comparison",revision.name,toBase64(reference));
      return;
    }
    const other=state.revisions[Number(revisionAgainst.value)];
    const {objects,binaryBase}=other.workspace;
    if (binaryBase!==revision.workspace.binaryBase) throw Error("These revisions use different Binary Base values.");
    const baselines=objects.map(map=>{
      const offset=address(map.address)-binaryBase;
      const match=revision.workspace.objects.find(source=>address(source.address)-binaryBase===offset &&
        source.cols===map.cols && source.rows===map.rows);
      return fixedAxes(match);
    });
    const result=summarizeChanges(reference,unpackRevisionDelta(state.original,other.delta),objects,binaryBase,baselines);
    const list=element("ul");
    for (const {index,cells,xBytes,yBytes,fixedX,fixedY} of result.changedMaps.slice(0,100)) {
      const parts=[cells && "cells",(xBytes || fixedX) && "X axis",(yBytes || fixedY) && "Y axis"].filter(Boolean);
      list.append(element("li",null,title(objects[index])+" · "+parts.join(", ")));
    }
    revisionReport.replaceChildren(element("p",null,`${result.total} changed bytes · ${result.changedMaps.length} affected maps · ${result.unmapped} unmapped bytes`),list);
    if (result.changedMaps.length>100) revisionReport.append(element("p",null,"Showing the first 100 affected maps."));
  } catch (error) {revisionError(error);}
};
$("revision-restore").onclick=()=>{
  if (libraryReadOnly) {revisionError(Error("This tested revision is read-only."));return;}
  const revision=selectedRevision();
  confirmAction("Restore the binary and map definitions from “"+revision.name+"”? Save a revision of your current work first if you want to keep it.",()=>{
    if (!state.revisions.includes(revision)) return;
    try {
      const {workspace}=revision, working=unpackRevisionDelta(state.original,revision.delta);
      for (const key of windows.keys()) closeWindow(key,false);
      activeScan=null;
      state.rom=working;
      state.history=[];
      state.comparison=null;
      state.romIdentity=null;
      state.maps=JSON.parse(JSON.stringify(workspace.objects));
      state.categories=new Map(workspace.categories.map(({id,name})=>[id,name]));
      state.pack=workspace.mapPackName;
      state.fixedAxisBaseline=state.maps.map(fixedAxes);
      for (const [index,axes] of workspace.fixedAxisOriginals || []) state.fixedAxisBaseline[index]=axes;
      state.mapsDirty=true;
      setBase(workspace.binaryBase);
      revisionDialog.close();
      updateWindows();
      status("Restored revision "+revision.name);
    } catch (error) {revisionError(error);}
  });
};
$("revision-restore-section").onclick=()=>{
  try {
    requireLibraryWrite();
    const revision=selectedRevision(), index=Number(revisionMap.value);
    const {key,section}=revisionMapSections().find(item=>item.key===$("revision-section").value);
    const map=state.maps[index];
    if (section.axis) {
      state.maps[index]={...map,...mapAxes(map),[key]:section.axis,axisOrder:"display"};
      state.mapsDirty=true;
      updateWindows();
      status("Restored "+key.toUpperCase()+" axis from "+revision.name+" · Save Project to keep it");
    } else {
      const bytes=unpackRevisionDelta(state.original,revision.delta).subarray(section.start,section.start+section.length);
      const edits=writeBinaryEdits([{offset:section.start,bytes}],"Restored "+title(map)+" from "+revision.name);
      if (edits.length) updateWindows(edits);
      else status("The selected section already matches "+revision.name);
    }
    revisionDialog.close();
    showMap(index);
  } catch (error) {revisionError(error);}
};
$("revision-delete").onclick=()=>{
  const revision=selectedRevision();
  confirmAction("Delete revision “"+revision.name+"”?",()=>{
    state.revisions=state.revisions.filter(item=>item!==revision);
    refreshRevisions();
    status("Deleted revision "+revision.name+" · Save Project to keep the change");
  });
};
