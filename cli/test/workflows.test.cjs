"use strict";

const assert=require("node:assert/strict");
const test=require("node:test");
const fs=require("node:fs");
const path=require("node:path");
const os=require("node:os");
const {spawnSync}=require("node:child_process");

const cli=path.resolve(__dirname,"..");
const fixtureMap=(description,address)=>({description,address,rows:2,cols:3,data:{bits:8},
  x:{source:"editable",values:[1,3,5]},y:{source:"editable",values:[1,2]}});
function harness(t) {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"mapbench-cli-test-"));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const location=name=>path.join(root,name);
  const write=(name,data)=>{
    fs.writeFileSync(location(name),typeof data==="string" || Buffer.isBuffer(data) ? data : JSON.stringify(data));
    return location(name);
  };
  function call(script,args,expected=0) {
    const child=spawnSync(process.execPath,[path.join(cli,script),...args],{cwd:root,encoding:"utf8"});
    if (child.error) throw child.error;
    assert.equal(child.status,expected,child.stderr);
    return JSON.parse(expected ? child.stderr : child.stdout);
  }
  const mb=(...args)=>call("mapbench.cjs",args);
  const lib=(...args)=>call("eculib.cjs",["--portable","--library",location("library"),...args]);
  const workflow=steps=>mb("run",write("workflow.json",{steps}));
  return {location,write,call,mb,lib,workflow};
}
function action(result,name) {return result.results.find(step=>step.action===name)?.result;}

test("Mapbench project commands preserve binary data, changes and revisions",t=>{
  const {location,write,call,mb}=harness(t);
  const original=write("stock.bin",Buffer.from([10,20,30,40,50,60]));
  const pack=write("maps.json",{objects:[fixtureMap("Example","0x100")],binaryBase:256});
  const project=location("working.mbproject");
  const edited=location("edited.mbproject");
  const checkpoint=location("checkpoint.mbproject");
  const restored=location("restored.mbproject");
  mb("create",original,project,pack);
  assert.equal(mb("info",project).binaryBase,256);
  assert.equal(mb("maps",project)[0].name,"Example");
  assert.deepEqual(mb("map",project,"0").values,[[10,20,30],[40,50,60]]);
  mb("edit",project,write("edits.json",[{map:0,row:1,column:2,value:61}]),edited);
  assert.equal(mb("changes",edited).total,1);
  mb("save-revision",edited,"Stage 1",checkpoint);
  mb("restore-revision",checkpoint,"Stage 1",restored);
  mb("export",restored,location("export.bin"));
  assert.equal(fs.readFileSync(location("export.bin"))[5],61);
  assert.equal(call("mapbench.cjs",["export",restored,location("export.bin")],1).code,"EEXIST");
  assert.ok(mb("capabilities").actions.includes("saveLibraryDraft"));
});

test("Headless Mapbench exercises map tools, patches, plots and validated imports",t=>{
  const {location,write,mb,workflow,call}=harness(t);
  const binary=write("stock.bin",Buffer.from([10,20,30,40,50,60,10,20,30,40,50,60]));
  const definitions=write("maps.xml",
    '<rom><romid><xmlid>TEST</xmlid><filesize>12</filesize></romid>'+
    '<table name="First" type="3D" sizey="2" sizex="3" storagetype="uint8" storageaddress="0x0"/>'+
    '<table name="Second" type="3D" sizey="2" sizex="3" storagetype="uint8" storageaddress="0x6"/></rom>');
  const patch=location("edit.mbpatch"), exported=location("patched.mbproject");
  const steps=[
    {action:"open",kind:"binary",file:binary},{action:"open",kind:"pack",file:definitions},
    {action:"expect",includes:"Imported 2 maps"},
    {action:"bulkEdit",map:0,range:[0,0,1,1],targets:[1],value:15},
    {action:"restoreStock",map:0,range:[0,0,0,0]},
    {action:"undo"},
    {action:"editAxis",map:0,axis:"x",point:1,value:2.5,resample:true,apply:true},
    {action:"adjust",map:0,range:[0,0,1,2],operation:"x"},
    {action:"click",selector:'[aria-label="3D view"]'},
    {action:"plot",selector:"canvas",file:location("surface.svg")},
    {action:"click",selector:'[aria-label="2D view"]'},
    {action:"plot",selector:"canvas",file:location("trace.svg")},
    {action:"theme",name:"midnight"},
    {action:"editDefinition",map:0},
    {action:"fill",selector:'#map-form [name=name]',value:"Renamed"},
    {action:"submit",selector:"#map-form"},
    {action:"expect",includes:"Updated Renamed"},
    {action:"menu",command:"createPatch"},
    {action:"fill",selector:'[name="patchName"]',value:"Verified changes"},
    {action:"fill",selector:'[name="software"]',value:"TEST-SW"},
    {action:"fill",selector:'#patch-tables input[name="table"]',checked:true},
    {action:"submit",selector:"#patch-form"},
    {action:"save",command:"savePatch",file:patch},
    {action:"open",kind:"binary",file:binary},
    {action:"open",kind:"patch",file:patch},
    {action:"saveWorkspace",file:exported},
    {action:"compatibility"}
  ];
  const result=workflow(steps);
  assert.equal(action(result,"editAxis").applied,true);
  assert.match(fs.readFileSync(location("surface.svg"),"utf8"),/<svg.+<path/s);
  assert.match(fs.readFileSync(location("trace.svg"),"utf8"),/<svg.+<path/s);
  assert.ok(mb("changes",exported).total>0);
  assert.match(action(result,"compatibility")[0],/2 maps checked.*0 unreadable/);
  const bad=write("bad.json",{steps:[{action:"open",kind:"pack",file:write("bad-pack.json","{}")}]});
  assert.match(call("mapbench.cjs",["run",bad],1).error,/could not be imported/);
});

