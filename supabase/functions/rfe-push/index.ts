import webpush from "npm:web-push@3.6.7";
const BASE=Deno.env.get("SUPABASE_URL")!, SERVICE=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, ANON=Deno.env.get("SUPABASE_ANON_KEY")!;
const origin="https://bbustet.github.io", app=origin+"/RFE/mitgliederportal/";
const cors={"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Headers":"authorization,apikey,content-type","Access-Control-Allow-Methods":"POST, OPTIONS","Vary":"Origin","Cache-Control":"no-store"};
const kinds=["new_event","event_change","announcement","response_reminder","maybe_reminder","decision","board_request","board_overdue"];
const message:Record<string,string>={new_event:"Ein neuer Termin ist verfügbar.",event_change:"Ein Termin wurde geändert oder gelöscht.",announcement:"Eine neue Mitteilung wartet auf dich.",response_reminder:"Eine Rückmeldefrist endet bald.",maybe_reminder:"Bitte kläre deine Vielleicht-Rückmeldung.",decision:"Deine Änderungsanfrage wurde bearbeitet.",board_request:"Eine Änderungsanfrage wartet auf Bearbeitung.",board_overdue:"Eine Vielleicht-Rückmeldung ist überfällig.",test:"Deine Push-Benachrichtigungen funktionieren."};
class HttpError extends Error{constructor(public status:number,msg:string){super(msg)}}
function fail(status:number,msg:string):never{throw new HttpError(status,msg)}
function reply(data:unknown,status=200){return new Response(JSON.stringify(data),{status,headers:{...cors,"Content-Type":"application/json"}})}
async function call(path:string,method="GET",body?:unknown,auth=SERVICE,key=SERVICE,prefer="return=representation"){
 const res=await fetch(BASE+path,{method,headers:{apikey:key,Authorization:"Bearer "+auth,"Content-Type":"application/json",Prefer:prefer},...(body===undefined?{}:{body:JSON.stringify(body)})});
 if(!res.ok)fail(res.status,"Die Anfrage konnte nicht ausgeführt werden.");return await res.json().catch(()=>null);
}
const rest="/rest/v1/", subscriptions=rest+"rfe_push_subscriptions", deliveries=rest+"rfe_push_deliveries";
const uuid=(s:unknown)=>typeof s==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
function endpoint(value:unknown){
 if(typeof value!=="string"||value.length>2048)fail(400,"Ungültiges Push-Gerät.");
 let u:URL;try{u=new URL(value)}catch{fail(400,"Ungültiges Push-Gerät.")}
 const h=u.hostname;
 if(u.protocol!=="https:"||u.port||u.username||u.password||u.hash||u.pathname==="/"||!(h==="fcm.googleapis.com"||h==="updates.push.services.mozilla.com"||h==="web.push.apple.com"||h.endsWith(".push.apple.com")||h.endsWith(".notify.windows.com")||h.endsWith(".notify.live.net")))fail(400,"Dieser Push-Dienst wird nicht unterstützt.");
 return value as string;
}
function validateKey(v:unknown,len:number){if(typeof v!=="string"||!/^[A-Za-z0-9_-]+$/.test(v)||v.length!==len)fail(400,"Ungültiges Push-Gerät.");return v}
function filter(ep:string,user?:string){return "?endpoint=eq."+encodeURIComponent(ep)+(user?"&user_id=eq."+user:"")}
async function actor(req:Request){
 const header=req.headers.get("authorization")||"";if(!header.startsWith("Bearer "))fail(401,"Bitte anmelden.");
 const access=header.slice(7),user=await call("/auth/v1/user","GET",undefined,access,ANON).catch(()=>fail(401,"Bitte erneut anmelden."));
 let jwt:any;try{const p=access.split(".")[1].replace(/-/g,"+").replace(/_/g,"/");jwt=JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(p.padEnd(Math.ceil(p.length/4)*4,"=")),c=>c.charCodeAt(0))))}catch{fail(401,"Ungültige Sitzung.")}
 if(!uuid(user?.id)||!uuid(jwt.session_id)||jwt.sub!==user.id)fail(401,"Ungültige Sitzung.");
 const a=(await call(rest+"rfe_accounts?user_id=eq."+user.id+"&select=user_id,roles,is_admin,active,must_change_password"))?.[0];
 if(!a?.active||a.must_change_password)fail(403,"Keine Berechtigung.");
 if(!(await call(rest+"rpc/rfe_session_valid","POST",{p_user:user.id,p_session:jwt.session_id})))fail(401,"Bitte erneut anmelden.");
 return a;
}
async function config(){const c=(await call(rest+"rfe_push_config?id=eq.true&select=vapid_public,vapid_private,cron_hash"))?.[0];if(!c)fail(503,"Push ist noch nicht verfügbar.");return c}
async function digest(v:string){return [...new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(v)))].map(x=>x.toString(16).padStart(2,"0")).join("")}
function equal(a:string,b:string){if(a.length!==b.length)return false;let d=0;for(let i=0;i<a.length;i++)d|=a.charCodeAt(i)^b.charCodeAt(i);return d===0}
async function delivery(n:any,c:any){
 let accepted=false,expired=false;
 try{
  endpoint(n.endpoint);await webpush.sendNotification({endpoint:n.endpoint,keys:{p256dh:n.p256dh,auth:n.auth}},JSON.stringify({title:"RFE Portal",body:message[n.kind]||"Eine neue Benachrichtigung ist verfügbar.",kind:n.kind,tag:"rfe-"+n.kind}),{vapidDetails:{subject:app,publicKey:c.vapid_public,privateKey:c.vapid_private},TTL:3600,urgency:"normal",timeout:7000});
  accepted=true;
 }catch(e){const code=(e as any)?.statusCode;expired=code===404||code===410;}
 if(expired){await call(subscriptions+"?id=eq."+n.id,"DELETE").catch(()=>{});}
 else {await call(deliveries+"?subscription_id=eq."+n.id+"&event_key=eq."+encodeURIComponent(n.key),"PATCH",{status:accepted?"accepted":"failed"}).catch(()=>{});}
 return accepted;
}
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
 if(req.method!=="POST")return reply({error:"Methode nicht erlaubt."},405);
 try{
  const raw=await req.text();if(raw.length>10000)fail(413,"Anfrage zu groß.");const input=JSON.parse(raw);
  if(input.action==="dispatch"){
   const secret=req.headers.get("x-rfe-cron")||"";if(!/^[a-f0-9]{64}$/.test(secret))fail(403,"Keine Berechtigung.");
   const c=await config();if(!equal(await digest(secret),c.cron_hash))fail(403,"Keine Berechtigung.");
   await call(deliveries+"?attempted_at=lt."+encodeURIComponent(new Date(Date.now()-30*86400000).toISOString()),"DELETE").catch(()=>{});
   const batch=await call(rest+"rpc/rfe_push_claim","POST",{});
   let accepted=0;for(let i=0;i<batch.length;i+=10){const done=await Promise.all(batch.slice(i,i+10).map((n:any)=>delivery(n,c)));accepted+=done.filter(Boolean).length}
   return reply({claimed:batch.length,accepted});
  }
  const a=await actor(req);const manager=a.is_admin||a.roles.includes("vorstand");
  if(input.action==="config"){
   const c=await config();let row=null;if(input.endpoint){const ep=endpoint(input.endpoint);row=(await call(subscriptions+filter(ep,a.user_id)+"&select=categories"))?.[0]||null;}
   return reply({public_key:c.vapid_public,enabled:!!row,categories:row?.categories||[],can_manage:manager});
  }
  if(input.action==="register"){
   const ep=endpoint(input.endpoint),p256dh=validateKey(input.p256dh,87),auth=validateKey(input.auth,22);
   if(!Array.isArray(input.categories)||!input.categories.length||input.categories.some((x:unknown)=>typeof x!=="string"||!kinds.includes(x)||(!manager&&x.startsWith("board_"))))fail(400,"Bitte gültige Benachrichtigungen auswählen.");
   const cats=[...new Set(input.categories)],old=(await call(subscriptions+filter(ep)+"&select=id,user_id"))?.[0];
   if(!old||old.user_id!==a.user_id){
    const owns=await call(subscriptions+"?user_id=eq."+a.user_id+"&select=id&limit=10");if(owns.length>=10)fail(409,"Maximal zehn Push-Geräte pro Konto.");
    if(old)await call(subscriptions+"?id=eq."+old.id,"DELETE");
    await call(subscriptions,"POST",{user_id:a.user_id,endpoint:ep,p256dh,auth,categories:cats});
   }else await call(subscriptions+"?id=eq."+old.id+"&user_id=eq."+a.user_id,"PATCH",{p256dh,auth,categories:cats,registered_at:new Date().toISOString()});
   return reply({ok:true});
  }
  if(input.action==="disable"){
   const ep=endpoint(input.endpoint);await call(subscriptions+filter(ep,a.user_id),"DELETE");return reply({ok:true});
  }
  if(input.action==="test"){
   const ep=endpoint(input.endpoint),row=(await call(subscriptions+filter(ep,a.user_id)+"&select=id,endpoint,p256dh,auth"))?.[0];if(!row)fail(403,"Aktiviere Push auf diesem Gerät zuerst.");
   const key="test:"+Math.floor(Date.now()/60000);
   const claimed=await call(deliveries+"?on_conflict=subscription_id,event_key","POST",{subscription_id:row.id,event_key:key,kind:"test"},SERVICE,SERVICE,"resolution=ignore-duplicates,return=representation");
   if(!claimed?.length)fail(429,"Bitte warte eine Minute vor dem nächsten Test.");
   const accepted=await delivery({...row,key,kind:"test"},await config());if(!accepted)fail(502,"Die Testnachricht wurde vom Push-Dienst nicht angenommen.");
   return reply({ok:true});
  }
  fail(400,"Unbekannte Aktion.");
 }catch(e){return reply({error:e instanceof HttpError?e.message:"Die Anfrage konnte nicht verarbeitet werden."},e instanceof HttpError?e.status:500);}
});
