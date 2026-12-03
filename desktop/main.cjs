"use strict";

const {app,BrowserWindow,session,ipcMain,Menu,dialog}=require("electron");
const path=require("node:path");
const fs=require("node:fs/promises");
const {pathToFileURL}=require("node:url");
const {handleLibrary}=require("./library-host.cjs");
const {handleMapbench,workspaceFor}=require("./mapbench-host.cjs");
const {writeIndex}=require("../cli/io.cjs");
const {defaultLibrary,standardLibrary,setLibraryLocation}=require("../cli/library-store.cjs");
const {brands}=require("./brands.cjs");
const startupKind=process.argv.includes("--suite") ? "suite" :
  process.argv.includes("--library") ? "library" : "mapbench";
if (process.platform==="linux") app.setDesktopName(brands[startupKind].id+".desktop");

const pages={
  suite:path.join(__dirname,"suite","index.html"),
  library:path.join(__dirname,"library","index.html"),
  mapbench:path.join(__dirname,"..","web","index.html")
};
const windows=new Map();
const suiteWindow={title:"MBSuite",width:800,height:500,minWidth:450,minHeight:415,backgroundColor:"#141412"};
const suiteThemes=["track","dyno","workshop"];
const send=(win,...args)=>{if (!win.isDestroyed()) win.webContents.send("desktop:message",...args);};
const item=(win,label,command)=>({label,click:()=>send(win,command)});
const themes=["light","dark","terminal","midnight","drafting"];
let theme="light";

function appearanceFile() {return path.join(app.getPath("userData"),"appearance");}

async function setAppearance(win,next) {
  theme=next;
  for (const state of windows.values()) if (state.kind==="mapbench") send(state.win,"theme",next);
  try {await writeIndex(appearanceFile(),next);}
  catch (error) {send(win,"status","Appearance could not be saved: "+error.message);}
}

function installMenu(win,kind) {
  const template=kind==="suite" ? [
    {label:"File",submenu:[{role:"close"}]}
  ] : kind==="library" ? [
    {label:"File",submenu:[{label:"New Mapbench Window",click:()=>openWindow("mapbench")},{type:"separator"},{role:"close"}]},
    {label:"View",submenu:[{role:"resetZoom"},{role:"zoomIn"},{role:"zoomOut"}]}
  ] : [
    {label:"File",submenu:[
      item(win,"Open Project…","chooseProject"),item(win,"Save Project…","createProject"),
      item(win,"Apply Patch…","choosePatch"),item(win,"Export Patch…","createPatch"),
      {type:"separator"},item(win,"Library Tools…","showLibraryTools"),
      item(win,"Save as Library Revision…","saveLibraryRevision"),{type:"separator"},{role:"close"}
    ]},
    {label:"Projects",submenu:[
      item(win,"Compare Binary…","chooseComparison"),item(win,"Recognize Tables","recognizeTables"),
      item(win,"Project Revisions…","chooseRevisions")
    ]},
    {label:"Appearance",submenu:themes.map((choice,i)=>({
      label:["Vista Light","Vista Dark","Terminal","Midnight","Drafting Paper"][i],
      click:()=>void setAppearance(win,choice)
    }))}
  ];
  if (process.platform==="darwin") Menu.setApplicationMenu(Menu.buildFromTemplate(template));
  else win.setMenu(Menu.buildFromTemplate(template));
}

function openWindow(kind,link) {
  const libraryRoot=kind==="library" ? defaultLibrary() : undefined;
  const brand=brands[kind];
  const win=new BrowserWindow({
    ...(kind==="suite" ? suiteWindow : {
      title:brand.title,
      width:1240,height:820,minWidth:760,minHeight:520,
      backgroundColor:kind==="library" ? "#f5f6fa" : "#182431"
    }),
    show:false,
    icon:path.join(__dirname,"..","icons",kind+".png"),
    webPreferences:{preload:path.join(__dirname,"preload.cjs"),contextIsolation:true,sandbox:true,nodeIntegration:false}
  });
  const launcher=process.env.MAPBENCH_LAUNCHER;
  if (process.platform==="win32" && launcher && path.isAbsolute(launcher)) {
    win.setAppDetails({appId:brand.id,
      ...(process.env.MAPBENCH_EDITION===kind ? {appIconPath:launcher} : {}),
      relaunchCommand:'"'+launcher+'" --launch='+kind,relaunchDisplayName:brand.title});
  }
  const state={win,kind,link,libraryRoot,url:pathToFileURL(pages[kind]).href};
  windows.set(win.webContents.id,state);
  const id=win.webContents.id;
  win.once("closed",()=>windows.delete(id));
  win.once("ready-to-show",()=>{
    if (kind==="mapbench") win.maximize();
    win.show();
  });
  win.webContents.setWindowOpenHandler(()=>({action:"deny"}));
  win.webContents.on("will-navigate",event=>event.preventDefault());
  win.webContents.on("will-attach-webview",event=>event.preventDefault());
  installMenu(win,kind);
  if (kind==="mapbench") win.webContents.once("did-finish-load",()=>send(win,"theme",theme));
  state.loading=win.loadFile(pages[kind]);
  void state.loading.catch(error=>{ if (!win.isDestroyed()) send(win,"error",error.message); });
  return state;
}

