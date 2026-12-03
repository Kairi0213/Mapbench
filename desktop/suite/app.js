"use strict";

const status=document.querySelector("#status");
for (const button of document.querySelectorAll("[data-app]")) {
  button.addEventListener("click",async ()=>{
    status.textContent="";
    try {
      await window.suiteHost({command:"open",app:button.dataset.app});
    } catch (error) {
      status.textContent=error.message;
    }
  });
}