test("Portable Library workflow, reports, locking and whole-family round trip",t=>{
  const {location,write,lib,workflow,call}=harness(t);
  assert.equal(lib("capabilities").backend,"portable");
  const stock=lib("add-stock",write("stock.bin",Buffer.alloc(6,10)))[0];
  const tune=lib("add-revision",stock.id,write("tuned.bin",Buffer.alloc(6,15)),stock.id)[0];
  const mapFile=write("maps.json",{objects:[fixtureMap("Linked map","0x0")]});
  lib("update",stock.id,write("stock-details.json",{vehicle:"Example Vehicle",software:"TEST"}));
  lib("update",tune.id,write("tune-details.json",{review:"Tested",notes:"baseline"}));
  assert.equal(lib("find","example","Tested")[0].file.id,tune.id);
  assert.equal(lib("compatibility",tune.id).sizeMatchesStock,true);
  lib("attach-pack",stock.id,mapFile);
  lib("export-pack",tune.id,location("exported-maps.json"));
  assert.deepEqual(fs.readFileSync(mapFile),fs.readFileSync(location("exported-maps.json")));
  const first=lib("attach-log",stock.id,write("before.csv","time,x,y,rpm\n10,1,1,1000\n11,3,2,1500\n"))[0];
  const second=lib("attach-log",tune.id,write("after.csv","time,x,y,rpm\n20,1,1,1100\n21,3,2,1900\n"))[0];
  assert.deepEqual(lib("compare-logs",stock.id,first.id,tune.id,second.id,"time","rpm").after,[[0,1100],[1,1900]]);
  assert.equal(lib("read-log",tune.id,second.id).rows.length,3);
  lib("export-log",tune.id,second.id,location("exported-log.csv"));
  assert.deepEqual(fs.readFileSync(location("after.csv")),fs.readFileSync(location("exported-log.csv")));
  const request=lib("handoff",tune.id,location("links"),second.id).path;
  const actions=[
    {action:"open",kind:"library",file:request},
    {action:"expect",selector:"#library-review-status",includes:"read-only"},
    {action:"fill",selector:"#library-log-x",value:1},{action:"fill",selector:"#library-log-y",value:2},
    {action:"click",selector:"#library-log-apply"},
    {action:"inspect",selector:".map-cell[data-log-visits]"},
    {action:"menu",command:"showLibraryTools"},
    {action:"click",selector:"#library-compare-source"},
    {action:"loadComparison"},
    {action:"click",selector:"#clear-compare"},
    {action:"menu",command:"showLibraryTools"},
    {action:"click",selector:"#library-draft"},
    {action:"adjust",map:0,range:[0,0,0,0],operation:"add",value:3},
    {action:"saveLibraryDraft",name:"Agent draft",notes:"Updated one cell",library:location("library"),portable:true}
  ];
  const result=workflow(actions), saved=action(result,"saveLibraryDraft")[0];
  assert.equal(action(result,"inspect").length,2);
  assert.deepEqual(action(result,"loadComparison"),[true]);
  assert.equal(saved.sourceID,tune.id);
  assert.match(lib("report",saved.id).report,/15 → 18/);
  lib("export-report",saved.id,location("report.txt"));
  lib("export",saved.id,location("saved.bin"));
  assert.equal(fs.readFileSync(location("saved.bin"))[0],18);
  const archive=location("family.ecufamily");
  lib("export-family",stock.id,archive);
  const imported=lib("import-family",archive);
  assert.notEqual(imported.file.id,stock.id);
  assert.equal(lib("list").length,6);
  assert.ok(lib("show",saved.id).duplicates.length);
  const lock=location("library/.write-lock");
  fs.mkdirSync(lock);
  const failure=call("eculib.cjs",["--portable","--library",location("library"),"add-stock",location("stock.bin")],1);
  assert.match(failure.error,/Another process/);
  fs.rmdirSync(lock);
});

