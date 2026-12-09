import {$,baseName,current,el,items,jsDoc,loadPdfLib,pages,pdfBlob,renderPage,setStatus,startTool} from "../lib/common.js";
/* Potong (Crop): drag a box over the page; the box is kept as fractions of the visible page
   so it can be applied to every page, then written as CropBox + MediaBox. */
const CR={doc:null,page:0,n:0,box:{l:.05,t:.05,r:.95,b:.95},sizes:[],token:0};

function cropBoxOf(p){ // visible area of a page (CropBox falls back to MediaBox), plus rotation
  const cb=p.getCropBox();const r=((p.getRotation().angle%360)+360)%360;
  return {x:cb.x,y:cb.y,W:cb.width,H:cb.height,r,vw:(r%180)?cb.height:cb.width,vh:(r%180)?cb.width:cb.height};
}
function visToUser(b,vx,vy){ // visual point (origin bottom-left of what is displayed) -> user space
  let x,y;
  if(b.r===90){x=b.W-vy;y=vx;}else if(b.r===180){x=b.W-vx;y=b.H-vy;}else if(b.r===270){x=vy;y=b.H-vx;}else{x=vx;y=vy;}
  return {x:x+b.x,y:y+b.y};
}

async function cropWorkspace(box){
  box.innerHTML='<div class="empty">Memuat halaman…</div>';
  CR.doc=null;
  try{CR.doc=await jsDoc(items[0]);}catch(e){box.innerHTML="";setStatus(e.message,true);return;}
  CR.n=CR.doc.numPages;CR.page=0;CR.box={l:.05,t:.05,r:.95,b:.95};
  box.replaceChildren(el("div",{class:"cropwrap"},
    el("div",{class:"cropstage",id:"cropStage"},
      el("div",{class:"croppage",id:"cropPage"},
        el("div",{class:"croprect",id:"cropRect"},...["nw","n","ne","e","se","s","sw","w"].map(h=>el("i",{class:"h "+h,"data-h":h}))))),
    el("div",{class:"pvnav",style:"max-width:520px;margin:12px auto 0"},
      el("button",{type:"button",id:"crPrev",onclick:()=>showCropPage(CR.page-1)},"‹ Sebelumnya"),
      el("span",{id:"crInfo"}),
      el("button",{type:"button",id:"crNext",onclick:()=>showCropPage(CR.page+1)},"Berikutnya ›"))));
  wireCropDrag();
  await showCropPage(0);
}
async function showCropPage(i){
  if(i<0||i>=CR.n) return;
  CR.page=i;const t=++CR.token;
  $("#crInfo").textContent=`Halaman ${i+1} / ${CR.n}`;$("#crPrev").disabled=i===0;$("#crNext").disabled=i===CR.n-1;
  const page=await CR.doc.getPage(i+1);const vp=page.getViewport({scale:1});
  const stage=$("#cropStage");const maxW=Math.min(stage.clientWidth||700,760),maxH=Math.max(420,window.innerHeight-300);
  const s=Math.min(maxW/vp.width,maxH/vp.height);const dpr=Math.min(window.devicePixelRatio||1,2);
  const r=await renderPage(CR.doc,i+1,s*dpr);if(t!==CR.token)return;
  r.canvas.style.width=Math.round(vp.width*s)+"px";r.canvas.style.height=Math.round(vp.height*s)+"px";
  r.canvas.className="cropcanvas";
  const pg=$("#cropPage");pg.querySelector("canvas")?.remove();pg.prepend(r.canvas);
  pg.style.width=r.canvas.style.width;pg.style.height=r.canvas.style.height;
  CR.canvas=r.canvas;CR.pt={w:vp.width,h:vp.height};
  drawCropRect();
}
function drawCropRect(){
  const b=CR.box,rc=$("#cropRect");
  rc.style.left=b.l*100+"%";rc.style.top=b.t*100+"%";rc.style.width=(b.r-b.l)*100+"%";rc.style.height=(b.b-b.t)*100+"%";
  if(CR.pt){const mm=v=>(v*25.4/72).toFixed(0);
    ["l","t","r","b"].forEach(k=>{const inp=$("#cr_"+k);if(inp&&document.activeElement!==inp){
      const v=k==="l"?b.l*CR.pt.w:k==="r"?(1-b.r)*CR.pt.w:k==="t"?b.t*CR.pt.h:(1-b.b)*CR.pt.h;inp.value=mm(v);}});
    $("#cr_size").textContent=`Ukuran hasil: ${mm((b.r-b.l)*CR.pt.w)} × ${mm((b.b-b.t)*CR.pt.h)} mm`;}
}
function wireCropDrag(){
  const pg=$("#cropPage");let drag=null;
  pg.addEventListener("pointerdown",e=>{
    const rect=pg.getBoundingClientRect();const h=e.target.dataset&&e.target.dataset.h;
    const inRect=e.target.closest("#cropRect");
    if(!h&&!inRect) return;
    e.preventDefault();pg.setPointerCapture(e.pointerId);
    drag={h:h||"move",x:e.clientX,y:e.clientY,w:rect.width,ht:rect.height,start:{...CR.box}};
  });
  pg.addEventListener("pointermove",e=>{
    if(!drag) return;
    const dx=(e.clientX-drag.x)/drag.w,dy=(e.clientY-drag.y)/drag.ht,s=drag.start,b={...s},MIN=.03;
    if(drag.h==="move"){const w=s.r-s.l,h=s.b-s.t;b.l=Math.min(Math.max(0,s.l+dx),1-w);b.t=Math.min(Math.max(0,s.t+dy),1-h);b.r=b.l+w;b.b=b.t+h;}
    else{
      if(drag.h.includes("w")) b.l=Math.min(Math.max(0,s.l+dx),s.r-MIN);
      if(drag.h.includes("e")) b.r=Math.max(Math.min(1,s.r+dx),s.l+MIN);
      if(drag.h.includes("n")) b.t=Math.min(Math.max(0,s.t+dy),s.b-MIN);
      if(drag.h.includes("s")) b.b=Math.max(Math.min(1,s.b+dy),s.t+MIN);
    }
    CR.box=b;drawCropRect();
  });
  const end=()=>{drag=null;};pg.addEventListener("pointerup",end);pg.addEventListener("pointercancel",end);
}
function marginsFromInputs(){
  if(!CR.pt) return;const pt=v=>(+v||0)*72/25.4;
  let l=pt($("#cr_l").value)/CR.pt.w,r=1-pt($("#cr_r").value)/CR.pt.w,t=pt($("#cr_t").value)/CR.pt.h,b=1-pt($("#cr_b").value)/CR.pt.h;
  l=Math.max(0,Math.min(l,.97));t=Math.max(0,Math.min(t,.97));r=Math.min(1,Math.max(r,l+.03));b=Math.min(1,Math.max(b,t+.03));
  CR.box={l,t,r,b};drawCropRect();
}
function autoTrim(){ // find the non-white area of the current page
  const c=CR.canvas;if(!c) return;
  const ctx=c.getContext("2d");const {width:w,height:h}=c;const d=ctx.getImageData(0,0,w,h).data;
  let x0=w,y0=h,x1=-1,y1=-1;const step=Math.max(1,Math.floor(Math.min(w,h)/600));
  for(let y=0;y<h;y+=step)for(let x=0;x<w;x+=step){const i=(y*w+x)*4;if(d[i]<235||d[i+1]<235||d[i+2]<235){if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y;}}
  if(x1<0){setStatus("Halaman ini kosong, tidak ada yang bisa dipangkas.",true);return;}
  const pad=Math.round(Math.min(w,h)*0.015);
  CR.box={l:Math.max(0,(x0-pad)/w),t:Math.max(0,(y0-pad)/h),r:Math.min(1,(x1+pad)/w),b:Math.min(1,(y1+pad)/h)};
  setStatus("");drawCropRect();
}

