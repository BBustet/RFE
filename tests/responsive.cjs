const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const repo=path.resolve(__dirname,'..');
const files={
 '/RFE/':'index.html','/RFE/index.html':'index.html',
 '/RFE/mitgliederportal/':'mitgliederportal/index.html','/RFE/mitgliederportal/index.html':'mitgliederportal/index.html',
 '/RFE/assets/style.css':'assets/style.css','/RFE/assets/portal.css':'assets/portal.css','/RFE/assets/logo.webp':'assets/logo.webp',
 '/RFE/mitgliederportal/portal.js':'mitgliederportal/portal.js','/RFE/mitgliederportal/events.js':'mitgliederportal/events.js',
 '/RFE/mission100/':'mission100/index.html','/RFE/mission100/index.html':'mission100/index.html',
 '/RFE/mission100/presentation.css':'mission100/presentation.css','/RFE/mission100/presentation.js':'mission100/presentation.js','/RFE/mission100/startbild.webp':'mission100/startbild.webp'
};
const fake={user_id:"test",first_name:"Test",last_name:"Administrator",username:"test.administrator",roles:["vorstand","aktiv"],is_admin:true,is_owner:true,active:true,must_change_password:false};
async function main(){
 const browser=await chromium.launch();
 try{
  for(const [w,h,touch] of [[320,568,true],[390,844,true],[768,1024,true],[1024,768,true],[1440,900,false]]){
   const context=await browser.newContext({viewport:{width:w,height:h},isMobile:touch,hasTouch:touch,deviceScaleFactor:1});
   const page=await context.newPage();
   await page.route('**/*',async r=>{
    const u=new URL(r.request().url());
    if(u.hostname==="bbustet.github.io"){
     const name=files[u.pathname];if(!name)return r.fulfill({status:404,body:""});
     const fp=path.join(repo,name);if(!fs.existsSync(fp))return r.fulfill({status:404,body:""});
     const type=fp.endsWith(".css")?"text/css":fp.endsWith(".js")?"application/javascript":fp.endsWith(".webp")?"image/webp":"text/html";
     return r.fulfill({body:fs.readFileSync(fp),contentType:type});
    }
    const headers={"access-control-allow-origin":"https://bbustet.github.io","access-control-allow-headers":"apikey,authorization,content-type","access-control-allow-methods":"POST, OPTIONS","content-type":"application/json"};
    if(r.request().method()==="OPTIONS")return r.fulfill({status:204,headers});
    if(u.pathname==="/auth/v1/token")return r.fulfill({headers,body:JSON.stringify({access_token:"test-only"})});
    if(u.pathname==="/functions/v1/rfe-portal"){const input=r.request().postDataJSON();return r.fulfill({headers,body:JSON.stringify(input.action==="me"?{account:fake}:input.action==="list"?{accounts:[fake]}:input.action==="events.list"?{events:[],notices:[],can_manage:true}:{ok:true})});}
    return r.fulfill({status:404,body:""});
   });
   const check=async label=>{
    const m=await page.evaluate(()=>({w:innerWidth,scroll:document.documentElement.scrollWidth,bad:[...document.querySelectorAll('button,a,input:not([type=checkbox]),select')].filter(e=>e.getClientRects().length&&getComputedStyle(e).visibility!=="hidden").map(e=>({label:e.textContent.trim()||e.id,rect:e.getBoundingClientRect().toJSON()})).filter(e=>e.rect.left < -1||e.rect.right>innerWidth+1)}));
    assert.ok(m.scroll<=m.w+1,label+": "+JSON.stringify(m));
    assert.equal(m.bad.length,0,label+": "+JSON.stringify(m.bad));
   };
   await page.goto("https://bbustet.github.io/RFE/");await check("home "+w);
   await page.getByRole("link",{name:"Zum Mitgliederportal"}).click();await check("login "+w);
   await page.locator("#username").fill("test.administrator");await page.locator("#password").fill("mock-only-password");
   await page.getByRole("button",{name:"Anmelden",exact:true}).click();
   await page.locator("#dashboard").waitFor({state:"visible"});await check("dashboard "+w);await page.getByRole("button",{name:"Termine",exact:true}).click();await page.locator("#event-new").waitFor({state:"visible"});await check("events "+w);await page.locator("#event-calendar-mode").click();await check("calendar "+w);await page.locator("#event-new").click();await page.locator("#event-title-input").fill("Testprobe");await page.locator("#event-form input[name=event-groups]").first().check();await check("event editor "+w);await page.locator("#event-cancel").click();await page.getByRole("button",{name:"Benutzerverwaltung",exact:true}).click();await page.locator("#admin").waitFor({state:"visible"});await page.locator("#account-select option").first().waitFor({state:"attached"});
   await check("admin "+w);
   await page.locator("#create-form input[name=roles]").first().check();
   assert.ok(await page.locator("#create-form input[name=roles]").first().isChecked());
   if(touch){await page.goto("https://bbustet.github.io/RFE/mission100/");await page.locator("#touchSettings").click();assert.ok(await page.locator("#settings").evaluate(e=>e.open));await check("mission dialog "+w);}
   console.log(w+"x"+h+": home, login, dashboard, calendar, event editor, admin"+(touch?", touch settings":"")+" passed");
   await context.close();
  }
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exit(1)});
