/* Private inventory. All authorizations and stock checks are server-side. */
(()=>{
"use strict";
const el=id=>document.getElementById(id);
const types=["Fanfare","kleines Horn","großes Horn","Lanze","Marschtrommel","Snare","Trompete","Posaune"];
const uniformTypes=["Krawatte","Emblem","Schulterstücke","Uniformjacke (alt)","Uniformjacke (neu)","Winterjacke"];
const states={good:"Einwandfrei",damaged:"Beschädigt, aber nutzbar",broken:"Nicht nutzbar",repair:"In Reparatur"};
const stateOptions=(uniform=false)=>Object.entries({...states,damaged:uniform?"Beschädigt, aber tragbar":"Beschädigt, aber spielbar",broken:uniform?"Nicht tragbar":"Defekt / nicht spielbar"});
const modes={club:"Verein",deposit:"Pfand",purchase:"Gekauft"},payments={unpaid:"Noch nicht bezahlt",partial:"Teilweise bezahlt",paid:"Vollständig bezahlt"};
const refundLabel=l=>l.mode==="purchase"?(l.refunded?"Rückkauf ausgezahlt":"Rückkaufzahlung offen"):(l.refunded?"Pfand zurückgezahlt":"Pfandrückzahlung offen");
let account=null,data=null,notices=[],epoch=0,viewEpoch=0,tab="own",busy=false;const historyOpen={own:false,manage:false};
const root=()=>el("inventory-content"),formArea=()=>el("inventory-editor");
const n=(tag,text,cls)=>{const a=document.createElement(tag);if(text!==undefined)a.textContent=text;if(cls)a.className=cls;return a};
const b=(text,fn,cls="secondary-button")=>{const a=n("button",text,cls);a.type="button";a.addEventListener("click",fn);return a};
const person=id=>data?.members?.find(x=>x.id===id)?.name||"Ehemaliges Mitglied";
const inst=id=>data?.instruments?.find(x=>x.id===id);
const date=d=>d?new Date(d).toLocaleDateString("de-DE"):"–";
const activeMembers=()=>data.members.filter(x=>x.active).map(x=>[x.id,x.name]);
const own=x=>x.user_id===account.user_id;
const list=(key)=>data?.[key]||[];
const condition=(s,u=false)=>stateOptions(u).find(x=>x[0]===s)?.[1]||s;
const msg=(s,error=false)=>{el("inventory-status").textContent=s;el("inventory-status").classList.toggle("inventory-error",error)};
function field(parent,label,name,opts={},value=""){
 const wrap=n("label",undefined,"inventory-field");wrap.append(n("span",label));let f;
 if(opts.options){f=n("select");for(const [v,t] of opts.options){const o=n("option",t);o.value=v;f.append(o)}}
 else if(opts.type==="textarea"){f=n("textarea");f.rows=3}
 else {f=n("input");f.type=opts.type||"text";if(opts.type==="checkbox")f.checked=!!value;}
 f.name=name;if(f.type!=="checkbox"&&f.type!=="file")f.value=value??"";
 for(const k of ["required","min","max","step","maxLength","accept","placeholder"])if(opts[k]!==undefined)f[k]=opts[k];
 wrap.append(f);parent.append(wrap);return f;
}
const select=(p,l,k,opts,v)=>field(p,l,k,{options:opts,required:true},v??opts[0]?.[0]);
const val=(f,k)=>f.elements.namedItem(k)?.value??"";
const num=(f,k)=>Number(val(f,k));
const inputs=f=>Object.fromEntries(new FormData(f).entries());
function rowCard(title,lines=[],actions=[]){const c=n("article",undefined,"inventory-card");c.append(n("strong",title));for(const line of lines)if(line)c.append(n("p",line,"event-small"));if(actions.length){const a=n("div",undefined,"push-actions inventory-actions");a.append(...actions);c.append(a)}return c}
function heading(target,title,actions=[]){const h=n("div",undefined,"module-heading");h.append(n("h3",title));if(actions.length){const a=n("div",undefined,"push-actions inventory-actions");a.append(...actions);h.append(a)}target.append(h)}
function empty(target,text){target.append(n("p",text,"empty-state"))}
function closeEditor(){formArea().replaceChildren();formArea().hidden=true;root().hidden=false;el("inventory-tabs").hidden=false}
function editor(title,build,save){
 if(busy||!account)return;formArea().replaceChildren();root().hidden=true;el("inventory-tabs").hidden=true;formArea().hidden=false;msg("");
 const h=n("div",undefined,"module-heading");h.append(n("h3",title),b("Zurück",()=>{closeEditor();render()}));formArea().append(h);
 const f=n("form",undefined,"inventory-form");build(f);const submit=n("button","Speichern","action");submit.type="submit";f.append(submit);formArea().append(f);
 f.addEventListener("submit",async e=>{e.preventDefault();if(busy)return;const stamp=epoch,vs=viewEpoch;busy=true;submit.disabled=true;
 try{await save(f);if(stamp!==epoch||vs!==viewEpoch||!account)return;closeEditor();await refresh();msg("Gespeichert.");await refreshNotices()}
 catch(e){if(stamp===epoch&&vs===viewEpoch)error(e)}finally{if(stamp===epoch){busy=false;submit.disabled=false}}
 });window.scrollTo({top:0,behavior:"instant"});
}
function error(e){if(!account)return;if(e.code===401){reset();status("Die Sitzung ist abgelaufen. Bitte erneut anmelden.",true)}else msg(e.message||"Die Aktion konnte nicht ausgeführt werden.",true)}
async function action(name,body={},success="Gespeichert."){
 if(busy||!account)return;const stamp=epoch,vs=viewEpoch;busy=true;
 try{await api("inventory."+name,body);if(stamp!==epoch||vs!==viewEpoch||!account)return;await refresh();msg(success);await refreshNotices()}
 catch(e){if(stamp===epoch&&vs===viewEpoch)error(e)}finally{if(stamp===epoch)busy=false}
}
function switchTab(t){tab=t;closeEditor();msg("");render()}
function render(){
 if(!account||!data||el("inventory").hidden||!formArea().hidden)return;
 const box=root();box.replaceChildren();const tabs=el("inventory-tabs");tabs.replaceChildren();
 const choices=[["own","Mein Inventar"],...(data.can_manage?[["instruments","Instrumente"],["uniforms","Uniformen"],["reports","Schadensmeldungen"]]:[["reports","Meine Schadensmeldungen"]])];
 if(!choices.some(x=>x[0]===tab))tab="own";
 for(const [k,t] of choices){const a=b(t,()=>switchTab(k));a.setAttribute("aria-pressed",String(tab===k));tabs.append(a)}
 if(tab==="own")renderOwn(box);else if(tab==="instruments")renderInstruments(box);else if(tab==="uniforms")renderUniforms(box);else renderReports(box);
}
function reportButton(k,l){return b("Schaden melden",()=>reportForm(k,l))}
function ownActions(k,l){return [...(!l.confirmed_at?[b("Erhalt bestätigen",()=>action("confirm",{kind:k,id:l.id},"Erhalt bestätigt."),"action")]:[]),reportButton(k,l)]}
function uniformCard(l,manager){
 const title=(manager?person(l.user_id)+" · ":"")+l.kind+" · "+l.size+" × "+l.quantity;
 const lines=[modes[l.mode],condition(l.condition,true),l.payment?payments[l.payment]:"",l.returned_at?"Zurückgegeben am "+date(l.returned_at):l.confirmed_at?"Erhalt bestätigt am "+date(l.confirmed_at):"Bestätigung offen"];
 if(l.returned_at)lines.push(refundLabel(l));
 return rowCard(title,lines,manager?[b(l.returned_at?"Zahlungsstatus bearbeiten":"Bearbeiten",()=>assignmentEdit(l))]:l.returned_at?[]:ownActions("uniform",l));
}
function uniformHistory(box,manager){
 const key=manager?"manage":"own",id=manager?"inventory-uniform-history":"inventory-own-uniform-history";
 const section=n("details",undefined,"inventory-card");section.id=id;section.open=historyOpen[key];
 const summary=n("summary"),entries=n("div",undefined,"inventory-list");section.append(summary,entries);section.addEventListener("toggle",()=>{historyOpen[key]=section.open});box.append(section);
 return loans=>{
   const returned=loans.filter(l=>l.returned_at).sort((a,b)=>Date.parse(b.returned_at)-Date.parse(a.returned_at));
   const pending=returned.filter(l=>!l.refunded).length;
   summary.textContent="Rückgabehistorie ("+returned.length+")"+(pending?" · "+pending+(pending===1?" Rückzahlung offen":" Rückzahlungen offen"):"");
   entries.replaceChildren();for(const l of returned)entries.append(uniformCard(l,manager));if(!returned.length)empty(entries,"Keine zurückgegebenen Pfand- oder Kaufjacken.");
 };
}
function renderOwn(box){
 heading(box,"Meine Instrumente");const loans=list("instrument_loans").filter(x=>own(x)&&!x.returned_at);
 for(const l of loans){const i=inst(l.instrument_id);if(i)box.append(rowCard(i.kind+" · "+i.number,[i.ownership==="club"?"Vereinseigentum":"Privateigentum",condition(i.condition),l.confirmed_at?"Erhalt bestätigt am "+date(l.confirmed_at):"Bestätigung offen"],ownActions("instrument",l)))}
 if(!loans.length)empty(box,"Keine zugewiesenen Instrumente.");
 heading(box,"Meine aktuellen Uniformteile");const ul=list("uniform_loans").filter(own),current=ul.filter(l=>!l.returned_at);
 const assigned=n("div",undefined,"inventory-list");assigned.id="inventory-own-uniform-current";box.append(assigned);
 for(const l of current)assigned.append(uniformCard(l,false));if(!current.length)empty(assigned,"Keine aktuell zugewiesenen Uniformteile.");
 uniformHistory(box,false)(ul);
 heading(box,"Meine Hemden");const shirts=list("shirts").find(own)||{};const form=n("form",undefined,"inventory-card");
 const blue=field(form,"Blaues Hemd vorhanden","blue",{type:"checkbox"},shirts.blue),white=field(form,"Weißes Hemd vorhanden","white",{type:"checkbox"},shirts.white);
 form.append(b("Hemden speichern",()=>action("shirts",{blue:blue.checked,white:white.checked})));box.append(form);
}
function instrumentForm(i={}){
 editor(i.id?"Instrument bearbeiten":"Instrument anlegen",f=>{
 field(f,"Inventarnummer (leer = automatisch)","number",{maxLength:50},i.number);
 select(f,"Instrumentenart","kind",types.map(x=>[x,x]),i.kind);
 select(f,"Eigentum","ownership",[["club","Verein"],["private","Privat"]],i.ownership);
 for(const [k,l] of [["maker","Hersteller"],["model","Modell"],["serial","Seriennummer"]])field(f,l,k,{maxLength:100},i[k]);
 field(f,"Anschaffungsdatum (optional)","acquired",{type:"date"},i.acquired);
 field(f,"Anschaffungspreis in € (optional)","price",{type:"number",min:0,step:"0.01"},i.price);
 select(f,"Zustand","condition",stateOptions(),i.condition);
 field(f,"Bemerkungen","notes",{type:"textarea",maxLength:1000},i.notes);
 },f=>api("inventory.instrumentSave",{...inputs(f),id:i.id||""}));
}
function issueInstrument(i){
 editor("Instrument ausgeben",f=>{f.append(n("p",i.kind+" · "+i.number));select(f,"Mitglied","user_id",activeMembers());},f=>api("inventory.instrumentIssue",{id:i.id,user_id:val(f,"user_id")}));
}
function renderInstruments(box){
 heading(box,"Instrumentenbestand",[b("+ Instrument",()=>instrumentForm(),"action"),...(data.can_export?[b("CSV-Export",exportCSV)]:[])]);
 const all=list("instruments"),loans=list("instrument_loans"),current=loans.filter(l=>!l.returned_at);
 box.append(n("p",all.filter(i=>i.ownership==="club").length+" Vereinsinstrumente · "+all.filter(i=>i.ownership==="private").length+" privat · "+all.filter(i=>i.ownership==="club"&&["good","damaged"].includes(i.condition)&&!current.some(l=>l.instrument_id===i.id)).length+" verfügbar","event-small"));
 const filters=n("div",undefined,"inventory-filters"),search=field(filters,"Suche","search",{type:"search",placeholder:"Inventarnummer, Instrument oder Mitglied"}),owner=select(filters,"Eigentum","owner",[["","Alle"],["club","Verein"],["private","Privat"]]),state=select(filters,"Zustand","state",[["","Alle"],...stateOptions()]);box.append(filters);const results=n("div",undefined,"inventory-list");box.append(results);
 const draw=()=>{results.replaceChildren();const q=search.value.toLowerCase();for(const i of all){
 const l=current.find(x=>x.instrument_id===i.id);if(owner.value&&owner.value!==i.ownership||state.value&&state.value!==i.condition||![i.number,i.kind,i.maker,i.model,l?person(l.user_id):""].join(" ").toLowerCase().includes(q))continue;
 const actions=[b("Bearbeiten",()=>instrumentForm(i))];if(l)actions.push(b("Rückgabe",()=>{if(confirm("Rückgabe erfassen?"))action("instrumentReturn",{id:l.id})}));else if(["good","damaged"].includes(i.condition))actions.push(b("Ausgeben",()=>issueInstrument(i),"action"));
 const c=rowCard(i.kind+" · "+i.number,[i.ownership==="club"?"Verein":"Privat",condition(i.condition),l?person(l.user_id)+(l.confirmed_at?" · bestätigt":" · Bestätigung offen"):"Nicht zugewiesen",i.notes],actions);
 const history=loans.filter(x=>x.instrument_id===i.id);if(history.length){const d=n("details");d.append(n("summary","Ausgabehistorie ("+history.length+")"));for(const x of history)d.append(n("p",person(x.user_id)+" · "+date(x.issued_at)+" bis "+(x.returned_at?date(x.returned_at):"heute")+(x.confirmed_at?" · bestätigt":""),"event-small"));c.append(d)}results.append(c)
 }if(!results.children.length)empty(results,"Keine passenden Instrumente.")};
 for(const f of [search,owner,state])f.addEventListener("input",draw);draw();
}
function stockForm(s={}){
 editor(s.id?"Bestand bearbeiten":"Uniformbestand anlegen",f=>{
 field(f,"Inventarnummer (leer = automatisch)","number",{maxLength:50},s.number);
 select(f,"Uniformteil","kind",uniformTypes.map(x=>[x,x]),s.kind);
 field(f,"Größe (z. B. 48 oder Einheitsgröße)","size",{required:true,maxLength:40},s.size);
 field(f,"Gesamtzahl Vereinsbestand (inkl. ausgegeben)","total",{type:"number",min:0,max:10000,required:true},s.total??0);
 for(const [k,t] of [["damaged","Nicht ausgegeben: beschädigt, aber tragbar"],["broken","Nicht ausgegeben: nicht tragbar"],["repair","Nicht ausgegeben: in Reparatur"]])field(f,t,k,{type:"number",min:0,max:10000,required:true},s[k]??0);
 field(f,"Bemerkungen","notes",{type:"textarea",maxLength:1000},s.notes);
 },f=>api("inventory.stockSave",{...inputs(f),id:s.id||""}));
}
function batchIssue(){
 const options=list("stock").filter(s=>s.available_good+s.damaged>0);
 if(!options.length){msg("Keine verfügbaren Uniformteile.",true);return}
 editor("Uniformteile ausgeben",f=>{
 select(f,"Mitglied","user_id",activeMembers());const rows=n("div",undefined,"inventory-batch");f.append(rows);
 function add(){if(rows.children.length>=30)return;const r=n("fieldset",undefined,"inventory-card");r.append(n("legend","Uniformposition"));
 const s=select(r,"Uniformteil / Größe","stock",options.map(x=>[x.id,x.kind+" · "+x.size+" ("+(x.available_good+x.damaged)+" verfügbar)"]));
 const q=field(r,"Stückzahl","quantity",{type:"number",min:1,max:10000,required:true},1);
 const st=select(r,"Zustand","condition",stateOptions(true).slice(0,2));const m=select(r,"Ausgabeart","mode",Object.entries(modes));const pay=select(r,"Zahlung","payment",Object.entries(payments));
 const update=()=>{const item=options.find(x=>x.id===s.value);m.querySelectorAll("option").forEach(o=>o.disabled=o.value!=="club"&&item.kind!=="Uniformjacke (neu)");if(m.selectedOptions[0]?.disabled)m.value="club";pay.parentElement.hidden=m.value==="club";pay.disabled=m.value==="club";q.max=String(st.value==="good"?item.available_good:item.damaged);};
 s.addEventListener("change",update);st.addEventListener("change",update);m.addEventListener("change",update);update();r.append(b("Position entfernen",()=>{if(rows.children.length>1)r.remove()}));rows.append(r);
 }add();f.append(b("+ Weitere Position",add));
 },f=>api("inventory.uniformIssue",{user_id:val(f,"user_id"),items:[...f.querySelectorAll(".inventory-batch fieldset")].map(r=>{const g=k=>r.querySelector('[name="'+k+'"]').value;return {id:g("stock"),quantity:Number(g("quantity")),condition:g("condition"),mode:g("mode"),payment:g("payment")}})}));
}
function batchReturn(){
 const loans=list("uniform_loans").filter(x=>!x.returned_at);
 if(!loans.length){msg("Keine offenen Ausgaben oder gekauften Jacken.",true);return}
 editor("Uniformteile zurücknehmen / Rückkauf",f=>{
 const filter=select(f,"Mitglied","recipient",[["","Alle Mitglieder"],...data.members.map(x=>[x.id,x.name])]);filter.required=false;const rows=n("div",undefined,"inventory-batch");f.append(rows);
 for(const l of loans){const c=n("fieldset",undefined,"inventory-card");c.dataset.user=l.user_id;c.dataset.id=l.id;c.append(n("legend",person(l.user_id)+" · "+l.kind+" · "+l.size+" · "+(l.mode==="purchase"?"Rückkauf":modes[l.mode])));
 const checked=field(c,l.mode==="purchase"?"Zurückkaufen":"Zurücknehmen","selected",{type:"checkbox"},false);
 const qty=field(c,"Stückzahl","quantity",{type:"number",min:1,max:l.quantity,required:true},l.quantity);
 const state=select(c,"Zustand bei Rückgabe","condition",stateOptions(true),l.condition);
 checked.addEventListener("change",()=>{qty.disabled=state.disabled=!checked.checked});qty.disabled=state.disabled=true;rows.append(c)}
 filter.addEventListener("change",()=>{for(const r of rows.children){r.hidden=!!filter.value&&filter.value!==r.dataset.user;if(r.hidden){r.querySelector('[name=selected]').checked=false;r.querySelector('[name=quantity]').disabled=true;r.querySelector('[name=condition]').disabled=true}}});
 },f=>{const items=[...f.querySelectorAll(".inventory-batch fieldset")].filter(r=>r.querySelector('[name=selected]').checked).map(r=>({id:r.dataset.id,quantity:Number(r.querySelector('[name=quantity]').value),condition:r.querySelector('[name=condition]').value}));if(!items.length)throw Error("Bitte mindestens eine Position auswählen.");return api("inventory.uniformReturn",{items})});
}
function assignmentEdit(l){
 editor("Zuweisung bearbeiten",f=>{
 f.append(n("p",person(l.user_id)+" · "+l.kind+" · "+l.size));
 if(!l.returned_at)select(f,"Zustand","condition",stateOptions(true),l.condition);else f.append(n("p","Zustand bei Rückgabe: "+condition(l.condition,true),"event-small"));
 if(l.payment)select(f,"Zahlungsstatus","payment",Object.entries(payments),l.payment);
 if(l.returned_at)field(f,l.mode==="purchase"?"Rückkauf ausgezahlt":"Pfand zurückgezahlt","refunded",{type:"checkbox"},l.refunded);
 },f=>api("inventory.uniformUpdate",{id:l.id,...inputs(f),refunded:!!f.elements.refunded?.checked}));
}
function renderUniforms(box){
 heading(box,"Uniformbestand",[b("+ Bestand",()=>stockForm(),"action"),b("Ausgeben",batchIssue),b("Rückgabe",batchReturn),...(data.can_export?[b("CSV-Export",exportCSV)]:[])]);
 const filter=n("div",undefined,"inventory-filters"),q=field(filter,"Suche","q",{type:"search",placeholder:"Teil oder Größe"}),k=select(filter,"Uniformteil","kind",[["","Alle"],...uniformTypes.map(x=>[x,x])]);box.append(filter);const results=n("div",undefined,"inventory-list");box.append(results);
 const draw=()=>{results.replaceChildren();for(const s of list("stock")){if(k.value&&s.kind!==k.value||![s.kind,s.size,s.number].join(" ").toLowerCase().includes(q.value.toLowerCase()))continue;results.append(rowCard(s.kind+" · "+s.size,[s.number,"Gesamt: "+s.total+" · Ausgegeben: "+s.assigned+" · Verfügbar: "+(s.available_good+s.damaged),"Einwandfrei: "+s.available_good+" · Beschädigt: "+s.damaged+" · Nicht tragbar: "+s.broken+" · Reparatur: "+s.repair,s.notes],[b("Bestand bearbeiten",()=>stockForm(s))]))}if(!results.children.length)empty(results,"Keine passenden Bestandspositionen.")};q.addEventListener("input",draw);k.addEventListener("input",draw);draw();
 heading(box,"Aktuelle Zuweisungen");const selectBox=n("div",undefined,"inventory-filters"),member=select(selectBox,"Mitglied","member",[["","Alle Mitglieder"],...data.members.map(x=>[x.id,x.name])]);box.append(selectBox);const assigned=n("div",undefined,"inventory-list");assigned.id="inventory-uniform-current";box.append(assigned);
 const drawHistory=uniformHistory(box,true);
 const drawAssigned=()=>{assigned.replaceChildren();const filtered=list("uniform_loans").filter(l=>!member.value||l.user_id===member.value),current=filtered.filter(l=>!l.returned_at);for(const l of current)assigned.append(uniformCard(l,true));if(!current.length)empty(assigned,"Keine aktuellen Zuweisungen.");drawHistory(filtered)};member.addEventListener("change",drawAssigned);drawAssigned();
 heading(box,"Hemden");const shirts=n("details");shirts.append(n("summary","Angaben der Mitglieder anzeigen"));for(const x of data.members.filter(x=>x.active)){const s=list("shirts").find(y=>y.user_id===x.id);shirts.append(n("p",x.name+" · Blau: "+(s?.blue?"Ja":"Nein / keine Angabe")+" · Weiß: "+(s?.white?"Ja":"Nein / keine Angabe"),"event-small"))}box.append(shirts);
}
async function smallPhoto(file){
 if(!file||!file.type.startsWith("image/"))throw Error("Bitte ein Foto auswählen.");
 if(file.size>35*1024*1024)throw Error("Foto zu groß. Bitte ein kleineres Foto auswählen.");
 const url=window.URL.createObjectURL(file);
 try{const img=new Image();img.src=url;await img.decode();const scale=Math.min(1,1600/Math.max(img.naturalWidth,img.naturalHeight));const canvas=document.createElement("canvas");canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));const ctx=canvas.getContext("2d");ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);
 for(const quality of [.84,.65,.45,.28,.16]){const data=canvas.toDataURL("image/jpeg",quality).split(",")[1];if(data&&Math.ceil(data.length*3/4)<=1048576)return data}throw Error("Das Foto konnte nicht auf 1 MB verkleinert werden.");
 }finally{window.URL.revokeObjectURL(url)}
}
function reportForm(kind,l){
 editor("Schaden melden",f=>{field(f,"Beschreibung des Schadens","description",{type:"textarea",required:true,maxLength:1000});field(f,"Schadensfoto (Pflicht)","photo",{type:"file",accept:"image/*",required:true});f.append(n("p","Das Foto wird automatisch auf maximal 1 MB verkleinert. Der Vorstand wird über die Meldung informiert.","event-small"))},async f=>api("inventory.report",{kind,id:l.id,description:val(f,"description"),photo:await smallPhoto(f.elements.photo.files[0])}));
}
function renderReports(box){
 heading(box,"Schadensmeldungen");const filter=n("div",undefined,"inventory-filters"),state=select(filter,"Status","status",[["open","Offen"],["resolved","Erledigt"],["all","Alle"]]);box.append(filter);const results=n("div",undefined,"inventory-list");box.append(results);
 const draw=()=>{results.replaceChildren();for(const r of list("reports")){if(state.value==="open"&&r.resolved_at||state.value==="resolved"&&!r.resolved_at)continue;
 const c=rowCard(r.target_label,[person(r.user_id)+" · "+date(r.created_at),r.description,r.resolved_at?"Erledigt am "+date(r.resolved_at):"Offen"]);const a=n("div",undefined,"push-actions inventory-actions");
 if(r.has_photo)a.append(b("Foto anzeigen",async()=>{const st=epoch,vs=viewEpoch;try{const d=await api("inventory.photo",{id:r.id});if(st!==epoch||vs!==viewEpoch||!c.isConnected)return;const img=n("img",undefined,"inventory-photo");img.src="data:image/jpeg;base64,"+d.photo;img.alt="Schadensfoto";c.querySelector("img")?.remove();c.append(img)}catch(e){if(st===epoch)error(e)}}));
 if(data.can_manage){if(!r.resolved_at)a.append(b("Als erledigt markieren",()=>action("resolveReport",{id:r.id})));else if(r.has_photo)a.append(b("Foto entfernen",()=>{if(confirm("Foto der erledigten Meldung entfernen?"))action("removeReportPhoto",{id:r.id})}));}
 c.append(a);results.append(c)}if(!results.children.length)empty(results,"Keine Schadensmeldungen.")};state.addEventListener("change",draw);draw();
}
function csvCell(value){let s=String(value??"");if(/^[=+\-@\t\r\n]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"'}
async function exportCSV(){
 const st=epoch;try{const d=await api("inventory.export");if(st!==epoch||!account)return;const rows=[["Bereich","Inventarnummer","Teil","Größe","Eigentum / Ausgabeart","Zustand","Gesamt / Anzahl","Mitglied","Zahlung","Bestätigt","Ausgabe","Rückgabe","Pfand / Rückkauf ausgezahlt","Bemerkungen","Hersteller","Modell","Seriennummer","Anschaffung","Anschaffungspreis"]];
 const names=id=>d.members.find(x=>x.id===id)?.name||"";
 for(const i of d.instruments){const loans=d.instrument_loans.filter(l=>l.instrument_id===i.id);for(const l of loans.length?loans:[{}])rows.push(["Instrument",i.number,i.kind,"",i.ownership,condition(i.condition),1,names(l.user_id),"",l.confirmed_at,l.issued_at,l.returned_at,"",i.notes,i.maker,i.model,i.serial,i.acquired,i.price])}
 for(const s of d.stock)rows.push(["Uniformbestand",s.number,s.kind,s.size,"club","Verfügbar gut: "+s.available_good+"; beschädigt: "+s.damaged+"; defekt: "+s.broken+"; Reparatur: "+s.repair,s.total,"","","","","","",s.notes]);
 for(const l of d.uniform_loans)rows.push(["Uniformzuweisung",l.number,l.kind,l.size,modes[l.mode],condition(l.condition,true),l.quantity,names(l.user_id),payments[l.payment]||"",l.confirmed_at,l.issued_at,l.returned_at,l.refunded?"Ja":"Nein"]);
 for(const s of d.shirts)rows.push(["Hemden","","Blau: "+(s.blue?"Ja":"Nein")+"; Weiß: "+(s.white?"Ja":"Nein"),"","","","",names(s.user_id)]);
 const blob=new Blob(["\ufeff"+rows.map(r=>r.map(csvCell).join(";")).join("\r\n")],{type:"text/csv;charset=utf-8"});const url=window.URL.createObjectURL(blob),a=n("a");a.href=url;a.download="RFE-Inventar.csv";a.click();setTimeout(()=>window.URL.revokeObjectURL(url),1000);
 }catch(e){if(st===epoch)error(e)}
}
async function refresh(){if(!account)return;const st=epoch,vs=viewEpoch;try{const d=await api("inventory.list");if(st!==epoch||vs!==viewEpoch||!account)return;data=d;render()}catch(e){if(st===epoch&&vs===viewEpoch)error(e)}}
async function refreshNotices(){if(!account)return;const st=epoch;try{const d=await api("inventory.notices");if(st!==epoch||!account)return;notices=d.notices||[];window.rfePlanner?.inventoryNoticesChanged()}catch(e){if(st===epoch&&e.code===401)error(e)}}
el("inventory-refresh").addEventListener("click",()=>{msg("");refresh();refreshNotices()});
window.rfeInventory={start(a){account=a;epoch++;data=null;notices=[];tab="own";historyOpen.own=historyOpen.manage=false;refreshNotices()},stop(){epoch++;viewEpoch++;account=null;data=null;notices=[];busy=false;historyOpen.own=historyOpen.manage=false;root().replaceChildren();closeEditor();el("inventory-tabs").replaceChildren();msg("")},open(){viewEpoch++;tab=account?.is_admin||account?.roles?.includes("vorstand")?"instruments":"own";msg("");closeEditor();refresh()},close(){viewEpoch++;data=null;root().replaceChildren();closeEditor();el("inventory-tabs").replaceChildren();msg("")},refreshNotices,notices:()=>notices,async read(id){await api("inventory.read",id?{id}:{});await refreshNotices()},openReports(){switchTab("reports");refresh()}};
})();
