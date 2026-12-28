// Real local Supabase Auth/PostgREST/Storage + the unmodified production edge handler.
// Safety: refuse every backend other than a loopback Supabase CLI endpoint.
import assert from "node:assert/strict";
const apiURL=process.env.API_URL,anon=process.env.ANON_KEY,service=process.env.SERVICE_ROLE_KEY;
assert.ok(apiURL&&anon&&service,"Missing local Supabase settings");
const local=new URL(apiURL);assert.ok(["localhost","127.0.0.1","[::1]"].includes(local.hostname)&&local.protocol==="http:","Only local Supabase is permitted");
let handler;
globalThis.Deno={env:{get:k=>({SUPABASE_URL:apiURL,SUPABASE_ANON_KEY:anon,SUPABASE_SERVICE_ROLE_KEY:service})[k]},serve:f=>{handler=f}};
const realFetch=globalThis.fetch;
globalThis.fetch=(url,options)=>{
 const u=new URL(String(url));assert.equal(u.origin,local.origin,"Unexpected outbound request");
 return realFetch(url,options)
};
await import("../supabase/functions/rfe-portal/index.ts");
assert.equal(typeof handler,"function");
const request=async(path,{method="GET",body,token=service,key=service}={})=>{
 const r=await fetch(apiURL+path,{method,headers:{apikey:key,Authorization:"Bearer "+token,"Content-Type":"application/json",Prefer:"return=representation"},...(body===undefined?{}:{body:JSON.stringify(body)})});
 const data=await r.json().catch(()=>null);return {status:r.status,data}
};
const portal=async(token,action,body={})=>{
 const r=await handler(new Request("http://localhost/edge",{method:"POST",headers:token?{Authorization:"Bearer "+token,"Content-Type":"application/json"}:{"Content-Type":"application/json"},body:JSON.stringify({action,...body})}));
 assert.equal(r.headers.get("Cache-Control"),"no-store");return {status:r.status,data:await r.json()}
};
const expect=async(p,status,label)=>{const r=await p;assert.equal(r.status,status,label);return r.data};
const pw="Synthetic-local-Only!2026";
async function makeAccount(name,roles,is_admin=false,must_change_password=false,active=true){
 const u=await expect(request("/auth/v1/admin/users",{method:"POST",body:{email:name+"@example.invalid",password:pw,email_confirm:true}}),200,"create synthetic Auth account");
 const id=u.id??u.user?.id;assert.ok(id);
 const body={user_id:id,username:name,first_name:"Synthetic",last_name:name,roles,is_admin,must_change_password,active};
 await expect(request("/rest/v1/rfe_accounts",{method:"POST",body}),201,"insert synthetic account");
 return {id,name,token:await login(name)};
}
async function login(name){
 const d=await expect(request("/auth/v1/token?grant_type=password",{method:"POST",token:anon,key:anon,body:{email:name+"@example.invalid",password:pw}}),200,"real Auth login");
 assert.ok(d.access_token);return d.access_token;
}
// PostgREST schema reload may take a moment after DDL.
for(let i=0;i<30;i++){const r=await request("/rest/v1/rfe_accounts?select=user_id&limit=0");if(r.status===200)break;if(i===29)throw Error("PostgREST did not load test schema");await new Promise(r=>setTimeout(r,1000))}
const board=await makeAccount("board",["vorstand"]),admin=await makeAccount("admin",["aktiv"],true),ordinary=await makeAccount("ordinary",["aktiv"]),locked=await makeAccount("locked",["vorstand"],false,true),inactive=await makeAccount("inactive",["vorstand"],false,false,false);
await expect(portal(null,"passive.list"),401,"missing auth");
await expect(portal("invalid-token","passive.list"),401,"invalid auth");
for(const a of ["list","saveMember","savePayment","importRow","documentList","documentUpload","documentDownload","documentRemove","toActive","toPassive","toPassiveCandidates","history"]){
 await expect(portal(ordinary.token,"passive."+a,{p_actor:board.id,is_admin:true,roles:["vorstand"]}),403,"ordinary cannot forge rights: "+a)
}
await expect(portal(locked.token,"passive.list"),403,"password change required");
await expect(portal(inactive.token,"passive.list"),403,"inactive account");
await expect(portal(board.token,"passive.list"),200,"board read");
await expect(portal(admin.token,"passive.list"),200,"admin read");
for(const token of [anon,ordinary.token,board.token]){
 const direct=await request("/rest/v1/rpc/rfe_passive_api",{method:"POST",token,key:anon,body:{p_actor:board.id,p_action:"list",p_input:{}}});assert.ok(direct.status>=400,"direct RPC allowed");
 const read=await request("/rest/v1/rfe_passive_members?select=id",{token,key:anon});assert.ok(read.status>=400,"direct table access allowed")
}
const member=await expect(portal(board.token,"passive.saveMember",{first_name:"Synthetic",last_name:"Passive"}),200,"board create");
assert.ok(member.ok&&member.id);
const mistake=await expect(portal(board.token,"passive.saveMember",{first_name:"Synthetic",last_name:"Mistake"}),200,"create mistake");
await expect(portal(board.token,"passive.deleteMistake",{member_id:mistake.id,confirmed:true,is_admin:true}),403,"board cannot delete");
await expect(portal(admin.token,"passive.deleteMistake",{member_id:mistake.id}),400,"must confirm");
const eligible=await expect(portal(admin.token,"passive.deleteMistakeCheck",{member_id:mistake.id}),200,"preview mistake");assert.equal(eligible.eligible,true);
await expect(portal(admin.token,"passive.deleteMistake",{member_id:mistake.id,confirmed:true}),200,"admin deletes mistake");
const remaining=await expect(portal(admin.token,"passive.list"),200,"list after mistake deletion");assert.equal(remaining.members.some(x=>x.id===mistake.id),false);

