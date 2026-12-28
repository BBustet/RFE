// RFE membership API. All access is verified against Auth and the server-side account table.
const URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const CORS = {"Access-Control-Allow-Origin":"https://bbustet.github.io","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS","Vary":"Origin","Cache-Control":"no-store"};
class HttpError extends Error {constructor(public status:number,message:string){super(message)}}
function reply(data:unknown,status=200){return new Response(JSON.stringify(data),{status,headers:{...CORS,"Content-Type":"application/json"}})}
async function call(path:string,method="GET",body?:unknown,token=SERVICE,key=SERVICE){
  const res=await fetch(URL+path,{method,headers:{apikey:key,Authorization:"Bearer "+token,"Content-Type":"application/json",Prefer:"return=representation"},...(body===undefined?{}:{body:JSON.stringify(body)})});
  if(!res.ok) throw new HttpError(res.status,"Die Anfrage konnte nicht ausgeführt werden.");
  return await res.json().catch(()=>null);
}
const table="/rest/v1/rfe_accounts";
const fields="user_id,username,first_name,last_name,roles,is_admin,is_owner,active,must_change_password";
const filter=(id:string)=>"?user_id=eq."+encodeURIComponent(id);
const uuid=(s:unknown)=>typeof s==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
function fail(status:number,message:string):never {throw new HttpError(status,message)}
function shortName(val:unknown){if(typeof val!=="string"||!val.trim()||val.trim().length>100)fail(400,"Bitte Vor- und Nachnamen eingeben.");return (val as string).trim()}
function slug(val:string){const s=val.split(/[\s-]+/)[0].toLowerCase().replace(/ä/g,"ae").replace(/ö/g,"oe").replace(/ü/g,"ue").replace(/ß/g,"ss").normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]/g,"");if(!s||s.length>48)fail(400,"Aus dem Namen konnte kein Benutzername erstellt werden.");return s}
const validRoles=["vorstand","aktiv","unterstuetzer"];
function roles(value:unknown){if(!Array.isArray(value)||value.some(x=>!validRoles.includes(x)))fail(400,"Ungültige Rolle.");return [...new Set(value as string[])]}
function temporary(){
 const alphabet="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!_";
 // 64 characters: each random byte supplies six unbiased bits.
 let value:string;
 do{value=Array.from(crypto.getRandomValues(new Uint8Array(8)),x=>alphabet[x&63]).join("");}
 while(!/[A-Z]/.test(value)||!/[a-z]/.test(value)||!/[0-9]/.test(value)||!/[!_]/.test(value));
 return value;
}
async function account(id:string){const result=await call(table+filter(id)+"&select="+fields);return result?.[0]}
async function patch(id:string,body:unknown){return await call(table+filter(id),"PATCH",body)}
const bucket="rfe-announcements";
const maxFile=5*1024*1024;
const fileTypes:Record<string,string>={jpg:"image/jpeg",jpeg:"image/jpeg",png:"image/png",webp:"image/webp",gif:"image/gif",pdf:"application/pdf",docx:"application/vnd.openxmlformats-officedocument.wordprocessingml.document",xlsx:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",txt:"text/plain"};
function fileBytes(input:any){
 if(typeof input.name!=="string"||input.name.length<1||input.name.length>180||/[\\/\x00-\x1f\x7f]/.test(input.name)||typeof input.content!=="string"||input.content.length>Math.ceil(maxFile/3)*4)fail(400,"Ungültige Datei.");
 const ext=input.name.split(".").pop()?.toLowerCase()||"",mime=fileTypes[ext];
 if(!mime||mime!==input.mime)fail(400,"Dieser Dateityp wird nicht unterstützt.");
 let bytes:Uint8Array;
 try{bytes=Uint8Array.from(atob(input.content),c=>c.charCodeAt(0))}catch{fail(400,"Ungültige Dateidaten.")}
 if(bytes.length<1||bytes.length>maxFile)fail(400,"Die Datei darf maximal 5 MB groß sein.");
 const starts=(s:number[])=>s.every((v,i)=>bytes[i]===v);
 const str=(i:number,n:number)=>String.fromCharCode(...bytes.slice(i,i+n));
 let valid=false;
 switch(ext){
 case"jpg":case"jpeg":valid=starts([255,216,255]);break;
 case"png":valid=starts([137,80,78,71,13,10,26,10]);break;
 case"webp":valid=str(0,4)==="RIFF"&&str(8,4)==="WEBP";break;
 case"gif":valid=str(0,6)==="GIF87a"||str(0,6)==="GIF89a";break;
 case"pdf":valid=str(0,5)==="%PDF-";break;
 case"docx":case"xlsx":valid=starts([80,75,3,4]);break;
 case"txt":try{new TextDecoder("utf-8",{fatal:true}).decode(bytes);valid=!bytes.includes(0)}catch{}break;
 }
 if(!valid)fail(400,"Dateiinhalt und Dateityp stimmen nicht überein.");
 return {bytes,mime,name:input.name};
}
async function ann(actor:string,action:string,input:unknown){
 const result=await call("/rest/v1/rpc/rfe_announcements_api","POST",{p_actor:actor,p_action:action,p_input:input});
 if(result?.error)fail(Number(result.status)||400,String(result.error));return result;
}
function objectPath(p:unknown){if(typeof p!=="string"||!p.split("/").every(x=>uuid(x))||p.split("/").length!==2)fail(500,"Ungültiger Speicherpfad.");return p as string;}
async function removeObject(path:string){await call("/storage/v1/object/"+bucket,"DELETE",{prefixes:[objectPath(path)]})}
const passiveBucket="rfe-passive-documents";
async function passiveDoc(actor:string,action:string,input:unknown){
 const result=await call("/rest/v1/rpc/rfe_passive_documents_api","POST",{p_actor:actor,p_action:action,p_input:input});
 if(result?.error)fail(Number(result.status)||400,String(result.error));return result;
}
async function removePassiveObject(path:string){
 await call("/storage/v1/object/"+passiveBucket,"DELETE",{prefixes:[objectPath(path)]});
}
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:CORS});
 if(req.method!=="POST")return reply({error:"Methode nicht erlaubt."},405);
 try{
  const header=req.headers.get("authorization")||"";
  if(!header.startsWith("Bearer "))fail(401,"Bitte anmelden.");
  const access=header.slice(7);
  const user=await call("/auth/v1/user","GET",undefined,access,ANON).catch(()=>fail(401,"Bitte erneut anmelden."));
  const jwt=JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(access.split(".")[1].replace(/-/g,"+").replace(/_/g,"/").padEnd(Math.ceil(access.split(".")[1].length/4)*4,"=")),c=>c.charCodeAt(0))));
  if(!uuid(user?.id)||!uuid(jwt.session_id)||jwt.sub!==user.id)fail(401,"Ungültige Sitzung.");
  const me=await account(user.id);
  if(!me?.active)fail(403,"Dieses Konto ist nicht freigeschaltet.");
  if(!(await call("/rest/v1/rpc/rfe_session_valid","POST",{p_user:user.id,p_session:jwt.session_id})))fail(401,"Bitte erneut anmelden.");
  if(Number(req.headers.get("content-length")||0)>7100000)fail(413,"Anfrage zu groß.");
  const raw=await req.text();if(raw.length>7100000)fail(413,"Anfrage zu groß.");
  const input=JSON.parse(raw);
  if(raw.length>15000&&input.action!=="announcements.upload"&&input.action!=="inventory.report"&&input.action!=="passive.documentUpload")fail(413,"Anfrage zu groß.");
  if(input.action==="me")return reply({account:me});
  if(input.action==="changePassword"){
   if(typeof input.current!=="string"||typeof input.password!=="string"||input.password.length<8||new TextEncoder().encode(input.password).length>72||input.current===input.password)fail(400,"Das neue Passwort muss mindestens 8 Zeichen lang sein und sich vom alten unterscheiden.");
   const verified=await call("/auth/v1/token?grant_type=password","POST",{email:me.username+"@rfe.invalid",password:input.current},ANON,ANON).catch(()=>fail(400,"Das aktuelle Passwort ist falsch."));
   if(verified?.user?.id!==user.id)fail(400,"Das aktuelle Passwort ist falsch.");
   await call("/auth/v1/admin/users/"+user.id,"PUT",{password:input.password});
   await patch(user.id,{must_change_password:false,session_cutoff:new Date().toISOString()});
   return reply({ok:true});
  }
  if(me.must_change_password)fail(403,"Ändere zuerst dein Passwort.");
  if(typeof input.action==="string"&&input.action.startsWith("planning.")){
   const result=await call("/rest/v1/rpc/rfe_planning_api","POST",{p_actor:user.id,p_action:input.action.slice(9),p_input:input});
   if(result?.error)fail(Number(result.status)||400,String(result.error));return reply(result);
  }
  if(typeof input.action==="string"&&input.action.startsWith("inventory.")){
   if(input.action==="inventory.report"&&raw.length>1410000)fail(413,"Foto zu groß.");
   const result=await call("/rest/v1/rpc/rfe_inventory_api","POST",{p_actor:user.id,p_action:input.action.slice(10),p_input:input});
   if(result?.error)fail(Number(result.status)||400,String(result.error));return reply(result);
  }
  // Passive members are isolated from the active member directory.
  if(typeof input.action==="string"&&input.action.startsWith("passive.")){
   if(!me.is_admin&&!me.roles.includes("vorstand"))fail(403,"Keine Berechtigung.");
   const action=input.action.slice(8);
   if(action==="deleteMistakeCheck"||action==="deleteMistake"){
    if(!me.is_admin)fail(403,"Nur Administratoren dürfen Fehleinträge löschen.");
    if(!uuid(input.member_id)||(action==="deleteMistake"&&input.confirmed!==true))fail(400,"Bitte Mitglied und endgültige Löschung bestätigen.");
    const result=await call("/rest/v1/rpc/rfe_passive_delete_mistake","POST",{p_actor:user.id,p_member:input.member_id,p_confirmed:action==="deleteMistake"});
    if(result?.error)fail(Number(result.status)||400,String(result.error));return reply(result);
   }
   if(["toPassiveCandidates","toActiveCandidates","toPassivePreview","toPassive","toActive"].includes(action)){
    const result=await call("/rest/v1/rpc/rfe_passive_transfer_api","POST",{p_actor:user.id,p_action:action,p_input:input});
    if(result?.error)fail(Number(result.status)||400,String(result.error));return reply(result);
   }
   if(action==="documentList")return reply(await passiveDoc(user.id,"list",{member_id:input.member_id}));
   if(action==="documentUpload"){
    const file=fileBytes(input);
    if(!["application/pdf","image/jpeg","image/png","image/webp"].includes(file.mime))fail(400,"Bitte PDF, JPG, PNG oder WebP verwenden.");
    const reserved=await passiveDoc(user.id,"reserve",{member_id:input.member_id,name:file.name,mime:file.mime,size_bytes:file.bytes.length});
    const path=objectPath(reserved.path);
    try{
     const res=await fetch(URL+"/storage/v1/object/"+passiveBucket+"/"+path,{method:"POST",headers:{apikey:SERVICE,Authorization:"Bearer "+SERVICE,"Content-Type":file.mime,"x-upsert":"false","Cache-Control":"no-store"},body:file.bytes});
     if(!res.ok)fail(502,"Der Upload ist fehlgeschlagen.");
     await passiveDoc(user.id,"ready",{file_id:reserved.id});
     return reply({ok:true,id:reserved.id});
    }catch(err){
     // If the ready response was lost, don't delete a successfully registered attachment.
     try{
      const pending=await passiveDoc(user.id,"pending",{file_id:reserved.id});
      if(pending.state==="pending"){await removePassiveObject(path);await passiveDoc(user.id,"abort",{file_id:reserved.id});}
     }catch{}
     throw err;
    }
   }
   if(action==="documentDownload"){
    const file=await passiveDoc(user.id,"info",{file_id:input.file_id});
    const path=objectPath(file.path);
    const result=await call("/storage/v1/object/sign/"+passiveBucket+"/"+path,"POST",{expiresIn:60});
    const signed=result?.signedURL||result?.signedUrl;
    if(typeof signed!=="string")fail(502,"Download konnte nicht vorbereitet werden.");
    const link=new globalThis.URL(signed.startsWith("/object/")?URL+"/storage/v1"+signed:signed,URL);
    if(link.origin!==new globalThis.URL(URL).origin||link.pathname!=="/storage/v1/object/sign/"+passiveBucket+"/"+path)fail(502,"Ungültiger Download-Link.");
    link.searchParams.set("download",file.name);return reply({url:link.href,name:file.name});
   }
   if(action==="documentRemove"){
    if(input.confirmed!==true||!uuid(input.file_id))fail(400,"Bitte Löschung bestätigen.");
    const file=await passiveDoc(user.id,"deletePrepare",{file_id:input.file_id,confirmed:true});
    await removePassiveObject(file.path);
    await passiveDoc(user.id,"deleteFinish",{file_id:input.file_id});return reply({ok:true});
   }
   if(action==="importRow"){
    const result=await call("/rest/v1/rpc/rfe_passive_import_row","POST",{p_actor:user.id,p_input:input});
    if(result?.error)fail(Number(result.status)||400,String(result.error));return reply(result);
   }
   const writes=["saveMember","saveSociety","saveDue","savePayment","voidPayment","preferences","history"];
   if(action!=="list"&&!writes.includes(action))fail(400,"Unbekannte Aktion.");
   const rpc=action==="list"?"rfe_passive_api":"rfe_passive_write_api";
   const result=await call("/rest/v1/rpc/"+rpc,"POST",{p_actor:user.id,p_action:action,p_input:input});
   if(result?.error)fail(Number(result.status)||400,String(result.error));return reply(result);
  }
  if(typeof input.action==="string"&&input.action.startsWith("members.")){
   const result=await call("/rest/v1/rpc/rfe_members_api","POST",{p_actor:user.id,p_action:input.action.slice(8),p_input:input});
   if(result?.error)fail(Number(result.status)||400,String(result.error));return reply(result);
  }
  if(typeof input.action==="string"&&input.action.startsWith("events.")){
   const result=await call("/rest/v1/rpc/rfe_events_api","POST",{p_actor:user.id,p_action:input.action.slice(7),p_input:input});
   if(result?.error)fail(Number(result.status)||400,String(result.error));
   return reply(result);
  }
  if(typeof input.action==="string"&&input.action.startsWith("announcements.")){
   const action=input.action.slice(14);
   if(["list","save","detail","confirm","comment"].includes(action))return reply(await ann(user.id,action,input));
   if(action==="delete"){
    if(!me.is_admin&&!me.roles.includes("vorstand"))fail(403,"Keine Berechtigung.");
    if(input.confirmed!==true||!uuid(input.id))fail(400,"Bitte Löschung bestätigen.");
    const prepared=await ann(user.id,"deletePrepare",{id:input.id,confirmed:true});
    const paths=(prepared.paths as unknown[]).map(objectPath);
    if(paths.some(p=>!p.startsWith(String(input.id).toLowerCase()+"/")))fail(500,"Ungültiger Speicherpfad.");
    try{
     if(paths.length)await call("/storage/v1/object/"+bucket,"DELETE",{prefixes:paths});
     return reply(await ann(user.id,"deleteFinish",{id:input.id,confirmed:true}));
    }catch(e){if(e instanceof HttpError&&e.status===403)throw e;fail(502,"Löschung noch nicht abgeschlossen. Bitte erneut versuchen.");}
   }
   if(action==="upload"){
    if(!me.is_admin&&!me.roles.includes("vorstand"))fail(403,"Keine Berechtigung.");
    const file=fileBytes(input);
    const reserved=await ann(user.id,"fileReserve",{id:input.id,name:file.name,mime:file.mime,size_bytes:file.bytes.length});
    const path=objectPath(reserved.path);
    try{
     const res=await fetch(URL+"/storage/v1/object/"+bucket+"/"+path,{method:"POST",headers:{apikey:SERVICE,Authorization:"Bearer "+SERVICE,"Content-Type":file.mime,"x-upsert":"false","Cache-Control":"no-store"},body:file.bytes});
     if(!res.ok)fail(502,"Der Upload ist fehlgeschlagen.");
     await ann(user.id,"fileReady",{file_id:reserved.id});
     return reply({ok:true,id:reserved.id});
    }catch(err){
     try{await removeObject(path);await ann(user.id,"fileForget",{file_id:reserved.id})}catch{}
     throw err;
    }
   }
   if(action==="download"){
    const file=await ann(user.id,"fileInfo",{file_id:input.file_id});
    const path=objectPath(file.path);
    const result=await call("/storage/v1/object/sign/"+bucket+"/"+path,"POST",{expiresIn:60});
    const signed=result?.signedURL||result?.signedUrl;
    if(typeof signed!=="string")fail(502,"Download konnte nicht vorbereitet werden.");
    const link=new globalThis.URL(signed.startsWith("/object/")?URL+"/storage/v1"+signed:signed,URL);
    if(link.origin!==new globalThis.URL(URL).origin||!link.pathname.startsWith("/storage/v1/object/sign/"+bucket+"/"))fail(502,"Ungültiger Download-Link.");
    link.searchParams.set("download",file.name);return reply({url:link.href,name:file.name});
   }
   if(action==="removeFile"){
    const file=await ann(user.id,"fileDelete",{file_id:input.file_id});
    await removeObject(file.path);await ann(user.id,"fileForget",{file_id:input.file_id});return reply({ok:true});
   }
   fail(400,"Unbekannte Aktion.");
  }
  if(!me.is_admin)fail(403,"Keine Berechtigung.");
  if(input.action==="usage"){const result=await call("/rest/v1/rpc/rfe_admin_usage","POST",{p_actor:user.id});if(result?.error)fail(Number(result.status)||400,String(result.error));return reply(result);}
  if(input.action==="list")return reply({accounts:await call(table+"?select="+fields+"&order=username.asc")});
  if(input.action==="create"){
   const first=shortName(input.first_name),last=shortName(input.last_name),r=roles(input.roles);
   const admin=input.is_admin===true;
   if(admin&&!me.is_owner)fail(403,"Nur Christian kann Administratorrechte vergeben.");
   if(!r.length&&!admin)fail(400,"Bitte eine Rolle auswählen.");
   const base=slug(first)+"."+slug(last);let username=base;
   for(let i=2;i<1000;i++){const rows=await call(table+"?select=user_id&username=eq."+encodeURIComponent(username));if(!rows.length)break;username=base+i;}
   const password=temporary();
   const created=await call("/auth/v1/admin/users","POST",{email:username+"@rfe.invalid",password,email_confirm:true});
   const uid=created?.id||created?.user?.id;if(!uuid(uid))fail(502,"Konto konnte nicht angelegt werden.");
   try{await call(table,"POST",{user_id:uid,username,first_name:first,last_name:last,roles:r,is_admin:admin,must_change_password:true});}
   catch(e){await call("/auth/v1/admin/users/"+uid,"DELETE").catch(()=>{});throw e;}
   return reply({username,temporary_password:password});
  }
  if(!uuid(input.user_id))fail(400,"Ungültiger Benutzer.");
  const target=await account(input.user_id);
  if(!target)fail(404,"Benutzer nicht gefunden.");
  if(target.is_owner&&target.user_id!==me.user_id)fail(403,"Das Hauptadministratorkonto ist geschützt.");
  if(target.is_admin&&!me.is_owner&&target.user_id!==me.user_id)fail(403,"Nur Christian verwaltet Administratoren.");
  if(input.action==="update"){
   const r=roles(input.roles),admin=input.is_admin===true,active=input.active===true;
   if((admin!==target.is_admin)&&!me.is_owner)fail(403,"Nur Christian kann Administratorrechte ändern.");
   if((target.is_owner||target.user_id===me.user_id)&&(!admin||!active))fail(400,"Das eigene Administratorkonto kann nicht deaktiviert oder herabgestuft werden.");
   if(!r.length&&!admin)fail(400,"Bitte eine Rolle auswählen.");
   await patch(target.user_id,{roles:r,is_admin:admin,active,...(active!==target.active||admin!==target.is_admin?{session_cutoff:new Date().toISOString()}:{})});
   return reply({ok:true});
  }
  if(input.action==="reset"){
   if(target.user_id===me.user_id)fail(400,"Ändere dein eigenes Passwort im Profil.");
   const password=temporary();
   await patch(target.user_id,{must_change_password:true,session_cutoff:new Date().toISOString()});
   await call("/auth/v1/admin/users/"+target.user_id,"PUT",{password});
   await patch(target.user_id,{session_cutoff:new Date().toISOString()});
   return reply({username:target.username,temporary_password:password});
  }
  fail(400,"Unbekannte Aktion.");
 }catch(e){return reply({error:e instanceof HttpError?e.message:"Die Anfrage konnte nicht verarbeitet werden."},e instanceof HttpError?e.status:500);}
});