startTool({
  accept:"pdf",multiple:false,wide:true,action:"Potong PDF",
  workspace:cropWorkspace,
  opts:()=>`<div class="help" style="margin-bottom:12px">Geser kotak atau sudut-sudutnya di halaman. Bagian gelap akan dibuang.</div>
   <div class="field"><label class="l">Margin yang dibuang (mm)</label>
     <div class="row"><div><small>Atas</small><input type="number" id="cr_t" min="0"></div><div><small>Bawah</small><input type="number" id="cr_b" min="0"></div></div>
     <div class="row" style="margin-top:6px"><div><small>Kiri</small><input type="number" id="cr_l" min="0"></div><div><small>Kanan</small><input type="number" id="cr_r" min="0"></div></div>
     <div class="help" id="cr_size"></div></div>
   <div class="btnrow"><button class="tbtn" type="button" id="cr_auto">✂ Pangkas tepi kosong</button><button class="tbtn" type="button" id="cr_reset">↺ Reset</button></div>
   <div class="field seg">
     <label><input type="radio" name="scope" value="all" checked> <span>Terapkan ke semua halaman</span></label>
     <label><input type="radio" name="scope" value="one"> <span>Hanya halaman yang sedang tampil</span></label></div>`,
  setup(){
    ["l","t","r","b"].forEach(k=>$("#cr_"+k).addEventListener("input",marginsFromInputs));
    $("#cr_auto").onclick=autoTrim;$("#cr_reset").onclick=()=>{CR.box={l:0,t:0,r:1,b:1};drawCropRect();};
  },
  async run(){
    const d=await loadPdfLib(items[0].bytes);const b=CR.box;
    const all=document.querySelector('input[name=scope]:checked').value==="all";
    const pages=d.getPages();
    pages.forEach((p,i)=>{
      if(!all&&i!==CR.page) return;
      const cb=cropBoxOf(p);
      const a=visToUser(cb,b.l*cb.vw,(1-b.b)*cb.vh),c=visToUser(cb,b.r*cb.vw,(1-b.t)*cb.vh);
      const x=Math.min(a.x,c.x),y=Math.min(a.y,c.y),w=Math.abs(a.x-c.x),h=Math.abs(a.y-c.y);
      p.setCropBox(x,y,w,h);p.setMediaBox(x,y,w,h);
    });
    return {name:`${baseName(items[0].file.name)}_dipotong.pdf`,blob:pdfBlob(await d.save())};
  }});
