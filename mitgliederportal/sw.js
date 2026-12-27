// Scope: /RFE/mitgliederportal/ only. Never cache or intercept API requests.
// All authenticated content requires a live connection.
self.addEventListener("install",event=>event.waitUntil(self.skipWaiting()));
self.addEventListener("activate",event=>event.waitUntil(self.clients.claim()));
self.addEventListener("fetch",event=>{
 const req=event.request,url=new URL(req.url);
 if(req.mode!=="navigate"||req.method!=="GET"||url.origin!==self.location.origin||!url.href.startsWith(self.registration.scope))return;
 event.respondWith(fetch(req,{cache:"no-store"}).catch(()=>new Response(`<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>RFE Portal – Offline</title><style>body{background:#f4f6f8;color:#082e50;font:16px system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0;padding:16px;box-sizing:border-box}main{max-width:380px;background:white;border-radius:16px;padding:24px}a{display:inline-block;background:#082e50;color:white;text-decoration:none;padding:12px 18px;border-radius:8px}h1{font-size:24px}</style></head><body><main><h1>Du bist offline</h1><p>Das RFE Portal benötigt eine Internetverbindung. Deine Mitgliederdaten werden nicht offline gespeichert.</p><a href="./">Erneut versuchen</a></main></body></html>`,{status:503,headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store"}})));
});
