// Scope: /RFE/mitgliederportal/ only. Never cache or intercept API requests.
// All authenticated content requires a live connection.
self.addEventListener("install",event=>event.waitUntil(self.skipWaiting()));
self.addEventListener("activate",event=>event.waitUntil(self.clients.claim()));
self.addEventListener("fetch",event=>{
 const req=event.request,url=new URL(req.url);
 if(req.mode!=="navigate"||req.method!=="GET"||url.origin!==self.location.origin||!url.href.startsWith(self.registration.scope))return;
 event.respondWith(fetch(req,{cache:"no-store"}).catch(()=>new Response(`<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>RFE Portal – Offline</title><style>body{background:#f4f6f8;color:#082e50;font:16px system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0;padding:16px;box-sizing:border-box}main{max-width:380px;background:white;border-radius:16px;padding:24px}a{display:inline-block;background:#082e50;color:white;text-decoration:none;padding:12px 18px;border-radius:8px}h1{font-size:24px}</style></head><body><main><h1>Du bist offline</h1><p>Das RFE Portal benötigt eine Internetverbindung. Deine Mitgliederdaten werden nicht offline gespeichert.</p><a href="./">Erneut versuchen</a></main></body></html>`,{status:503,headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store"}})));
});

// Push payloads contain only generic categories, never member or event details.
self.addEventListener("push",event=>{
 let msg={};try{msg=event.data?.json()||{}}catch{}
 const titles={new_event:"Ein neuer Termin ist verfügbar.",event_change:"Ein Termin wurde geändert.",announcement:"Eine neue Mitteilung wartet auf dich.",response_reminder:"Eine Rückmeldefrist endet bald.",maybe_reminder:"Bitte kläre deine Vielleicht-Rückmeldung.",decision:"Deine Änderungsanfrage wurde bearbeitet.",board_request:"Eine Änderungsanfrage wartet auf Bearbeitung.",board_overdue:"Eine Vielleicht-Rückmeldung ist überfällig.",test:"Deine Push-Benachrichtigungen funktionieren."};
 const kind=Object.hasOwn(titles,msg.kind)?msg.kind:"other";
 event.waitUntil(self.registration.showNotification("RFE Portal",{body:titles[kind]||"Eine Benachrichtigung wartet im Portal.",icon:"icons/icon-192.png",badge:"icons/icon-192.png",tag:"rfe-"+kind,data:{url:self.registration.scope}}));
});
self.addEventListener("notificationclick",event=>{
 event.notification.close();
 event.waitUntil((async()=>{const scope=self.registration.scope,windows=await self.clients.matchAll({type:"window",includeUncontrolled:true}),client=windows.find(c=>c.url.startsWith(scope));if(client){await client.focus();return}await self.clients.openWindow(scope)})());
});
