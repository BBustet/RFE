// Private calendar subscription and board-only attendance; authorization is enforced server-side.
(()=>{
 const el=id=>document.getElementById(id);
 const node=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n};
 let epoch=0,active=false,enabled=false,busy=false,link="";
 const hex=b=>Array.from(b,x=>x.toString(16).padStart(2,"0")).join("");
 function calendarRender(){
  el("calendar-generate").disabled=busy;el("calendar-export-all").disabled=busy;el("calendar-revoke").disabled=busy;
  el("calendar-generate").textContent=enabled?"Neuen Kalenderlink erstellen":"Persönlichen Kalenderlink erstellen";
  el("calendar-revoke").hidden=!enabled;el("calendar-link-panel").hidden=!link;el("calendar-link").value=link;
  el("calendar-state").textContent=enabled?"Ein persönlicher Kalenderlink ist aktiv.":"Noch kein Kalenderlink eingerichtet.";
 }
 async function calendarAction(fn){if(!active||busy)return;let stamp=epoch;busy=true;calendarRender();try{await fn(stamp)}catch(e){if(stamp===epoch)status(e.message||"Kalenderaktion fehlgeschlagen.",true)}finally{if(stamp===epoch){busy=false;calendarRender()}}}
 async function config(){const stamp=epoch;try{const r=await api("events.calendarConfig");if(stamp===epoch&&active){enabled=!!r.enabled;calendarRender()}}catch(e){if(stamp===epoch&&active)el("calendar-state").textContent="Kalenderstatus konnte nicht geladen werden."}}
 async function download(id){await calendarAction(async stamp=>{const r=await api("events.calendarExport",id?{event_id:id}:{});if(stamp!==epoch||!active)return;if(typeof r.ics!=="string"||!r.ics.startsWith("BEGIN:VCALENDAR"))throw Error("Kalenderexport ist nicht verfügbar.");const url=window.URL.createObjectURL(new Blob([r.ics],{type:"text/calendar;charset=utf-8"}));const a=node("a");a.href=url;a.download=id?"RFE-Termin.ics":"RFE-Kalender.ics";document.body.append(a);a.click();a.remove();setTimeout(()=>window.URL.revokeObjectURL(url),1000)})}
 el("calendar-generate").addEventListener("click",()=>calendarAction(async stamp=>{
  if(enabled&&!confirm("Neuen Kalenderlink erstellen? Das bisherige Abonnement funktioniert dann nicht mehr."))return;
  const raw=hex(crypto.getRandomValues(new Uint8Array(32)));const hash=hex(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(raw))));
  await api("events.calendarGenerate",{hash});if(stamp!==epoch||!active)return;enabled=true;link=URL+"/functions/v1/rfe-calendar?token="+raw;calendarRender();status("Persönlicher Kalenderlink erstellt.");
 }));
 el("calendar-revoke").addEventListener("click",()=>calendarAction(async stamp=>{if(!confirm("Kalenderlink widerrufen? Bestehende Abonnements können keine neuen Termine mehr abrufen."))return;await api("events.calendarRevoke");if(stamp!==epoch||!active)return;enabled=false;link="";status("Kalenderlink widerrufen.")}));
 el("calendar-export-all").addEventListener("click",()=>download());
 el("calendar-copy").addEventListener("click",async()=>{if(!link)return;try{await navigator.clipboard.writeText(link);status("Kalenderlink kopiert.")}catch{el("calendar-link").focus();el("calendar-link").select();status("Bitte den markierten Link kopieren.")}});
 el("calendar-apple").addEventListener("click",()=>{if(link)window.location.href=link.replace(/^https:/,"webcal:")});
 window.rfeCalendar={download,start(){epoch++;active=true;busy=false;enabled=false;link="";calendarRender();config()},stop(){epoch++;active=false;busy=false;enabled=false;link="";el("calendar-export-panel").open=false;calendarRender()}};
 let manager=false,view=false,stamp=0,records=[],eventId="",saving=false;
 function resetDetail(){records=[];eventId="";saving=false;el("attendance-members").replaceChildren();el("attendance-title").textContent="";el("attendance-detail").hidden=true;el("attendance-overview").hidden=false}
 function initialDates(){const year=new Intl.DateTimeFormat("en",{timeZone:"Europe/Berlin",year:"numeric"}).format(new Date());el("attendance-from").value=year+"-01-01";el("attendance-to").value=year+"-12-31"}
 async function stats(){
  if(!manager||!view)return;const s=++stamp;resetDetail();el("attendance-event").replaceChildren(node("option","Termine werden geladen …"));el("attendance-open").disabled=true;el("attendance-stats").textContent="Statistik wird geladen …";
  try{const r=await api("events.attendanceStats",{from:el("attendance-from").value,to:el("attendance-to").value});if(s!==stamp||!view)return;const select=el("attendance-event"),out=el("attendance-stats");select.replaceChildren();out.replaceChildren();
   for(const e of r.events||[]){const o=node("option",e.date+" · "+e.title+" ("+e.recorded+" erfasst)");o.value=e.id;select.append(o)}
   if(!select.options.length)select.append(node("option","Keine vergangenen Termine im Zeitraum"));el("attendance-open").disabled=!r.events?.length;
   for(const m of r.members||[]){const p=Number(m.present)||0,a=Number(m.absent)||0;const row=node("div",undefined,"attendance-row");row.append(node("strong",m.first_name+" "+m.last_name),node("span",p+" anwesend · "+a+" abwesend"),node("span",p+a?Math.round(p/(p+a)*100)+" %":"–"));out.append(row)}
   if(!r.members?.length)out.textContent="Noch keine Anwesenheiten im gewählten Zeitraum erfasst.";
  }catch(e){if(s===stamp&&view)el("attendance-stats").textContent=e.message||"Statistik konnte nicht geladen werden."}
 }
 async function detail(id){
  if(!view||!manager||!id)return;const s=++stamp;resetDetail();el("attendance-title").textContent="Teilnehmer werden geladen …";el("attendance-overview").hidden=true;el("attendance-detail").hidden=false;
  try{const r=await api("events.attendanceDetail",{event_id:id});if(s!==stamp||!view)return;eventId=id;el("attendance-title").textContent=r.event.title+" · "+r.event.date;
   records=(r.members||[]).map((m,i)=>{const row=node("div",undefined,"attendance-row"),label=node("label",m.name),select=node("select");select.id="attendance-member-"+i;label.htmlFor=select.id;for(const [v,t] of [["unrecorded","Nicht erfasst"],["present","Anwesend"],["absent","Abwesend"]]){const o=node("option",t);o.value=v;select.append(o)}select.value=m.status||"unrecorded";row.append(label,select);el("attendance-members").append(row);return{id:m.id,initial:select.value,select}});
   if(!records.length)el("attendance-members").textContent="Keine berechtigten Mitglieder.";
  }catch(e){if(s===stamp&&view){resetDetail();status(e.message,true)}}
 }
 el("attendance-filter").addEventListener("submit",e=>{e.preventDefault();stats()});
 el("attendance-open").addEventListener("click",()=>detail(el("attendance-event").value));
 el("attendance-back").addEventListener("click",stats);
 el("attendance-form").addEventListener("submit",async e=>{e.preventDefault();if(!view||!manager||!eventId||saving)return;const changes=records.filter(r=>r.initial!==r.select.value).map(r=>({id:r.id,status:r.select.value}));if(!changes.length){status("Keine Änderungen.");return}let s=stamp;saving=true;const b=e.currentTarget.querySelector("button");b.disabled=true;try{await api("events.attendanceSave",{event_id:eventId,records:changes});if(s===stamp&&view){status("Anwesenheit gespeichert.");await detail(eventId)}}catch(err){if(s===stamp&&view)status(err.message,true)}finally{saving=false;b.disabled=false}});
 window.rfeAttendance={start(a){manager=a.is_admin||a.roles.includes("vorstand");initialDates()},open(){if(!manager)return;view=true;stats()},close(){view=false;stamp++;resetDetail();el("attendance-stats").replaceChildren();el("attendance-event").replaceChildren()},stop(){manager=false;this.close()}};
})();
