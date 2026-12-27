(()=>{
 const el=id=>document.getElementById(id);
 let account=null, state=null, selected=null, generation=0, busy=false, detailId=null;
 const node=(tag,value,cls)=>{const x=document.createElement(tag);if(value!==undefined)x.textContent=value;if(cls)x.className=cls;return x};
 const btn=(label,fn)=>{const x=node("button",label,"secondary-button");x.type="button";x.addEventListener("click",fn);return x};
 const names=m=>m.first_name+" "+m.last_name;
 const roles=m=>(m.roles||[]).map(r=>roleLabels[r]||r).join(" · ")||"Mitglied";
 const date=v=>v?v.split("-").reverse().join("."):"–";
 const messages=(msg,error=false)=>{el("members-summary").textContent=msg;el("members-summary").classList.toggle("error",error)};
 function view(which){for(const id of ["overview","detail","editor"])el("members-"+id).hidden=id!==which;window.scrollTo({top:0,behavior:"instant"})}
 function closeEditor(){if(busy)return;selected=null;el("members-form").reset();const m=state?.members.find(m=>m.user_id===detailId);if(m)detail(m);else view("overview")}
 function clear(){generation++;state=null;busy=false;detailId=null;selected=null;el("members-form").reset();el("members-detail-content").replaceChildren();el("members-detail-title").textContent="";view("overview");el("members-list").replaceChildren();el("members-summary").textContent="";el("members-own").disabled=true;el("members-export").hidden=true;el("members-export").disabled=false;el("members-inactive-wrap").hidden=true;el("members-inactive").checked=false}
 function detail(m){
  if(!state)return;detailId=m.user_id;selected=null;
  el("members-detail-title").textContent=names(m);
  const target=el("members-detail-content"),dl=node("dl",undefined,"profile-data");target.replaceChildren();
  const data=[["Vereinsrollen",roles(m)],["Spielbare Instrumente",m.instruments.join(" · ")||"Keine Instrumente eingetragen"],["Festes Instrument",m.fixed_instrument||"Nicht festgelegt"]];
  if(m.board_function)data.push(["Vorstandsfunktion",m.board_function]);
  if(state.can_manage||m.own)data.push(["Telefon",m.phone],["E-Mail",m.email],["Geburtsdatum",date(m.birth_date)],["Eintrittsdatum",date(m.joined_date)],["Anschrift",m.address]);
  if(state.can_manage&&m.active===false)data.push(["Kontostatus","Deaktiviert"]);
  for(const [label,value] of data)dl.append(node("dt",label),node("dd",value||"–"));
  target.append(dl);el("members-edit").hidden=!state.can_manage&&!m.own;view("detail");el("members-detail-title").focus();
 }
 function render(){
  if(!state)return;
  const list=el("members-list"),query=el("members-search").value.trim().toLocaleLowerCase("de"),role=el("members-role").value,instrument=el("members-instrument").value;
  list.replaceChildren();let count=0;
  for(const m of [...state.members].sort((a,b)=>a.last_name.localeCompare(b.last_name,"de")||a.first_name.localeCompare(b.first_name,"de"))){
   if(m.active===false&&!el("members-inactive").checked)continue;
   if(role&&!m.roles.includes(role))continue;
   if(instrument&&!m.instruments.includes(instrument))continue;
   if(query&&![names(m),m.last_name+" "+m.first_name].some(n=>n.toLocaleLowerCase("de").includes(query)))continue;
   count++;const card=node("button",undefined,"member-card directory-row");card.type="button";
   const initials=node("span",(m.first_name[0]||"")+(m.last_name[0]||""),"directory-avatar");initials.setAttribute("aria-hidden","true");
   const body=node("span",undefined,"directory-row-content");body.append(node("strong",names(m)),node("span",roles(m),"directory-meta"));
   if(m.instruments.length)body.append(node("span",m.instruments.join(" · "),"directory-meta"));if(m.fixed_instrument)body.append(node("span","Fest: "+m.fixed_instrument,"directory-meta"));
   if(m.active===false)body.append(node("span","Konto deaktiviert","directory-meta"));
   const arrow=node("span","›","inbox-chevron");arrow.setAttribute("aria-hidden","true");
   card.append(initials,body,arrow);card.addEventListener("click",()=>detail(m));list.append(card);
  }
  messages(count===1?"1 Mitglied":count+" Mitglieder");
  if(!count)list.append(node("p","Keine passenden Mitglieder gefunden.","event-small"));
 }
 function fixedOptions(current=el("mem-fixed").value){
  const select=el("mem-fixed"),first=node("option","Nicht festgelegt");first.value="";select.replaceChildren(first);
  for(const x of el("mem-instruments").querySelectorAll('input[name="mem-instruments"]:checked')){const option=node("option",x.value);option.value=x.value;select.append(option)}
  select.value=[...select.options].some(o=>o.value===current)?current:"";
 }
 el("mem-instruments").addEventListener("change",()=>fixedOptions());
 function edit(m){
  if(!state||(!state.can_manage&&!m.own))return;selected=m;
  el("members-editor-title").textContent=m.own?"Mein Profil":names(m)+" bearbeiten";
  for(const [id,key] of [["mem-first","first_name"],["mem-last","last_name"],["mem-phone","phone"],["mem-email","email"],["mem-birth","birth_date"],["mem-address","address"],["mem-entry","joined_date"],["mem-board","board_function"]])el(id).value=m[key]||"";
  el("mem-instruments").querySelectorAll('input[name="mem-instruments"]').forEach(box=>box.checked=m.instruments.includes(box.value));fixedOptions(m.fixed_instrument||"");
  el("mem-entry-wrap").hidden=!state.can_manage;el("mem-entry").disabled=!state.can_manage;
  const board=state.can_manage&&m.roles.includes("vorstand");el("mem-board-wrap").hidden=!board;el("mem-board").disabled=!board;
  el("members-management-fields").hidden=!state.can_manage;view("editor");el("mem-first").focus();
 }
 async function load(){
  const g=++generation;messages("Mitglieder werden geladen …");el("members-own").disabled=true;
  try{
   const data=await api("members.list");if(g!==generation||!account)return;state=data;
   el("members-own").disabled=!data.members.some(m=>m.own);el("members-inactive-wrap").hidden=!data.can_manage;el("members-export").hidden=!data.can_export;
   render();
  }catch(e){if(g===generation)messages(e.message,true)}
 }
 el("members-search").addEventListener("input",render);el("members-role").addEventListener("change",render);el("members-inactive").addEventListener("change",render);el("members-instrument").addEventListener("change",render);
 el("members-back").addEventListener("click",()=>{detailId=null;view("overview")});el("members-edit").addEventListener("click",()=>{const m=state?.members.find(m=>m.user_id===detailId);if(m)edit(m)});
 el("members-own").addEventListener("click",()=>{const m=state?.members.find(m=>m.own);if(m){detailId=null;edit(m)}});
 el("members-cancel").addEventListener("click",closeEditor);
 el("members-form").addEventListener("submit",async e=>{
  e.preventDefault();if(!selected||busy||!state)return;const g=generation,m=selected;
  const payload={user_id:m.user_id,fixed_instrument:el("mem-fixed").value,instruments:[...el("mem-instruments").querySelectorAll('input[name="mem-instruments"]:checked')].map(box=>box.value)};
  for(const [id,key] of [["mem-first","first_name"],["mem-last","last_name"],["mem-phone","phone"],["mem-email","email"],["mem-birth","birth_date"],["mem-address","address"]])payload[key]=el(id).value.trim();
  if(state.can_manage){payload.joined_date=el("mem-entry").value;payload.board_function=el("mem-board").disabled?"":el("mem-board").value.trim()}
  busy=true;const submit=e.currentTarget.querySelector('button[type="submit"]');submit.disabled=true;
  try{await api("members.save",payload);if(g!==generation||!account)return;if(m.own){account.first_name=payload.first_name;account.last_name=payload.last_name;el("welcome").textContent="Hallo "+account.first_name+"!"}selected=null;el("members-form").reset();await load();if(account&&!el("members").hidden){const updated=state?.members.find(x=>x.user_id===detailId);if(updated)detail(updated);else view("overview");status("Profil gespeichert.");}}
  catch(err){if(g===generation)status(err.message,true)}finally{busy=false;submit.disabled=false}
 });
 function csv(value){let s=String(value??"");if(/^[\s\u0000-\u001f]*[=+\-@]/.test(s)||/^[\t\r\n]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"'}
 el("members-export").addEventListener("click",async()=>{
  if(!state?.can_export||!confirm("Mitgliederliste einschließlich vertraulicher Profildaten herunterladen?"))return;
  const g=generation;el("members-export").disabled=true;
  try{
   const result=await api("members.export");if(g!==generation||!account||!result.can_export)return;
   const rows=[["Vorname","Nachname","Vereinsrollen","Spielbare Instrumente","Festes Instrument","Telefon","E-Mail","Geburtsdatum","Eintrittsdatum","Anschrift","Vorstandsfunktion","Kontostatus"],...result.members.map(m=>[m.first_name,m.last_name,roles(m),m.instruments.join(", "),m.fixed_instrument,m.phone,m.email,m.birth_date,m.joined_date,m.address,m.board_function,m.active?"Aktiv":"Deaktiviert"])];
   const url=globalThis.URL.createObjectURL(new Blob(["\ufeff"+rows.map(r=>r.map(csv).join(";")).join("\r\n")],{type:"text/csv;charset=utf-8"}));
   const a=node("a");a.href=url;a.download="RFE-Mitgliederliste.csv";a.click();setTimeout(()=>globalThis.URL.revokeObjectURL(url),1000);
  }catch(e){if(g===generation)messages(e.message,true)}finally{el("members-export").disabled=false}
 });
 window.rfeMembers={start(a){account=a},async open(ownProfile=false){clear();el("members-search").value="";el("members-role").value="";el("members-instrument").value="";await load();if(ownProfile&&account&&!el("members").hidden){const m=state?.members.find(m=>m.own);if(m)edit(m)}},close(){clear()},stop(){clear();account=null}};
})();