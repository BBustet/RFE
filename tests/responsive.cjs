const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const repo=path.resolve(__dirname,'..');
const files={
 '/RFE/':'index.html','/RFE/index.html':'index.html',
 '/RFE/mitgliederportal/':'mitgliederportal/index.html','/RFE/mitgliederportal/index.html':'mitgliederportal/index.html',
 '/RFE/assets/style.css':'assets/style.css','/RFE/assets/portal.css':'assets/portal.css','/RFE/assets/logo.webp':'assets/logo.webp',
 '/RFE/mitgliederportal/portal.js':'mitgliederportal/portal.js','/RFE/mitgliederportal/events.js':'mitgliederportal/events.js','/RFE/mitgliederportal/announcements.js':'mitgliederportal/announcements.js','/RFE/mitgliederportal/members.js':'mitgliederportal/members.js',
 '/RFE/mission100/':'mission100/index.html','/RFE/mission100/index.html':'mission100/index.html',
 '/RFE/mission100/presentation.css':'mission100/presentation.css','/RFE/mission100/presentation.js':'mission100/presentation.js','/RFE/mission100/startbild.webp':'mission100/startbild.webp'
};
const fake={user_id:"test",first_name:"Test",last_name:"Administrator",username:"test.administrator",roles:["vorstand","aktiv"],is_admin:true,is_owner:true,active:true,must_change_password:false};
const demoEvent={id:"test-event",title:"Testprobe",kind:"probe",event_date:"2099-12-01",starts:"18:00:00",ends:null,response_deadline:"2099-11-25T18:00:00",maybe_cutoff:"2099-11-28T18:00:00",groups:["aktiv"],eligible:true,my_answer:"maybe",maybe_overdue:false,venue:"Testort"};
async function main(){
 const browser=await chromium.launch();
 try{
  for(const [w,h,touch] of [[320,568,true],[390,844,true],[768,1024,true],[1024,768,true],[1440,900,false]]){
   const context=await browser.newContext({viewport:{width:w,height:h},isMobile:touch,hasTouch:touch,deviceScaleFactor:1});
   const page=await context.newPage();let locked=false,pending=false,approved=false,responded=false,receipt=false,commented=false,uploaded=false,memberSaved=false,deleted=false,cancelDelete=true;page.on("dialog",d=>{if(d.message().startsWith("Mitteilung endgültig löschen")&&cancelDelete){cancelDelete=false;return d.dismiss()}return d.accept()});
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
    if(u.pathname==="/functions/v1/rfe-portal"){
     const input=r.request().postDataJSON();let result={ok:true};
     if(input.action==="me")result={account:fake};
     else if(input.action==="list")result={accounts:[fake]};
     else if(input.action==="members.list"||input.action==="members.export")result={can_manage:true,can_export:true,members:[{...fake,own:true,instruments:memberSaved?["Fanfare","Marschtrommel"]:["Fanfare"],phone:"0123",email:"test@example.invalid",birth_date:"2000-01-01",joined_date:"2020-01-01",address:"Teststraße",board_function:"Vorsitz"},{user_id:"test3",first_name:"Inaktiv",last_name:"Test",roles:["aktiv"],instruments:[],active:false,own:false}]};
     else if(input.action==="members.save"){memberSaved=input.instruments.includes("Marschtrommel")&&input.instruments.includes("Fanfare");}
     else if(input.action==="events.list")result={events:[{...demoEvent,my_answer:approved?"no":responded?"yes":"maybe"},{...demoEvent,id:"past-test",title:"Vergangene Probe",event_date:"2000-01-01",my_answer:"yes",response_deadline:"1999-12-28T18:00:00",maybe_cutoff:"1999-12-29T18:00:00"}],notices:[],overdue:[],can_manage:true};
     else if(input.action==="events.detail")result={eligible:true,can_manage:true,can_direct:!locked,can_request:locked&&!pending&&!approved,allow_maybe:!locked,maybe_cutoff:demoEvent.maybe_cutoff,own_answer:approved?"no":responded?"yes":"maybe",pending_id:pending?"test-request":null,participants:[{user_id:"test",name:"Test Administrator",answer:approved?"no":responded?"yes":"maybe",overdue:false},{user_id:"test2",name:"Test Mitglied",answer:"no",overdue:false}],requests:pending?[{id:"test-request",user_id:"test",name:"Test Administrator",desired:"no",status:"pending",reason:""}]:[]};
     else if(input.action==="events.respond"){responded=true;locked=true;}
     else if(input.action==="events.request"){pending=true;}
     else if(input.action==="events.decide"){pending=false;approved=true;}
     else if(input.action==="announcements.list")result={can_manage:true,people:[{id:"test",name:"Test Administrator"}],messages:deleted?[]:[{id:"ann-test",title:"Testmitteilung",preview:"Test only",publish_at:"2026-01-01T10:00:00Z",pinned:true,published:true,is_recipient:true,unread:!receipt,require_receipt:true,confirmed:receipt,allow_comments:true,author:"Test"},{id:"ann-planned-test",title:"Geplante Probe",preview:"Test planned",publish_at:"2099-01-01T10:00:00Z",pinned:false,published:false,is_recipient:true,unread:true,require_receipt:false,confirmed:false,allow_comments:false,author:"Test"}]};
     else if(input.action==="announcements.detail")result={message:{id:"ann-test",title:"Testmitteilung",body:"Test only",publish_at:"2026-01-01T10:00:00Z",publish_local:"2026-01-01T11:00",pinned:true,published:true,is_recipient:true,require_receipt:true,confirmed:receipt,allow_comments:true,audience_all:true,groups:[],recipients:[]},files:uploaded?[{id:"test-file",name:"test.txt",size_bytes:4,ready:true}]:[],comments:commented?[{author:"Test",body:"Testkommentar",created_at:"2026-01-01T10:00:00Z"}]:[],receipts:[{name:"Test Administrator",confirmed_at:receipt?"2026-01-01T10:01:00Z":null}]};
     else if(input.action==="announcements.delete"){assert.equal(input.confirmed,true);assert.equal(input.id,"ann-test");deleted=true;uploaded=false;commented=false;receipt=false;}
     else if(input.action==="announcements.confirm"){receipt=true;}
     else if(input.action==="announcements.comment"){commented=true;}
     else if(input.action==="announcements.upload"){uploaded=true;}
     else if(input.action==="announcements.save"){result={id:"ann-test"};}
     return r.fulfill({headers,body:JSON.stringify(result)});
    }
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
   await page.locator("#dashboard").waitFor({state:"visible"});await page.getByText("Erfolgreich angemeldet.",{exact:true}).waitFor();await page.getByRole("button",{name:"Statusmeldung schließen"}).click();assert.ok(await page.locator("#status-notice").isHidden());await check("dashboard "+w);assert.equal(await page.locator("#portal-nav").evaluate(e=>getComputedStyle(e).position),w<900?"fixed":"sticky");await page.locator("#theme-toggle").click();assert.equal(await page.locator("html").getAttribute("data-rfe-theme"),"dark");await check("dark dashboard "+w);await page.locator("#theme-toggle").click();assert.equal(await page.locator("html").getAttribute("data-rfe-theme"),"light");await page.getByRole("button",{name:"Eigenes Profil öffnen",exact:true}).click();await page.locator("#members-editor").waitFor({state:"visible"});await page.locator("#members-cancel").click();await page.getByRole("button",{name:"Start",exact:true}).click();await page.locator("#dashboard").waitFor({state:"visible"});await page.getByRole("button",{name:"Termine",exact:true}).click();await page.locator("#event-new").waitFor({state:"visible"});await check("events "+w);await page.locator("#event-calendar-mode").click();await check("calendar "+w);await page.locator("#event-new").click();assert.equal(await page.locator("#event-overview").isHidden(),true);assert.equal(await page.locator("#event-form .event-form-section").count(),5);assert.equal(await page.locator("#event-end").getAttribute("required"),null);await page.locator("#event-title-input").fill("Testprobe");await page.locator("#event-form input[name=event-groups]").first().check();await check("event editor "+w);await page.locator("#event-cancel").click();await page.locator("#event-list-mode").click();assert.ok((await page.locator(".event-date-line").first().textContent()).includes("18:00 Uhr"));await page.locator("#event-archive > summary").click();await page.getByText("Vergangene Probe",{exact:true}).waitFor();await page.locator("#event-archive > summary").click();await page.locator("#event-results .participation summary").first().click();await page.locator("#event-results .response-counts").waitFor({state:"visible"});assert.equal(await page.locator("#event-results .participant-list").isHidden(),true);await page.locator("#event-results .participant-names summary").first().click();await page.locator("#event-results .participant-list").waitFor({state:"visible"});await check("participants "+w);
   await page.locator("#event-results .quick-answer-yes").click();await page.locator("#event-results").getByText("Deine Rückmeldung: Zusage",{exact:true}).waitFor();assert.ok(responded);await page.getByText("Rückmeldung gespeichert.",{exact:true}).waitFor();await page.getByRole("button",{name:"Statusmeldung schließen"}).click();assert.ok(await page.locator("#status-notice").isHidden());
   await page.locator("#event-results .quick-answer-no").click();await page.getByRole("button",{name:"Änderung anfragen",exact:true}).waitFor();await page.getByRole("button",{name:"Änderung anfragen",exact:true}).click();await page.getByRole("button",{name:"Genehmigen",exact:true}).waitFor();await check("change request "+w);await page.getByRole("button",{name:"Genehmigen",exact:true}).click();await page.getByText("Aktuell: Absage",{exact:true}).waitFor();assert.ok(responded&&approved);
   await page.getByRole("button",{name:"Mitteilungen",exact:true}).click();
   await page.locator("#ann-list .inbox-row").first().waitFor();await page.getByRole("button",{name:"Ungelesen",exact:true}).click();assert.equal(await page.locator("#ann-list .inbox-row").count(),1);await page.getByRole("button",{name:"Angeheftet",exact:true}).click();assert.equal(await page.locator("#ann-list .inbox-row").count(),1);await page.getByRole("button",{name:"Alle",exact:true}).click();await page.locator("#ann-planned > summary").click();await page.getByText("Geplante Probe",{exact:true}).waitFor();await page.locator("#ann-planned > summary").click();await page.locator("#ann-list .inbox-row").first().click();assert.ok(await page.locator("#ann-inbox").isHidden());await page.getByRole("button",{name:"Gelesen bestätigen",exact:true}).waitFor();await check("announcement detail "+w);await page.getByRole("button",{name:"Gelesen bestätigen",exact:true}).click();await page.getByText("Lesebestätigung erteilt.",{exact:true}).waitFor();assert.ok(await page.locator("#ann-detail .receipt-names .participant-list").isHidden());await page.locator("#ann-detail .receipt-names summary").click();await page.locator("#ann-detail .receipt-names .participant-list").waitFor({state:"visible"});await page.getByLabel("Kommentar schreiben").fill("Testkommentar");await page.getByRole("button",{name:"Kommentar senden"}).click();await page.getByText("Testkommentar",{exact:true}).waitFor();
   await page.getByRole("button",{name:"← Zurück zu Mitteilungen",exact:true}).click();await page.getByRole("button",{name:"Ungelesen",exact:true}).click();await page.getByText("Keine ungelesenen Mitteilungen.",{exact:true}).waitFor();await page.getByRole("button",{name:"Mitteilung erstellen",exact:false}).click();assert.ok(await page.locator("#ann-inbox").isHidden());assert.equal(await page.locator("#ann-form .event-form-section").count(),5);await page.locator("#ann-subject").fill("Test");await page.locator("#ann-body").fill("Test only");await page.locator("#ann-all").uncheck();await page.locator("#ann-form input[name=ann-groups]").first().check();await check("announcement editor "+w);await page.locator("#ann-files").setInputFiles({name:"test.txt",mimeType:"text/plain",buffer:Buffer.from("test")});await page.getByRole("button",{name:"Mitteilung speichern",exact:true}).click();await page.getByText("test.txt",{exact:true}).waitFor();assert.ok(receipt&&commented&&uploaded);
   await page.getByRole("button",{name:"Mitteilung bearbeiten",exact:true}).click();await page.locator("#ann-delete").waitFor();await check("announcement delete "+w);await page.locator("#ann-delete").click();assert.equal(deleted,false);await page.locator("#ann-delete").click();await page.getByText("Keine ungelesenen Mitteilungen.",{exact:true}).waitFor();assert.ok(deleted&&!receipt&&!commented&&!uploaded);
   await page.getByRole("button",{name:"Mitglieder",exact:true}).click();await page.locator(".member-card").first().waitFor();await check("members "+w);assert.equal(await page.locator(".member-card").count(),1);
   await page.locator("#members-inactive").check();assert.equal(await page.locator(".member-card").count(),2);await page.locator("#members-inactive").uncheck();
   await page.locator("#members-own").click();assert.deepEqual(await page.locator("#mem-instruments input").evaluateAll(xs=>xs.map(x=>x.value)),["Fanfare","kleines Horn","großes Horn","Lanze","Marschtrommel","Snare","Trompete","Posaune"]);assert.ok(await page.locator('#mem-instruments input[value="Fanfare"]').isChecked());await page.locator('#mem-instruments input[value="Marschtrommel"]').check();await check("member editor "+w);await page.getByRole("button",{name:"Profil speichern",exact:true}).click();await page.getByText("Fanfare · Marschtrommel",{exact:true}).waitFor();assert.ok(memberSaved);
   const downloadPromise=page.waitForEvent("download");await page.locator("#members-export").click();const downloaded=await downloadPromise;assert.equal(downloaded.suggestedFilename(),"RFE-Mitgliederliste.csv");
   if(w<900){await page.getByRole("button",{name:"Mehr",exact:true}).click();await page.locator("#more").waitFor({state:"visible"});await check("more "+w);}await page.getByRole("button",{name:"Benutzerverwaltung",exact:true}).click();await page.locator("#admin").waitFor({state:"visible"});await page.locator("#account-select option").first().waitFor({state:"attached"});
   await check("admin "+w);
   await page.locator("#create-form input[name=roles]").first().check();
   assert.ok(await page.locator("#create-form input[name=roles]").first().isChecked());
   if(touch){await page.goto("https://bbustet.github.io/RFE/mission100/");await page.locator("#touchSettings").click();assert.ok(await page.locator("#settings").evaluate(e=>e.open));await check("mission dialog "+w);}
   console.log(w+"x"+h+": home, login, dashboard, dismissible status, navigation, dark mode, shortcuts, calendar, compact events, archive, optional end, quick responses, requests, announcements, inbox filters, planned, reader, receipt names, deletion, members, fixed instruments, export, admin"+(touch?", touch settings":"")+" passed");
   await context.close();
  }
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exit(1)});
