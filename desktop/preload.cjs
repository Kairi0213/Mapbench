"use strict";

const {contextBridge,ipcRenderer}=require("electron");

contextBridge.exposeInMainWorld("suiteHost",request=>ipcRenderer.invoke("suite:request",request));
contextBridge.exposeInMainWorld("libraryHost",request=>ipcRenderer.invoke("library:request",request));
contextBridge.exposeInMainWorld("mapbenchHost",request=>ipcRenderer.invoke("mapbench:request",request));
contextBridge.exposeInMainWorld("desktopEvents",{
  onMessage:callback=>ipcRenderer.on("desktop:message",(_event,...args)=>callback(...args))
});
