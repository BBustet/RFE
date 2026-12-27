// App installation is entirely browser-side; no account or personal data is stored.
(()=>{
 const guides=[...document.querySelectorAll("[data-app-install]")],buttons=[...document.querySelectorAll(".pwa-install-button")];
 const standalone=matchMedia("(display-mode: standalone)"),fullscreen=matchMedia("(display-mode: fullscreen)");
 let promptEvent=null,installed=false;
 function sync(){
  const inApp=standalone.matches||fullscreen.matches||navigator.standalone===true||installed;
  for(const guide of guides)guide.hidden=inApp;
  for(const button of buttons)button.hidden=inApp||!promptEvent;
 }
 window.addEventListener("beforeinstallprompt",event=>{event.preventDefault();promptEvent=event;sync()});
 window.addEventListener("appinstalled",()=>{installed=true;promptEvent=null;sync()});
 for(const b of buttons)b.addEventListener("click",async()=>{
  if(!promptEvent)return;
  const event=promptEvent;promptEvent=null;sync();
  try{await event.prompt();await event.userChoice}catch(error){console.warn("App-Installation nicht verfügbar.",error)}
 });
 standalone.addEventListener?.("change",sync);fullscreen.addEventListener?.("change",sync);sync();
 if("serviceWorker" in navigator&&window.isSecureContext){
  navigator.serviceWorker.register("./sw.js",{scope:"./",updateViaCache:"none"}).catch(error=>console.warn("App-Installation: Service Worker nicht verfügbar.",error));
 }
})();
