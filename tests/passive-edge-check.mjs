import assert from "node:assert/strict";
const apiURL="http://127.0.0.1:54321",service="synthetic-test-only-service",anon="synthetic-test-only-anon";
const ordinary="00000000-0000-4000-8000-000000000001",board="00000000-0000-4000-8000-000000000002",session="00000000-0000-4000-8000-000000000003",member="00000000-0000-4000-8000-000000000004",file="00000000-0000-4000-8000-000000000005";
let handler,role=["aktiv"],actor=ordinary,validSession=true,loggedIn=true,active=true,passwordChange=false,isAdmin=false,rpcCalls=[],storageCalls=[],signedOrigin=apiURL;
globalThis.Deno={env:{get:k=>({SUPABASE_URL:apiURL,SUPABASE_ANON_KEY:anon,SUPABASE_SERVICE_ROLE_KEY:service})[k]},serve:f=>{handler=f}};
const respond=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json"}});
globalThis.fetch=async (url,options)=>{
 const u=new URL(String(url));assert.equal(u.origin,apiURL);
 const p=u.pathname,body=typeof options.body==="string"?JSON.parse(options.body):null;
 if(p==="/auth/v1/user")return loggedIn?respond({id:actor}):respond({},401);
 assert.equal(options.headers.Authorization,"Bearer "+service,"server must use service credentials");
 if(p==="/rest/v1/rfe_accounts")return respond([{user_id:actor,roles:role,is_admin:isAdmin,active,must_change_password:passwordChange}]);
 if(p==="/rest/v1/rpc/rfe_session_valid"){assert.equal(body.p_session,session);return respond(validSession)}
 if(p.startsWith("/rest/v1/rpc/rfe_passive_")){
  rpcCalls.push({p,body});assert.equal(body.p_actor,actor,"actor must be sourced from verified token");
  if(p.endsWith("documents_api")){
   const path=member+"/"+file;
   if(["reserve","ready","info","deletePrepare","deleteFinish"].includes(body.p_action))return respond({id:file,path,name:"test.pdf",state:"ready"});
   if(body.p_action==="list")return respond({documents:[]})
  }
  return respond({ok:true})
 }
 if(p.startsWith("/storage/v1/")){
  storageCalls.push({p,body});
  if(p.startsWith("/storage/v1/object/sign/")){assert.equal(body.expiresIn,60);return respond({signedURL:signedOrigin+p+"?token=synthetic"})}
  return respond({ok:true})
 }
 throw new Error("Unexpected backend call "+p)
};
await import("../supabase/functions/rfe-portal/index.ts");
function token(sub=actor,sid=session){return "x."+Buffer.from(JSON.stringify({sub,session_id:sid})).toString("base64url")+".x"}
async function check(status,action,body={},auth=token()){
 const r=await handler(new Request("http://localhost/edge",{method:"POST",headers:auth?{Authorization:"Bearer "+auth}:{},body:JSON.stringify({action,...body})}));
 assert.equal(r.status,status,action);assert.equal(r.headers.get("Cache-Control"),"no-store");return r.json()
}
await check(401,"passive.list",{},"");
loggedIn=false;await check(401,"passive.list");loggedIn=true;
await check(401,"passive.list",{},token(board));await check(401,"passive.list",{},token(actor,"bad-session"));
for(const a of ["list","history","saveMember","saveDue","savePayment","voidPayment","saveSociety","preferences","importRow","documentList","documentUpload","documentDownload","documentRemove","toActiveCandidates","toPassiveCandidates","toActive","toPassive","deleteMistakeCheck","deleteMistake"])await check(403,"passive."+a,{p_actor:board,roles:["vorstand"],is_admin:true});
assert.equal(rpcCalls.length,0);assert.equal(storageCalls.length,0);
actor=board;role=["vorstand"];active=false;await check(403,"passive.list");active=true;
validSession=false;await check(401,"passive.list");validSession=true;
passwordChange=true;await check(403,"passive.list");passwordChange=false;
await check(200,"passive.list",{p_actor:ordinary});await check(200,"passive.saveMember");await check(200,"passive.importRow");await check(200,"passive.toActiveCandidates");
await check(403,"passive.deleteMistakeCheck",{member_id:member});await check(403,"passive.deleteMistake",{member_id:member,confirmed:true,is_admin:true});
await check(400,"passive.unknown");await check(413,"passive.saveMember",{notes:"a".repeat(15000)});
const pdf=Buffer.from("%PDF-1.4 test").toString("base64");
await check(400,"passive.documentUpload",{name:"bad/filename.pdf",mime:"application/pdf",content:pdf,member_id:member});
await check(400,"passive.documentUpload",{name:"test.pdf",mime:"application/pdf",content:"YQ==",member_id:member});
await check(400,"passive.documentUpload",{name:"test.gif",mime:"image/gif",content:Buffer.from("GIF89a synthetic").toString("base64"),member_id:member});
await check(200,"passive.documentUpload",{name:"test.pdf",mime:"application/pdf",content:pdf,member_id:member});
assert.ok(storageCalls.some(x=>x.p==="/storage/v1/object/rfe-passive-documents/"+member+"/"+file));
signedOrigin="https://invalid.example";await check(502,"passive.documentDownload",{file_id:file});signedOrigin=apiURL;
const link=await check(200,"passive.documentDownload",{file_id:file});assert.equal(new URL(link.url).searchParams.get("download"),"test.pdf");
await check(400,"passive.documentRemove",{file_id:file});await check(200,"passive.documentRemove",{file_id:file,confirmed:true});
role=["aktiv"];isAdmin=true;await check(200,"passive.list");
await check(400,"passive.deleteMistake",{member_id:member});await check(200,"passive.deleteMistakeCheck",{member_id:member});assert.equal(rpcCalls.at(-1).body.p_confirmed,false);await check(200,"passive.deleteMistake",{member_id:member,confirmed:true});assert.equal(rpcCalls.at(-1).body.p_confirmed,true);
console.log("PASS: edge handler authorization, actor binding, input validation and private Storage routing (mock backend)");
