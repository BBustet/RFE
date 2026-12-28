// Passive membership administration. All records and writes come from the authorised RFE API.
(()=>{
 const el=id=>document.getElementById(id);
 const node=(tag,value,cls)=>{const x=document.createElement(tag);if(value!==undefined)x.textContent=value;if(cls)x.className=cls;return x};
 const btn=(label,fn,cls="secondary-button")=>{const x=node("button",label,cls);x.type="button";x.addEventListener("click",fn);return x};
 const year=()=>Number(new Intl.DateTimeFormat("en",{timeZone:"Europe/Berlin",year:"numeric"}).format(new Date()));
 const today=()=>{const p=Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Berlin",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date()).map(x=>[x.type,x.value]));return p.year+"-"+p.month+"-"+p.day};
 const eur=c=>new Intl.NumberFormat("de-DE",{style:"currency",currency:"EUR"}).format(Number(c||0)/100);
 const date=v=>v?v.split("-").reverse().join("."):"–";
 const statuses={passiv:"Passiv",ausgetreten:"Ausgetreten",verstorben:"Verstorben",aktiv:"Wechsel zu aktiv"};
 const columns=[["member_number","Mitgliedsnummer"],["address","Anschrift"],["postal_code","PLZ"],["city","Ort"],["birthday","Geburtstag"],["phone","Telefon"],["mobile","Mobil"],["email","E-Mail"],["joined_date","Eintritt als passives Mitglied"],["society","Gesellschaft"],["annual_fee_cents","Jahresbeitrag"],["membership_status","Mitgliedsstatus"],["notes","Bemerkungen"]];
 const defaultColumns=[];
 const groups=[["members","Mitglieder"],["dashboard","Auswertungen"],["archive","Verwaltung"]];
 const subgroups={dashboard:[["dashboard","Übersicht"],["statistics","Jahresstatistiken"],["birthday","Geburtstage"]],archive:[["archive","Archiv"],["societies","Gesellschaften"],["files","Import und Export"]]};
 const groupOf=t=>["dashboard","statistics","birthday"].includes(t)?"dashboard":["archive","societies","files"].includes(t)?"archive":"members";
 let account=null,data=null,epoch=0,opened=false,busy=false,tab="members",filter={q:"",society:"",entry:"",status:"",payment:"",paymentYear:String(year())},expanded=new Set(),statsYear=year(),filtersOpen=false,modalTrigger=null;
 const allowed=a=>a&&!a.must_change_password&&(a.is_admin||a.roles.includes("vorstand"));
 const live=g=>g===epoch&&opened&&allowed(account);
 function notice(value="",error=false){for(const x of [el("passive-status"),el("passive-dialog-status")].filter(Boolean)){x.textContent=value;x.classList.toggle("passive-status-error",error)}}
 function society(m){return data?.societies.find(x=>x.id===m.society_id)?.name||m.society_other||"–"}
 // The earliest passive episode is authoritative; any later phases stay in the history.
 function firstPassive(m){return periodsOf(m).slice().sort((a,b)=>Number(a.episode_number||0)-Number(b.episode_number||0))[0]||{started_on:m.passive_start_date||m.joined_date,start_year:m.passive_start_date?null:m.joined_year,start_month:m.passive_start_date?null:m.joined_month}}
 function canEditEntry(m){const ps=periodsOf(m);return !m.id||(ps.length<=1&&(!ps.length||ps[0].source==="initial")&&!m.linked_account_id)}
 const joinedYear=m=>periodYear(firstPassive(m));
 const partialIso=(d,y,m)=>d||(y?String(y)+(m?"-"+String(m).padStart(2,"0"):""):"");
 const joinedIso=m=>periodIso(firstPassive(m));
 const periodIso=p=>partialIso(p.started_on,p.start_year,p.start_month);
 const periodYear=p=>p.started_on?Number(p.started_on.slice(0,4)):Number(p.start_year)||null;
 function partialLabel(d,y,m){return d?date(d):y?(m?new Intl.DateTimeFormat("de-DE",{month:"long",year:"numeric",timeZone:"UTC"}).format(new Date(Date.UTC(y,m-1,1))):String(y)):"–"}
 function value(m,k){if(k==="society")return society(m);if(k==="birthday")return date(m[k]);if(k==="joined_date"){const p=firstPassive(m);return partialLabel(p.started_on,p.start_year,p.start_month)}if(k==="annual_fee_cents")return eur(m[k]);if(k==="membership_status")return statuses[m[k]]||"–";return String(m[k]??"").trim()||"–"}
 function ending(m){if(!m.end_year)return "Unbekannt";if(!m.end_month)return String(m.end_year);if(!m.end_day)return new Intl.DateTimeFormat("de-DE",{month:"long",year:"numeric",timeZone:"UTC"}).format(new Date(Date.UTC(m.end_year,m.end_month-1,1)));return date([m.end_year,String(m.end_month).padStart(2,"0"),String(m.end_day).padStart(2,"0")].join("-"))}
 const due=(m,y)=>data?.dues.find(d=>d.member_id===m.id&&Number(d.year)===Number(y));
 const full=m=>m.first_name+" "+m.last_name;
 function fields(parent){const d=node("div",undefined,"passive-fields");parent.append(d);return d}
 function field(parent,label,key,val="",opts={}){const l=node("label",label,"passive-field");let x;
  if(opts.choices){x=node("select");for(const [v,t] of opts.choices){const o=node("option",t);o.value=v;x.append(o)}}else if(opts.type==="textarea")x=node("textarea");else{x=node("input");x.type=opts.type||"text"}
  x.name=key;x.id="passive-"+key;x.value=val??"";if(opts.required)x.required=true;
  for(const k of ["min","max","step","maxLength","placeholder","inputMode"])if(opts[k]!==undefined)x[k]=opts[k];
  l.htmlFor=x.id;l.append(x);parent.append(l);return x
 }
 function actionRow(parent){const a=node("div",undefined,"passive-actions");parent.append(a);return a}
 function metric(label,val){const d=node("div",undefined,"passive-metric");d.append(node("span",label),node("strong",val));return d}
 function summary(parent,entries){const d=node("div",undefined,"passive-metrics");entries.forEach(([k,v])=>d.append(metric(k,v)));parent.append(d)}
 function empty(parent,label){parent.append(node("p",label,"passive-empty"))}
 function hideEditor(){const p=el("passive-editor"),d=el("passive-payment-dialog");p.hidden=true;p.replaceChildren();if(d){if(d.open)d.close();el("passive").append(p);d.remove();}el("passive-content").hidden=false;el("passive-tabs").hidden=false;
  const trigger=modalTrigger;modalTrigger=null;if(trigger&&opened){const target=trigger.isConnected?trigger:[...el("passive-content").querySelectorAll(".passive-pay-status")].find(x=>x.dataset.memberId===trigger.dataset.memberId&&x.dataset.year===trigger.dataset.year);target?.focus({preventScroll:true})}}
 function close(){epoch++;opened=false;data=null;busy=false;expanded.clear();filtersOpen=false;el("passive-content").replaceChildren();el("passive-tabs").replaceChildren();hideEditor();notice()}
 function editor(title,modal=false){const p=el("passive-editor");let d=el("passive-payment-dialog");
  if(!modal&&d){hideEditor();d=null}p.replaceChildren();p.hidden=false;el("passive-content").hidden=!modal;el("passive-tabs").hidden=!modal;
  const back=()=>{if(!busy){hideEditor();if(!modal)render();}};
  const h=node("div",undefined,"passive-editor-heading"),heading=node("h3",title);heading.id="passive-editor-title";h.append(heading,btn(modal?"Schließen":"← Zurück",back));p.append(h);
  if(modal){if(!d){modalTrigger=document.activeElement;d=node("dialog",undefined,"passive-payment-dialog");d.id="passive-payment-dialog";d.setAttribute("aria-labelledby",heading.id);el("passive").append(d);d.append(p);d.addEventListener("cancel",e=>{e.preventDefault();back()});}
   const status=node("p","","event-small");status.id="passive-dialog-status";status.setAttribute("role","status");p.append(status);if(!d.open)d.showModal();
  }else window.scrollTo({top:0,behavior:"instant"});return p
 }
 async function load(){const g=epoch;notice("Mitglieder werden geladen …");
  try{const r=await api("passive.list");if(!live(g))return false;
   if(!Array.isArray(r.members)||!Array.isArray(r.dues)||!Array.isArray(r.societies))throw Error("Ungültige Serverantwort.");
   data=r;render();notice();return true
  }catch(e){if(live(g)){data=null;el("passive-content").replaceChildren();notice(e.message||"Mitglieder konnten nicht geladen werden.",true)}return false}
 }
 async function save(form,action,payload,success,after){if(busy||!opened||!form.reportValidity())return;const g=epoch;busy=true;const buttons=[...form.querySelectorAll("button")];buttons.forEach(b=>b.disabled=true);notice();
  try{await api("passive."+action,payload);if(!live(g))return;const refreshed=await load();if(!live(g))return;hideEditor();if(refreshed){notice(success);if(after)await after();}else notice(success+" Daten konnten nicht erneut geladen werden. Bitte aktualisieren.",true);}
  catch(e){if(live(g))notice(e.message||"Speichern fehlgeschlagen.",true)}
  finally{if(live(g)){busy=false;buttons.forEach(b=>b.disabled=false)}}
 }
 function choose(t){tab=t;hideEditor();render()}
 function render(){if(!data||!opened)return;
  const t=el("passive-tabs");t.replaceChildren();const group=groupOf(tab);const primary=node("div",undefined,"passive-primary-nav");groups.forEach(([k,label])=>{const b=btn(label,()=>choose(k));b.setAttribute("aria-pressed",String(group===k));primary.append(b)});t.append(primary);
  if(subgroups[group]){const secondary=node("div",undefined,"passive-subnav");for(const [k,label] of subgroups[group]){const b=btn(label,()=>choose(k));b.setAttribute("aria-pressed",String(tab===k));secondary.append(b)}t.append(secondary)}
  const body=el("passive-content");body.replaceChildren();
  if(tab==="dashboard")dashboard(body);
  else if(tab==="members"||tab==="archive")members(body,tab==="archive");
  else if(tab==="birthday")birthdays(body);
  else if(tab==="statistics")statistics(body);
  else if(tab==="societies")societies(body);else if(tab==="files")fileArea(body)
 }
 function totals(y){const d=data.dues.filter(x=>Number(x.year)===Number(y));return {receipts:d.reduce((s,x)=>s+Number(x.paid_cents||0),0),open:d.reduce((s,x)=>s+Math.max(0,Number(x.due_cents)-Number(x.paid_cents||0)),0),donations:d.reduce((s,x)=>s+Number(x.donation_cents||0),0),count:d.length}}
 function dashboard(body){const y=year(),v=totals(y),active=data.members.filter(m=>m.membership_status==="passiv");
  summary(body,[["Passive Mitglieder",active.length],["Beiträge "+y,eur(v.receipts)],["Offene Beiträge "+y,eur(v.open)],["Spenden "+y,eur(v.donations)]]);
  const p=node("div",undefined,"passive-panel");p.append(node("h3","Mitglieder verwalten"),node("p",data.members.length+" Datensätze · "+(data.members.length-active.length)+" archiviert","event-small"));
  actionRow(p).append(btn("Mitgliederliste öffnen",()=>choose("members"),"action"),btn("+ Mitglied anlegen",()=>editMember()),btn("Jahresstatistiken",()=>choose("statistics")));body.append(p);
  const recent=node("div",undefined,"passive-panel");recent.append(node("h3","Offene Beiträge "+y));
  const open=active.filter(m=>due(m,y)?.status==="offen").sort((a,b)=>a.last_name.localeCompare(b.last_name,"de"));if(!open.length)empty(recent,"Keine offenen Beiträge erfasst.");
  for(const m of open.slice(0,5)){const line=node("div",undefined,"passive-row");line.append(node("strong",full(m)),btn(eur(Math.max(0,due(m,y).due_cents-due(m,y).paid_cents))+" offen",()=>paymentEditor(m,y)));recent.append(line)}
  if(open.length>5)recent.append(btn("Alle "+open.length+" anzeigen",()=>{filter.payment="offen";filter.paymentYear=String(y);choose("members")}));body.append(recent)
 }
 function filtered(archive){const q=filter.q.trim().toLocaleLowerCase("de");return data.members.filter(m=>{
  if(archive?(m.membership_status==="passiv"):(m.membership_status!=="passiv"))return false;
  if(filter.society&&society(m)!==filter.society)return false;
  if(filter.entry&&String(joinedYear(m)||"")!==filter.entry)return false;
  if(archive&&filter.status&&m.membership_status!==filter.status)return false;
  if(filter.payment&&((due(m,filter.paymentYear)?.status||"unknown")!==filter.payment))return false;
  const blob=[full(m),...Object.values(m),joinedIso(m),value(m,"joined_date"),society(m),statuses[m.membership_status],ending(m)].join(" ").toLocaleLowerCase("de");
  return !q||blob.includes(q)
 }).sort((a,b)=>a.last_name.localeCompare(b.last_name,"de")||a.first_name.localeCompare(b.first_name,"de"))}
 function members(body,archive){
  if(!archive){const v=totals(year());const metrics=node("div",undefined,"passive-list-metrics");metrics.append(metric("Passive Mitglieder",data.members.filter(m=>m.membership_status==="passiv").length),metric("Offene Beiträge "+year(),eur(v.open)));body.append(metrics)}
  const toolbar=node("div",undefined,"passive-list-toolbar");body.append(toolbar);
  const search=node("div",undefined,"passive-search-wrap");toolbar.append(search);
  const q=field(search,"Suche","search",filter.q,{type:"search",placeholder:"Mitglied suchen …"});
  if(!archive)toolbar.append(btn("+ Mitglied anlegen",()=>editMember(),"action"));
  const extra=node("details",undefined,"passive-more");extra.append(node("summary","Weitere Aktionen"));const extraActions=node("div",undefined,"passive-more-actions");if(!archive)extraActions.append(btn("Aktives Mitglied übernehmen",()=>transferFromActive()));extraActions.append(btn("Gefilterte Liste exportieren",()=>exportEditor(filtered(archive),archive?"Archiv":"Mitgliederliste")));extra.append(extraActions);toolbar.append(extra);
  const filterBox=node("details",undefined,"passive-panel passive-filter-box");filterBox.open=filtersOpen;filterBox.addEventListener("toggle",()=>filtersOpen=filterBox.open);const filterHeading=node("summary","Filter und Spalten");filterBox.append(filterHeading);body.append(filterBox);
  const fs=fields(filterBox);
  const societies=[...new Set(data.members.map(society))].sort((a,b)=>a.localeCompare(b,"de"));
  const ys=[...new Set(data.members.map(m=>String(joinedYear(m)||"")).filter(Boolean))].sort().reverse();
  const sels=[["society","Gesellschaft",[["","Alle"],...societies.map(s=>[s,s])]],["entry","Eintrittsjahr",[["","Alle"],...ys.map(s=>[s,s])]],["paymentYear","Beitragsjahr",[0,1,2].map(n=>[String(year()-n),String(year()-n)])],["payment","Zahlungsstatus",[["","Alle"],["offen","Offen"],["bezahlt","Bezahlt"],["unknown","Keine Beitragsdaten"]]]];
  if(archive)sels.push(["status","Mitgliedsstatus",[["","Alle"],["ausgetreten","Ausgetreten"],["verstorben","Verstorben"],["aktiv","Wechsel zu aktiv"]]]);
  const count=node("p","","event-small"),list=node("div",undefined,"passive-member-list");count.setAttribute("role","status");
  const refresh=()=>{const result=filtered(archive);count.textContent=result.length+" "+(result.length===1?"Mitglied":"Mitglieder");filterHeading.textContent="Filter und Spalten"+([filter.society,filter.entry,filter.payment,archive&&filter.status].filter(Boolean).length?" · Filter aktiv":"");list.replaceChildren();if(!result.length)empty(list,"Keine passenden Mitglieder gefunden.");else{const head=node("div",undefined,"passive-list-head");head.append(node("span","Name"));for(let y=year();y>=year()-2;y--)head.append(node("span",String(y)));list.append(head);result.forEach(m=>list.append(memberCard(m)))}};
  q.addEventListener("input",()=>{filter.q=q.value;refresh()});
  for(const [k,l,choices] of sels){const x=field(fs,l,"filter-"+k,filter[k],{choices});x.addEventListener("change",()=>{filter[k]=x.value;refresh()})}
  filterBox.append(btn("Filter zurücksetzen",()=>{filter={q:"",society:"",entry:"",status:"",payment:"",paymentYear:String(year())};render()}));
  const choice=node("details",undefined,"passive-column-choice");choice.append(node("summary","Sichtbare Spalten einstellen"));const checks=node("div",undefined,"passive-column-settings");const current=Array.isArray(data.columns)?data.columns:defaultColumns;
  for(const [k,l] of columns){const lab=node("label",l);const input=node("input");input.type="checkbox";input.value=k;input.checked=current.includes(k);lab.prepend(input);checks.append(lab)}choice.append(checks);
  const saveColumns=btn("Spalten speichern",async()=>{if(busy)return;const g=epoch;saveColumns.disabled=true;busy=true;try{const selected=[...checks.querySelectorAll("input:checked")].map(x=>x.value);await api("passive.preferences",{columns:selected});if(!live(g))return;data.columns=selected;refresh();notice("Spalten gespeichert.")}catch(e){if(live(g))notice(e.message,true)}finally{if(live(g)){busy=false;saveColumns.disabled=false}}});
  choice.append(saveColumns);filterBox.append(choice);body.append(count,list);refresh();
  const legend=node("div",undefined,"passive-legend");for(const [symbol,label,status] of [["✓","Bezahlt","bezahlt"],["×","Offen","offen"],["?","Keine Daten","unknown"],["–","Nicht Mitglied","outside"]]){const x=node("span",undefined,"passive-legend-item");const sign=node("span",symbol,"passive-status-symbol");sign.dataset.status=status;x.append(sign,node("span",label));legend.append(x)}body.append(legend)
 }
 function memberCard(m){const card=node("article",undefined,"passive-member"),top=node("div",undefined,"passive-member-main");
  const details=node("div",undefined,"passive-member-details");details.hidden=!expanded.has(m.id);
  const n=btn(full(m),()=>{details.hidden=!details.hidden;details.hidden?expanded.delete(m.id):expanded.add(m.id);n.setAttribute("aria-expanded",String(!details.hidden))},"passive-member-name");n.setAttribute("aria-expanded",String(!details.hidden));n.setAttribute("aria-controls","passive-member-details-"+m.id);details.id="passive-member-details-"+m.id;
  const info=node("div",undefined,"passive-member-info");info.append(n);if(m.membership_status!=="passiv")info.append(node("div",statuses[m.membership_status]+" · "+ending(m),"passive-member-meta"));top.append(info);
  const preferred=Array.isArray(data.columns)?data.columns:defaultColumns;
  const preview=node("div",undefined,"passive-preview");for(const [k,l] of columns.filter(([k])=>preferred.includes(k))){const val=value(m,k);if(val==="–")continue;const part=node("span",l+": "+val);preview.append(part)}if(preview.childElementCount)info.append(preview);
  for(let y=year();y>=year()-2;y--){const d=due(m,y),outside=!d&&!possibleYear(m,y),status=d?.status||(outside?"outside":"unknown");const label=status==="bezahlt"?"Bezahlt":status==="offen"?"Offen":outside?"Kein Mitglied":"Keine Beitragsdaten";const button=btn(status==="bezahlt"?"✓":status==="offen"?"×":outside?"–":"?",()=>paymentEditor(m,y),"passive-pay-status");button.dataset.status=status;button.dataset.year=String(y);button.dataset.memberId=m.id;button.disabled=!!outside;button.title=label;button.setAttribute("aria-label",full(m)+", "+y+": "+label+(status==="offen"?", Zahlung erfassen":""));top.append(button)}card.append(top);
  const grid=node("dl",undefined,"passive-detail-grid");for(const [k,l] of columns){const cell=node("div");cell.append(node("dt",l),node("dd",value(m,k)));grid.append(cell)}
  if(m.membership_status!=="passiv"){const cell=node("div");cell.append(node("dt",m.membership_status==="verstorben"?"Sterbedatum":m.membership_status==="aktiv"?"Wechseldatum":"Austrittsdatum"),node("dd",ending(m)));grid.append(cell)}details.append(grid);
  const actions=actionRow(details);if(m.membership_status!=="aktiv")actions.append(btn("Bearbeiten",()=>editMember(m),"action"));
  const more=node("details",undefined,"passive-more");more.append(node("summary","Weitere Aktionen"));const menus=node("div",undefined,"passive-more-actions");menus.append(btn("Zahlungshistorie",()=>historyEditor(m)),btn("Dokumente",()=>documentsEditor(m)),btn("Mitgliedschaftsverlauf",()=>periodEditor(m)));
  if(m.membership_status==="passiv")menus.append(btn("Zu aktiv wechseln",()=>transferToActive(m)));
  if(m.membership_status==="aktiv")menus.append(btn("Zu passiv wechseln",()=>transferFromActive(m.linked_account_id)));
  if(account?.is_admin&&m.membership_status!=="aktiv")menus.append(btn("Fehleintrag endgültig löschen",()=>deleteMistakeEditor(m),"secondary-button danger-button"));more.append(menus);actions.append(more);card.append(details);return card
 }
 async function deleteMistakeEditor(m){
  if(!account?.is_admin)return;
  const p=editor("Fehleintrag löschen · "+full(m)),g=epoch,root=node("div");p.append(root);root.append(node("p","Löschbarkeit wird geprüft …"));
  try{
   const r=await api("passive.deleteMistakeCheck",{member_id:m.id});
   if(!live(g)||!p.contains(root))return;
   if(!r?.eligible)throw Error("Der Eintrag kann nicht gelöscht werden.");
   root.replaceChildren(node("p","Nur verwenden, wenn diese Person nie passives Mitglied war. Stammdaten, offene Sollbeiträge und die zugehörige Historie werden unwiderruflich gelöscht. Die Mitgliedsnummer wird nicht erneut vergeben."));
   const form=node("form"),lab=node("label","Ich bestätige, dass diese Person nie passives Mitglied war.","passive-field");const cb=node("input");cb.type="checkbox";cb.required=true;cb.id="passive-confirm-mistake";lab.htmlFor=cb.id;lab.prepend(cb);form.append(lab);
   const submit=node("button","Endgültig löschen","secondary-button danger-button");submit.type="submit";submit.disabled=true;
   cb.addEventListener("change",()=>submit.disabled=!cb.checked);
   actionRow(form).append(submit,btn("Abbrechen",()=>{hideEditor();render()}));root.append(form);
   form.addEventListener("submit",e=>{e.preventDefault();if(cb.checked)save(form,"deleteMistake",{member_id:m.id,confirmed:true},"Fehleintrag endgültig gelöscht.",()=>expanded.delete(m.id))});
  }catch(e){if(live(g)&&p.contains(root)){root.replaceChildren(node("p",e.message||"Löschbarkeit konnte nicht geprüft werden.","passive-status-error"));}}
 }
 function periodsOf(m){return Array.isArray(data.periods)?data.periods.filter(p=>p.member_id===m.id):[{member_id:m.id,started_on:m.passive_start_date||m.joined_date,start_year:m.passive_start_date?null:m.joined_year,start_month:m.passive_start_date?null:m.joined_month,closed:m.membership_status!=="passiv",end_reason:m.membership_status==="passiv"?null:m.membership_status,end_year:m.end_year,end_month:m.end_month,end_day:m.end_day,source:"initial",society_id:m.society_id,society_other:m.society_other}]}
 function possibleYear(m,y){return periodsOf(m).some(p=>(!periodYear(p)||periodYear(p)<=y)&&(!p.end_year||Number(p.end_year)>=y))}
 function periodEditor(m){const p=editor("Mitgliedschaftsverlauf · "+full(m)),rows=periodsOf(m).slice().reverse();
  if(!rows.length)empty(p,"Keine Mitgliedschaftszeiträume erfasst.");
  for(const ep of rows){const r=node("div",undefined,"passive-row"),info=node("div");info.append(node("strong",(periodIso(ep)?partialLabel(ep.started_on,ep.start_year,ep.start_month):"Beginn unbekannt")+" – "+(ep.closed?ending(ep):"heute")),node("p",ep.closed?(statuses[ep.end_reason]||"Beendet"):"Passiv · laufend","event-small"));r.append(info);p.append(r)}
 }
 async function transferToActive(m){const p=editor("Zu aktiv wechseln · "+full(m)),g=epoch,root=node("div");p.append(root);root.append(node("p","Konten werden geladen …"));
  try{const r=await api("passive.toActiveCandidates",{member_id:m.id});if(!live(g)||!p.contains(root))return;root.replaceChildren();
   root.append(node("p","Die passive Mitgliedschaft endet heute. Bisherige Beiträge, Dokumente und Mitgliedsnummer bleiben erhalten. Die Stammdaten werden ins aktive Profil übernommen."));
   if(!r.accounts?.length){empty(root,"Kein geeignetes aktives Konto gefunden. Ein Administrator muss zunächst im Bereich Benutzerverwaltung ein gewöhnliches aktives Mitgliedskonto mit identischem Namen anlegen. Danach hier den Wechsel abschließen.");return}
   const f=node("form");root.append(f);const g1=fields(f),a=field(g1,"Mitgliedskonto","transfer-account","",{required:true,choices:[["","Bitte Konto auswählen"],...r.accounts.map(x=>[x.id,full(x)+" · "+x.username+(x.active?"":" (deaktiviert)")])]});
   const b=node("button","Wechsel zu aktiv bestätigen","action");b.type="submit";f.append(b);f.addEventListener("submit",e=>{e.preventDefault();if(!f.reportValidity()||!confirm("Mitgliedschaft jetzt zu aktiv wechseln und Stammdaten ins ausgewählte Konto übernehmen?"))return;save(f,"toActive",{member_id:m.id,account_id:a.value,confirmed:true},"Mitgliedschaft zu aktiv gewechselt.");});
  }catch(e){if(live(g)&&p.contains(root)){root.replaceChildren();notice(e.message,true)}}
 }
 async function transferFromActive(selected=""){const p=editor("Aktives Mitglied übernehmen"),g=epoch,root=node("div");p.append(root);root.append(node("p","Konten werden geladen …"));
  try{const r=await api("passive.toPassiveCandidates");if(!live(g)||!p.contains(root))return;root.replaceChildren();
   root.append(node("p","Die passive Mitgliedschaft beginnt mit dem heutigen Wechseldatum. Das bisherige gewöhnliche Mitgliedskonto wird deaktiviert, nicht gelöscht. Vorstand, Administratoren und Konten mit weiteren Rollen sind von diesem Wechsel ausgeschlossen."));
   if(!r.accounts?.length){empty(root,"Keine geeigneten aktiven Mitgliedskonten vorhanden.");return}
   const fs=fields(root),a=field(fs,"Aktives Mitglied","transfer-from-account",selected||"",{required:true,choices:[["","Bitte Konto auswählen"],...r.accounts.map(x=>[x.id,full(x)+" · "+x.username])]});
   const preview=node("div");root.append(preview);let ticket=0;
   async function loadPreview(){const n=++ticket,aid=a.value;preview.replaceChildren();if(!aid)return;preview.append(node("p","Stammdaten werden geladen …"));
    try{const v=await api("passive.toPassivePreview",{account_id:aid});if(!live(g)||!p.contains(root)||n!==ticket)return;preview.replaceChildren();preview.append(node("h4",v.first_name+" "+v.last_name),node("p","Bisherige Anschrift: "+(v.address||"–"),"event-small"),node("p","Telefon: "+(v.phone||"–")+" · E-Mail: "+(v.email||"–"),"event-small"));
     if(v.previous)preview.append(node("p","Die vorhandene Mitgliedsnummer "+v.previous.member_number+" und die bisherige Historie werden weitergeführt."));
     const f=node("form"),gg=fields(f);preview.append(f);const old=v.previous||{},address=field(gg,"Straße und Hausnummer","transfer-address",old.address??v.address??"",{maxLength:250}),plz=field(gg,"PLZ","transfer-plz",old.postal_code||"",{maxLength:20}),city=field(gg,"Ort","transfer-city",old.city||"",{maxLength:100}),mobile=field(gg,"Mobil","transfer-mobile",old.mobile||"",{maxLength:80});
     const b=node("button","Wechsel zu passiv bestätigen","action");b.type="submit";f.append(b);f.addEventListener("submit",e=>{e.preventDefault();if(a.value!==aid||address.value.length>250||!f.reportValidity()||!confirm("Aktives Konto deaktivieren und Mitgliedschaft heute zu passiv wechseln?"))return;save(f,"toPassive",{account_id:aid,address:address.value,postal_code:plz.value,city:city.value,mobile:mobile.value,confirmed:true},"Mitgliedschaft zu passiv gewechselt.",()=>choose("members"));});
    }catch(e){if(live(g)&&p.contains(root)&&n===ticket){preview.replaceChildren();notice(e.message,true)}}
   }
   a.addEventListener("change",loadPreview);if(a.value)await loadPreview();
  }catch(e){if(live(g)&&p.contains(root)){root.replaceChildren();notice(e.message,true)}}
 }
 function editMember(m={}){const p=editor(m.id?"Mitglied bearbeiten":"Mitglied anlegen"),f=node("form");p.append(f);const g=fields(f),advanced=node("details",undefined,"passive-panel passive-member-advanced");advanced.append(node("summary","Weitere Stammdaten und Mitgliedsstatus"));f.append(advanced);const ag=fields(advanced);
  const inputs={};for(const [k,l,opts] of [
   ["first_name","Vorname",{required:true,maxLength:100}],["last_name","Nachname",{required:true,maxLength:100}],["address","Anschrift",{maxLength:250}],["postal_code","PLZ",{maxLength:20}],["city","Ort",{maxLength:100}],["birthday","Geburtstag",{type:"date",max:today()}],["phone","Telefon",{type:"tel",maxLength:80}],["mobile","Mobil",{type:"tel",maxLength:80}],["email","E-Mail",{type:"email",maxLength:254}]
  ])inputs[k]=field(["first_name","last_name","joined_date"].includes(k)?g:ag,l,k,m[k]||"",opts);
  const first=firstPassive(m),editableEntry=canEditEntry(m);
  const jP=field(g,"Eintritt als passives Mitglied – Genauigkeit","joined_precision",first.started_on?"day":first.start_month?"month":first.start_year?"year":"unknown",{choices:[["unknown","Unbekannt"],["year","Nur Jahr"],["month","Monat und Jahr"],["day","Genaues Datum"]]});
  const jY=field(g,"Eintrittsjahr","joined_year",first.start_year||"",{type:"number",min:"1900",max:String(year()),step:"1"});
  const jM=field(g,"Eintrittsmonat","joined_month",first.start_month?String(first.start_month):"",{choices:[["","Bitte wählen"],...Array.from({length:12},(_,i)=>[String(i+1),new Intl.DateTimeFormat("de-DE",{month:"long",timeZone:"UTC"}).format(new Date(Date.UTC(2020,i,1)))])]});
  const jD=field(g,"Eintritt als passives Mitglied","joined_date",first.started_on||"",{type:"date",max:today()});
  function syncJoin(){for(const [x,show] of [[jY,["year","month"].includes(jP.value)],[jM,jP.value==="month"],[jD,jP.value==="day"]]){x.parentElement.hidden=!show;x.required=show;x.disabled=!show}}
  jP.addEventListener("change",syncJoin);syncJoin();
  if(!editableEntry){for(const x of [jP,jY,jM,jD]){x.parentElement.hidden=true;x.disabled=true;x.required=false}
   const info=node("div",undefined,"passive-field");info.append(node("span","Eintritt als passives Mitglied"),node("strong",value(m,"joined_date")),node("small","Weitere Wechsel sind im Mitgliedschaftsverlauf gespeichert."));g.append(info);
  }
  const societies=data.societies.filter(s=>!s.archived||s.id===m.society_id);
  const s=field(g,"Gesellschaft","society_id",m.society_id||(m.society_other?"other":""),{choices:[["","Keine Gesellschaft"],...societies.map(s=>[s.id,s.name]),["other","Andere Gesellschaft (Freitext)"]]});
  const other=field(g,"Gesellschaft (Freitext)","society_other",m.society_other||"",{maxLength:150});
  const syncSociety=()=>{other.parentElement.hidden=s.value!=="other";other.required=s.value==="other"};s.addEventListener("change",syncSociety);syncSociety();
  const fee=field(g,"Jährlicher Mitgliedsbeitrag in €","fee",(Number(m.annual_fee_cents??2500)/100).toFixed(2),{type:"number",min:"0.01",max:"1000000",step:"0.01",required:true});
  const st=field(ag,"Mitgliedsstatus","membership_status",m.membership_status||"passiv",{choices:Object.entries(statuses).filter(([k])=>k!=="aktiv")});
  const precision=field(ag,"Genauigkeit des Austritts- oder Sterbedatums","precision",m.end_day?"day":m.end_month?"month":m.end_year?"year":"unknown",{choices:[["unknown","Unbekannt"],["year","Nur Jahr"],["month","Monat und Jahr"],["day","Genaues Datum"]]});
  const eY=field(ag,"Jahr","end_year",m.end_year||"",{type:"number",min:"1900",max:String(year()),step:"1"});
  const eM=field(ag,"Monat","end_month",m.end_month?String(m.end_month):"",{choices:[["","Bitte wählen"],...Array.from({length:12},(_,i)=>[String(i+1),new Intl.DateTimeFormat("de-DE",{month:"long",timeZone:"UTC"}).format(new Date(Date.UTC(2020,i,1)))])]});
  const eD=field(ag,"Genaues Datum","end_date",m.end_day?[m.end_year,String(m.end_month).padStart(2,"0"),String(m.end_day).padStart(2,"0")].join("-"):"",{type:"date",max:today()});
  function syncStatus(){const archived=st.value!=="passiv";precision.parentElement.hidden=!archived;eY.parentElement.hidden=!archived||!["year","month"].includes(precision.value);eM.parentElement.hidden=!archived||precision.value!=="month";eD.parentElement.hidden=!archived||precision.value!=="day";for(const x of [eY,eM,eD]){x.required=!x.parentElement.hidden;x.disabled=x.parentElement.hidden}}
  st.addEventListener("change",syncStatus);precision.addEventListener("change",syncStatus);syncStatus();
  const notes=field(ag,"Bemerkungen","notes",m.notes||"",{type:"textarea",maxLength:4000});
  f.addEventListener("invalid",e=>{if(advanced.contains(e.target))advanced.open=true},true);
  const submit=node("button","Speichern","action");submit.type="submit";actionRow(f).append(submit,btn("Abbrechen",()=>{if(!busy){hideEditor();render()}}));
  f.addEventListener("submit",e=>{e.preventDefault();const p={id:m.id||null,society_id:s.value==="other"?"":s.value,society_other:s.value==="other"?other.value.trim():"",annual_fee_cents:Math.round(Number(fee.value)*100),membership_status:st.value,notes:notes.value};
   for(const [k,v] of Object.entries(inputs))p[k]=v.value.trim();
   const d=jP.value==="day"?jD.value:null,y=["year","month"].includes(jP.value)?Number(jY.value):null,mo=jP.value==="month"?Number(jM.value):null;
   if(editableEntry&&(!m.id||partialIso(d,y,mo)!==joinedIso(m))){p.joined_date=d;p.joined_year=y;p.joined_month=mo;p.passive_start_date=null}
   else{p.joined_date=m.joined_date??null;p.joined_year=m.joined_year??null;p.joined_month=m.joined_month??null}
   if(st.value!=="passiv"&&precision.value==="day"){[p.end_year,p.end_month,p.end_day]=eD.value.split("-").map(Number)}else if(st.value!=="passiv"&&["year","month"].includes(precision.value)){p.end_year=Number(eY.value);if(precision.value==="month")p.end_month=Number(eM.value)}
   save(f,"saveMember",p,"Mitglied gespeichert.");});
 }
 async function documentsEditor(m){
  const p=editor("Dokumente · "+full(m)),g=epoch,content=node("div");p.append(content);
  const showing=()=>live(g)&&p.contains(content);
  async function refresh(){
   content.replaceChildren(node("p","Dokumente werden geladen …"));
   try{
    const r=await api("passive.documentList",{member_id:m.id});if(!showing())return;
    if(!Array.isArray(r.documents))throw Error("Ungültige Serverantwort.");
    content.replaceChildren();
    if(!r.documents.length)empty(content,"Noch keine Dokumente hinterlegt.");
    for(const d of r.documents){
     const row=node("div",undefined,"passive-row"),info=node("div");info.append(node("strong",d.name),node("div",Math.ceil(d.size_bytes/1024)+" KB · "+new Date(d.created_at).toLocaleDateString("de-DE")+(d.state==="pending"?" · Upload nicht abgeschlossen":""),"event-small"));row.append(info);
     const actions=actionRow(row);
     if(d.state==="ready")actions.append(btn("Herunterladen",()=>run(async()=>{
      const f=await api("passive.documentDownload",{file_id:d.id});if(!showing())return;
      const link=new globalThis.URL(f.url);if(link.origin!==new globalThis.URL(URL).origin||link.protocol!=="https:"||!link.pathname.startsWith("/storage/v1/object/sign/rfe-passive-documents/"))throw Error("Ungültiger Download-Link.");
      const a=node("a");a.href=link.href;a.download=d.name;a.rel="noopener noreferrer";document.body.append(a);a.click();a.remove();
     })));
     actions.append(btn(d.state==="deleting"?"Löschung abschließen":"Entfernen",()=>{
      if(!confirm("Dokument endgültig löschen: "+d.name+"?"))return;
      run(async()=>{await api("passive.documentRemove",{file_id:d.id,confirmed:true});if(showing()){await refresh();notice("Dokument entfernt.")}});
     }));content.append(row);
    }
    const form=node("form");form.append(node("h4","Dokument hinzufügen"),node("p","PDF, JPG, PNG oder WebP · maximal 5 MB je Datei","event-small"));
    const label=node("label","Datei auswählen","passive-field");const file=node("input");file.type="file";file.accept=".pdf,.jpg,.jpeg,.png,.webp";file.required=true;label.append(file);form.append(label);
    const upload=node("button","Hochladen","action");upload.type="submit";form.append(upload);content.append(form);
    form.addEventListener("submit",e=>{e.preventDefault();const f=file.files[0];if(!f)return;
     run(async()=>{
      if(!f.size||f.size>5*1024*1024)throw Error("Datei darf maximal 5 MB groß sein.");
      const ext=f.name.split(".").pop().toLowerCase(),mime={pdf:"application/pdf",jpg:"image/jpeg",jpeg:"image/jpeg",png:"image/png",webp:"image/webp"}[ext];
      if(!mime||f.type&&f.type!==mime)throw Error("Bitte PDF, JPG, PNG oder WebP verwenden.");
      const bytes=new Uint8Array(await f.arrayBuffer());let binary="";for(let i=0;i<bytes.length;i+=32768)binary+=String.fromCharCode(...bytes.subarray(i,i+32768));
      if(!showing())return;await api("passive.documentUpload",{member_id:m.id,name:f.name,mime,content:btoa(binary)});
      if(showing()){await refresh();notice("Dokument hochgeladen.")}
     })
    });
   }catch(e){if(showing()){content.replaceChildren();notice(e.message,true);content.append(btn("Erneut laden",refresh))}}
  }
  async function run(fn){if(busy||!showing())return;busy=true;notice();const control=[...content.querySelectorAll("button,input")];control.forEach(x=>x.disabled=true);
   try{await fn()}catch(e){if(showing())notice(e.message||"Dokumentaktion fehlgeschlagen.",true)}finally{if(live(g)){busy=false;control.forEach(x=>x.disabled=false)}}
  }
  await refresh();
 }
 async function historyEditor(m){const p=editor("Zahlungshistorie · "+full(m)),g=epoch;const content=node("div");p.append(content);content.append(node("p","Zahlungen werden geladen …"));
  try{const r=await api("passive.history",{id:m.id});if(!live(g)||!p.contains(content))return;content.replaceChildren();
   const dues=data.dues.filter(x=>x.member_id===m.id).sort((a,b)=>b.year-a.year);
   if(!dues.length)empty(content,"Noch keine Beitragsjahre erfasst.");
   for(const d of dues){const row=node("div",undefined,"passive-row"),part=node("div");part.append(node("strong",String(d.year)+" · "+(d.status==="bezahlt"?"Bezahlt":"Offen")),node("div",eur(d.paid_cents)+" / "+eur(d.due_cents)+" · Spenden "+eur(d.donation_cents),"event-small"));row.append(part,btn("Öffnen",()=>paymentEditor(m,d.year)));content.append(row)}
   const more=node("div",undefined,"passive-panel");more.append(node("h3","Historisches Beitragsjahr"));const ff=node("form");more.append(ff);const gg=fields(ff),y=field(gg,"Beitragsjahr","historic-year",String(year()-1),{type:"number",min:"1900",max:String(year()),required:true,step:"1"});
   const b=node("button","Beitragsjahr öffnen","secondary-button");b.type="submit";ff.append(b);ff.addEventListener("submit",e=>{e.preventDefault();paymentEditor(m,Number(y.value))});content.append(more);
   const audit=node("details",undefined,"passive-panel");audit.append(node("summary","Änderungsprotokoll ("+(r.audit||[]).length+")"));for(const h of (r.audit||[])){const row=node("div",undefined,"passive-row");row.append(node("span",new Date(h.occurred_at).toLocaleString("de-DE")),node("strong",({create:"Erfasst",update:"Geändert",void:"Storniert",toActive:"Wechsel zu aktiv",toPassive:"Wechsel zu passiv"}[h.operation]||h.operation)+" · "+({member:"Mitglied",due:"Beitrag",payment:"Zahlung",document:"Dokument"}[h.entity]||h.entity)));audit.append(row)}content.append(audit)
  }catch(e){if(live(g)&&p.contains(content)){content.replaceChildren();notice(e.message,true)}}
 }
 async function paymentEditor(m,y,payment=null){const d=due(m,y),p=editor(full(m)+" · "+y,true),stamp=epoch;
  if(!d&&!possibleYear(m,y)){empty(p,"Für dieses Jahr ist keine passive Mitgliedschaft belegt.");return}if(!d){p.append(node("p","Für dieses Jahr sind keine Beitragsdaten vorhanden. Es wird nicht automatisch als offen gewertet.","event-small"));const f=node("form");p.append(f);const g=fields(f);const amount=field(g,"Jahresbeitrag in €","historic-amount",(Number(m.annual_fee_cents||2500)/100).toFixed(2),{type:"number",min:"0.01",max:"1000000",step:"0.01",required:true});const b=node("button","Beitragsjahr anlegen","action");b.type="submit";f.append(b);f.addEventListener("submit",e=>{e.preventDefault();save(f,"saveDue",{member_id:m.id,year:y,due_cents:Math.round(Number(amount.value)*100)},"Beitragsjahr angelegt.",()=>paymentEditor(m,y))});return}
  const balance=node("p","Jahresbeitrag: "+eur(d.due_cents)+" · Offen: "+eur(Math.max(0,d.due_cents-d.paid_cents)),"passive-payment-balance");p.append(balance);
  const f=node("form");p.append(f);f.append(node("h4",payment?"Zahlung korrigieren":"Zahlung erfassen"));const g=fields(f);
  const def=payment?Number(payment.contribution_cents)+Number(payment.donation_cents):Math.max(0,d.due_cents-d.paid_cents);
  const amount=field(g,"Zahlungsbetrag in €","payment-amount",def?(def/100).toFixed(2):"",{type:"number",min:"0.01",max:"1000000",step:"0.01",required:true});
  const paid=field(g,"Zahlungsdatum","paid_on",payment?payment.paid_on||"":today(),{type:"date",max:today()});
  const method=field(g,"Zahlungsart","method",payment?.method||"",{choices:[["","Nicht angegeben"],["Überweisung","Überweisung"],["Bar","Bar"],["Lastschrift","Lastschrift"],["Sonstiges","Sonstiges"]]});if(payment?.method&&!Array.from(method.options).some(o=>o.value===payment.method)){const o=node("option",payment.method);o.value=payment.method;method.append(o);method.value=payment.method}
  const optional=node("details",undefined,"passive-panel passive-payment-note");optional.append(node("summary","Bemerkung (optional)"));optional.open=!!payment?.notes;f.append(optional);const notes=field(optional,"Bemerkung","payment-notes",payment?.notes||"",{type:"textarea",maxLength:1000});const split=node("p","","event-small");
  const applySplit=()=>{const remaining=Math.max(0,d.due_cents-d.paid_cents+(payment&&!payment.voided?Number(payment.contribution_cents):0)),n=Math.round(Number(amount.value||0)*100);split.textContent="Mitgliedsbeitrag: "+eur(Math.min(remaining,n))+" · Spende: "+eur(Math.max(0,n-remaining))};amount.addEventListener("input",applySplit);applySplit();f.append(split);
  const b=node("button",payment?"Korrektur speichern":"Zahlung speichern","action");b.type="submit";actionRow(f).append(b);
  f.addEventListener("submit",e=>{e.preventDefault();save(f,"savePayment",{id:payment?.id||null,member_id:m.id,year:y,amount_cents:Math.round(Number(amount.value)*100),paid_on:paid.value,method:method.value,notes:notes.value},"Zahlung gespeichert.")});
  const history=node("details",undefined,"passive-panel passive-payment-history");history.append(node("summary","Bisherige Zahlungen"));history.open=!!payment||d.status==="bezahlt";const list=node("div");history.append(list);p.append(history);
  try{const r=await api("passive.history",{id:m.id});if(!live(stamp)||!p.contains(list))return;const rows=(r.payments||[]).filter(x=>Number(x.year)===Number(y));
   if(!rows.length)empty(list,"Keine Zahlungen erfasst.");
   for(const pay of rows){const row=node("div",undefined,"passive-payment-entry");row.append(node("strong",eur(Number(pay.contribution_cents)+Number(pay.donation_cents))+(pay.voided?" · Storniert":"")),node("p",date(pay.paid_on)+" · "+(pay.method||"Unbekannt")+" · Beitrag "+eur(pay.contribution_cents)+" · Spende "+eur(pay.donation_cents),"event-small"));if(pay.notes)row.append(node("p",pay.notes));if(!pay.voided){const a=actionRow(row);a.append(btn("Korrigieren",()=>paymentEditor(m,y,pay)));const cf=node("form");const voidButton=node("button","Stornieren","secondary-button");voidButton.type="submit";cf.append(voidButton);cf.addEventListener("submit",e=>{e.preventDefault();if(confirm("Zahlung stornieren? Der Eintrag bleibt im Änderungsprotokoll."))save(cf,"voidPayment",{id:pay.id,member_id:m.id,year:y},"Zahlung storniert.",()=>paymentEditor(m,y))});a.append(cf)}list.append(row)}
  }catch(e){if(live(stamp)&&p.contains(list))notice(e.message,true)}
 }
 function birthdays(body){const ms=data.members.filter(m=>m.membership_status==="passiv"&&m.birthday).sort((a,b)=>a.birthday.slice(5).localeCompare(b.birthday.slice(5)));
  const y=year();body.append(node("h3","Geburtstage "+y));if(!ms.length)empty(body,"Keine Geburtstage hinterlegt.");
  for(const m of ms){const age=y-Number(m.birthday.slice(0,4)),row=node("div",undefined,"passive-row"),v=node("div");v.append(node("strong",full(m)),node("p",date(m.birthday).slice(0,6)+" · "+age+" Jahre"+(age>0&&age%10===0?" · Runder Geburtstag":""),"event-small"));row.append(v,btn("Bearbeiten",()=>editMember(m)));body.append(row)}
 }
 function allYears(){
  const observed=[year(),...data.dues.map(d=>Number(d.year)),...data.members.flatMap(m=>periodsOf(m).flatMap(p=>[periodYear(p),Number(p.end_year)||null]))].filter(y=>y>=1900&&y<=year());
  const first=Math.min(...observed);return Array.from({length:year()-first+1},(_,i)=>year()-i)
 }
 function yearStatistics(y){
  const cutoff=y===year()?today():y+"-12-31",counts=new Map(),members=new Set(),uncertain=new Set();let entries=0,departures=0,deaths=0,transfers=0,returns=0;
  for(const m of data.members){
   const ps=periodsOf(m);let best=null,possible=false;
   for(const p of ps){
    const sy=periodYear(p),ey=Number(p.end_year)||null;
    if(sy===y){entries++;if(p.source!=="initial")returns++}
    if(ey===y){if(p.end_reason==="ausgetreten")departures++;else if(p.end_reason==="verstorben")deaths++;else if(p.end_reason==="aktiv")transfers++}
    if(periodIso(p)&&periodIso(p)>cutoff||ey&&ey<y)continue;
    if(p.closed){
     if(ey===y){
      // For historical years even a year-only end date is known to be on/before Dec 31.
      continue;
     }
     if(!ey){possible=true;continue}
    }
    if(!periodYear(p)&&y!==year()){possible=true;continue}
    if(!p.closed&&y===year()&&m.membership_status!=="passiv"){possible=true;continue}
    if(!best||Number(p.episode_number||0)>Number(best.episode_number||0))best=p;
   }
   if(y===year()&&m.membership_status!=="passiv")continue;
   if(best){
    members.add(m.id);
    const assignments=(data.period_societies||[]).filter(s=>s.period_id===best.id&&s.effective_on<=cutoff).sort((a,b)=>b.effective_on.localeCompare(a.effective_on));
    const a=assignments[0]||best,k=data.societies.find(s=>s.id===a.society_id)?.name||a.society_other||"Keine Gesellschaft";
    counts.set(k,(counts.get(k)||0)+1)
   }else if(possible)uncertain.add(m.id);
  }
  return {...totals(y),bestand:members.size,uncertain:uncertain.size,entries,departures,deaths,transfers,returns,counts:[...counts].sort((a,b)=>a[0].localeCompare(b[0],"de"))}
 }
 function statistics(body){
  const yrs=allYears(),g=fields(body),s=field(g,"Jahr","stats-year",String(statsYear),{choices:yrs.map(y=>[String(y),String(y)])});s.addEventListener("change",()=>{statsYear=Number(s.value);render()});
  actionRow(body).append(btn("Jahresstatistik exportieren",()=>exportStats(statsYear)));
  const v=yearStatistics(statsYear);
  summary(body,[["Mitgliederbestand"+(statsYear===year()?" heute":" zum 31.12."),v.bestand],["Zeitlich unklar",v.uncertain],["Eintritte in passiv",v.entries],["Davon Wechsel / Reaktivierungen",v.returns],["Austritte",v.departures],["Sterbefälle",v.deaths],["Wechsel zu aktiv",v.transfers],["Beitragseinnahmen",eur(v.receipts)],["Offene Beiträge",eur(v.open)],["Spenden",eur(v.donations)]]);
  body.append(node("p","Grundlage: erfasste passive Mitgliedschaftsphasen. Unklare Zeiträume sind nicht im bekannten Bestand enthalten. Beiträge und Spenden zählen zum zugeordneten Beitragsjahr; nicht erfasste Beiträge gelten nicht als offen.","event-small"));
  const p=node("div",undefined,"passive-panel");p.append(node("h3","Passive Mitglieder nach Gesellschaft · "+statsYear));
  if(!v.counts.length)empty(p,"Kein belegter Mitgliederbestand.");for(const [k,n] of v.counts){const r=node("div",undefined,"passive-row");r.append(node("span",k),node("strong",String(n)));p.append(r)}
  p.append(node("p","Bei erstmalig importierten Mitgliedern gilt die erfasste Gesellschaft als Ausgangszuordnung; frühere Wechsel sind nur soweit dokumentiert sichtbar.","event-small"));body.append(p);
  const c=node("div",undefined,"passive-panel");c.append(node("h3","Jährliche Mitgliederentwicklung"));
  const series=yrs.slice().reverse().map(y=>({y,...yearStatistics(y)})),max=Math.max(1,...series.map(v=>v.bestand+v.uncertain));
  const graph=node("div",undefined,"passive-growth");
  // Show every year, including gaps; textual labels and legend give a non-color alternative.
  for(const v of series){const row=node("div",undefined,"passive-growth-row"),bar=node("div",undefined,"passive-growth-bar"),known=node("div",undefined,"passive-growth-known"),unknown=node("div",undefined,"passive-growth-unknown");known.style.width=(100*v.bestand/max)+"%";unknown.style.width=(100*v.uncertain/max)+"%";bar.append(known,unknown);bar.setAttribute("aria-hidden","true");row.append(node("strong",String(v.y)),bar,node("span",v.bestand+" bekannt"+(v.uncertain?" · "+v.uncertain+" unklar":"")));graph.append(row)}
  c.append(graph,node("p","Balken: blau = bekannter Bestand, schraffiert = zeitlich unklar. Das laufende Jahr zeigt den heutigen Stand.","event-small"));body.append(c);
 }
 function societies(body){actionRow(body).append(btn("+ Gesellschaft anlegen",()=>societyEditor(),"action"));if(!data.societies.length)empty(body,"Keine Gesellschaften angelegt.");for(const s of [...data.societies].sort((a,b)=>a.name.localeCompare(b.name,"de"))){const r=node("div",undefined,"passive-row");r.append(node("strong",s.name+(s.archived?" · Archiviert":"")),btn("Bearbeiten",()=>societyEditor(s)));body.append(r)}}
 function societyEditor(s={}){const p=editor(s.id?"Gesellschaft bearbeiten":"Gesellschaft anlegen"),f=node("form");p.append(f);const g=fields(f),name=field(g,"Name der Gesellschaft","society-name",s.name||"",{required:true,maxLength:150});const a=field(g,"Status","society-status",s.archived?"true":"false",{choices:[["false","Aktiv"],["true","Archiviert"]]});const b=node("button","Speichern","action");b.type="submit";f.append(b);f.addEventListener("submit",e=>{e.preventDefault();save(f,"saveSociety",{id:s.id||null,name:name.value.trim(),archived:a.value==="true"},"Gesellschaft gespeichert.")})}
 function fileArea(body){
  const panel=node("div",undefined,"passive-panel");panel.append(node("h3","Excel-Import"),node("p","Stammdaten und historische Beitragsdaten aus einer XLSX-Datei übernehmen.","event-small"));actionRow(panel).append(btn("Excel-Import starten",importEditor,"action"),btn("Excel-Importvorlage",async()=>{if(busy)return;const g=epoch;busy=true;try{const blob=await rfePassiveFiles.xlsx([{name:"Mitglieder",rows:[["Vorname","Nachname","Anschrift","PLZ","Ort","Geburtstag","Telefon","Mobil","E-Mail","Eintritt Ges.","Gesellschaft","Jahresbeitrag (€)",year()+" Status",(year()-1)+" Status",(year()-2)+" Status"]]},{name:"Beiträge",rows:[["Mitgliedsnummer","Vorname","Nachname","Beitragsjahr","Sollbetrag (€)","Beitragszahlung (€)","Spende (€)","Zahlungsstatus","Zahlungsdatum","Zahlungsart"]]}]);if(live(g))rfePassiveFiles.download(blob,"RFE-Importvorlage.xlsx")}catch(e){if(live(g))notice(e.message,true)}finally{if(live(g))busy=false}}));body.append(panel);
  const x=node("div",undefined,"passive-panel");x.append(node("h3","Mitglieder exportieren"),node("p","Alle Mitglieder einschließlich archivierter Einträge oder eine aktuell gefilterte Auswahl exportieren. Historische Beitragsübersichten sind im Excel-Export enthalten.","event-small"));actionRow(x).append(btn("Alle Mitglieder exportieren",()=>exportEditor([...data.members],"Alle Mitglieder"),"action"),btn("Mitgliederliste filtern",()=>choose("members")),btn("Archiv filtern",()=>choose("archive")));body.append(x);
 }
 function importEditor(){
  const p=editor("Excel-Import"),root=node("div");p.append(root);const g=epoch,ctx={get data(){return data},canEditEntry,joinedIso,live:()=>live(g)&&p.contains(root)&&!p.hidden,notice,lock:()=>{if(busy||!live(g))return false;busy=true;return true},unlock:()=>{if(live(g))busy=false},write:payload=>api("passive.importRow",payload),reload:load};rfePassiveImport.start(root,ctx)
 }
 const exportColumns=[["member_number","Mitgliedsnummer"],["first_name","Vorname"],["last_name","Nachname"],...columns.filter(([k])=>k!=="member_number"),["end","Austritts-/Sterbe-/Wechseldatum"]];
 function exportValue(m,k){if(k==="joined_date")return joinedIso(m);if(k==="end")return m.membership_status==="passiv"?"":m.end_year?[m.end_year,m.end_month?String(m.end_month).padStart(2,"0"):null,m.end_day?String(m.end_day).padStart(2,"0"):null].filter(Boolean).join("-"):"";if(k==="society")return society(m)==="–"?"":society(m);if(k==="annual_fee_cents")return Number(m[k]||0)/100;if(k==="membership_status")return statuses[m[k]]||"";return m[k]??""}
 function exportMembers(rows){
  const ids=new Set(rows.map(m=>m.id)),lookup=new Map(rows.map(m=>[m.id,m])),years=[year(),year()-1,year()-2];
  return [{name:"Mitglieder",rows:[[...exportColumns.map(([k,l])=>k==="annual_fee_cents"?"Jahresbeitrag (€)":l),...years.map(y=>y+" Status")],...rows.map(m=>[...exportColumns.map(([k])=>exportValue(m,k)),...years.map(y=>due(m,y)?.status==="bezahlt"?"Bezahlt":due(m,y)?.status==="offen"?"Offen":"")])]},
  {name:"Beiträge",rows:[["Mitgliedsnummer","Vorname","Nachname","Beitragsjahr","Sollbetrag (€)","Beitragszahlung (€)","Spende (€)","Zahlungsstatus"],...data.dues.filter(d=>ids.has(d.member_id)).sort((a,b)=>a.year-b.year).map(d=>{const m=lookup.get(d.member_id);return [m.member_number,m.first_name,m.last_name,d.year,d.due_cents/100,d.paid_cents/100,d.donation_cents/100,d.status==="bezahlt"?"Bezahlt":"Offen"]})]}, {name:"Mitgliedschaftsverlauf",rows:[["Mitgliedsnummer","Vorname","Nachname","Beginn","Ende","Grund"],...rows.flatMap(m=>periodsOf(m).map(p=>[m.member_number,m.first_name,m.last_name,periodIso(p),p.closed?ending(p):"",p.closed?statuses[p.end_reason]:"Passiv"]))]}]
 }
 function memberBlocks(rows){return rows.map(m=>({title:"Nr. "+m.member_number+" · "+full(m),lines:[...exportColumns.filter(([k])=>!["member_number","first_name","last_name"].includes(k)).map(([k,l])=>l+": "+(k==="annual_fee_cents"?eur(m[k]):k==="end"?ending(m):value(m,k))).filter(l=>!l.endsWith("–")&&!l.endsWith("Unbekannt")), ...[year(),year()-1,year()-2].map(y=>{const d=due(m,y);return y+": "+(d?d.status+" · "+eur(d.paid_cents)+" / "+eur(d.due_cents)+" · Spende "+eur(d.donation_cents):"Keine Beitragsdaten")})]}))}
 function exportEditor(rows,label){const p=editor("Mitglieder exportieren");rows=[...rows].sort((a,b)=>a.last_name.localeCompare(b.last_name,"de")||a.first_name.localeCompare(b.first_name,"de"));p.append(node("p",label+" · "+rows.length+" Datensätze"),node("p","Die Dateien enthalten personenbezogene Daten und sind vertraulich zu behandeln. Excel enthält alle erfassten Beitragsjahre, PDF die letzten drei.","event-small"));const actions=actionRow(p);actions.append(btn("Excel (.xlsx) herunterladen",()=>fileDownload(async()=>rfePassiveFiles.xlsx(exportMembers(rows)),"RFE-Passive-Mitglieder.xlsx"),"action"),btn("PDF herunterladen",()=>fileDownload(()=>rfePassiveFiles.pdf("RFE – Passive Mitglieder",memberBlocks(rows)),"RFE-Passive-Mitglieder.pdf")))}
 async function fileDownload(make,name){if(busy)return;const g=epoch;busy=true;try{const blob=await make();if(live(g)){rfePassiveFiles.download(blob,name);notice("Export erstellt.")}}catch(e){if(live(g))notice(e.message,true)}finally{if(live(g))busy=false}}
 function exportStats(y){
  const p=editor("Jahresstatistik "+y+" exportieren"),v=yearStatistics(y),rows=[["Kennzahl","Wert"],["Beitragsjahr",y],["Bekannter Mitgliederbestand",v.bestand],["Zeitlich unklar",v.uncertain],["Eintritte in passiv",v.entries],["Davon Wechsel / Reaktivierungen",v.returns],["Austritte",v.departures],["Sterbefälle",v.deaths],["Wechsel zu aktiv",v.transfers],["Erfasste Beitragskonten",v.count],["Beitragseinnahmen (€)",v.receipts/100],["Offene Beiträge (€)",v.open/100],["Spenden (€)",v.donations/100]];
  const societyRows=[["Gesellschaft","Bekannter Bestand"],...v.counts],growth=[["Jahr","Bekannter Bestand","Zeitlich unklar"],...allYears().slice().reverse().map(yr=>{const a=yearStatistics(yr);return [yr,a.bestand,a.uncertain]})],note="Aktuelles Jahr: heutiger Stand, Vorjahre: Stichtag 31.12. Unklare Zeiträume nicht im bekannten Bestand. Historische Gesellschaften nur soweit dokumentiert.";
  p.append(node("p",note,"event-small"));actionRow(p).append(btn("Excel (.xlsx) herunterladen",()=>fileDownload(()=>rfePassiveFiles.xlsx([{name:"Jahresstatistik",rows:[...rows,["Datengrundlage",note]]},{name:"Gesellschaften",rows:societyRows},{name:"Mitgliederentwicklung",rows:growth}]),"RFE-Jahresstatistik-"+y+".xlsx"),"action"),btn("PDF herunterladen",()=>fileDownload(()=>rfePassiveFiles.pdf("RFE – Jahresstatistik "+y,[{title:"Jahresübersicht",lines:rows.slice(2).map(([k,v])=>k+": "+v)},{title:"Gesellschaften",lines:societyRows.slice(1).map(([k,v])=>k+": "+v)},{title:"Mitgliederentwicklung",lines:growth.slice(1).map(([k,v,u])=>k+": "+v+" bekannt, "+u+" unklar")},{title:"Datengrundlage",lines:[note]}]),"RFE-Jahresstatistik-"+y+".pdf")))
 }
 el("passive-refresh").addEventListener("click",()=>{if(!opened||busy)return;hideEditor();load()});
 window.rfePassive={start(a){close();account=a},open(){if(!allowed(account))return;close();opened=true;tab="members";filter={q:"",society:"",entry:"",status:"",payment:"",paymentYear:String(year())};statsYear=year();load()},close,stop(){close();account=null}};
})();
