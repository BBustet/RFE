// Public key is intentionally publishable; all administrative operations run on the server.
const URL="https://jidfudrhcifplvzzostl.supabase.co", KEY="sb_publishable_BeLSDHko18lPx61DuG0I0g_BOG4T0oc";
const $=id=>document.getElementById(id);
let token="", me=null, accounts=[], accountId=null;
const SESSION_KEY="rfe-session-v1",SESSION_LIMIT=30*24*60*60*1000;
let authEpoch=0,refreshToken="",sessionId="",sessionUntil=0,accessUntil=0,remember=false,refreshing=null,expiryTimer=null;
function stored(){try{return JSON.parse(localStorage.getItem(SESSION_KEY)||"null")}catch{return null}}
function clearStored(id){try{const old=stored();if(!id||old?.id===id)localStorage.removeItem(SESSION_KEY)}catch{}}
function writeStored(){if(!remember||!refreshToken||!sessionId)return;try{localStorage.setItem(SESSION_KEY,JSON.stringify({id:sessionId,refresh:refreshToken,until:sessionUntil}))}catch{remember=false}}
function jwtPayload(value){try{const part=value.split(".")[1].replace(/-/g,"+").replace(/_/g,"/");return JSON.parse(atob(part.padEnd(Math.ceil(part.length/4)*4,"=")))}catch{return {}}}
function scheduleExpiry(){clearTimeout(expiryTimer);if(sessionUntil)expiryTimer=setTimeout(()=>{if(Date.now()>=sessionUntil){reset();status("Die 30-tägige Sitzung ist abgelaufen. Bitte erneut anmelden.",true)}else scheduleExpiry()},Math.min(2147483647,Math.max(1,sessionUntil-Date.now())))}
function adoptToken(data){if(!data.access_token)throw Error("Anmeldung fehlgeschlagen.");token=data.access_token;const payload=jwtPayload(token);if(sessionId&&payload.session_id&&sessionId!==payload.session_id)throw Error("Ungültige Sitzung.");sessionId=payload.session_id||sessionId;refreshToken=data.refresh_token||refreshToken;accessUntil=Number(payload.exp)*1000||Date.now()+((data.expires_in||3600)*1000);writeStored();scheduleExpiry()}
async function ensureToken(){if(!sessionUntil||Date.now()>=sessionUntil){const e=Error("Sitzung abgelaufen.");e.code=401;throw e}if(token&&Date.now()<accessUntil-60000)return token;if(!refreshToken){const e=Error("Bitte erneut anmelden.");e.code=401;throw e}if(refreshing)return refreshing;
 const stamp=authEpoch,id=sessionId;
 const work=async()=>{if(stamp!==authEpoch)throw Error("Sitzung beendet.");if(remember){const old=stored();if(!old||old.id!==id||old.until<=Date.now()){const e=Error("Sitzung beendet.");e.code=401;throw e}refreshToken=old.refresh}
 let data;try{data=await request("/auth/v1/token?grant_type=refresh_token",{refresh_token:refreshToken})}catch(e){if(e.code===400)e.code=401;throw e}if(stamp!==authEpoch)throw Error("Sitzung beendet.");adoptToken(data);return token};
 const promise=(remember&&navigator.locks?navigator.locks.request("rfe-auth-refresh",work):work());refreshing=promise;try{return await promise}finally{if(refreshing===promise)refreshing=null}
}
async function authenticatedRequest(path,body){const stamp=authEpoch;try{const t=await ensureToken();if(stamp!==authEpoch)throw Error("Sitzung beendet.");return await request(path,body,t)}catch(e){if(stamp===authEpoch&&(e.code===401||e.code===400&&!token)){reset();status("Die Sitzung ist abgelaufen. Bitte erneut anmelden.",true)}throw e}}
window.addEventListener("storage",e=>{if(e.key!==SESSION_KEY||!remember||!sessionId)return;const next=stored();if(!next||next.id!==sessionId){reset();status("Die Sitzung wurde in einem anderen Tab beendet.",true)}});

