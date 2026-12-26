(()=>{
 const el=id=>document.getElementById(id);
 let account=null, state=null, selected=null, instruments=[], generation=0, busy=false;
 const node=(tag,value,cls)=>{const x=document.createElement(tag);if(value!==undefined)x.textContent=value;if(cls)x.className=cls;return x};
 const btn=(label,fn)=>{const x=node("button",label,"secondary-button");x.type="button";x.addEventListener("click",fn);return x};
 const names=m=>m.first_name+" "+m.last_name;
 const roles=m=>(m.roles||[]).map(r=>roleLabels[r]||r).join(" · ")||"Mitglied";
 const date=v=>v?v.split("-").reverse().join("."):"–";
 const messages=(msg,error=false)=>{el("members-summary").textContent=msg;el("members-summary").classList.toggle("error",error)};
 function closeEditor(){selected=null;instruments=[];el("members-editor").hidden=true;el("members-form").reset();el("mem-instruments").replaceChildren()}
 function clear(){generation++;state=null;busy=false;closeEditor();el("members-list").replaceChildren();el("members-instrument-options").replaceChildren();el("members-summary").textContent="";el("members-own").disabled=true;el("members-export").hidden=true;el("members-export").disabled=false;el("members-inactive-wrap").hidden=true;el("members-inactive").checked=false}
 function render(){
  if(!state)return;
  const list=el("members-list"),query=el("members-search").value.trim().toLocaleLowerCase("de"),role=el("members-role").value;
  list.replaceChildren();let count=0;
  for(const m of state.members){
   if(m.active===false&&!el("members-inactive").checked)continue;
   if(role&&!m.roles.includes(role))continue;
   if(query&&![names(m),m.last_name+" "+m.first_name,...m.instruments,m.board_function].join(" ").toLocaleLowerCase("de").includes(query))continue;
   count++;const card=node("article",undefined,"account-panel member-card");
   card.append(node("h3",names(m)),node("p",roles(m)));
   if(m.board_function)card.append(node("p",m.board_function));
   card.append(node("p",m.instruments.length?m.instruments.join(" · "):"Keine Instrumente eingetragen","event-small"));
   if(m.active===false)card.append(node("p","Konto deaktiviert","event-small"));
   if(state.can_manage||m.own){
    const details=node("details"),summary=node("summary","Profildaten"),dl=node("dl");
    for(const [label,value] of [["Telefon",m.phone],["E-Mail",m.email],["Geburtsdatum",date(m.birth_date)],["Eintrittsdatum",date(m.joined_date)],["Anschrift",m.address]]){dl.append(node("dt",label),node("dd",value||"–"))}
    details.append(summary,dl);card.append(details,btn(m.own?"Eigenes Profil bearbeiten":"Profil bearbeiten",()=>edit(m)));
   }
   list.append(card);
  }
  messages(count===1?"1 Mitglied":count+" Mitglieder");
 }
 function showInstruments(){
  const target=el("mem-instruments");target.replaceChildren();
  instruments.forEach((v,i)=>{const b=btn(v+" ×",()=>{instruments.splice(i,1);showInstruments()});b.setAttribute("aria-label",v+" entfernen");target.append(b)});
 }
 function addInstrument(){
  const text=el("mem-instrument").value.trim();if(!text)return;
  if(instruments.length>=20){messages("Maximal 20 Instrumente.",true);return}
  if(!instruments.some(x=>x.toLocaleLowerCase("de")===text.toLocaleLowerCase("de")))instruments.push(text);
  el("mem-instrument").value="";showInstruments();
 }
 function edit(m){
  if(!state||(!state.can_manage&&!m.own))return;selected=m;
  el("members-editor-title").textContent=m.own?"Mein Profil":names(m)+" bearbeiten";
  for(const [id,key] of [["mem-first","first_name"],["mem-last","last_name"],["mem-phone","phone"],["mem-email","email"],["mem-birth","birth_date"],["mem-address","address"],["mem-entry","joined_date"],["mem-board","board_function"]])el(id).value=m[key]||"";
  instruments=[...m.instruments];el("mem-instrument").value="";showInstruments();
  el("mem-entry-wrap").hidden=!state.can_manage;el("mem-entry").disabled=!state.can_manage;
  const board=state.can_manage&&m.roles.includes("vorstand");el("mem-board-wrap").hidden=!board;el("mem-board").disabled=!board;
  el("members-editor").hidden=false;el("mem-first").focus();
 }
 async function load(){
  const g=++generation;messages("Mitglieder werden geladen …");el("members-own").disabled=true;
  try{
   const data=await api("members.list");if(g!==generation||!account)return;state=data;
   el("members-own").disabled=!data.members.some(m=>m.own);el("members-inactive-wrap").hidden=!data.can_manage;el("members-export").hidden=!data.can_export;
   const opts=[...new Set(data.members.flatMap(m=>m.instruments))].sort((a,b)=>a.localeCompare(b,"de"));
   el("members-instrument-options").replaceChildren(...opts.map(v=>{const o=node("option");o.value=v;return o}));render();
  }catch(e){if(g===generation)messages(e.message,true)}
 }
 el("members-search").addEventListener("input",render);el("members-role").addEventListener("change",render);el("members-inactive").addEventListener("change",render);
 el("members-own").addEventListener("click",()=>{const m=state?.members.find(m=>m.own);if(m)edit(m)});
 el("members-cancel").addEventListener("click",closeEditor);el("mem-add").addEventListener("click",addInstrument);
 el("mem-instrument").addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();addInstrument()}});
 el("members-form").addEventListener("submit",async e=>{
  e.preventDefault();if(!selected||busy||!state)return;const g=generation,m=selected;
  if(el("mem-instrument").value.trim()){const pending=el("mem-instrument").value;addInstrument();if(el("mem-instrument").value===pending)return}
  const payload={user_id:m.user_id,instruments:[...instruments]};
  for(const [id,key] of [["mem-first","first_name"],["mem-last","last_name"],["mem-phone","phone"],["mem-email","email"],["mem-birth","birth_date"],["mem-address","address"]])payload[key]=el(id).value.trim();
  if(state.can_manage){payload.joined_date=el("mem-entry").value;payload.board_function=el("mem-board").disabled?"":el("mem-board").value.trim()}
  busy=true;const submit=e.currentTarget.querySelector('button[type="submit"]');submit.disabled=true;
  try{await api("members.save",payload);if(g!==generation||!account)return;if(m.own){account.first_name=payload.first_name;account.last_name=payload.last_name;el("welcome").textContent=names(account)}closeEditor();await load();if(account&&!el("members").hidden)messages("Profil gespeichert.");}
  catch(err){if(g===generation)messages(err.message,true)}finally{busy=false;submit.disabled=false}
 });
 function csv(value){let s=String(value??"");if(/^[\s\u0000-\u001f]*[=+\-@]/.test(s)||/^[\t\r\n]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"'}
 el("members-export").addEventListener("click",async()=>{
  if(!state?.can_export||!confirm("Mitgliederliste einschließlich vertraulicher Profildaten herunterladen?"))return;
  const g=generation;el("members-export").disabled=true;
  try{
   const result=await api("members.export");if(g!==generation||!account||!result.can_export)return;
   const rows=[["Vorname","Nachname","Vereinsrollen","Instrumente","Telefon","E-Mail","Geburtsdatum","Eintrittsdatum","Anschrift","Vorstandsfunktion","Kontostatus"],...result.members.map(m=>[m.first_name,m.last_name,roles(m),m.instruments.join(", "),m.phone,m.email,m.birth_date,m.joined_date,m.address,m.board_function,m.active?"Aktiv":"Deaktiviert"])];
   const url=globalThis.URL.createObjectURL(new Blob(["\ufeff"+rows.map(r=>r.map(csv).join(";")).join("\r\n")],{type:"text/csv;charset=utf-8"}));
   const a=node("a");a.href=url;a.download="RFE-Mitgliederliste.csv";a.click();setTimeout(()=>globalThis.URL.revokeObjectURL(url),1000);
  }catch(e){if(g===generation)messages(e.message,true)}finally{el("members-export").disabled=false}
 });
 window.rfeMembers={start(a){account=a},open(){clear();el("members-search").value="";el("members-role").value="";load()},close(){clear()},stop(){clear();account=null}};
})();