const pdf=Buffer.from("%PDF-1.4\n% synthetic integration attachment\n%%EOF");
await expect(portal(board.token,"passive.documentUpload",{member_id:member.id,name:"test.pdf",mime:"application/pdf",content:Buffer.from("not pdf").toString("base64")}),400,"reject wrong file signature");
const doc=await expect(portal(board.token,"passive.documentUpload",{member_id:member.id,name:"test.pdf",mime:"application/pdf",content:pdf.toString("base64")}),200,"real Storage upload");
assert.ok(doc.id);
await expect(portal(admin.token,"passive.deleteMistake",{member_id:member.id,confirmed:true}),409,"document blocks deletion");
const files=await expect(portal(admin.token,"passive.documentList",{member_id:member.id}),200,"admin document list");
assert.equal(files.documents.length,1);assert.equal(files.documents[0].id,doc.id);
const rawPath="/storage/v1/object/rfe-passive-documents/"+member.id+"/"+doc.id;
for(const token of [anon,ordinary.token,board.token]){
 const res=await fetch(apiURL+rawPath,{headers:{apikey:anon,Authorization:"Bearer "+token}});assert.ok(res.status>=400,"direct document access allowed")
}
const signed=await expect(portal(board.token,"passive.documentDownload",{file_id:doc.id}),200,"signed download");
assert.equal(new URL(signed.url).origin,local.origin);
const downloaded=await fetch(signed.url);assert.equal(downloaded.status,200);assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()),pdf);
await expect(portal(board.token,"passive.documentRemove",{file_id:doc.id}),400,"confirmation required");
await expect(portal(board.token,"passive.documentRemove",{file_id:doc.id,confirmed:true}),200,"Storage delete");
const after=await expect(portal(admin.token,"passive.documentList",{member_id:member.id}),200,"list after delete");assert.equal(after.documents.length,0);
await expect(portal(board.token,"passive.documentDownload",{file_id:doc.id}),409,"removed document cannot be signed");
await expect(portal(ordinary.token,"me"),200,"ordinary active before transfer");
const passive=await expect(portal(board.token,"passive.toPassive",{account_id:ordinary.id,confirmed:true,address:"Teststr. 1"}),200,"transfer to passive");
assert.ok(passive.ok&&passive.id);
await expect(portal(ordinary.token,"me"),403,"disabled account cannot use old session");
await expect(portal(board.token,"passive.toActive",{member_id:passive.id,account_id:ordinary.id,confirmed:true}),200,"transfer to active");
await expect(portal(ordinary.token,"me"),401,"old session rejected after reactivation");
const next=await login(ordinary.name);
await expect(portal(next,"passive.list"),403,"reactivated account still not privileged");
// Actual session cutoff with a board account whose role would otherwise be allowed.
await expect(request("/rest/v1/rfe_accounts?user_id=eq."+board.id,{method:"PATCH",body:{session_cutoff:new Date().toISOString()}}),200,"invalidate board session");
await expect(portal(board.token,"passive.list"),401,"revoked board session");
console.log("PASS: real local Auth, session cutoff, RPC/table denial, role boundaries, private Storage upload/download/delete, active/passive session handling");
