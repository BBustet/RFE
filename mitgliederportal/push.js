// Browser permission and preferences are opt-in per device.
(()=>{
 const el=id=>document.getElementById(id);
 let account=null,registration=null,subscription=null,publicKey="",enabled=false,busy=false,epoch=0;
 const boxes=()=>[...el("push-categories").querySelectorAll('input[name="push-category"]')];
 const categories=()=>boxes().filter(b=>b.checked&&!b.disabled).map(b=>b.value);
 const pushApi=(action,body={})=>authenticatedRequest("/functions/v1/rfe-push",{action,...body});
 const message=(text,error=false)=>{el("push-status").textContent=text;el("push-status").classList.toggle("error",error)};
 const base64Bytes=s=>Uint8Array.from(atob(s.replace(/-/g,"+").replace(/_/g,"/").padEnd(Math.ceil(s.length/4)*4,"=")),c=>c.charCodeAt(0));
 function render(){
  const ready=!!account&&!!registration&&!!publicKey;
  el("push-categories").hidden=!ready;el("push-save").disabled=!ready||busy||!categories().length||Notification.permission==="denied";
  el("push-save").textContent=enabled?"Einstellungen speichern":"Push aktivieren";
  el("push-test").hidden=!enabled;el("push-test").disabled=busy;
  el("push-disable").hidden=!enabled&&!subscription;el("push-disable").disabled=busy;
 }
 async function start(a){
  const stamp=++epoch;account=a;registration=null;subscription=null;publicKey="";enabled=false;busy=false;
  el("push-settings").hidden=false;
  const manager=a.is_admin||a.roles.includes("vorstand");
  el("push-board-categories").hidden=!manager;
  for(const b of boxes()){b.disabled=b.value.startsWith("board_")&&!manager;b.checked=!b.disabled}
  message("Push wird geprüft …");render();
  if(!("serviceWorker" in navigator)||!("PushManager" in window)||!("Notification" in window)){
   message("Push ist in diesem Browser nicht verfügbar. Auf iPhone und iPad bitte das RFE Portal zuerst als Web-App zum Home-Bildschirm hinzufügen und dort öffnen.");return;
  }
  try{
   const reg=await Promise.race([navigator.serviceWorker.ready,new Promise((_,reject)=>setTimeout(()=>reject(Error("Die App ist noch nicht vollständig geladen. Bitte lade das Portal neu.")),7000))]);
   const sub=await reg.pushManager.getSubscription();if(stamp!==epoch||!account)return;
   const config=await pushApi("config",{endpoint:sub?.endpoint||null});if(stamp!==epoch||!account)return;
   registration=reg;subscription=sub;publicKey=config.public_key;enabled=config.enabled;
   if(enabled)for(const b of boxes())b.checked=!b.disabled&&config.categories.includes(b.value);
   message(Notification.permission==="denied"?"Benachrichtigungen sind in den Geräteeinstellungen blockiert.":enabled?"Push ist auf diesem Gerät aktiviert.":"Push ist auf diesem Gerät deaktiviert.");
   render();
  }catch(e){if(stamp===epoch)message(e.message||"Push konnte nicht geladen werden.",true)}
 }
 async function save(){
  if(!registration||!publicKey||!account||busy||!categories().length)return;
  const stamp=epoch,cats=categories();busy=true;render();let created=false,sub=subscription;
  try{
   // subscribe() is called directly from the click, so iOS can request permission.
   if(!sub){sub=await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:base64Bytes(publicKey)});created=true}
   if(stamp!==epoch||!account){if(created)await sub.unsubscribe();return}
   const info=sub.toJSON();
   await pushApi("register",{endpoint:info.endpoint,p256dh:info.keys.p256dh,auth:info.keys.auth,categories:cats});
   if(stamp!==epoch||!account)return;
   subscription=sub;enabled=true;message("Push ist auf diesem Gerät aktiviert. Einstellungen gespeichert.");
  }catch(e){
   if(created&&sub&&!enabled)await sub.unsubscribe().catch(()=>{});
   if(stamp===epoch)message(Notification.permission==="denied"?"Benachrichtigungen wurden blockiert. Du kannst sie in den Geräteeinstellungen erlauben.":e.message||"Push konnte nicht aktiviert werden.",true);
  }finally{if(stamp===epoch){busy=false;render()}}
 }
 async function disable(){
  if(busy||!subscription)return;const stamp=epoch,sub=subscription;busy=true;render();
  try{await pushApi("disable",{endpoint:sub.endpoint});if(stamp!==epoch)return;enabled=false;await sub.unsubscribe().catch(()=>{});subscription=null;message("Push ist auf diesem Gerät deaktiviert.")}
  catch(e){if(stamp===epoch)message(e.message||"Push konnte nicht deaktiviert werden.",true)}
  finally{if(stamp===epoch){busy=false;render()}}
 }
 async function test(){
  if(busy||!enabled||!subscription)return;const stamp=epoch;busy=true;render();
  try{await pushApi("test",{endpoint:subscription.endpoint});if(stamp===epoch)message("Testnachricht wurde vom Push-Dienst angenommen. Bitte prüfe die Benachrichtigungen auf deinem Gerät.")}
  catch(e){if(stamp===epoch)message(e.message||"Testnachricht fehlgeschlagen.",true)}
  finally{if(stamp===epoch){busy=false;render()}}
 }
 el("push-save").addEventListener("click",save);el("push-disable").addEventListener("click",disable);el("push-test").addEventListener("click",test);
 for(const b of boxes())b.addEventListener("change",render);
 el("push-settings-shortcut").addEventListener("click",()=>el("push-settings").scrollIntoView({block:"start"}));
 window.rfePush={start,stop(){epoch++;account=null;registration=null;subscription=null;publicKey="";enabled=false;busy=false;el("push-settings").hidden=true;message("");},async logout(){
  if(!account)return;const sub=subscription||(registration?await registration.pushManager.getSubscription().catch(()=>null):null);
  if(!sub)return;try{await pushApi("disable",{endpoint:sub.endpoint})}finally{await sub.unsubscribe().catch(()=>{})}
 }};
})();

