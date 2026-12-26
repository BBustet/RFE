// Event planning module; account authorization remains in the existing authenticated API.
(()=>{
 const el=id=>document.getElementById(id);
 const kindLabels={probe:"Probe",auftritt:"Auftritt",veranstaltung:"Veranstaltung",sonstiges:"Sonstiges"};
 const groupLabels={vorstand:"Vorstand",aktiv:"Aktive Mitglieder",unterstuetzer:"Unterstützer"};
 const views=["dashboard","events","admin","password-area"];
 let data={events:[],notices:[],can_manage:false},account=null,editId=null,calendarMode=false,month=null,selectedDay=null,epoch=0;
 function node(tag,text,cls){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n}
 function button(text,handler,cls="secondary-button"){const n=node("button",text,cls);n.type="button";n.addEventListener("click",handler);return n}
 function localNow(){const p=Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Berlin",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date()).map(x=>[x.type,x.value]));return p.year+"-"+p.month+"-"+p.day+"T"+p.hour+":"+p.minute}
 function isoDay(y,m,d){return String(y).padStart(4,"0")+"-"+String(m+1).padStart(2,"0")+"-"+String(d).padStart(2,"0")}
 function dateLabel(iso){return new Intl.DateTimeFormat("de-DE",{weekday:"long",day:"numeric",month:"long",year:"numeric"}).format(new Date(iso+"T12:00:00"))}
 const time=t=>t?t.slice(0,5):"";
 function when(e){return dateLabel(e.event_date)+", "+time(e.starts)+"–"+time(e.ends)+" Uhr"+(time(e.ends)<time(e.starts)?" (bis Folgetag)":"")}
 function setView(view){
  if(!account||account.must_change_password)return;
  if(view==="admin"&&!account.is_admin)return;
  for(const name of views)el(name).hidden=name!==view;
  el("member").hidden=view!=="dashboard";
  for(const b of el("portal-nav").querySelectorAll("[data-view]")){if(b.dataset.view===view)b.setAttribute("aria-current","page");else b.removeAttribute("aria-current")}
  if(view==="events"){renderEvents();load().catch(showError)}
 }
 function showError(e){if(!account)return;if(e.code===401){reset();status("Die Sitzung ist abgelaufen. Bitte erneut anmelden.",true)}else status(e.message||"Termine konnten nicht geladen werden.",true)}
 async function load(){const stamp=epoch;const response=await api("events.list");if(stamp!==epoch||!account)return;data={events:response.events||[],notices:response.notices||[],can_manage:!!response.can_manage};renderAll()}
 function renderAll(){el("event-new").hidden=!data.can_manage;renderDashboard();renderEvents()}
 function renderDashboard(){
  const target=el("next-event");target.replaceChildren();const e=data.events.find(x=>x.event_date+"T"+time(x.starts)>=localNow());
  if(e){target.append(node("strong",e.title,"next-event-title"),node("p",when(e),"event-small"));if(e.venue)target.append(node("p",e.venue,"event-small"))}
  else target.append(node("p","Keine bevorstehenden Termine."));
  const notice=el("event-notices");notice.replaceChildren();
  const unread=data.notices.filter(n=>!n.read_at);
  if(!unread.length)notice.append(node("p","Keine neuen Benachrichtigungen."));
  else for(const n of unread){const row=node("div",undefined,"notice-row");row.append(node("span",n.message),button("Gelesen",async()=>{try{await api("events.read",{notice_id:n.id});await load()}catch(e){showError(e)}}));notice.append(row)}
 }
 function filtered(){const k=el("event-kind-filter").value;return data.events.filter(e=>!k||e.kind===k)}
 function renderCalendar(events){
  const y=month.getFullYear(),m=month.getMonth();el("calendar-month").textContent=new Intl.DateTimeFormat("de-DE",{month:"long",year:"numeric"}).format(month);
  const days=el("calendar-days");days.replaceChildren();
  const first=(new Date(y,m,1).getDay()+6)%7,total=new Date(y,m+1,0).getDate(),today=localNow().slice(0,10);
  for(let i=0;i<first;i++)days.append(node("span",undefined,"calendar-blank"));
  for(let d=1;d<=total;d++){const iso=isoDay(y,m,d),count=events.filter(e=>e.event_date===iso).length;
   const b=button(String(d),()=>{selectedDay=iso;renderEvents()},"calendar-day");
   b.setAttribute("aria-label",dateLabel(iso)+(count?", "+count+" Termine":""));
   if(iso===selectedDay)b.setAttribute("aria-pressed","true");else b.setAttribute("aria-pressed","false");
   if(iso===today)b.classList.add("today");
   if(count)b.append(node("span",String(count),"calendar-count"));days.append(b);
  }
  el("calendar-selection").textContent=selectedDay?dateLabel(selectedDay):"Termine im ausgewählten Monat";
 }
 function eventCard(e){
  const card=node("article",undefined,"event-card");
  const heading=node("div",undefined,"event-card-head");const title=node("div");title.append(node("span",kindLabels[e.kind]||e.kind,"event-kind"),node("h3",e.title));heading.append(title);
  if(data.can_manage)heading.append(button("Bearbeiten",()=>openEditor(e)));
  card.append(heading,node("p",when(e),"event-date-line"));
  if(e.venue)card.append(node("p",e.venue,"event-small"));
  const details=node("details",undefined,"event-more"),summary=node("summary","Details anzeigen");details.append(summary);
  const list=node("dl",undefined,"event-details-list");
  const add=(name,value)=>{if(!value)return;list.append(node("dt",name),node("dd",value))};
  add("Treffpunkt",e.meeting_place);add("Treffzeit",time(e.meeting_time)?time(e.meeting_time)+" Uhr":"");add("Veranstaltungsort",e.venue);add("Uniform / Kleiderordnung",e.dress);add("Zusätzliche Informationen",e.details);
  if(e.response_deadline)add("Rückmeldefrist",dateLabel(e.response_deadline.slice(0,10))+", "+e.response_deadline.slice(11,16)+" Uhr");
  add("Benutzergruppen",(e.groups||[]).map(x=>groupLabels[x]||x).join(", "));
  details.append(list);card.append(details);return card;
 }
 function renderEvents(){
  if(!account)return;
  const events=filtered();el("event-calendar").hidden=!calendarMode;
  el("event-list-mode").setAttribute("aria-pressed",String(!calendarMode));el("event-calendar-mode").setAttribute("aria-pressed",String(calendarMode));
  let shown=events;
  if(calendarMode){renderCalendar(events);const prefix=isoDay(month.getFullYear(),month.getMonth(),1).slice(0,7);shown=events.filter(e=>selectedDay?e.event_date===selectedDay:e.event_date.startsWith(prefix))}
  const out=el("event-results");out.replaceChildren();if(!shown.length)out.append(node("p","Keine Termine in dieser Ansicht.","empty-state"));else for(const e of shown)out.append(eventCard(e));
 }
 function openEditor(e=null){
  if(!data.can_manage)return;editId=e?.id||null;el("event-editor-title").textContent=e?"Termin bearbeiten":"Termin erstellen";el("event-form").reset();
  const fields={"event-title-input":"title","event-type":"kind","event-date":"event_date","event-start":"starts","event-end":"ends","event-meeting":"meeting_place","event-meeting-time":"meeting_time","event-venue":"venue","event-dress":"dress","event-details":"details","event-deadline":"response_deadline"};
  if(e)for(const [id,key] of Object.entries(fields)){let v=e[key]||"";if(["starts","ends","meeting_time"].includes(key))v=time(v);if(key==="response_deadline")v=v.slice(0,16);el(id).value=v}
  else el("event-date").value=localNow().slice(0,10);
  el("event-form").querySelectorAll('[name="event-groups"]').forEach(x=>x.checked=!!e?.groups?.includes(x.value));
  el("event-editor").hidden=false;el("event-editor").scrollIntoView({block:"start"});el("event-title-input").focus();
 }
 function closeEditor(){editId=null;el("event-editor").hidden=true;el("event-form").reset()}
 el("portal-nav").addEventListener("click",e=>{const b=e.target.closest("[data-view]");if(b)setView(b.dataset.view)});
 el("dashboard-events").addEventListener("click",()=>setView("events"));el("dashboard-refresh").addEventListener("click",()=>load().catch(showError));
 el("event-new").addEventListener("click",()=>openEditor());el("event-cancel").addEventListener("click",closeEditor);
 el("event-kind-filter").addEventListener("change",renderEvents);
 el("event-list-mode").addEventListener("click",()=>{calendarMode=false;renderEvents()});el("event-calendar-mode").addEventListener("click",()=>{calendarMode=true;selectedDay=null;renderEvents()});
 el("month-prev").addEventListener("click",()=>{month=new Date(month.getFullYear(),month.getMonth()-1,1);selectedDay=null;renderEvents()});
 el("month-next").addEventListener("click",()=>{month=new Date(month.getFullYear(),month.getMonth()+1,1);selectedDay=null;renderEvents()});
 el("event-form").addEventListener("submit",e=>{e.preventDefault();const form=e.currentTarget;run(form,async()=>{
  const val=id=>el(id).value;
  const groups=[...form.querySelectorAll('[name="event-groups"]:checked')].map(x=>x.value);if(!groups.length)throw Error("Bitte mindestens eine Benutzergruppe auswählen.");
  if(val("event-deadline")>val("event-date")+"T"+val("event-start"))throw Error("Die Rückmeldefrist darf nicht nach dem Terminbeginn liegen.");
  await api("events.save",{id:editId,title:val("event-title-input"),kind:val("event-type"),event_date:val("event-date"),starts:val("event-start"),ends:val("event-end"),meeting_place:val("event-meeting"),meeting_time:val("event-meeting-time"),venue:val("event-venue"),dress:val("event-dress"),details:val("event-details"),response_deadline:val("event-deadline"),groups});
  closeEditor();await load();status("Termin gespeichert.");
 })});
 window.rfePlanner={
  start(a){account=a;if(a.must_change_password)return;epoch++;const [y,m]=localNow().split("-").map(Number);month=new Date(y,m-1,1);selectedDay=null;calendarMode=false;el("portal-nav").hidden=false;el("nav-admin").hidden=!a.is_admin;el("portal-shell").classList.add("wide");setView("dashboard");load().catch(showError)},
  stop(){epoch++;account=null;data={events:[],notices:[],can_manage:false};closeEditor();for(const id of ["portal-nav","dashboard","events"])el(id).hidden=true;for(const id of ["next-event","event-results","event-notices","calendar-days"])el(id).replaceChildren()}
 };
})();