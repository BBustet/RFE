/* RFE planning extensions: service-role API enforces all permissions. */
(()=>{
"use strict";
const el=id=>document.getElementById(id);
const n=(tag,text,cls)=>{const a=document.createElement(tag);if(text!==undefined)a.textContent=text;if(cls)a.className=cls;return a};
const b=(text,fn,cls="secondary-button")=>{const a=n("button",text,cls);a.type="button";a.addEventListener("click",fn);return a};
const types=["Fanfare","kleines Horn","großes Horn","Lanze","Marschtrommel","Snare","Trompete","Posaune"];
const kinds={probe:"Proben",auftritt:"Auftritte",veranstaltung:"Veranstaltungen",sonstiges:"Sonstige Termine"};
const answers={yes:"Zusage",maybe:"Vielleicht",no:"Absage",open:"Offen"};
const months=["Jan","Feb","Mär","Apr","Mai","Jun","Jul","Aug","Sep","Okt","Nov","Dez"];
let account=null,epoch=0,templateEpoch=0,yearEpoch=0,templates=[],pending=[],applied=null,deadlineManual=false,endManual=false,templateBusy=false,yearBusy=false,yearData=null;
const fieldMap={"event-title-input":"title","event-type":"kind","event-start":"starts","event-end":"ends","event-meeting":"meeting_place","event-meeting-time":"meeting_time","event-venue":"venue","event-dress":"dress","event-details":"details"};
const value=id=>el(id).value;
const time=v=>(v||"").slice(0,5);
const addDays=(date,delta)=>{if(!date)return "";const d=new Date(date+"T00:00:00Z");if(!Number.isFinite(d.getTime()))return "";d.setUTCDate(d.getUTCDate()+delta);return d.toISOString().slice(0,10)};
const dateDiff=(a,b)=>Math.round((Date.parse(b+"T00:00:00Z")-Date.parse(a+"T00:00:00Z"))/86400000);
function templateMessage(s,error=false){el("template-status").textContent=s;el("template-status").classList.toggle("planning-error",error)}
function updateRelative(){if(!applied)return;const d=value("event-date"),all=el("event-all-day").checked;if(!d)return;
 if(!deadlineManual){const deadline=addDays(d,-Number(applied.deadline_days)),start=all?"00:00":value("event-start")||"00:00";el("event-deadline").value=deadline+"T"+start}
 if(!endManual)el("event-end-date").value=applied.duration_days===null||applied.duration_days===undefined?"":addDays(d,Number(applied.duration_days));
 el("event-end-date").dispatchEvent(new Event("change"));
}
for(const id of ["event-date","event-start","event-all-day"])el(id).addEventListener("change",updateRelative);
el("event-deadline").addEventListener("input",()=>deadlineManual=true);
el("event-end-date").addEventListener("input",()=>endManual=true);
function templateSelect(chosen=""){
 const select=el("template-select");select.replaceChildren();let op=n("option","Vorlage auswählen");op.value="";select.append(op);
 for(const t of templates){op=n("option",t.name);op.value=t.id;select.append(op)}select.value=chosen;el("template-apply").disabled=!select.value;el("template-update").disabled=!select.value;el("template-delete").disabled=!select.value;
}
async function loadTemplates(chosen=""){const st=epoch,te=templateEpoch;try{const d=await api("planning.templates");if(st!==epoch||te!==templateEpoch||!account)return;templates=d.templates||[];el("template-admin").hidden=!d.can_edit;templateSelect(chosen);templateMessage(templates.length?"":"Noch keine Terminvorlagen vorhanden.")}catch(e){if(st===epoch&&te===templateEpoch)templateMessage(e.message,true)}}
function openTemplates(editing){templateEpoch++;templates=[];applied=null;deadlineManual=endManual=false;el("template-panel").hidden=!!editing;el("template-admin").hidden=true;el("template-name").value="";el("template-days").value="7";templateSelect();templateMessage("");if(!editing&&account)loadTemplates()}
function closeTemplates(){templateEpoch++;templates=[];applied=null;templateSelect();el("template-admin").hidden=true;templateMessage("")}
el("template-select").addEventListener("change",()=>{const t=templates.find(x=>x.id===value("template-select"));el("template-apply").disabled=!t;el("template-update").disabled=!t;el("template-delete").disabled=!t;});
el("template-apply").addEventListener("click",()=>{
 const t=templates.find(x=>x.id===value("template-select"));if(!t)return;
 const f=t.fields;applied=f;deadlineManual=endManual=false;
 for(const [id,key] of Object.entries(fieldMap))el(id).value=["starts","ends","meeting_time"].includes(key)?time(f[key]):f[key]??"";
 el("event-all-day").checked=!!f.all_day;
 el("event-form").querySelectorAll('[name="event-groups"]').forEach(x=>x.checked=(f.groups||[]).includes(x.value));
 el("template-name").value=t.name;el("template-days").value=String(f.deadline_days);
 el("event-all-day").dispatchEvent(new Event("change"));updateRelative();templateMessage("Vorlage übernommen. Datum und alle Angaben können angepasst werden.");
});
function templatePayload(id){
 const title=value("event-title-input").trim(),name=value("template-name").trim(),days=value("template-days"),all=el("event-all-day").checked;
 if(!name||!title||days===""||!Number.isInteger(Number(days))||Number(days)<0||Number(days)>365)throw Error("Bitte Vorlagenname, Termintitel und Rückmeldefrist in Tagen eingeben.");
 if(!all&&!value("event-start"))throw Error("Bitte Beginn oder ganztägig auswählen.");
 const groups=[...el("event-form").querySelectorAll('[name="event-groups"]:checked')].map(x=>x.value);if(!groups.length)throw Error("Bitte mindestens eine Benutzergruppe wählen.");
 let duration=null;if(value("event-end-date")){if(!value("event-date"))throw Error("Für mehrtägige Vorlagen bitte ein Beginndatum wählen.");duration=dateDiff(value("event-date"),value("event-end-date"));if(duration<0||duration>365)throw Error("Ungültiges Enddatum.")}
 const f={all_day:all,groups,duration_days:duration,deadline_days:Number(days)};for(const [id,key] of Object.entries(fieldMap))f[key]=value(id);
 return {id:id||"",name,fields:f};
}
async function saveTemplate(update){
 if(templateBusy||!account?.is_admin)return;const st=epoch,te=templateEpoch;templateBusy=true;
 try{const id=update?value("template-select"):"";if(update&&!id)throw Error("Bitte eine Vorlage auswählen.");if(update&&!confirm("Ausgewählte Vorlage mit diesen Angaben aktualisieren?"))return;
 const result=await api("planning.templateSave",templatePayload(id));if(st!==epoch||te!==templateEpoch)return;await loadTemplates(result.id);if(st===epoch&&te===templateEpoch)templateMessage("Vorlage gespeichert. Es wurde kein Termin angelegt.");
 }catch(e){if(st===epoch&&te===templateEpoch)templateMessage(e.message,true)}finally{templateBusy=false}
}
el("template-save").addEventListener("click",()=>saveTemplate(false));el("template-update").addEventListener("click",()=>saveTemplate(true));
el("template-delete").addEventListener("click",async()=>{if(templateBusy||!account?.is_admin||!value("template-select")||!confirm("Vorlage löschen? Bereits erstellte Termine bleiben erhalten."))return;const st=epoch,te=templateEpoch;templateBusy=true;try{await api("planning.templateDelete",{id:value("template-select")});if(st!==epoch||te!==templateEpoch)return;el("template-name").value="";await loadTemplates();if(st===epoch&&te===templateEpoch)templateMessage("Vorlage gelöscht.")}catch(e){if(st===epoch&&te===templateEpoch)templateMessage(e.message,true)}finally{templateBusy=false}});
function errorLocal(target,e){target.replaceChildren(n("p",e.message||"Daten konnten nicht geladen werden.","event-small planning-error"))}
async function refreshPending(){if(!account||(!account.is_admin&&!account.roles.includes("vorstand")))return;const st=epoch;try{const d=await api("planning.pending");if(st!==epoch||!account)return;pending=d.requests||[];window.rfePlanner?.refreshTasks()}catch(e){if(st===epoch&&e.code===401)status(e.message,true)}}
function mountLineup(e,panel){
 const section=n("section",undefined,"planning-lineup");section.dataset.lineup=e.id;section.append(n("h4","Besetzung nach Instrumenten"));const body=n("div");section.append(body);panel.append(section);const st=epoch;
 async function render(){if(!section.isConnected||st!==epoch)return;body.replaceChildren(n("p","Besetzung wird geladen …","event-small"));
 try{const d=await api("planning.lineup",{event_id:e.id});if(st!==epoch||!section.isConnected||!account)return;body.replaceChildren();
 const rows=d.participants||[];
 body.append(n("p","Nur das feste oder für diesen Termin genehmigte Instrument wird gezählt.","event-small"));
 for(const instrument of [...types,null]){
   const people=rows.filter(p=>(p.instrument||null)===instrument);if(instrument===null&&!people.length)continue;
   const details=n("details",undefined,"planning-lineup-row"),summary=n("summary"),title=n("strong",instrument||"Kein festes Instrument"),counts=n("span",undefined,"planning-counts");
   for(const k of ["yes","maybe","no","open"]){const count=people.filter(p=>(p.answer||"open")===k).length;counts.append(n("span",answers[k]+" "+count,"response-badge badge-"+k))}
   summary.append(title,counts);details.append(summary);if(!people.length)details.append(n("p","Keine Zuordnung.","event-small"));else for(const p of people){const row=n("div",undefined,"planning-name");row.append(n("span",p.name),n("span",answers[p.answer||"open"],"event-small"));details.append(row)}body.append(details);
 }
 if(e.eligible){const own=n("div",undefined,"planning-own");own.append(n("h4","Mein Instrument für diesen Termin"),n("p",d.own_effective||"Kein festes Instrument eingetragen","response-current"));
 if(d.own_request)own.append(n("p","Anfrage: "+d.own_request.desired+" · "+({pending:"offen",approved:"genehmigt",rejected:"abgelehnt"}[d.own_request.status]||d.own_request.status),"event-small"));
 const options=(d.own_instruments||[]).filter(x=>x!==d.own_effective);
 if(d.can_request&&options.length){const label=n("label","Anderes Instrument anfragen");const select=n("select");for(const i of options){const op=n("option",i);op.value=i;select.append(op)}label.append(select);own.append(label,b("Instrumentenwechsel anfragen",async ev=>{const control=ev.currentTarget;control.disabled=true;try{await api("planning.instrumentRequest",{event_id:e.id,instrument:select.value});if(st!==epoch||!section.isConnected)return;await render();refreshPending();window.rfePlanner?.refreshPlanningNotices();status("Instrumentenwechsel angefragt. Die bisherige Besetzung bleibt gültig.")}catch(err){if(st===epoch){status(err.message,true);control.disabled=false}}},"action compact-action"))}
 body.append(own)}
 if(d.can_manage&&(d.requests||[]).length){body.append(n("h4","Offene Instrumentenwechsel"));for(const r of d.requests){const card=n("div",undefined,"request-card");card.append(n("strong",r.name+" · "+(r.current||"Nicht festgelegt")+" → "+r.desired));const actions=n("div",undefined,"request-actions");for(const [decision,label] of [["approved","Instrumentenwechsel genehmigen"],["rejected","Instrumentenwechsel ablehnen"]])actions.append(b(label,async ev=>{const control=ev.currentTarget;control.disabled=true;try{await api("planning.instrumentDecide",{event_id:e.id,user_id:r.user_id,decision});if(st!==epoch||!section.isConnected)return;await render();refreshPending();window.rfePlanner?.refreshPlanningNotices();status("Entscheidung gespeichert.")}catch(err){if(st===epoch){status(err.message,true);control.disabled=false}}},decision==="approved"?"action compact-action":"secondary-button"));card.append(actions);body.append(card)}}
 }catch(e){if(st===epoch&&section.isConnected)errorLocal(body,e)}
 }render();
}
function rate(p,a){return Number(p)+Number(a)?Math.round(1000*Number(p)/(Number(p)+Number(a)))/10:null}
const percent=v=>v===null?"Nicht erfasst":new Intl.NumberFormat("de-DE",{maximumFractionDigits:1}).format(v)+" %";
function metric(label,value){const card=n("div",undefined,"planning-metric");card.append(n("strong",String(value)),n("span",label));return card}
function yearRender(d){
 yearData=d;const box=el("year-content");box.replaceChildren();
 const select=el("year-select");select.replaceChildren();for(const y of d.years||[d.year]){const op=n("option",String(y));op.value=String(y);select.append(op)}select.value=String(d.year);
 el("year-export").hidden=!d.can_export;el("year-export").disabled=false;
 box.append(n("h3","RFE-Jahr "+d.year));const grid=n("div",undefined,"planning-metrics");for(const [label,v] of [["Abgeschlossene Termine",d.total],["Proben",d.probe],["Auftritte",d.auftritt],["Veranstaltungen",d.veranstaltung],["Sonstige Termine",d.sonstiges],["Erfasste Vereinseintritte",d.joined]])grid.append(metric(label,v));box.append(grid);
 const attendance=n("section",undefined,"account-panel");attendance.append(n("h3","Anwesenheit im Verein"),n("p",percent(rate(d.present,d.absent)),"planning-big"),n("p",d.present+" anwesend · "+d.absent+" abwesend · "+d.recorded_events+" von "+d.total+" Terminen mit erfassten Anwesenheiten","event-small"),n("p","Die Quote bezieht sich nur auf erfasste Anwesenheiten, nicht auf Zusagen. Fehlende Einträge zählen nicht als Abwesenheit.","event-small"));box.append(attendance);
 const chart=n("section",undefined,"account-panel");chart.append(n("h3","Termine im Jahresverlauf"));const max=Math.max(1,...(d.months||[]).map(x=>Number(x.count)));for(const m of d.months||[]){const row=n("div",undefined,"planning-chart-row"),meter=n("progress");meter.max=max;meter.value=Number(m.count);meter.setAttribute("aria-label",months[m.month-1]+" Termine");row.append(n("span",months[m.month-1]),meter,n("strong",String(m.count)));chart.append(row)}box.append(chart);
 const personal=n("section",undefined,"account-panel");personal.append(n("h3","Meine Teilnahme"),n("p",percent(rate(d.own_present,d.own_absent)),"planning-big"),n("p",d.own_present+" anwesend · "+d.own_absent+" abwesend","event-small"));
 for(const v of d.own_by_kind||[])personal.append(n("p",(kinds[v.kind]||v.kind)+": "+v.present+" anwesend / "+v.absent+" abwesend","event-small"));box.append(personal);
 box.append(n("p","Berücksichtigt werden abgeschlossene, noch im Portal vorhandene Termine nach ihrem Beginndatum. Gelöschte oder nicht erfasste Daten erscheinen nicht. Vereinseintritte werden aus den hinterlegten Eintrittsdaten gezählt.","event-small"));
}
async function yearLoad(year){const st=epoch,y=++yearEpoch;el("year-status").textContent="Jahresdaten werden geladen …";el("year-export").disabled=true;
 try{const d=await api("planning.year",year?{year:Number(year)}:{});if(st!==epoch||y!==yearEpoch||!account||el("year").hidden)return;yearRender(d);el("year-status").textContent=""}catch(e){if(st===epoch&&y===yearEpoch)el("year-status").textContent=e.message||"Jahresdaten konnten nicht geladen werden."}}
function openYear(){yearData=null;el("year-content").replaceChildren();el("year-export").hidden=true;yearLoad()}
function closeYear(){yearEpoch++;yearData=null;el("year-content").replaceChildren();el("year-export").hidden=true;el("year-status").textContent="";el("year-select").replaceChildren()}
el("year-select").addEventListener("change",()=>yearLoad(value("year-select")));
el("year-refresh").addEventListener("click",()=>yearLoad(value("year-select")));
/* Small local PDF: standard Helvetica, vector bars, byte-accurate ASCII xref offsets. */
function pdf(d){
 const ascii=s=>String(s).replace(/ä/g,"ae").replace(/ö/g,"oe").replace(/ü/g,"ue").replace(/Ä/g,"Ae").replace(/Ö/g,"Oe").replace(/Ü/g,"Ue").replace(/ß/g,"ss").replace(/[^\x20-\x7e]/g,"-").replace(/[\\()]/g,"\\$&");
 const text=(x,y,size,s)=>"BT /F1 "+size+" Tf "+x+" "+y+" Td ("+ascii(s)+") Tj ET\n";
 let stream="0.08 0.20 0.34 rg\n"+text(45,790,24,"RFE Jahresrueckblick "+d.year)+"0.1 0.1 0.1 rg\n";
 let y=755;for(const [label,v] of [["Abgeschlossene Termine",d.total],["Proben",d.probe],["Auftritte",d.auftritt],["Veranstaltungen",d.veranstaltung],["Sonstige Termine",d.sonstiges],["Erfasste Vereinseintritte",d.joined],["Anwesenheitsquote (erfasste Eintraege)",percent(rate(d.present,d.absent))],["Anwesend / abwesend",d.present+" / "+d.absent],["Termine mit Anwesenheitserfassung",d.recorded_events+" / "+d.total]]){stream+=text(45,y,12,label+": "+v);y-=20}
 y-=15;stream+=text(45,y,16,"Termine im Jahresverlauf");y-=25;const max=Math.max(1,...(d.months||[]).map(m=>Number(m.count)));
 for(const m of d.months||[]){stream+=text(45,y,11,months[m.month-1])+ "0.15 0.38 0.62 rg\n"+(90)+" "+(y-2)+" "+(360*Number(m.count)/max).toFixed(2)+" 10 re f\n0.1 0.1 0.1 rg\n"+text(465,y,11,m.count);y-=23}
 stream+=text(45,90,9,"Nur abgeschlossene, vorhandene Termine. Fehlende Anwesenheiten werden nicht gewertet.")+text(45,74,9,"Eintrittsdaten nur soweit im Portal erfasst.");
 const objs=["<< /Type /Catalog /Pages 2 0 R >>","<< /Type /Pages /Kids [3 0 R] /Count 1 >>","<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>","<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>","<< /Length "+stream.length+" >>\nstream\n"+stream+"endstream"];
 let out="%PDF-1.4\n",offsets=[0];for(let i=0;i<objs.length;i++){offsets.push(out.length);out+=(i+1)+" 0 obj\n"+objs[i]+"\nendobj\n"}const xref=out.length;out+="xref\n0 "+offsets.length+"\n0000000000 65535 f \n"+offsets.slice(1).map(x=>String(x).padStart(10,"0")+" 00000 n \n").join("")+"trailer\n<< /Size "+offsets.length+" /Root 1 0 R >>\nstartxref\n"+xref+"\n%%EOF\n";
 const url=globalThis.URL.createObjectURL(new Blob([out],{type:"application/pdf"})),link=n("a");link.href=url;link.download="RFE-Jahresrueckblick-"+d.year+".pdf";link.click();setTimeout(()=>globalThis.URL.revokeObjectURL(url),1000);
}
el("year-export").addEventListener("click",async()=>{if(yearBusy||!yearData?.can_export)return;const st=epoch,y=yearEpoch;yearBusy=true;el("year-export").disabled=true;try{const d=await api("planning.yearExport",{year:yearData.year});if(st===epoch&&y===yearEpoch&&!el("year").hidden)pdf(d)}catch(e){if(st===epoch)el("year-status").textContent=e.message}finally{yearBusy=false;if(st===epoch&&y===yearEpoch)el("year-export").disabled=false}});
window.rfePlanning={start(a){account=a;epoch++;pending=[];refreshPending()},stop(){epoch++;account=null;pending=[];closeTemplates();closeYear()},openTemplates,closeTemplates,mountLineup,refreshPending,pending:()=>pending,openYear,closeYear};
})();
