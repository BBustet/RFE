// Event planning module; account authorization remains in the existing authenticated API.
(()=>{
 const el=id=>document.getElementById(id);
 const kindLabels={probe:"Probe",auftritt:"Auftritt",veranstaltung:"Veranstaltung",sonstiges:"Sonstiges"};
 const groupLabels={vorstand:"Vorstand",aktiv:"Aktive Mitglieder",unterstuetzer:"Unterstützer"};
 const views=["dashboard","events","announcements","members","admin","password-area","more","notifications","attendance","inventory","year","passive"];
 let data={events:[],notices:[],overdue:[],pending_requests:[],can_manage:false},account=null,editId=null,calendarMode=false,month=null,selectedDay=null,epoch=0, previousView="dashboard",currentView="dashboard",reading=false;const openParticipation=new Set();
 function node(tag,text,cls){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n}
 function button(text,handler,cls="secondary-button"){const n=node("button",text,cls);n.type="button";n.addEventListener("click",handler);return n}
 function localNow(){const p=Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Berlin",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date()).map(x=>[x.type,x.value]));return p.year+"-"+p.month+"-"+p.day+"T"+p.hour+":"+p.minute}
 function isoDay(y,m,d){return String(y).padStart(4,"0")+"-"+String(m+1).padStart(2,"0")+"-"+String(d).padStart(2,"0")}
 function dateLabel(iso){return new Intl.DateTimeFormat("de-DE",{weekday:"long",day:"numeric",month:"long",year:"numeric"}).format(new Date(iso+"T12:00:00"))}
 const time=t=>t?t.slice(0,5):"";
 function nextDay(date){const d=new Date(date+"T12:00:00Z");d.setUTCDate(d.getUTCDate()+1);return d.toISOString().slice(0,10)}
 function lastDay(e){return e.end_date||(e.ends&&time(e.ends)<time(e.starts)?nextDay(e.event_date):e.event_date)}
 function when(e){const last=lastDay(e),end=time(e.ends),span=last!==e.event_date;if(e.all_day)return dateLabel(e.event_date)+(span?" bis "+dateLabel(last):"")+" · Ganztägig";if(span)return dateLabel(e.event_date)+", "+time(e.starts)+" Uhr bis "+dateLabel(last)+(end?", "+end+" Uhr":"");return dateLabel(e.event_date)+", "+time(e.starts)+(end?"–"+end:"")+" Uhr"}
 function setView(view,ownProfile=false){
  if(!account||account.must_change_password)return;
  if(view==="admin"&&!account.is_admin)return;
  if(view==="passive"&&!account.is_admin&&!account.roles.includes("vorstand"))return;
  if(view==="attendance"&&!data.can_manage)return;
  if(!views.includes(view))return;
  if(view==="notifications"&&currentView!=="notifications")previousView=currentView;
  currentView=view;el("notification-bell").setAttribute("aria-expanded",String(view==="notifications"));
  if(view!=="admin"&&!el("admin").hidden)leaveAdmin();
  for(const name of views)el(name).hidden=name!==view;
  el("member").hidden=view!=="dashboard";
  for(const b of el("portal-nav").querySelectorAll("[data-view]")){if(b.dataset.view===view||(b.dataset.view==="more"&&["admin","password-area","inventory","year","passive"].includes(view)))b.setAttribute("aria-current","page");else b.removeAttribute("aria-current")}
  if(view==="events"){renderEvents();load().catch(showError)}
  if(view==="attendance")window.rfeAttendance?.open();else window.rfeAttendance?.close();
  if(view!=="events"&&!el("event-editor").hidden)closeEditor();
  if(view==="announcements")window.rfeAnnouncements?.open();else window.rfeAnnouncements?.leave();
  if(view==="members")window.rfeMembers?.open(ownProfile);else window.rfeMembers?.close();
  if(view==="inventory")window.rfeInventory?.open();else window.rfeInventory?.close();
  if(view==="passive")window.rfePassive?.open();else window.rfePassive?.close();
  if(view==="year")window.rfePlanning?.openYear();else window.rfePlanning?.closeYear();
  window.scrollTo({top:0,behavior:"instant"});
 }
 function showError(e){if(!account)return;if(e.code===401){reset();status("Die Sitzung ist abgelaufen. Bitte erneut anmelden.",true)}else status(e.message||"Termine konnten nicht geladen werden.",true)}
 async function load(){const stamp=epoch;const response=await api("events.list");if(stamp!==epoch||!account)return;data={events:response.events||[],notices:response.notices||[],overdue:response.overdue||[],pending_requests:response.pending_requests||[],can_manage:!!response.can_manage};renderAll()}
 function renderAll(){el("attendance-shortcut").hidden=!data.can_manage;el("event-new").hidden=!data.can_manage||!el("event-editor").hidden;renderDashboard();renderEvents()}
 function announcements(){return (window.rfeAnnouncements?.messages()||[]).filter(m=>m.published&&m.is_recipient&&!m.deleting)}
 function openAnnouncement(id){setView("announcements");window.rfeAnnouncements?.openMessage(id)}
 function openEvent(id){const e=data.events.find(x=>x.id===id);if(e)showParticipation(e)}
 function taskGroup(label,items){
  if(!items.length)return null;
  const detail=node("details",undefined,"dashboard-task-group"),summary=node("summary"),count=node("span",String(items.length),"task-count"),title=node("span",label);
  summary.append(title,count);detail.append(summary);
  for(const item of items){const row=node("div",undefined,"dashboard-task-row");row.append(node("span",item.label),button(item.action||"Öffnen",item.open));detail.append(row)}
  return detail;
 }
 function renderTasks(){
  if(!account||account.must_change_password)return;
  const target=el("dashboard-tasks"),board=el("dashboard-board-tasks"),future=data.events.filter(e=>e.eligible&&!e.my_pending&&e.event_date+"T"+time(e.starts)>localNow()),messages=announcements();
  const eventTask=e=>({label:e.title+" · "+dateLabel(e.event_date),open:()=>showParticipation(e),action:"Zum Termin"});
  const msgTask=m=>({label:m.title,open:()=>openAnnouncement(m.id)});
  const groups=[taskGroup("Offene Rückmeldungen",future.filter(e=>!e.my_answer).map(eventTask)),taskGroup("Vielleicht verbindlich klären",future.filter(e=>e.my_answer==="maybe").map(eventTask)),taskGroup("Ungelesene Mitteilungen",messages.filter(m=>m.unread).map(msgTask)),taskGroup("Offene Lesebestätigungen",messages.filter(m=>m.require_receipt&&!m.confirmed).map(msgTask))].filter(Boolean);
  target.replaceChildren(...groups);if(!groups.length)target.append(node("p","Alles erledigt.","event-small"));
  el("dashboard-board").hidden=!data.can_manage;board.replaceChildren();
  if(data.can_manage){const req=taskGroup("Offene Änderungsanfragen",data.pending_requests.map(r=>({label:r.name+" · "+r.title+" · "+responseLabel(r.desired),open:()=>openEvent(r.event_id),action:"Bearbeiten"}))),overdue=taskGroup("Abgelaufene Vielleicht-Rückmeldungen",data.overdue.map(r=>({label:r.name+" · "+r.title,open:()=>openEvent(r.event_id),action:"Zum Termin"})));const instrument=taskGroup("Offene Instrumentenwechsel",(window.rfePlanning?.pending()||[]).map(r=>({label:r.name+" · "+r.title+" · "+r.desired,open:()=>openEvent(r.event_id),action:"Bearbeiten"})));for(const group of [req,overdue,instrument])if(group)board.append(group);if(!req&&!overdue&&!instrument)board.append(node("p","Keine offenen Anfragen oder abgelaufenen Vielleicht-Rückmeldungen.","event-small"))}
  renderNotifications();
 }
 function notificationItems(){
  const cutoff=Date.now()-30*24*60*60*1000;
  const items=[...data.notices.map(n=>({id:n.id,kind:"event",title:n.message,created:n.created_at,unread:!n.read_at,eventId:n.event_id})),...(window.rfeInventory?.notices()||[]).map(n=>({id:n.id,kind:"inventory",title:n.message,created:n.created_at,unread:!n.read_at})),...announcements().map(m=>({id:m.id,kind:"announcement",title:m.title,created:m.publish_at,unread:!!m.unread}))];
  return items.filter(n=>n.unread||Date.parse(n.created)>=cutoff).sort((a,b)=>Number(b.unread)-Number(a.unread)||(Date.parse(b.created)||0)-(Date.parse(a.created)||0));
 }
 async function refreshDashboard(){await Promise.all([load().catch(showError),window.rfeAnnouncements?.refresh(),window.rfeInventory?.refreshNotices(),window.rfePlanning?.refreshPending()])}
 async function markNotification(kind,id){
  if(!account||reading)return;const stamp=epoch;reading=true;renderNotifications();
  try{if(kind==="inventory")await window.rfeInventory?.read(id);else {await api("events.notificationsRead",{kind,id});if(kind==="all")await window.rfeInventory?.read();}if(stamp!==epoch||!account)return;
   if(kind==="all")await refreshDashboard();else if(kind==="event")await load();else if(kind==="announcement")await window.rfeAnnouncements?.refresh();
  }catch(e){if(stamp===epoch)showError(e)}finally{if(stamp===epoch){reading=false;renderNotifications()}}
 }
 function renderNotifications(){
  if(!account||account.must_change_password)return;
  const items=notificationItems(),unread=items.filter(n=>n.unread).length,bell=el("notification-bell"),badge=el("notification-count"),list=el("notification-list");
  badge.hidden=unread===0;badge.textContent=unread>99?"99+":String(unread);bell.setAttribute("aria-label","Benachrichtigungen öffnen ("+unread+" ungelesen)");
  el("notification-summary").textContent=unread===1?"1 ungelesene Benachrichtigung":unread+" ungelesene Benachrichtigungen";
  el("notification-read-all").disabled=!unread||reading;list.replaceChildren();
  if(!items.length){list.append(node("p","Keine Benachrichtigungen vorhanden.","empty-state"));return}
  for(const n of items){
   const row=node("article",undefined,"notification-row"+(n.unread?" notification-unread":""));
   const body=node("div",undefined,"notification-body"),meta=node("span",(n.kind==="event"?"Termin":n.kind==="inventory"?"Inventar":"Mitteilung")+(Number.isFinite(Date.parse(n.created))?" · "+new Intl.DateTimeFormat("de-DE",{dateStyle:"medium",timeStyle:"short",timeZone:"Europe/Berlin"}).format(new Date(n.created)):""),"event-small");
   body.append(node("strong",n.title),meta);
   if(n.unread)body.append(node("span","Ungelesen","notification-state"));
   const actions=node("div",undefined,"notification-actions");
   if(n.kind==="announcement"||n.kind==="inventory"||data.events.some(e=>e.id===n.eventId))actions.append(button("Öffnen",()=>{if(n.kind==="announcement")openAnnouncement(n.id);else if(n.kind==="inventory"){setView("inventory");if(n.title.startsWith("Neue Schadensmeldung"))window.rfeInventory?.openReports()}else openEvent(n.eventId)}));
   if(n.unread){const mark=button("Als gelesen markieren",()=>markNotification(n.kind,n.id));mark.disabled=reading;actions.append(mark)}
   row.append(body,actions);list.append(row);
  }
 }
 function renderDashboard(){
  const target=el("next-event");target.replaceChildren();const upcoming=[...data.events].filter(x=>x.event_date+"T"+time(x.starts)>=localNow()||((x.all_day||x.end_date)&&!isPast(x))).sort((a,b)=>(a.event_date+a.starts).localeCompare(b.event_date+b.starts));const e=upcoming.find(x=>x.eligible)||upcoming[0];
  if(e){target.append(node("strong",e.title,"next-event-title"),node("p",when(e),"event-small"));if(e.venue)target.append(node("p",e.venue,"event-small"));if(e.eligible)target.append(quickResponses(e));target.append(button("Termindetails",()=>showParticipation(e)))}
  else target.append(node("p","Keine bevorstehenden Termine."));
  renderTasks();
 }
 function isPast(e){
  const now=localNow(),date=lastDay(e);if(e.all_day||!e.ends)return date<now.slice(0,10);
  return date+"T"+time(e.ends)<=now;
 }
 function filtered(){const k=el("event-kind-filter").value;return data.events.filter(e=>!k||e.kind===k)}
 function renderCalendar(events){
  const y=month.getFullYear(),m=month.getMonth();el("calendar-month").textContent=new Intl.DateTimeFormat("de-DE",{month:"long",year:"numeric"}).format(month);
  const days=el("calendar-days");days.replaceChildren();
  const first=(new Date(y,m,1).getDay()+6)%7,total=new Date(y,m+1,0).getDate(),today=localNow().slice(0,10);
  for(let i=0;i<first;i++)days.append(node("span",undefined,"calendar-blank"));
  for(let d=1;d<=total;d++){const iso=isoDay(y,m,d),count=events.filter(e=>e.event_date<=iso&&lastDay(e)>=iso).length;
   const b=button(String(d),()=>{selectedDay=iso;renderEvents()},"calendar-day");
   b.setAttribute("aria-label",dateLabel(iso)+(count?", "+count+" Termine":""));
   if(iso===selectedDay)b.setAttribute("aria-pressed","true");else b.setAttribute("aria-pressed","false");
   if(iso===today)b.classList.add("today");
   if(count)b.append(node("span",String(count),"calendar-count"));days.append(b);
  }
  el("calendar-selection").textContent=selectedDay?dateLabel(selectedDay):"Termine im ausgewählten Monat";
 }
 function responseLabel(answer,overdue=false){return overdue?"Ungeklärt":({yes:"Zusage",no:"Absage",maybe:"Vielleicht"}[answer]||"Offen")}
 function cutoffLabel(stamp){return stamp?dateLabel(stamp.slice(0,10))+", "+stamp.slice(11,16)+" Uhr":""}
 function showParticipation(e){calendarMode=false;el("event-kind-filter").value="";if(!el("event-editor").hidden)closeEditor();openParticipation.add(e.id);if(isPast(e))el("event-archive").open=true;setView("events");requestAnimationFrame(()=>document.getElementById("participation-"+e.id)?.scrollIntoView({block:"start"}))}
 function selectable(values,current){const select=node("select");for(const v of values){const o=node("option",responseLabel(v));o.value=v;select.append(o)}if(values.includes(current))select.value=current;return select}
 function quickResponses(e){
  const wrap=node("div",undefined,"quick-responses");const controls=node("div",undefined,"quick-response-buttons");const inline=node("div",undefined,"quick-response-feedback");inline.setAttribute("aria-live","polite");
  const current=node("p","Deine Rückmeldung: "+responseLabel(e.my_answer,e.maybe_overdue),"response-current");
  wrap.append(current,controls);
  const started=e.event_date+"T"+time(e.starts)<=localNow();
  let busy=false;
  async function submit(answer,reason,requestMode){
   await api(requestMode?"events.request":"events.respond",{event_id:e.id,answer,reason});
   if(requestMode)openParticipation.add(e.id);
   await load();status(requestMode?"Änderungsanfrage gesendet. Die bisherige Rückmeldung bleibt gültig.":"Rückmeldung gespeichert.");
  }
  async function choose(answer){
   if(busy||!account)return;busy=true;const stamp=epoch;inline.replaceChildren(node("p","Rückmeldung wird geprüft …","event-small"));
   controls.querySelectorAll("button").forEach(b=>b.disabled=true);
   try{
    const info=await api("events.detail",{event_id:e.id});
    if(stamp!==epoch||!wrap.isConnected||!account)return;
    inline.replaceChildren();
    if(info.pending_id){inline.append(node("p","Deine Änderungsanfrage wartet auf eine Entscheidung.","notice"));return}
    if(!info.eligible||(!info.can_direct&&!info.can_request)){inline.append(node("p","Rückmeldungen sind geschlossen.","event-small"));return}
    if(answer==="maybe"&&!info.allow_maybe){inline.append(node("p","Vielleicht ist nicht mehr möglich. Bitte Zusage oder Absage wählen.","notice"));return}
    const requestMode=!info.can_direct&&info.can_request;
    if(!requestMode&&answer!=="no"){await submit(answer,"",false);return}
    const form=node("form",undefined,"response-form");form.append(node("p",(requestMode?"Änderung anfragen: ":"Absage bestätigen: ")+responseLabel(answer),"response-current"));
    const label=node("label",requestMode?"Begründung (freiwillig)":"Absagebegründung (freiwillig)");const reason=node("textarea");reason.rows=2;reason.maxLength=500;if(!requestMode&&info.own_answer==="no")reason.value=info.own_reason||"";label.append(reason);form.append(label);
    const actions=node("div",undefined,"request-actions");const save=node("button",requestMode?"Änderung anfragen":"Absage speichern","action compact-action");save.type="submit";actions.append(save,button("Abbrechen",()=>inline.replaceChildren()));form.append(actions);
    form.addEventListener("submit",ev=>{ev.preventDefault();if(busy)return;busy=true;save.disabled=true;submit(answer,reason.value,requestMode).catch(err=>{showError(err);inline.append(node("p",err.message,"status error"));save.disabled=false}).finally(()=>busy=false)});
    inline.append(form);reason.focus();
   }catch(err){if(stamp===epoch){showError(err);inline.replaceChildren(node("p",err.message||"Rückmeldung fehlgeschlagen.","status error"))}}
   finally{busy=false;controls.querySelectorAll("button").forEach(b=>b.disabled=started||(b.dataset.answer==="maybe"&&e.maybe_cutoff&&localNow()>e.maybe_cutoff.slice(0,16)))}
  }
  for(const a of ["yes","maybe","no"]){const b=button(responseLabel(a),()=>choose(a),"quick-answer quick-answer-"+a);b.dataset.answer=a;b.setAttribute("aria-pressed",String(a===e.my_answer));b.disabled=started||(a==="maybe"&&e.maybe_cutoff&&localNow()>e.maybe_cutoff.slice(0,16));controls.append(b)}
  if(started)wrap.append(node("p","Rückmeldungen geschlossen.","event-small"));
  else if(e.response_deadline&&localNow()>e.response_deadline.slice(0,16)&&!(e.my_answer==="maybe"&&localNow()<=e.maybe_cutoff?.slice(0,16)))wrap.append(node("p","Änderungen sind nur noch per Anfrage möglich.","event-small"));
  if(e.response_deadline)wrap.append(node("p","Rückmeldefrist: "+cutoffLabel(e.response_deadline),"event-small"));
  wrap.append(inline);return wrap;
 }
 function createManagerForm(e,info){
   const form=node("form",undefined,"response-form manager-response");form.append(node("h4","Rückmeldung für ein Mitglied bearbeiten"));
   const lab=node("label","Mitglied");const member=node("select");for(const p of info.participants){const op=node("option",p.name);op.value=p.user_id;member.append(op)}lab.append(member);form.append(lab);
   const answerLabel=node("label","Rückmeldung");const ans=selectable(info.allow_maybe?["yes","no","maybe"]:["yes","no"],null);answerLabel.append(ans);form.append(answerLabel);
   const rl=node("label","Absagebegründung (freiwillig)");const r=node("textarea");r.maxLength=500;r.rows=2;rl.append(r);form.append(rl);
   const change=()=>{rl.hidden=ans.value!=="no"};const fill=()=>{const p=info.participants.find(x=>x.user_id===member.value);if(!p)return;ans.value=[...ans.options].some(o=>o.value===p.answer)?p.answer:"yes";r.value=p.reason||"";change()};
   member.addEventListener("change",fill);ans.addEventListener("change",change);fill();
   const b=node("button","Rückmeldung speichern","action");b.type="submit";form.append(b);
   form.addEventListener("submit",ev=>{ev.preventDefault();run(form,async()=>{await api("events.managerRespond",{event_id:e.id,user_id:member.value,answer:ans.value,reason:r.value});openParticipation.add(e.id);await load();status("Rückmeldung gespeichert.")})});
   return form;
 }
 async function loadParticipation(e,panel){
  const stamp=epoch;panel.replaceChildren(node("p","Teilnehmer werden geladen …"));
  try{
   const info=await api("events.detail",{event_id:e.id});if(stamp!==epoch||!panel.isConnected||!account)return;panel.replaceChildren();
   if(info.eligible){
    panel.append(node("h4","Deine Teilnahme"),node("p","Aktuell: "+responseLabel(info.own_answer,e.maybe_overdue),"response-current"));
    if(info.maybe_cutoff)panel.append(node("p","Vielleicht verbindlich klären bis "+cutoffLabel(info.maybe_cutoff)+".","event-small"));
    if(info.pending_id)panel.append(node("p","Deine Änderungsanfrage wartet auf eine Entscheidung. Die bisherige Rückmeldung bleibt gültig.","notice"));
    else if(info.can_direct||info.can_request)panel.append(node("p","Deine Rückmeldung kannst du oben über die farbigen Schaltflächen ändern.","event-small"));
    else panel.append(node("p","Rückmeldungen sind für diesen Termin geschlossen.","event-small"));
   }
   const participants=info.participants||[],counts={yes:0,no:0,maybe:0,open:0,overdue:0};
   for(const p of participants){if(p.overdue)counts.overdue++;else counts[p.answer||"open"]++}
   panel.append(node("h4","Teilnehmerübersicht · "+participants.length));
   const metrics=node("div",undefined,"response-counts");for(const k of ["yes","no","maybe","overdue","open"]){const item=node("div",undefined,"response-count count-"+k);item.append(node("strong",String(counts[k])),node("span",responseLabel(k==="open"?null:k,k==="overdue")));metrics.append(item)}panel.append(metrics);
   const list=node("ul",undefined,"participant-list");
   for(const p of participants){const row=node("li");const name=node("strong",p.name);const badge=node("span",responseLabel(p.answer,p.overdue),"response-badge badge-"+(p.overdue?"overdue":p.answer||"open"));row.append(name,badge);if(p.reason)row.append(node("p",p.reason,"participant-reason"));list.append(row)}
   if(!participants.length)panel.append(node("p","Für diesen Termin sind derzeit keine Benutzer in den ausgewählten Gruppen."));else {const names=node("details",undefined,"participant-names");names.append(node("summary","Teilnehmernamen anzeigen"),list);panel.append(names)}
   const requests=info.requests||[];
   if(requests.length){panel.append(node("h4",info.can_manage?"Änderungsanfragen":"Deine Änderungsanfragen"));for(const q of requests){
    const row=node("div",undefined,"request-card");row.append(node("strong",q.name+" · "+responseLabel(q.desired)),node("p",({pending:"Offen",approved:"Genehmigt",rejected:"Abgelehnt"})[q.status]||q.status,"event-small"));
    if(q.reason)row.append(node("p",q.reason,"request-reason"));
    if(info.can_manage&&q.status==="pending"){const actions=node("div",undefined,"request-actions");for(const [decision,label] of [["approved","Genehmigen"],["rejected","Ablehnen"]])actions.append(button(label,async ev=>{if(!confirm("Änderungsanfrage "+(decision==="approved"?"genehmigen":"ablehnen")+"?"))return;const b=ev.currentTarget;b.disabled=true;try{await api("events.decide",{event_id:e.id,request_id:q.id,decision});openParticipation.add(e.id);await load();status("Entscheidung gespeichert.")}catch(err){showError(err);b.disabled=false}},decision==="approved"?"action compact-action":"secondary-button"));row.append(actions)}
    panel.append(row)
   }}
   if(info.can_manage&&participants.length){const manage=node("details",undefined,"participant-names");manage.append(node("summary","Rückmeldungen verwalten"),createManagerForm(e,info));panel.append(manage)}
   window.rfePlanning?.mountLineup(e,panel);
  }catch(err){if(!panel.isConnected)return;panel.replaceChildren(node("p",err.message||"Teilnehmer konnten nicht geladen werden.","status error"))}
 }
 function eventCard(e){
  const card=node("article",undefined,"event-card compact-event");
  const heading=node("div",undefined,"event-card-head");const stamp=node("div",undefined,"event-date-tile");const d=new Date(e.event_date+"T12:00:00");stamp.append(node("span",new Intl.DateTimeFormat("de-DE",{month:"short"}).format(d)),node("strong",String(d.getDate()).padStart(2,"0")),node("span",new Intl.DateTimeFormat("de-DE",{weekday:"short"}).format(d)));
  const title=node("div",undefined,"compact-event-title");title.append(node("span",kindLabels[e.kind]||e.kind,"event-kind kind-"+e.kind),node("h3",e.title),node("p",when(e),"event-date-line"));if(e.venue)title.append(node("p",e.venue,"event-small"));
  heading.append(stamp,title);card.append(heading);
  if(e.eligible)card.append(quickResponses(e));
  const details=node("details",undefined,"event-more"),summary=node("summary","Details anzeigen");details.append(summary);
  const list=node("dl",undefined,"event-details-list");
  const add=(name,value)=>{if(!value)return;list.append(node("dt",name),node("dd",value))};
  add("Treffpunkt",e.meeting_place);add("Treffzeit",time(e.meeting_time)?time(e.meeting_time)+" Uhr":"");add("Veranstaltungsort",e.venue);add("Uniform / Kleiderordnung",e.dress);add("Zusätzliche Informationen",e.details);
  if(e.response_deadline)add("Rückmeldefrist",dateLabel(e.response_deadline.slice(0,10))+", "+e.response_deadline.slice(11,16)+" Uhr");
  add("Benutzergruppen",(e.groups||[]).map(x=>groupLabels[x]||x).join(", "));
  details.append(list);if(e.eligible)details.append(button("Termin als .ics",()=>window.rfeCalendar?.download(e.id)));if(data.can_manage)details.append(button("Bearbeiten",()=>openEditor(e)));card.append(details);
  const participation=node("details",undefined,"event-more participation");participation.id="participation-"+e.id;participation.append(node("summary","Teilnehmerübersicht"));const panel=node("div",undefined,"participation-panel");participation.append(panel);card.append(participation);
  participation.addEventListener("toggle",()=>{if(!participation.isConnected)return;if(participation.open){openParticipation.add(e.id);loadParticipation(e,panel)}else openParticipation.delete(e.id)});
  if(openParticipation.has(e.id))participation.open=true;
  return card;
 }
 function renderEvents(){
  if(!account)return;
  const events=filtered();el("event-calendar").hidden=!calendarMode;
  el("event-list-mode").setAttribute("aria-pressed",String(!calendarMode));el("event-calendar-mode").setAttribute("aria-pressed",String(calendarMode));
  let shown=events;
  if(calendarMode){renderCalendar(events);const from=isoDay(month.getFullYear(),month.getMonth(),1),to=isoDay(month.getFullYear(),month.getMonth(),new Date(month.getFullYear(),month.getMonth()+1,0).getDate());shown=events.filter(e=>selectedDay?e.event_date<=selectedDay&&lastDay(e)>=selectedDay:e.event_date<=to&&lastDay(e)>=from)}
  const archive=el("event-archive"),past=el("event-past-results"),out=el("event-results");out.replaceChildren();past.replaceChildren();
  const ordered=[...shown].sort((a,b)=>(a.event_date+a.starts).localeCompare(b.event_date+b.starts));const future=calendarMode?ordered:ordered.filter(e=>!isPast(e));const previous=calendarMode?[]:ordered.filter(isPast).reverse();
  if(!future.length)out.append(node("p",calendarMode?"Keine Termine in dieser Ansicht.":"Keine bevorstehenden Termine.","empty-state"));else future.forEach(e=>out.append(eventCard(e)));
  archive.hidden=calendarMode||!previous.length;el("event-archive-count").textContent=String(previous.length);if(!archive.hidden)previous.forEach(e=>past.append(eventCard(e)));
 }
 function dateControls(){const all=el("event-all-day").checked;el("event-start-wrap").hidden=all;el("event-end-wrap").hidden=all;el("event-start").disabled=all;el("event-start").required=!all;el("event-end").disabled=all;el("event-end-date").min=el("event-date").value;el("event-end").required=!all&&!!el("event-end-date").value}
 for(const id of ["event-all-day","event-date","event-end-date"])el(id).addEventListener("change",dateControls);
 function openEditor(e=null){
  if(!data.can_manage)return;editId=e?.id||null;el("event-editor-title").textContent=e?"Termin bearbeiten":"Termin erstellen";el("event-form").reset();
  const fields={"event-title-input":"title","event-type":"kind","event-date":"event_date","event-end-date":"end_date","event-start":"starts","event-end":"ends","event-meeting":"meeting_place","event-meeting-time":"meeting_time","event-venue":"venue","event-dress":"dress","event-details":"details","event-deadline":"response_deadline"};
  if(e)for(const [id,key] of Object.entries(fields)){let v=e[key]||"";if(["starts","ends","meeting_time"].includes(key))v=time(v);if(key==="response_deadline")v=v.slice(0,16);el(id).value=v}
  else el("event-date").value=localNow().slice(0,10);
  el("event-all-day").checked=!!e?.all_day;dateControls();
  el("event-form").querySelectorAll('[name="event-groups"]').forEach(x=>x.checked=!!e?.groups?.includes(x.value));
  el("event-delete").hidden=!e;el("event-overview").hidden=true;el("event-new").hidden=true;el("event-editor").hidden=false;window.rfePlanning?.openTemplates(!!e);el("event-editor").scrollIntoView({block:"start"});el("event-title-input").focus();
 }
 function closeEditor(){window.rfePlanning?.closeTemplates();editId=null;el("event-delete").hidden=true;el("event-editor").hidden=true;el("event-overview").hidden=false;el("event-new").hidden=!data.can_manage;el("event-form").reset()}
 el("portal-nav").addEventListener("click",e=>{const b=e.target.closest("[data-view]");if(b)setView(b.dataset.view)});
 document.querySelectorAll("[data-shortcut]").forEach(b=>b.addEventListener("click",()=>setView(b.dataset.shortcut==="own-profile"?"members":b.dataset.shortcut,b.dataset.shortcut==="own-profile")));
 el("dashboard-events").addEventListener("click",()=>setView("events"));el("dashboard-refresh").addEventListener("click",refreshDashboard);
 el("notification-bell").addEventListener("click",()=>{if(currentView==="notifications"){setView(previousView);return}setView("notifications");renderNotifications();el("notification-title").focus();refreshDashboard()});
 el("notification-back").addEventListener("click",()=>{setView(previousView);el("notification-bell").focus()});el("notification-read-all").addEventListener("click",()=>markNotification("all"));
 el("event-new").addEventListener("click",()=>openEditor());el("event-cancel").addEventListener("click",closeEditor);
 el("event-delete").addEventListener("click",()=>{
  if(!data.can_manage||!editId)return;
  const e=data.events.find(x=>x.id===editId);if(!e){status("Dieser Termin ist nicht mehr verfügbar.",true);return}
  const past=isPast(e),started=e.event_date+"T"+time(e.starts)<=localNow();
  if(!confirm("Termin endgültig löschen: "+e.title+"?\n\nAuch alle Rückmeldungen und Änderungsanfragen werden gelöscht. "+(past?"Es wird keine Benachrichtigung versendet.":"Die betroffenen Mitglieder werden benachrichtigt.")))return;
  if(started&&!confirm("Achtung: Dieser Termin hat bereits begonnen oder ist vergangen. Auch die gespeicherte Anwesenheit und die zugehörige Statistik werden unwiderruflich entfernt. Wirklich löschen?"))return;
  const id=e.id,stamp=epoch;
  run(el("event-form"),async()=>{
   await api("events.delete",{event_id:id,confirmed:true,past_confirmed:started});
   if(stamp!==epoch||!account)return;
   openParticipation.delete(id);if(editId===id)closeEditor();
   await load();status("Termin gelöscht.");
  });
 });
 el("event-kind-filter").addEventListener("change",renderEvents);
 el("event-list-mode").addEventListener("click",()=>{calendarMode=false;renderEvents()});el("event-calendar-mode").addEventListener("click",()=>{calendarMode=true;selectedDay=null;renderEvents()});
 el("month-prev").addEventListener("click",()=>{month=new Date(month.getFullYear(),month.getMonth()-1,1);selectedDay=null;renderEvents()});
 el("month-next").addEventListener("click",()=>{month=new Date(month.getFullYear(),month.getMonth()+1,1);selectedDay=null;renderEvents()});
 el("event-form").addEventListener("submit",e=>{e.preventDefault();const form=e.currentTarget;run(form,async()=>{
  const val=id=>el(id).value;
  const groups=[...form.querySelectorAll('[name="event-groups"]:checked')].map(x=>x.value);if(!groups.length)throw Error("Bitte mindestens eine Benutzergruppe auswählen.");
  const allDay=el("event-all-day").checked,endDate=val("event-end-date");
  if(endDate&&endDate<val("event-date"))throw Error("Das Enddatum darf nicht vor dem Beginndatum liegen.");
  if(!allDay&&endDate&&endDate===val("event-date")&&val("event-end")<val("event-start"))throw Error("Die Endzeit darf nicht vor dem Beginn liegen.");
  if(val("event-deadline")>val("event-date")+"T"+(allDay?"00:00":val("event-start")))throw Error("Die Rückmeldefrist darf nicht nach dem Terminbeginn liegen.");
  await api("events.save",{id:editId,title:val("event-title-input"),kind:val("event-type"),event_date:val("event-date"),starts:allDay?"":val("event-start"),ends:allDay?"":val("event-end"),all_day:allDay,end_date:endDate,meeting_place:val("event-meeting"),meeting_time:val("event-meeting-time"),venue:val("event-venue"),dress:val("event-dress"),details:val("event-details"),response_deadline:val("event-deadline"),groups});
  closeEditor();await load();status("Termin gespeichert.");
 })});
 window.rfePlanner={
  refreshTasks:renderTasks,async refreshPlanningNotices(){const stamp=epoch;try{const result=await api("events.list");if(stamp===epoch&&account){data.notices=result.notices||[];renderNotifications()}}catch(err){if(stamp===epoch)showError(err)}},
  inventoryNoticesChanged:renderNotifications,
  start(a){account=a;if(a.must_change_password)return;epoch++;previousView="dashboard";currentView="dashboard";reading=false;el("notification-bell").hidden=false;const [y,m]=localNow().split("-").map(Number);month=new Date(y,m-1,1);selectedDay=null;calendarMode=false;el("event-archive").open=false;el("portal-nav").hidden=false;el("nav-admin").hidden=!a.is_admin;el("more-admin").hidden=!a.is_admin;el("nav-passive").hidden=el("more-passive").hidden=!(a.is_admin||a.roles.includes("vorstand"));el("portal-shell").classList.add("wide");setView("dashboard");load().catch(showError);window.rfeAnnouncements?.start(a);window.rfeMembers?.start(a);window.rfePush?.start(a);window.rfeCalendar?.start();window.rfeAttendance?.start(a);window.rfeInventory?.start(a);window.rfePlanning?.start(a);window.rfePassive?.start(a)},
  stop(){window.rfePassive?.stop();el("nav-passive").hidden=el("more-passive").hidden=true;window.rfePlanning?.stop();window.rfeInventory?.stop();window.rfeCalendar?.stop();window.rfeAttendance?.stop();window.rfePush?.stop();window.rfeMembers?.stop();window.rfeAnnouncements?.stop();epoch++;account=null;reading=false;el("notification-bell").hidden=true;el("notification-count").hidden=true;el("notification-count").textContent="0";el("notification-bell").setAttribute("aria-expanded","false");el("notification-bell").setAttribute("aria-label","Benachrichtigungen öffnen");el("dashboard-board").hidden=true;openParticipation.clear();data={events:[],notices:[],overdue:[],pending_requests:[],can_manage:false};closeEditor();for(const id of ["portal-nav","dashboard","events","announcements","members","more","notifications","attendance","inventory","year","passive"])el(id).hidden=true;for(const id of ["next-event","event-results","event-past-results","dashboard-tasks","dashboard-board-tasks","notification-list","notification-summary","calendar-days"])el(id).replaceChildren()}
 };
})();