const roleLabels={vorstand:"Vorstand",aktiv:"Aktives Mitglied",unterstuetzer:"Unterstützer"};
const setHidden=(id,hidden)=>{$(id).hidden=hidden};
function status(message="",error=false){const notice=$("status-notice");notice.hidden=!message;notice.classList.toggle("error",error);$("status").classList.toggle("error",error);$("status").textContent=message;}
$("status-dismiss").addEventListener("click",()=>status());
function disclose(data){$("credentials").hidden=false;$("credentials").textContent="Benutzername: "+data.username+"\nVorläufiges Passwort: "+data.temporary_password+"\nBitte sicher weitergeben. Das Passwort wird nur jetzt angezeigt."}
function clearCredentials(){$("credentials").hidden=true;$("credentials").textContent=""}
async function request(path,body,access="",method="POST"){
 const headers={"Content-Type":"application/json",apikey:KEY};if(access)headers.Authorization="Bearer "+access;
 const res=await fetch(URL+path,{method,headers,...(body===undefined?{}:{body:JSON.stringify(body)}),cache:"no-store"});
 let data={};try{data=await res.json()}catch{}
 if(!res.ok){const e=new Error(data?.error&&typeof data.error==="string"?data.error:"Die Anfrage konnte nicht ausgeführt werden.");e.code=res.status;throw e;}return data;
}
async function api(action,body={}){return authenticatedRequest("/functions/v1/rfe-portal",{action,...body})}
async function run(form,fn){const buttons=[...form.querySelectorAll("button")];buttons.forEach(b=>b.disabled=true);status();try{await fn()}catch(e){if(e.code===401&&token){reset();status("Die Sitzung ist abgelaufen. Bitte erneut anmelden.",true)}else status(e.message||"Ein unerwarteter Fehler ist aufgetreten.",true)}finally{buttons.forEach(b=>b.disabled=false);if(me?.is_admin)applyEditPermissions()}}
function reset(){const id=sessionId;authEpoch++;clearTimeout(expiryTimer);if(id)clearStored(id);else if(remember)clearStored();refreshToken="";sessionId="";sessionUntil=0;accessUntil=0;remember=false;refreshing=null;window.rfePlanner?.stop();token="";me=null;accounts=[];clearCredentials();["member","admin","password-area","logout","more"].forEach(x=>setHidden(x,true));setHidden("login",false);$("login").reset();$("password-form").reset();$("account-list").replaceChildren();accountId=null;adminView("overview");$("account-search").value="";$("account-status").value="";$("account-summary").textContent="";$("create-form").reset();$("edit-form").reset();$("portal-shell").classList.remove("wide");}
function roleInput(form){return [...form.querySelectorAll('input[name="roles"]:checked')].map(e=>e.value)}
function showProfile(){
 setHidden("login",true);setHidden("logout",false);setHidden("password-area",false);setHidden("member",me.must_change_password);setHidden("admin",!me.is_admin||me.must_change_password);
 $("portal-title").textContent=me.must_change_password?"Passwort festlegen":"Mitgliederportal";
 $("welcome").textContent="Hallo "+me.first_name+"!";
 $("my-roles").textContent=[...(me.is_admin?["Administrator"]:[]),...me.roles.map(r=>roleLabels[r])].join(" · ")||"Mitglied";
 $("password-title").textContent=me.must_change_password?"Vorläufiges Passwort ändern":"Passwort ändern";
 $("owner-admin-create").hidden=!me.is_owner;
 $("portal-shell").classList.toggle("wide",me.is_admin&&!me.must_change_password);
}
function selected(){return accounts.find(a=>a.user_id===accountId)}
let usageEpoch=0;
function adminView(view){
 if(view!=="usage"){usageEpoch++;$("usage-data").replaceChildren();$("usage-status").textContent="";$("usage-refresh").disabled=false;}
 for(const [id,key] of [["admin-overview","overview"],["account-create","create"],["account-edit","edit"],["admin-usage","usage"]])$(id).hidden=key!==view;
 if(view==="overview"){accountId=null;$("edit-form").reset();$("edit-name").textContent="";}
}
function applyEditPermissions(){
 const a=selected();if(!a||!me)return;
 $("edit-admin").disabled=!me.is_owner||a.user_id===me.user_id||a.is_owner;
 $("edit-active").disabled=a.user_id===me.user_id||a.is_owner;
 $("reset-password").disabled=a.user_id===me.user_id||(a.is_admin&&!me.is_owner);
}
function renderEdit(){
 const a=selected();if(!a){adminView("overview");return}
 $("edit-name").textContent=a.first_name+" "+a.last_name+" · "+a.username;
 $("edit-form").querySelectorAll('input[name="roles"]').forEach(x=>x.checked=a.roles.includes(x.value));
 $("edit-admin").checked=a.is_admin;$("edit-active").checked=a.active;applyEditPermissions();
}
function renderAccounts(){
 const list=$("account-list"),q=$("account-search").value.trim().toLocaleLowerCase("de"),filter=$("account-status").value;
 list.replaceChildren();let count=0;
 for(const a of [...accounts].sort((a,b)=>a.last_name.localeCompare(b.last_name,"de")||a.first_name.localeCompare(b.first_name,"de"))){
  if(filter&&(filter==="active")!==!!a.active)continue;
  if(q&&![a.first_name+" "+a.last_name,a.last_name+" "+a.first_name,a.username].some(n=>n.toLocaleLowerCase("de").includes(q)))continue;
  count++;
  const row=document.createElement("li"),button=document.createElement("button"),body=document.createElement("span"),name=document.createElement("strong"),description=document.createElement("span"),state=document.createElement("span"),arrow=document.createElement("span");
  button.type="button";button.className="directory-row";body.className="directory-row-content";description.className="directory-meta";state.className="directory-account-status "+(a.active?"account-active":"account-inactive");arrow.className="inbox-chevron";arrow.setAttribute("aria-hidden","true");arrow.textContent="›";
  name.textContent=a.first_name+" "+a.last_name;description.textContent=[a.username,...(a.is_admin?["Administrator"]:[]),...a.roles.map(r=>roleLabels[r])].join(" · ");state.textContent=a.active?"Aktiviert":"Deaktiviert";
  body.append(name,description,state);button.append(body,arrow);row.append(button);list.append(row);
  button.addEventListener("click",()=>{clearCredentials();accountId=a.user_id;adminView("edit");renderEdit();$("edit-cancel").focus();window.scrollTo({top:0,behavior:"instant"})});
 }
 $("account-summary").textContent=count===1?"1 Benutzerkonto":count+" Benutzerkonten";
 if(!count){const empty=document.createElement("li");empty.textContent="Keine passenden Benutzerkonten gefunden.";list.append(empty)}
}
async function refresh(){
 const session=authEpoch;const data=await api("list");if(session!==authEpoch||!me?.is_admin)return;accounts=data.accounts||[];renderAccounts();if(accountId)renderEdit();
}
function leaveAdmin(){clearCredentials();adminView("overview");$("create-form").reset();$("account-search").value="";$("account-status").value="";renderAccounts()}
$("account-search").addEventListener("input",renderAccounts);$("account-status").addEventListener("change",renderAccounts);
const usageNumber=new Intl.NumberFormat("de-DE",{maximumFractionDigits:2});
function usageSize(bytes,unit="MB"){return usageNumber.format(Number(bytes)/(unit==="MiB"?1048576:1000000))+" "+unit}
function usageElement(tag,content,cls){const node=document.createElement(tag);if(content!==undefined)node.textContent=content;if(cls)node.className=cls;return node}
function usageCard(title,value,detail,bytes,limit){
 const card=usageElement("div",undefined,"usage-card");card.append(usageElement("h3",title),usageElement("p",value,"usage-value"));
 if(Number.isFinite(bytes)&&Number.isFinite(limit)&&limit>0){const pct=bytes/limit*100,bar=usageElement("progress");bar.max=limit;bar.value=Math.min(bytes,limit);bar.setAttribute("aria-label",title+" Auslastung");const level=pct>=90?"critical":pct>=75?"warn":"ok";card.dataset.level=level;card.append(bar,usageElement("p",usageNumber.format(pct)+" % · "+(level==="critical"?"Kritisch":level==="warn"?"Erhöht":"Ausreichend Reserve"),"usage-level"))}
 card.append(usageElement("p",detail,"event-small"));$("usage-data").append(card);
}
function renderUsage(d){
 $("usage-data").replaceChildren();
 const db=Number(d.database_bytes),files=Number(d.storage_bytes),reserved=Number(d.attachment_reserved_bytes),missing=Number(d.storage_unknown_objects);
 usageCard("Datenbank",usageSize(db)+" / 500 MB","Messwert der gesamten Projektdatenbank (inkl. Systemdaten).",db,500000000);
 usageCard("Dateispeicher",usageSize(files)+" / 1.000 MB",(missing?"Mindestens dieser Wert; "+missing+" Objekte ohne Größenangabe. ":"")+d.storage_objects+" gespeicherte Objekte. Anbietergrenze gilt für die Organisation.",missing?undefined:files,1000000000);
 usageCard("Mitteilungsanhänge",usageSize(reserved,"MiB")+" / 200 MiB",d.attachment_count+" fertige Anhänge; interne Portalgrenze, einschließlich reservierter Uploads.",reserved,209715200);
 const backup=d.backup;if(backup&&backup.reported_at){const bytes=Number(backup.artifact_bytes),age=Date.now()-new Date(backup.reported_at).getTime();usageCard("Datensicherungen",usageSize(bytes,"MiB")+" / 425 MiB",backup.artifact_count+" Artefakte im privaten Backup-Repository. Interne Sicherheitsgrenze; GitHub-Kontingent wird auch mit anderen Repositories geteilt. Stand: "+new Date(backup.reported_at).toLocaleString("de-DE")+(age>9*86400000?" · Messwert veraltet.":""),bytes,445644800)}else usageCard("Datensicherungen","Noch kein Messwert","Wird nach einer erfolgreichen Wochensicherung aktualisiert.");
 usageCard("Benutzerkonten",usageNumber.format(Number(d.registered_accounts)),d.enabled_accounts+" aktivierte Konten. Keine Messung der monatlich aktiven Nutzer.");
}
async function loadUsage(){
 if(!me?.is_admin||me.must_change_password||$("admin-usage").hidden)return;
 const epoch=++usageEpoch,auth=authEpoch,valid=()=>epoch===usageEpoch&&auth===authEpoch&&me?.is_admin&&!me.must_change_password&&!$("admin-usage").hidden;
 $("usage-refresh").disabled=true;$("usage-status").textContent="Projektwerte werden abgerufen …";$("usage-data").replaceChildren();
 try{const d=await api("usage");if(!valid())return;renderUsage(d);$("usage-status").textContent="Stand: "+new Date(d.measured_at).toLocaleString("de-DE")}
 catch(e){if(!valid())return;if(e.code===401){reset();status("Die Sitzung ist abgelaufen. Bitte erneut anmelden.",true)}else $("usage-status").textContent=e.message||"Messwerte konnten nicht abgerufen werden."}
 finally{if(valid())$("usage-refresh").disabled=false}
}
$("usage-open").addEventListener("click",()=>{clearCredentials();adminView("usage");window.scrollTo({top:0,behavior:"instant"});$("usage-back").focus();loadUsage()});
$("usage-back").addEventListener("click",()=>{adminView("overview");$("usage-open").focus()});
$("usage-refresh").addEventListener("click",loadUsage);
$("account-new").addEventListener("click",()=>{clearCredentials();$("create-form").reset();adminView("create");$("first-name").focus();window.scrollTo({top:0,behavior:"instant"})});
$("create-cancel").addEventListener("click",()=>{if($("create-form").querySelector('button[type="submit"]').disabled)return;clearCredentials();adminView("overview");$("create-form").reset();$("account-new").focus()});
$("edit-cancel").addEventListener("click",()=>{if($("edit-form").querySelector('button[type="submit"]').disabled)return;adminView("overview");$("account-new").focus()});
$("login").addEventListener("submit",e=>{e.preventDefault();run(e.currentTarget,async()=>{
 const username=$("username").value.trim().toLowerCase(),password=$("password").value;
 if(!/^[a-z0-9]+\.[a-z0-9]+$/.test(username))throw new Error("Bitte Benutzernamen im Format vorname.nachname eingeben.");
 try{const data=await request("/auth/v1/token?grant_type=password",{email:username+"@rfe.invalid",password});clearStored();remember=$("remember-session").checked;sessionUntil=Date.now()+SESSION_LIMIT;adoptToken(data);const result=await api("me");me=result.account;if(me.must_change_password){clearStored(sessionId);remember=false;}}catch(err){reset();throw new Error("Anmeldung fehlgeschlagen. Prüfe deine Zugangsdaten oder wende dich an den Administrator.");}
 $("login").reset();showProfile();window.rfePlanner?.start(me);if(me.is_admin&&!me.must_change_password)await refresh();status(me.must_change_password?"Bitte ändere zuerst dein vorläufiges Passwort.":"Erfolgreich angemeldet.");
});});
$("logout").addEventListener("click",async()=>{const stamp=authEpoch;$("logout").disabled=true;let t="";try{t=await ensureToken();await Promise.race([window.rfePush?.logout(),new Promise(r=>setTimeout(r,3500))])}catch{}if(stamp!==authEpoch){$("logout").disabled=false;return}reset();$("logout").disabled=false;try{if(t)await request("/auth/v1/logout?scope=local",undefined,t)}catch{}status("Abgemeldet.");});
$("password-form").addEventListener("submit",e=>{e.preventDefault();run(e.currentTarget,async()=>{
 if($("new-password").value!==$("confirm-password").value)throw new Error("Die neuen Passwörter stimmen nicht überein.");
 await api("changePassword",{current:$("current-password").value,password:$("new-password").value});
 reset();status("Passwort geändert. Bitte mit dem neuen Passwort anmelden.");
});});
$("create-form").addEventListener("submit",e=>{e.preventDefault();run(e.currentTarget,async()=>{
 const session=authEpoch;clearCredentials();const data=await api("create",{first_name:$("first-name").value,last_name:$("last-name").value,roles:roleInput(e.currentTarget),is_admin:$("create-admin").checked});
 if(session!==authEpoch||!me?.is_admin)return;$("create-form").reset();adminView("overview");disclose(data);status("Benutzerkonto angelegt.");await refresh();
});});
$("edit-form").addEventListener("submit",e=>{e.preventDefault();run(e.currentTarget,async()=>{
 const a=selected();if(!a)return;const session=authEpoch;clearCredentials();await api("update",{user_id:a.user_id,roles:roleInput(e.currentTarget),is_admin:$("edit-admin").checked,active:$("edit-active").checked});if(session!==authEpoch||!me?.is_admin)return;adminView("overview");status("Benutzerkonto gespeichert.");await refresh();
});});
$("reset-password").addEventListener("click",()=>{const a=selected();if(!a||!confirm("Passwort für "+a.username+" zurücksetzen?"))return;run($("edit-form"),async()=>{const session=authEpoch;clearCredentials();const data=await api("reset",{user_id:a.user_id});if(session!==authEpoch||!me?.is_admin)return;disclose(data);status("Passwort zurückgesetzt.");await refresh();});});

