"use strict";
/* Shared by every page: small toast messages and the offline app (service worker).
   A new version is installed in the background; the user decides when to reload. */
(function(){
  let box=null;
  window.showToast=function(msg,opts){
    opts=opts||{};
    if(!box){box=document.createElement("div");box.className="toasts";box.setAttribute("role","status");box.setAttribute("aria-live","polite");document.body.appendChild(box);}
    const t=document.createElement("div");t.className="toast";
    const span=document.createElement("span");span.textContent=msg;t.appendChild(span);
    const close=()=>{t.classList.add("out");setTimeout(()=>t.remove(),250);};
    (opts.actions||[]).forEach(a=>{const b=document.createElement("button");b.type="button";b.textContent=a.label;b.onclick=()=>{close();a.run();};t.appendChild(b);});
    const x=document.createElement("button");x.type="button";x.className="tx";x.setAttribute("aria-label","Tutup");x.textContent="✕";x.onclick=close;t.appendChild(x);
    box.appendChild(t);
    if(!opts.sticky) setTimeout(close,opts.ms||5000);
    return close;
  };

  if(!("serviceWorker" in navigator)||!/^https?:$/.test(location.protocol)) return;
  const link=document.querySelector('link[rel="manifest"]');
  const swUrl=link?new URL("sw.js",link.href).href:"sw.js";
  let userAsked=false;
  navigator.serviceWorker.addEventListener("controllerchange",()=>{if(userAsked)location.reload();});
  const offer=w=>window.showToast("Versi baru PDF Lokal tersedia.",{sticky:true,actions:[{label:"Muat ulang",run:()=>{userAsked=true;w.postMessage({type:"SKIP_WAITING"});}}]});
  window.addEventListener("load",()=>{
    navigator.serviceWorker.register(swUrl).then(reg=>{
      if(reg.waiting&&navigator.serviceWorker.controller) offer(reg.waiting);
      reg.addEventListener("updatefound",()=>{const w=reg.installing;if(!w)return;
        w.addEventListener("statechange",()=>{if(w.state==="installed"&&navigator.serviceWorker.controller)offer(w);});});
      document.dispatchEvent(new CustomEvent("pdflokal:sw",{detail:reg}));
    }).catch(()=>{});
  });
})();
