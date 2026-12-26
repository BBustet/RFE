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
function temporary(){return "Rfe!"+Array.from(crypto.getRandomValues(new Uint8Array(20)),x=>x.toString(16).padStart(2,"0")).join("")}
async function account(id:string){const result=await call(table+filter(id)+"&select="+fields);return result?.[0]}
async function patch(id:string,body:unknown){return await call(table+filter(id),"PATCH",body)}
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
  const raw=await req.text();if(raw.length>15000)fail(413,"Anfrage zu groß.");
  const input=JSON.parse(raw);
  if(input.action==="me")return reply({account:me});
  if(input.action==="changePassword"){
   if(typeof input.current!=="string"||typeof input.password!=="string"||input.password.length<12||new TextEncoder().encode(input.password).length>72||input.current===input.password)fail(400,"Das neue Passwort muss mindestens 12 Zeichen lang sein und sich vom alten unterscheiden.");
   const verified=await call("/auth/v1/token?grant_type=password","POST",{email:me.username+"@rfe.invalid",password:input.current},ANON,ANON).catch(()=>fail(400,"Das aktuelle Passwort ist falsch."));
   if(verified?.user?.id!==user.id)fail(400,"Das aktuelle Passwort ist falsch.");
   await call("/auth/v1/admin/users/"+user.id,"PUT",{password:input.password});
   await patch(user.id,{must_change_password:false,session_cutoff:new Date().toISOString()});
   return reply({ok:true});
  }
  if(me.must_change_password)fail(403,"Ändere zuerst dein Passwort.");
  if(typeof input.action==="string"&&input.action.startsWith("events.")){
   const result=await call("/rest/v1/rpc/rfe_events_api","POST",{p_actor:user.id,p_action:input.action.slice(7),p_input:input});
   if(result?.error)fail(Number(result.status)||400,String(result.error));
   return reply(result);
  }
  if(!me.is_admin)fail(403,"Keine Berechtigung.");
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