// Theme preference is local to this device; no account or database data is stored.
const preferredTheme=()=>{try{return localStorage.getItem("rfe-portal-theme")}catch{return null}};
function applyTheme(mode){const dark=mode==="dark";document.documentElement.dataset.rfeTheme=dark?"dark":"light";$("theme-toggle").setAttribute("aria-pressed",String(dark));$("theme-label").textContent=dark?"Hellmodus":"Dunkelmodus";$("theme-toggle").setAttribute("aria-label",dark?"Hellmodus aktivieren":"Dunkelmodus aktivieren");}
applyTheme(preferredTheme()||(matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"));
$("theme-toggle").addEventListener("click",()=>{const mode=document.documentElement.dataset.rfeTheme==="dark"?"light":"dark";applyTheme(mode);try{localStorage.setItem("rfe-portal-theme",mode)}catch{}});


// Restore only sessions explicitly remembered on a trusted device.
document.addEventListener("DOMContentLoaded",async()=>{const saved=stored();if(!saved)return;if(typeof saved.id!=="string"||typeof saved.refresh!=="string"||!Number.isFinite(saved.until)||saved.until<=Date.now()||saved.until>Date.now()+SESSION_LIMIT){clearStored();return}
 const submit=$("login").querySelector("button[type=submit]");submit.disabled=true;const stamp=authEpoch;remember=true;sessionId=saved.id;refreshToken=saved.refresh;sessionUntil=saved.until;
 try{await ensureToken();const result=await api("me");if(stamp!==authEpoch)return;me=result.account;if(me.must_change_password){clearStored(sessionId);remember=false}showProfile();window.rfePlanner?.start(me);if(me.is_admin&&!me.must_change_password)await refresh();status("Angemeldet geblieben.")}
 catch(e){if(stamp===authEpoch)reset();status("Bitte melde dich erneut an.",true)}finally{submit.disabled=false}
});
