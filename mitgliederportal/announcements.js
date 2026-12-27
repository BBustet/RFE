// Announcements. All audience and file checks are enforced by the authenticated server API.
(()=>{
 const el=id=>document.getElementById(id);
 let account=null, data={messages:[],people:[],can_manage:false}, activeId=null, editId=null, editPeople=new Set(), epoch=0, deletingId=null, filter="all", screen="inbox";
 const types={jpg:"image/jpeg",jpeg:"image/jpeg",png:"image/png",webp:"image/webp",gif:"image/gif",pdf:"application/pdf",docx:"application/vnd.openxmlformats-officedocument.wordprocessingml.document",xlsx:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",txt:"text/plain"};
 const roleNames={vorstand:"Vorstand",aktiv:"Aktive Mitglieder",unterstuetzer:"Unterstützer"};
 function node(tag,text,cls){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n}
 function button(text,handler,cls="secondary-button"){const n=node("button",text,cls);n.type="button";n.addEventListener("click",handler);return n}
 function date(value){return new Intl.DateTimeFormat("de-DE",{dateStyle:"medium",timeStyle:"short",timeZone:"Europe/Berlin"}).format(new Date(value))}
 function err(e){if(!account)return;if(e.code===401){reset();status("Bitte erneut anmelden.",true)}else status(e.message||"Mitteilungen konnten nicht geladen werden.",true)}
 async function load(){const stamp=epoch;const res=await api("announcements.list");if(!account||stamp!==epoch)return;data={messages:res.messages||[],people:res.people||[],can_manage:!!res.can_manage};renderList();renderNotices()}
 function renderNotices(){
  const target=el("announcement-notices");target.replaceChildren();const unseen=data.messages.filter(m=>!m.deleting&&m.published&&m.is_recipient&&(m.unread||(m.require_receipt&&!m.confirmed)));
  for(const m of unseen){const row=node("div",undefined,"notice-row");row.append(node("span",(m.require_receipt&&!m.confirmed?"Lesebestätigung offen: ":"Neue Mitteilung: ")+m.title),button("Öffnen",()=>{el("portal-nav").querySelector('[data-view="announcements"]').click();openDetail(m.id)}));target.append(row)}
 }
 function showScreen(mode){
  screen=mode;el("ann-inbox").hidden=mode!=="inbox";el("ann-editor").hidden=mode!=="editor";el("ann-detail").hidden=mode!=="detail";el("ann-new").hidden=!data.can_manage||mode!=="inbox";
 }
 function messageRow(m){
  const unread=m.published&&m.is_recipient&&m.unread;
  const row=button("",()=>openDetail(m.id),"announcement-card inbox-row"+(unread?" ann-unread":""));row.setAttribute("aria-label","Mitteilung öffnen: "+m.title);
  const marker=node("span",unread?"●":"○","inbox-marker");marker.setAttribute("aria-hidden","true");const content=node("span",undefined,"inbox-content");
  const meta=node("span",undefined,"announcement-badges");
  if(m.deleting)meta.append(node("span","Löschung ausstehend","event-kind inbox-warning"));
  if(m.pinned&&!m.deleting)meta.append(node("span","Angeheftet","event-kind"));
  if(!m.published)meta.append(node("span","Geplant","event-kind"));
  if(unread)meta.append(node("span","Neu","event-kind inbox-unread"));
  if(m.is_recipient&&m.require_receipt&&!m.confirmed&&m.published)meta.append(node("span","Bestätigung offen","event-kind inbox-warning"));
  const headline=node("strong",m.title,"inbox-title"),byline=node("span",m.author+" · "+date(m.publish_at),"inbox-meta"),preview=node("span",m.preview,"inbox-preview");
  if(meta.children.length)content.append(meta);content.append(headline,byline,preview);
  const chevron=node("span","›","inbox-chevron");chevron.setAttribute("aria-hidden","true");row.append(marker,content,chevron);return row;
 }
 function renderList(){
  el("ann-new").hidden=!data.can_manage||screen!=="inbox";
  const list=el("ann-list"),plannedList=el("ann-planned-list");list.replaceChildren();plannedList.replaceChildren();
  const published=data.messages.filter(m=>m.published);
  const shown=published.filter(m=>filter==="all"||(filter==="unread"&&m.is_recipient&&m.unread&&!m.deleting)||(filter==="pinned"&&m.pinned&&!m.deleting));
  shown.sort((a,b)=>Number(b.pinned)-Number(a.pinned)||Date.parse(b.publish_at)-Date.parse(a.publish_at));
  if(!shown.length)list.append(node("p",filter==="all"?"Keine Mitteilungen vorhanden.":filter==="unread"?"Keine ungelesenen Mitteilungen.":"Keine angehefteten Mitteilungen.","empty-state"));
  else shown.forEach(m=>list.append(messageRow(m)));
  const planned=data.can_manage?data.messages.filter(m=>!m.published).sort((a,b)=>Date.parse(a.publish_at)-Date.parse(b.publish_at)):[];
  el("ann-planned").hidden=!data.can_manage;el("ann-planned-count").textContent=String(planned.length);
  if(data.can_manage){if(planned.length)planned.forEach(m=>plannedList.append(messageRow(m)));else plannedList.append(node("p","Keine geplanten Mitteilungen.","empty-state"))}
  document.querySelectorAll("[data-ann-filter]").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.annFilter===filter)));
 }
 function renderPeople(){
  const query=el("ann-person-search").value.trim().toLocaleLowerCase("de");const holder=el("ann-people");holder.replaceChildren();
  for(const p of data.people.filter(x=>x.name.toLocaleLowerCase("de").includes(query))){const label=node("label"),box=node("input");box.type="checkbox";box.checked=editPeople.has(p.id);box.addEventListener("change",()=>{if(box.checked)editPeople.add(p.id);else editPeople.delete(p.id)});label.append(box,document.createTextNode(" "+p.name));holder.append(label)}
  if(!holder.children.length)holder.append(node("p","Keine Benutzer gefunden.","event-small"));
 }
 function audience(){el("ann-audience").hidden=el("ann-all").checked}
 function closeEditor(){editId=null;editPeople.clear();el("ann-form").reset();el("ann-publish").disabled=false;el("ann-editor").hidden=true;el("ann-delete").hidden=true;showScreen(activeId?"detail":"inbox");}
 function openEditor(m=null){
  if(!data.can_manage||m?.deleting)return;closeEditor();editId=m?.id||null;el("ann-delete").hidden=!editId;el("ann-editor-title").textContent=m?"Mitteilung bearbeiten":"Mitteilung erstellen";
  if(m){el("ann-subject").value=m.title;el("ann-body").value=m.body;el("ann-all").checked=m.audience_all;el("ann-publish").value=m.publish_local||"";el("ann-publish").disabled=!!m.published;el("ann-pinned").checked=m.pinned;el("ann-receipt").checked=m.require_receipt;el("ann-comments").checked=m.allow_comments;editPeople=new Set(m.recipients||[]);el("ann-form").querySelectorAll('[name="ann-groups"]').forEach(x=>x.checked=(m.groups||[]).includes(x.value))}
  el("ann-person-search").value="";audience();renderPeople();showScreen("editor");el("ann-editor").scrollIntoView({block:"start"});el("ann-subject").focus();
 }
 async function deleteAnnouncement(id,control){
  if(!account||!data.can_manage||!id||deletingId)return;
  if(!confirm("Mitteilung endgültig löschen? Auch alle Kommentare, Lesebestätigungen und Dateianhänge werden gelöscht. Dies kann nicht rückgängig gemacht werden."))return;
  const stamp=epoch;deletingId=id;control.disabled=true;
  const form=el("ann-form"),submit=form.querySelector('button[type="submit"]');submit.disabled=true;
  try{
   await api("announcements.delete",{id,confirmed:true});
   if(stamp!==epoch||!account)return;
   closeEditor();if(activeId===id)closeDetail();else showScreen("inbox");await load();status("Mitteilung gelöscht.");
  }catch(e){
   if(stamp!==epoch||!account)return;
   closeEditor();await openDetail(id,{scroll:false});err(e);
  }finally{if(stamp===epoch){deletingId=null;control.disabled=false;submit.disabled=false;}}
 }
 function fileMime(file){const ext=file.name.split(".").pop().toLowerCase();return types[ext]||""}
 function validateFiles(files){if(files.length>5)throw Error("Maximal fünf Anhänge pro Mitteilung.");for(const file of files){if(!fileMime(file))throw Error("Nicht unterstützter Dateityp: "+file.name);if(!file.size||file.size>5*1024*1024)throw Error("Die Datei "+file.name+" darf maximal 5 MB groß sein.")}}
 function encode(file){return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onerror=()=>reject(Error("Datei konnte nicht gelesen werden."));reader.onload=()=>resolve(String(reader.result).split(",")[1]);reader.readAsDataURL(file)})}
 async function uploadFiles(id,files){validateFiles(files);for(const file of files){status("Anhang wird hochgeladen: "+file.name);await api("announcements.upload",{id,name:file.name,mime:fileMime(file),content:await encode(file)})}}
 function closeDetail(){activeId=null;el("ann-detail").replaceChildren();showScreen("inbox")}
 async function openDetail(id,{scroll=true}={}){
  if(!account||el("announcements").hidden)return;const stamp=epoch;activeId=id;const detail=el("ann-detail");showScreen("detail");detail.replaceChildren(node("p","Mitteilung wird geladen …"));
  try{const info=await api("announcements.detail",{id});if(stamp!==epoch||activeId!==id||!account)return;renderDetail(info);if(scroll)detail.scrollIntoView({block:"start"});await load()}catch(e){if(activeId===id){closeDetail();err(e)}}
 }
 function renderDetail(info){
  const m=info.message,target=el("ann-detail");target.replaceChildren();const top=node("div",undefined,"module-heading");top.append(button("← Zurück zu Mitteilungen",closeDetail),node("h3",m.title));target.append(top);
  if(m.deleting){
   target.append(node("p","Die Löschung wurde begonnen. Bitte erneut versuchen, um die Anhänge und die Mitteilung endgültig zu entfernen.","notice"));
   if(data.can_manage)target.append(button("Löschung erneut versuchen",ev=>deleteAnnouncement(m.id,ev.currentTarget),"secondary-button danger-button"));
   return;
  }
  target.append(node("p",(m.published?"Veröffentlicht: ":"Geplant: ")+date(m.publish_at),"event-small"),node("p",m.body,"announcement-body"));
  if(data.can_manage){const audience=m.audience_all?"Alle Portalbenutzer":[...(m.groups||[]).map(r=>roleNames[r]),...data.people.filter(x=>(m.recipients||[]).includes(x.id)).map(x=>x.name)].join(", ");target.append(node("p","Empfänger: "+audience,"event-small"),button("Mitteilung bearbeiten",()=>openEditor(m)))}
  if(m.require_receipt&&m.is_recipient){if(m.confirmed)target.append(node("p","Lesebestätigung erteilt.","notice"));else target.append(button("Gelesen bestätigen",async ev=>{ev.currentTarget.disabled=true;try{await api("announcements.confirm",{id:m.id});await openDetail(m.id,{scroll:false});status("Lesebestätigung gespeichert.")}catch(e){err(e)}}, "action compact-action"))}
  target.append(node("h4","Anhänge"));
  const files=info.files||[];
  if(!files.length)target.append(node("p","Keine Anhänge.","event-small"));
  for(const f of files){const row=node("div",undefined,"ann-file");row.append(node("strong",f.name),node("span",Math.ceil(f.size_bytes/1024)+" KB"+(!f.ready?" · Upload nicht abgeschlossen":""),"event-small"));
   if(f.ready)row.append(button("Download vorbereiten",async ev=>{const b=ev.currentTarget;b.disabled=true;try{const result=await api("announcements.download",{file_id:f.id});if(!row.isConnected)return;const link=node("a","Datei herunterladen (60 Sekunden gültig)","action compact-action");link.href=result.url;link.target="_blank";link.rel="noopener noreferrer";link.download=f.name;row.append(link);b.remove()}catch(e){err(e);b.disabled=false}}));
   if(data.can_manage)row.append(button("Entfernen",async()=>{if(!confirm("Anhang entfernen?"))return;try{await api("announcements.removeFile",{file_id:f.id});await openDetail(m.id,{scroll:false});status("Anhang entfernt.")}catch(e){err(e)}}));target.append(row);
  }
  if(data.can_manage&&files.length<5){const form=node("form",undefined,"ann-upload");const label=node("label","Weitere Anhänge hinzufügen");const input=node("input");input.type="file";input.multiple=true;input.accept=".jpg,.jpeg,.png,.gif,.webp,.pdf,.docx,.xlsx,.txt";input.required=true;label.append(input);form.append(label);const send=node("button","Hochladen","action");send.type="submit";form.append(send);form.addEventListener("submit",e=>{e.preventDefault();run(form,async()=>{const files=Array.from(input.files);if(files.length+(info.files||[]).length>5)throw Error("Maximal fünf Anhänge pro Mitteilung.");await uploadFiles(m.id,files);await openDetail(m.id,{scroll:false});status("Anhänge hochgeladen.")})});target.append(form)}
  if(m.allow_comments){target.append(node("h4","Kommentare"));const list=node("ul",undefined,"ann-comments-list");for(const c of info.comments||[]){const li=node("li");li.append(node("strong",c.author),node("span",date(c.created_at),"event-small"),node("p",c.body,"announcement-body"));list.append(li)}if(!list.children.length)target.append(node("p","Noch keine Kommentare.","event-small"));else target.append(list);
   if(m.is_recipient){const form=node("form");const label=node("label","Kommentar schreiben");const input=node("textarea");input.rows=3;input.maxLength=1000;input.required=true;label.append(input);form.append(label);const send=node("button","Kommentar senden","action");send.type="submit";form.append(send);form.addEventListener("submit",e=>{e.preventDefault();run(form,async()=>{await api("announcements.comment",{id:m.id,body:input.value});await openDetail(m.id,{scroll:false});status("Kommentar veröffentlicht.")})});target.append(form)}
  }
  if(data.can_manage&&m.require_receipt&&m.published){const receipts=info.receipts||[];target.append(node("h4","Lesebestätigungen · "+receipts.filter(x=>x.confirmed_at).length+"/"+receipts.length));const list=node("ul",undefined,"participant-list");for(const r of receipts){const li=node("li");li.append(node("strong",r.name),node("span",r.confirmed_at?"Bestätigt":"Offen","response-badge "+(r.confirmed_at?"badge-yes":"badge-open")));list.append(li)}const names=node("details",undefined,"participant-names receipt-names");names.append(node("summary","Namen anzeigen"),list);target.append(names)}
 }
 document.querySelectorAll("[data-ann-filter]").forEach(b=>b.addEventListener("click",()=>{filter=b.dataset.annFilter;renderList()}));
 el("ann-delete").addEventListener("click",e=>deleteAnnouncement(editId,e.currentTarget));
 el("ann-new").addEventListener("click",()=>openEditor());el("ann-cancel").addEventListener("click",closeEditor);el("ann-all").addEventListener("change",audience);el("ann-person-search").addEventListener("input",renderPeople);
 el("ann-form").addEventListener("submit",e=>{e.preventDefault();const form=e.currentTarget;if(deletingId)return;run(form,async()=>{
  const files=Array.from(el("ann-files").files||[]);validateFiles(files);
  const groups=[...form.querySelectorAll('[name="ann-groups"]:checked')].map(x=>x.value),recipients=[...editPeople],all=el("ann-all").checked;
  if(!all&&!groups.length&&!recipients.length)throw Error("Bitte Empfänger auswählen.");
  const saved=await api("announcements.save",{id:editId,title:el("ann-subject").value,body:el("ann-body").value,audience_all:all,groups,recipients,publish_at:el("ann-publish").value,pinned:el("ann-pinned").checked,require_receipt:el("ann-receipt").checked,allow_comments:el("ann-comments").checked});
  closeEditor();await load();if(files.length){try{await uploadFiles(saved.id,files)}catch(error){await openDetail(saved.id);throw Error("Mitteilung gespeichert, aber nicht alle Anhänge hochgeladen: "+error.message)}}
  await openDetail(saved.id);status("Mitteilung gespeichert.");
 })});
 window.rfeAnnouncements={start(a){account=a;if(a.must_change_password)return;epoch++;load().catch(err)},open(){if(account){activeId=null;closeEditor();closeDetail();filter="all";el("ann-planned").open=false;renderList();load().catch(err)}},leave(){activeId=null;closeEditor();closeDetail()},stop(){epoch++;account=null;deletingId=null;el("ann-delete").disabled=false;el("ann-form").querySelector('button[type="submit"]').disabled=false;data={messages:[],people:[],can_manage:false};closeEditor();closeDetail();for(const id of ["announcements","announcement-notices","ann-list","ann-planned-list","ann-people"])if(id==="announcements")el(id).hidden=true;else el(id).replaceChildren()}};
})();