/* Guided XLSX import, invoked only inside the authorised passive administration module. */
(()=>{
 const n=(tag,text,cls)=>{const a=document.createElement(tag);if(text!==undefined)a.textContent=text;if(cls)a.className=cls;return a};
 const b=(text,fn,cls="secondary-button")=>{const a=n("button",text,cls);a.type="button";a.addEventListener("click",fn);return a};
 const norm=s=>String(s??"").toLocaleLowerCase("de").normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/ß/g,"ss").replace(/[^a-z0-9]/g,"");
 const str=v=>{if(v?.invalid)throw Error("Excel-Zelle enthält einen Fehler oder eine Formel ohne gespeichertes Ergebnis.");return String(v??"").trim()};
 const fields=[["member_number","Mitgliedsnummer",["Mitgliedsnummer","Mitglied Nr","Nummer"]],["first_name","Vorname",["Vorname"]],["last_name","Nachname",["Nachname","Name"]],["address","Anschrift",["Anschrift","Adresse","Straße"]],["postal_code","PLZ",["PLZ","Postleitzahl"]],["city","Ort",["Ort","Wohnort"]],["birthday","Geburtstag",["Geburtstag","Geburtsdatum"]],["phone","Telefon",["Telefon","Festnetz"]],["mobile","Mobil",["Mobil","Handy","Mobilnummer"]],["email","E-Mail",["E-mail","Emailadresse"]],["joined_date","Eintritt als passives Mitglied",["Eintritt als passives Mitglied","Eintritt bei RFE","Eintritt Ges.","Eintritt","Eintrittsdatum","Beginn passiv","Passiv seit","Expliziter Beginn der letzten passiven Phase"]],["society","Gesellschaft",["Gesellschaft"]],["annual_fee_cents","Jährlicher Beitrag (€)",["Jahresbeitrag","Jährlicher Beitrag","Jahresbeitrag (€)"]],["membership_status","Mitgliedsstatus",["Mitgliedsstatus","Status"]],["end","Austritts-/Sterbedatum",["Austritts-/Sterbedatum","Austrittsdatum","Sterbedatum"]],["notes","Bemerkungen",["Bemerkungen","Notizen"]]];
 const periods=[["year","Beitragsjahr",["Beitragsjahr","Jahr"]],["status","Zahlungsstatus",["Zahlungsstatus","Beitragsstatus","Status"]],["due","Sollbetrag (€)",["Sollbetrag (€)","Sollbetrag","Jahresbeitrag"]],["paid","Beitragszahlung (€)",["Beitragszahlung (€)","Bezahlt (€)","Gezahlt","Beitrag bezahlt"]],["donation","Spende (€)",["Spende (€)","Spende","Spenden"]],["paid_on","Zahlungsdatum",["Zahlungsdatum"]],["method","Zahlungsart",["Zahlungsart"]]];
 function money(v){if(v===undefined||v==="")return null;let s=str(v).replace(/\s|€/g,"");if(s.includes(","))s=s.replace(/\./g,"").replace(",",".");if(!/^\d+(?:\.\d{1,2})?$/.test(s)||Number(s)>1000000)throw Error("Ungültiger Eurobetrag.");return Math.round(Number(s)*100)}
 function date(v,is1904,partial=false){if(v===undefined||v==="")return null;let s=str(v);if(typeof v==="number"&&!(partial&&v>=1900&&v<=new Date().getFullYear()&&Number.isInteger(v))){if(v<1||v>100000||(!is1904&&v===60))throw Error("Ungültiges Excel-Datum.");const base=is1904?Date.UTC(1904,0,1):Date.UTC(1899,11,v<60?31:30);s=new Date(base+Math.floor(v)*86400000).toISOString().slice(0,10)}
  let y,m,d,mt;
  if((mt=/^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s))){[,y,m,d]=mt.map(Number)}
  else if((mt=/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(s))){[,d,m,y]=mt.map(Number)}
  else if(partial&&(mt=/^(\d{4})-(\d{1,2})$/.exec(s))){[,y,m]=mt.map(Number)}
  else if(partial&&(mt=/^(\d{1,2})[./](\d{4})$/.exec(s))){[,m,y]=mt.map(Number)}
  else if(partial&&/^\d{4}$/.test(s))y=Number(s);
  else throw Error("Datum nicht eindeutig (TT.MM.JJJJ oder JJJJ-MM-TT erwartet).");
  const check=new Date(Date.UTC(y,(m||1)-1,d||1));if(y<1900||check>new Date()||check.getUTCFullYear()!==y||check.getUTCMonth()!==(m||1)-1||check.getUTCDate()!==(d||1)||m===0||d===0)throw Error("Ungültiges Datum.");
  return partial?{end_year:y,end_month:m||null,end_day:d||null}:[y,String(m).padStart(2,"0"),String(d).padStart(2,"0")].join("-")
 }
 function matchHeader(h,aliases){return h.findIndex(v=>aliases.some(a=>norm(a)===norm(v)))}
 function select(parent,label,options,initial=""){const l=n("label",label,"passive-field"),s=n("select");for(const [v,t] of options){const o=n("option",t);o.value=v;s.append(o)}s.value=String(initial);l.append(s);parent.append(l);return s}
 function input(parent,label,type,value=""){const l=n("label",label,"passive-field"),x=n("input");x.type=type;if(type!=="file")x.value=value;l.append(x);parent.append(l);return x}
 function getVal(row,map,key){const i=map[key];return i===undefined||i===""?undefined:row[Number(i)]}
 function paidStatus(v){if(v===undefined||v==="")return null;const k=norm(str(v));if(["bezahlt","ja","x","1","ok","paid","wahr","true","erledigt"].includes(k)||["✓","✔","✅"].includes(str(v)))return "bezahlt";if(["offen","nein","0","unbezahlt","nichtbezahlt","false","falsch"].includes(k)||["✗","✘","❌"].includes(str(v)))return "offen";if(["keinedaten","keineangabe","keinmitglied","unbekannt","nichtmitglied",""].includes(k))return null;throw Error("Unbekannter Zahlungsstatus: "+str(v).slice(0,60))}
 function possible(members,member,num){return members.filter(m=>(num&&String(m.member_number)===num)||(norm(member.first_name)&&norm(member.last_name)&&norm(m.first_name)===norm(member.first_name)&&norm(m.last_name)===norm(member.last_name))||(member.email&&String(m.email).toLowerCase()===member.email.toLowerCase()))}
 function start(parent,ctx){
  let workbook=null,rows=[],sheet=0,header=0,map={},wide=[],preview=[],page=0,sequence=0;
  const intro=n("p","Excel-Datei auswählen, Spalten zuordnen und jede Zeile vor dem Import prüfen. Leere Felder überschreiben keine vorhandenen Stammdaten. Zahlungsjahre ohne Daten bleiben unbekannt.","event-small");parent.append(intro);
  const controls=n("div",undefined,"passive-fields");parent.append(controls);const type=select(controls,"Importart",[["members","Mitglieder (mit Beitragsjahren)"],["payments","Historische Beiträge (eine Zeile pro Mitglied und Jahr)"]],"members");
  const file=input(controls,"Excel-Datei (.xlsx)","file");file.accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  const config=n("div"),review=n("div");parent.append(config,review);
  const valid=()=>ctx.live()&&parent.isConnected;
  file.addEventListener("change",async()=>{if(!file.files[0])return;const stamp=++sequence;config.replaceChildren();review.replaceChildren();workbook=null;rows=[];ctx.notice("Excel-Datei wird lokal gelesen …");try{const w=await rfePassiveFiles.readXlsx(file.files[0]);if(!valid()||stamp!==sequence)return;workbook=w;sheet=0;await chooseSheet(0);ctx.notice("Bitte prüfen Sie die Spaltenzuordnung.")}catch(e){if(valid()&&stamp===sequence)ctx.notice(e.message,true)}});
  type.addEventListener("change",()=>{if(workbook)setup()});
  async function chooseSheet(i){const stamp=++sequence;sheet=i;try{const r=await workbook.rows(i);if(!valid()||stamp!==sequence)return;rows=r;header=Math.max(0,rows.slice(0,30).findIndex(row=>row.some(v=>norm(v)==="vorname")&&row.some(v=>["nachname","name"].includes(norm(v)))));setup()}catch(e){if(valid())ctx.notice(e.message,true)}}
  const head=()=>rows[header]||[];
  const options=()=>[["","Nicht übernehmen"],...Array.from({length:Math.max(head().length,...rows.slice(header+1,header+21).map(r=>r.length))},(_,i)=>[String(i),"Spalte "+(i+1)+" · "+(typeof head()[i]==="object"?"Fehler":String(head()[i]??"(ohne Überschrift)"))])];
  function setup(){
   if(!workbook||!valid())return;review.replaceChildren();config.replaceChildren();const choose=n("div",undefined,"passive-fields");config.append(choose);
   const sh=select(choose,"Tabellenblatt",workbook.sheets.map((x,i)=>[String(i),x.name]),sheet);sh.addEventListener("change",()=>chooseSheet(Number(sh.value)));
   const hr=select(choose,"Zeile mit Spaltenüberschriften",Array.from({length:Math.min(50,rows.length)},(_,i)=>[String(i),"Zeile "+(i+1)+" · "+rows[i].filter(v=>v!==undefined&&v!=="").slice(0,4).map(v=>typeof v==="object"?"Fehler":String(v)).join(" | ")]),header);hr.addEventListener("change",()=>{header=Number(hr.value);setup()});
   const list=type.value==="members"?fields:[...fields.slice(0,3),...periods];map={};wide=[];const panel=n("div",undefined,"passive-panel");panel.append(n("h3","Spaltenzuordnung"));
   const mappings=n("div",undefined,"passive-fields");panel.append(mappings);const opts=options();
   for(const [key,label,aliases] of list){const index=matchHeader(head(),aliases);const s=select(mappings,label,opts,index<0?"":String(index));map[key]=s.value;s.addEventListener("change",()=>{map[key]=s.value;review.replaceChildren()})}
   config.append(panel);
   if(type.value==="members"){
    const years=n("div",undefined,"passive-panel");years.append(n("h3","Historische Beitragsjahre"),n("p","Optional. Bei einem bloßen Bezahlt-Vermerk wird der zugeordnete Sollbetrag (sonst der Jahresbeitrag) gebucht. Unbekannte oder leere Zellen werden nicht als offen verbucht.","event-small"));config.append(years);
    const target=n("div");years.append(target);
    function addYear(initial={}){if(target.children.length>=60)return;const row=n("div",undefined,"passive-fields passive-import-period"),p={};wide.push(p);const y=input(row,"Beitragsjahr","number",initial.year||new Date().getFullYear());y.min="1900";y.max=String(new Date().getFullYear());p.year=y.value;y.addEventListener("input",()=>{p.year=y.value;review.replaceChildren()});
      for(const [key,label] of periods.slice(1,5)){const s=select(row,label,opts,initial[key]??"");p[key]=s.value;s.addEventListener("change",()=>{p[key]=s.value;review.replaceChildren()})}
      row.append(b("Jahr entfernen",()=>{wide=wide.filter(x=>x!==p);row.remove();review.replaceChildren()}));target.append(row)
    }
    const auto=new Map();for(const [i,h] of head().entries()){const raw=String(h??""),m=raw.match(/\b(19\d{2}|20\d{2})\b/);if(!m||Number(m[1])>new Date().getFullYear())continue;const key=norm(raw.replace(m[1],""));const field=key.includes("spende")?"donation":key.includes("soll")||key.includes("jahresbeitrag")?"due":key.includes("zahlung")&&!key.includes("status")||key.includes("betragbezahlt")?"paid":key===""||key.includes("status")?"status":null;if(field){const x=auto.get(m[1])||{year:m[1]};x[field]=String(i);auto.set(m[1],x)}}for(const item of auto.values())addYear(item);years.append(b("+ Beitragsjahr zuordnen",()=>addYear()))
   }
   config.append(b("Vorschau erstellen",makePreview,"action"));
  }
  function parsePeriod(row,spec,fee){const status=paidStatus(getVal(row,spec,"status")),due=money(getVal(row,spec,"due")),p=money(getVal(row,spec,"paid")),don=money(getVal(row,spec,"donation"));if(status===null&&due===null&&p===null&&don===null)return null;
   const y=Number(spec.year);if(!Number.isInteger(y)||y<1900||y>new Date().getFullYear())throw Error("Ungültiges Beitragsjahr.");const expected=due??fee;let paid=p??(status==="bezahlt"?expected:0),donation=don??0;if(paid>expected){donation+=paid-expected;paid=expected}
   if(expected<=0||donation>100000000||status==="bezahlt"&&paid<expected||status==="offen"&&paid>=expected)throw Error("Zahlungsstatus und Betrag widersprechen sich.");
   return {year:y,due_cents:expected,paid_cents:paid,donation_cents:donation,paid_on:date(getVal(row,spec,"paid_on"),workbook.date1904),method:str(getVal(row,spec,"method"))}
  }
  function makePreview(){
   preview=[];page=0;review.replaceChildren();if(type.value==="members"&&(!map.first_name||!map.last_name)&&!(map.first_name==="0"||map.last_name==="0")){ctx.notice("Bitte Vor- und Nachname zuordnen.",true);return}
   if(type.value==="members"&&(map.first_name===""||map.last_name==="")){ctx.notice("Vor- und Nachname müssen zugeordnet sein.",true);return}
   if(type.value==="payments"&&(map.year===""||map.member_number===""&&(map.first_name===""||map.last_name===""))){ctx.notice("Mitgliedsnummer oder Vor-/Nachname und Beitragsjahr zuordnen.",true);return}
   if(type.value==="members"&&new Set(wide.map(p=>p.year)).size!==wide.length){ctx.notice("Jedes Beitragsjahr darf nur einmal zugeordnet werden.",true);return}
   for(let i=header+1;i<rows.length;i++){const row=rows[i];if(!row.some(v=>v!==undefined&&v!==""))continue;let item={line:i+1,member:{},periods:[],candidates:[],decision:"",error:"",status:"",row};try{
    const num=str(getVal(row,map,"member_number"));for(const [k] of fields.slice(1)){if(type.value==="payments"&&!["first_name","last_name"].includes(k))continue;const raw=getVal(row,map,k);if(raw===undefined||raw==="")continue;if(k==="joined_date"){const j=date(raw,workbook.date1904,true);item.member.joined_date=j.end_day?[j.end_year,String(j.end_month).padStart(2,"0"),String(j.end_day).padStart(2,"0")].join("-"):null;item.member.joined_year=j.end_day?null:j.end_year;item.member.joined_month=j.end_day?null:j.end_month}else if(k==="birthday")item.member[k]=date(raw,workbook.date1904);else if(k==="annual_fee_cents")item.member[k]=money(raw);else if(k==="end")Object.assign(item.member,date(raw,workbook.date1904,true));else if(k==="society"){const s=ctx.data.societies.find(s=>norm(s.name)===norm(raw));item.member.society_id=s?.id||"";item.member.society_other=s?"":str(raw)}else if(k==="membership_status"){const st=norm(raw);if(!["passiv","ausgetreten","verstorben"].includes(st))throw Error("Unbekannter Mitgliedsstatus.");item.member[k]=st}else item.member[k]=str(raw)}
    if(type.value==="members"&&(!item.member.first_name||!item.member.last_name))throw Error("Vor- und Nachname fehlen.");
    item.candidates=possible(ctx.data.members,item.member,num);item.label=[item.member.first_name,item.member.last_name].filter(Boolean).join(" ")||("Mitgliedsnummer "+num);item.num=num;
    const fallback=item.member.annual_fee_cents??(item.candidates.length===1?item.candidates[0].annual_fee_cents:2500);
    if(type.value==="members"){item.periods=wide.map(p=>parsePeriod(row,p,fallback)).filter(Boolean);item.decision=item.candidates.length?"":"new"}
    else {const spec={...map,year:str(getVal(row,map,"year"))};const single=parsePeriod(row,spec,fallback);if(!single)throw Error("Keine Beitragsdaten vorhanden.");item.periods=[single];item.decision=item.candidates.length===1?"payments:"+item.candidates[0].id:""}
    if(preview.some(x=>x.label&&norm(x.label)===norm(item.label)&&type.value==="members"&&!x.error)){item.decision="";item.sameFile=true}
   }catch(e){item.error=e.message;item.decision="skip"}preview.push(item)}
   renderPreview();ctx.notice(preview.length+" Zeilen zur Prüfung.");
  }
  function renderPreview(){
   review.replaceChildren();const panel=n("div",undefined,"passive-panel");panel.append(n("h3","Importvorschau"),n("p","Vorhandene Zahlungen werden nicht überschrieben; abweichende Buchungen werden abgelehnt. Jede Zeile wird vollständig oder gar nicht gespeichert.","event-small"));
   const counts=n("p",preview.length+" Zeilen · "+preview.filter(x=>x.error).length+" mit Fehlern","event-small");panel.append(counts);const list=n("div");panel.append(list);
   const from=page*20;for(const item of preview.slice(from,from+20)){const card=n("article",undefined,"passive-panel passive-import-card");card.append(n("strong","Excel-Zeile "+item.line+" · "+(item.label||"Unvollständige Angaben")));if(item.error)card.append(n("p",item.error,"passive-status-error"));else{
    if(item.candidates.length||item.sameFile)card.append(n("p","Mögliches Duplikat – bitte Entscheidung prüfen.","event-small"));
    const opts=[["","Bitte entscheiden"],["skip","Überspringen"]];
    if(type.value==="members")opts.push(["new","Als neues Mitglied anlegen"]);
    if(type.value==="members"&&item.candidates.some(c=>!ctx.canEditEntry(c)))card.append(n("p","Bei einem Mitglied mit Wechselhistorie bleibt das gespeicherte passive Eintrittsdatum erhalten.","event-small"));
    for(const c of item.candidates)opts.push([(type.value==="payments"?"payments:":"update:")+c.id,(type.value==="payments"?"Beiträge zuordnen: ":"Stammdaten aktualisieren: ")+c.first_name+" "+c.last_name+" · Nr. "+c.member_number]);
    const decision=select(card,"Importentscheidung",opts,item.decision);decision.disabled=!!item.status;decision.addEventListener("change",()=>{item.decision=decision.value;updateCount()});
    const details=n("details");details.append(n("summary","Stammdaten und Beitragsdaten ansehen"));const dl=n("dl",undefined,"passive-detail-grid");
    for(const [key,value] of Object.entries(item.member)){if(["society_id","joined_year","joined_month"].includes(key))continue;const part=n("div");part.append(n("dt",fields.find(f=>f[0]===key)?.[1]||key),n("dd",key==="annual_fee_cents"?(value/100).toFixed(2)+" €":key==="joined_date"?(value||[item.member.joined_year,item.member.joined_month?String(item.member.joined_month).padStart(2,"0"):null].filter(Boolean).join("-")):String(value??"")));dl.append(part)}details.append(dl);
    for(const p of item.periods)details.append(n("p",p.year+" · Soll "+(p.due_cents/100).toFixed(2)+" € · Zahlung "+(p.paid_cents/100).toFixed(2)+" € · Spende "+(p.donation_cents/100).toFixed(2)+" €","event-small"));
    card.append(details);
   }if(item.status)card.append(n("p",item.status,item.status.startsWith("Fehler")?"passive-status-error":"event-small"));list.append(card)}
   const nav=n("div",undefined,"passive-actions"),prev=b("← Vorherige",()=>{page--;renderPreview()}),next=b("Nächste →",()=>{page++;renderPreview()});prev.disabled=page===0;next.disabled=from+20>=preview.length;nav.append(prev,n("span","Seite "+(page+1)+" / "+Math.max(1,Math.ceil(preview.length/20))),next);panel.append(nav);
   const go=b("Ausgewählte Zeilen importieren",run,"action");panel.append(go);review.append(panel);
   function updateCount(){const pending=preview.filter(x=>!x.error&&!x.status&&!x.decision).length,chosen=preview.filter(x=>!x.error&&!x.status&&x.decision&&x.decision!=="skip").length;go.disabled=!chosen||!!pending;counts.textContent=chosen+" ausgewählt · "+pending+" Entscheidungen offen · "+preview.filter(x=>x.error).length+" fehlerhafte Zeilen (übersprungen)"}
   updateCount()
  }
  async function run(){const selected=preview.filter(x=>!x.error&&!x.status&&x.decision&&x.decision!=="skip");if(!selected.length||preview.some(x=>!x.error&&!x.status&&!x.decision)||!ctx.lock())return;
   const controls=[...parent.querySelectorAll("button,input,select")];controls.forEach(x=>x.disabled=true);let ok=0,bad=0;
   try{for(const item of selected){if(!valid())break;ctx.notice("Importiere "+(ok+bad+1)+" von "+selected.length+" …");const [mode,existing_id]=item.decision.split(":");try{let member={...item.member};if(mode==="payments")member={};
    if(Object.hasOwn(member,"joined_date")){
     const candidate=mode==="update"?ctx.data.members.find(c=>c.id===existing_id):null;
     const incoming=member.joined_date||[member.joined_year,member.joined_month?String(member.joined_month).padStart(2,"0"):null].filter(Boolean).join("-");
     if(candidate&&(!ctx.canEditEntry(candidate)||ctx.joinedIso(candidate)===incoming)){delete member.joined_date;delete member.joined_year;delete member.joined_month}
     else member.passive_start_date=null;
    }
    const r=await ctx.write({mode,existing_id,member,allow_duplicate:mode==="new"&&(item.candidates.length>0||item.sameFile),periods:item.periods});if(!valid())return;item.status="Importiert · "+r.periods_imported+" Beitragsjahre übernommen · "+r.periods_unchanged+" unverändert";ok++}catch(e){if(!valid())return;item.status="Fehler: "+e.message;bad++}}if(valid()){await ctx.reload();if(valid()){renderPreview();ctx.notice(ok+" Zeilen importiert, "+bad+" fehlgeschlagen. Fehlerhafte Zeilen bleiben unverändert.",bad>0)}}}finally{ctx.unlock();if(valid()){controls.forEach(x=>{if(x.isConnected)x.disabled=false});renderPreview()}}
  }
 }
 window.rfePassiveImport={start}
})();
