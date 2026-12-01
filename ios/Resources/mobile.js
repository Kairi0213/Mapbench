"use strict";

const mobileMaps=$("mobile-maps"), mobileWindows=$("mobile-windows");
const mobileMenu=$("mobile-menu");
function showMaps(show) {
  document.body.classList.toggle("mobile-show-maps",show);
  mobileMaps.setAttribute("aria-pressed",String(show));
}
function updateMobileWindows() {
  const entries=[...windows.values()];
  const active=entries.findIndex(win=>win.root.classList.contains("active"));
  mobileWindows.replaceChildren(...entries.map((win,index)=>{
    const option=element("option",null,win.label.textContent);
    option.value=String(index);
    return option;
  }));
  mobileWindows.hidden=entries.length===0;
  mobileWindows.value=String(active);
}
mobileMaps.onclick=()=>showMaps(!document.body.classList.contains("mobile-show-maps"));
mobileWindows.onchange=()=>{
  const win=[...windows.values()][Number(mobileWindows.value)];
  if (win) focus(win);
};
mobileWindows.onclick=()=>{if (windows.size) showMaps(false);};
document.addEventListener("mobile-window-focus",()=>{
  showMaps(false);
  updateMobileWindows();
});
document.addEventListener("mobile-window-close",()=>{
  if (!windows.size) showMaps(true);
  else if (![...windows.values()].some(win=>win.root.classList.contains("active"))) focus([...windows.values()].at(-1));
  updateMobileWindows();
});
$("mobile-projects").onclick=()=>{
  $("mobile-appearance").value=document.documentElement.dataset.theme;
  mobileMenu.showModal();
};
for (const item of mobileMenu.querySelectorAll("[data-command]")) {
  item.onclick=()=>{
    mobileMenu.close();
    receive(item.dataset.command,"");
  };
}
$("mobile-appearance").onchange=event=>native("setTheme",{data:event.currentTarget.value});
$("mobile-value-cancel").onclick=()=>$("mobile-value").close();
showMaps(true);
