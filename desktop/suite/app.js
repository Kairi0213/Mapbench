"use strict";

const status=document.querySelector("#status");
const theme=document.querySelector("#theme");
const request=message=>window.suiteHost ? window.suiteHost(message) :
  window.webkit.messageHandlers.suite.postMessage(message);

function errorText(error) {
  return String(error.message || error).replace(/^Error invoking remote method '[^']+': (Error: )?/,"");
}
function showError(error) {status.textContent=errorText(error);}
function applyTheme(value) {
  if (![...theme.options].some(option=>option.value===value)) return;
  document.documentElement.dataset.theme=value;
  theme.value=value;
}

function playIntro() {
  const logo=document.querySelector(".hero h1");
  if (typeof logo.animate!=="function" || !window.matchMedia?.("(prefers-reduced-motion: no-preference)").matches) return;

  const bounds=logo.getBoundingClientRect();
  if (!bounds.width || !bounds.height) return;
  const scale=Math.min(window.innerWidth*.88/bounds.width,window.innerHeight*.65/bounds.height);
  const x=bounds.left+bounds.width/2-window.innerWidth/2;
  const y=bounds.top+bounds.height/2-window.innerHeight/2;

  const overlay=document.createElement("div");
  overlay.className="intro";
  overlay.setAttribute("aria-hidden","true");
  const wordmark=logo.cloneNode(true);
  overlay.append(wordmark);
  logo.classList.add("intro-target");
  document.body.append(overlay);

  const duration=650;
  const animation=wordmark.animate([
    {transform:`scale(${scale})`,offset:0},
    {transform:`scale(${scale})`,offset:.16},
    {transform:`translate(${x}px, ${y}px) scale(1)`,offset:1}
  ],{duration,easing:"cubic-bezier(.58, 0, .22, 1)",fill:"both"});
  const cancel=()=>animation.cancel();
  window.addEventListener("resize",cancel,{once:true});
  const finish=()=>{
    window.removeEventListener("resize",cancel);
    overlay.remove();
    logo.classList.remove("intro-target");
  };
  void animation.finished.then(finish,finish);
}

playIntro();

let selectedTheme=false;
let pendingSave=Promise.resolve();
void request({command:"getTheme"}).then(value=>{if (!selectedTheme) applyTheme(value);},showError);
theme.addEventListener("change",()=>{
  status.textContent="";
  selectedTheme=true;
  const value=theme.value;
  applyTheme(value);
  pendingSave=pendingSave.then(()=>request({command:"setTheme",theme:value})).catch(showError);
});

const launcher=document.querySelector("#launcher");
const settings=document.querySelector("#settings");
const settingsButton=document.querySelector("#open-settings");
const folder=document.querySelector("#library-folder");
const settingsStatus=document.querySelector("#settings-status");
const chooseFolder=document.querySelector("#choose-folder");
const resetFolder=document.querySelector("#reset-folder");
let defaultSelected=false;

async function updateLocation(command) {
  if (chooseFolder.disabled) return;
  chooseFolder.disabled=resetFolder.disabled=true;
  settingsStatus.textContent="";
  try {
    const location=await request({command});
    if (location) {
      folder.textContent=location.folder;
      defaultSelected=location.folder===location.defaultFolder;
      if (command!=="getLibraryFolder") settingsStatus.textContent="Library folder saved.";
    }
  } catch (error) {
    if (command==="getLibraryFolder") {
      folder.textContent="Folder unavailable";
      defaultSelected=false;
    }
    settingsStatus.textContent=errorText(error);
  } finally {
    chooseFolder.disabled=false;
    resetFolder.disabled=defaultSelected;
  }
}

settingsButton.addEventListener("click",()=>{
  launcher.hidden=true;
  settings.hidden=false;
  document.querySelector("#settings-title").focus();
  void updateLocation("getLibraryFolder");
});
document.querySelector("#settings-back").addEventListener("click",()=>{
  settings.hidden=true;
  launcher.hidden=false;
  settingsButton.focus();
});
chooseFolder.addEventListener("click",()=>void updateLocation("chooseLibraryFolder"));
resetFolder.addEventListener("click",()=>void updateLocation("resetLibraryFolder"));

let latestLaunch=0;
for (const button of document.querySelectorAll("[data-app]")) {
  button.addEventListener("click",async ()=>{
    if (button.hasAttribute("aria-busy")) return;
    const launch=++latestLaunch;
    const name=button.querySelector("strong").textContent;
    button.setAttribute("aria-busy","true");
    status.textContent="Opening "+name+"…";
    try {
      await request({command:"open",app:button.dataset.app});
      if (launch===latestLaunch) status.textContent="";
    } catch (error) {
      if (launch===latestLaunch) showError(error);
    } finally {
      button.removeAttribute("aria-busy");
    }
  });
}