async function openFromSuite(kind) {
  const root=kind==="library" ? defaultLibrary() : undefined;
  const existing=[...windows.values()].find(state=>state.kind===kind && !state.link && state.libraryRoot===root);
  if (!existing) {
    const state=openWindow(kind);
    try {await state.loading;}
    catch (error) {
      if (!state.win.isDestroyed()) state.win.close();
      throw error;
    }
    return;
  }
  await existing.loading;
  if (existing.win.isDestroyed()) return openFromSuite(kind);
  if (existing.win.isMinimized()) existing.win.restore();
  existing.win.show();
  existing.win.focus();
}

function register(kind,handler) {
  ipcMain.handle(kind+":request",async (event,request)=>{
    const state=windows.get(event.sender.id);
    if (!state || state.kind!==kind || event.senderFrame!==event.sender.mainFrame || event.senderFrame.url!==state.url ||
        !request || typeof request.command!=="string") throw Error("Unrecognized desktop request.");
    return handler(state,request);
  });
}

app.whenReady().then(async ()=>{
  const saved=await fs.readFile(appearanceFile(),"utf8").catch(()=>"");
  if (themes.includes(saved)) theme=saved;
  session.defaultSession.setPermissionRequestHandler((_contents,_permission,callback)=>callback(false));
  session.defaultSession.setPermissionCheckHandler(()=>false);
  session.defaultSession.webRequest.onBeforeRequest((details,callback)=>callback({cancel:/^(https?|wss?|ftp):/i.test(details.url)}));
  const suiteAppearance=path.join(app.getPath("userData"),"suite-appearance");
  register("suite",async ({win},request)=>{
    if (request.command==="getLibraryFolder") {
      return {folder:defaultLibrary(),defaultFolder:standardLibrary()};
    }
    if (request.command==="chooseLibraryFolder") {
      const current=await dialog.showOpenDialog(win,{title:"Choose ECU File Library Folder",properties:["openDirectory","createDirectory"]});
      if (current.canceled) return null;
      const folder=await setLibraryLocation(current.filePaths[0]);
      return {folder,defaultFolder:standardLibrary()};
    }
    if (request.command==="resetLibraryFolder") {
      const folder=await setLibraryLocation(null);
      return {folder,defaultFolder:standardLibrary()};
    }
    if (request.command==="getTheme") {
      const current=await fs.readFile(suiteAppearance,"utf8").catch(()=>"");
      return suiteThemes.includes(current) ? current : "track";
    }
    if (request.command==="setTheme" && suiteThemes.includes(request.theme)) {
      await writeIndex(suiteAppearance,request.theme);
      return;
    }
    if (request.command==="open" && ["mapbench","library"].includes(request.app)) {
      return openFromSuite(request.app);
    }
    throw Error("Unknown MBSuite application or preference.");
  });
  register("library",(state,request)=>handleLibrary(state,request,async link=>{
    const workspace=await workspaceFor(link);
    const editor=openWindow("mapbench",link);
    editor.win.webContents.once("did-finish-load",()=>send(editor.win,"libraryWorkspace",workspace.name,workspace.payload));
  }));
  register("mapbench",(state,request)=>handleMapbench(state,request,(...args)=>send(state.win,...args),()=>{
    for (const other of windows.values()) if (other.kind==="library") send(other.win,"libraryChanged");
  }));
  openWindow(startupKind);
  app.on("activate",()=>{if (!windows.size) openWindow(startupKind);});
}).catch(error=>{dialog.showErrorBox("Mapbench",error.message); app.quit();});

app.on("window-all-closed",()=>app.quit());