test("Bundled converter imports and exports KP, including recognized maps",{
  skip:!fs.existsSync(require("../converter.cjs").converter())
},t=>{
  const {location,write,mb,workflow}=harness(t);
  const bytes=Buffer.alloc(64);
  bytes.set([4,4,10,20,30,40,5,10,15,20,40,41,42,43,41,42,43,44,42,43,44,45,43,44,45,46]);
  const binary=write("recognition.bin",bytes), kp=location("out.kp");
  const result=workflow([
    {action:"open",kind:"binary",file:binary},
    {action:"menu",command:"recognizeTables"},
    {action:"inspect"},
    {action:"promoteCandidate",map:0},
    {action:"editDefinition",map:0},
    {action:"fill",selector:"#map-form input[name=name]",value:"Recognized example"},
    {action:"submit",selector:"#map-form"},
    {action:"click",selector:"#save-maps"},
    {action:"save",command:"saveMaps",file:kp},
    {action:"open",kind:"pack",file:kp}
  ]);
  assert.equal(action(result,"inspect").maps[0].candidate,true);
  mb("convert-pack",kp,location("pack.json"));
  assert.equal(JSON.parse(fs.readFileSync(location("pack.json"))).objects[0].description,"Recognized example");
});

test("Recognize Tables finds Bosch dimension pairs and tagged single-axis curves",t=>{
  const {location,write,mb,workflow}=harness(t);
  const bytes=Buffer.alloc(264,0xFF);
  const words=(offset,list,big=false)=>list.forEach((value,i)=>{
    bytes[big ? "writeUInt16BE" : "writeUInt16LE"](value,offset+2*i);
  });
  const points=Array.from({length:14},(_,i)=>500+i*250);
  const values=points.map((_,i)=>800+i*15);
  words(0,[1,14,0,...points,...values],true);
  words(96,[14,1,...points,0,...values]);
  words(192,[0xC016,4,700,1200,1800,2500,1000,1000,1000,1000]);
  words(224,[1,4,0,500,700,600,900,20,25,30,35]); // Unordered axis
  words(256,[14,1,700,800]); // Truncated block
  const binary=write("curves.bin",bytes), project=location("curves.mbproject");
  const steps=[
    {action:"open",kind:"binary",file:binary},
    {action:"base",value:"0x70000"},
    {action:"menu",command:"recognizeTables"},
    {action:"inspect"}
  ];
  const found=action(workflow(steps),"inspect").maps;
  assert.deepEqual(found.map(map=>map.address),["0x70022","0x70082","0x700CC"]);
  assert.ok(found.every(map=>map.candidate));
  const rescanned=workflow([...steps,...found.map(({index})=>({action:"promoteCandidate",map:index})),
    {action:"menu",command:"recognizeTables"},{action:"saveWorkspace",file:project}]);
  assert.equal(rescanned.workspace.maps.filter(map=>map.candidate).length,0);
  assert.deepEqual(mb("maps",project).map(({rows,columns})=>[rows,columns]),[[14,1],[1,14],[1,4]]);
  const column=mb("map",project,"0");
  assert.deepEqual(column.axes.y,points);
  assert.deepEqual(column.values,values.map(value=>[value]));
  const row=mb("map",project,"1");
  assert.deepEqual(row.axes.x,points);
  assert.deepEqual(row.values,[values]);
  const tagged=mb("map",project,"2");
  assert.deepEqual(tagged.axes.x,[700,1200,1800,2500]);
  assert.deepEqual(tagged.values,[[1000,1000,1000,1000]]);
});
