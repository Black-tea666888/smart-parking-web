const pw=require("playwright"),{serve,open,seed}=require("./helpers");
(async()=>{const s=await serve(),b=await pw[process.env.BROWSER].launch();const last={v:{...seed().parking,indoor2:"1"},d:{},t:Date.now()-6e5};
const p=await open(b,s.url,{blockSdk:true,storage:{sp_last:JSON.stringify(last)}});const t0=Date.now(),L=(...a)=>console.log(Date.now()-t0,...a);
p.on("console",m=>L("con",m.type(),m.text().slice(0,200)));p.on("framenavigated",f=>L("nav",f.url()));p.on("request",r=>/gstatic|fake/.test(r.url())&&L("req",r.resourceType(),r.url().slice(-40)));p.on("requestfailed",r=>L("fail",r.url().slice(-40),r.failure()?.errorText));p.on("response",r=>/gstatic|fake/.test(r.url())&&L("res",r.status(),r.url().slice(-40)));
await p.waitForTimeout(1500);p.sdk.blocked=false;L("unblock",await p.evaluate(()=>[navigator.onLine,sessionStorage.sp_retry]));await p.evaluate(()=>dispatchEvent(new Event("online")));
for(let i=0;i<4;i++){await p.waitForTimeout(4000);L("state",await p.evaluate(()=>[navigator.onLine,sessionStorage.sp_retry,document.querySelector("#stamp").textContent,document.querySelector("#liveText")?.textContent]).catch(e=>e.message))}
L("fetch",await p.evaluate(()=>fetch("https://www.gstatic.com/firebasejs/13.0.0/firebase-app.js",{mode:"no-cors",cache:"no-store"}).then(r=>r.type,e=>String(e))));
L("import",await p.evaluate(()=>import("https://www.gstatic.com/firebasejs/13.0.0/firebase-app.js").then(r=>Object.keys(r).length,e=>String(e))));
await b.close();s.close()})();
