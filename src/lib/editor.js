import {trapFocus,fitsStandardFont as fitsStd,$,PL,V,blobBytes,canvasBlob,el,embedUnicodeFont,encodeCanvas,fitsStandardFont,items,jpegOrientation,jsDoc,loadImage,loadPdfLib,pages,progress,renderPage,setStatus,toUser,toast,uid,unicodeFontBytes,visualBox} from "./common.js";
/* PDF Lokal editor: places text, images, signatures, boxes and pen strokes on top of PDF pages.
   Used by Edit PDF, Tanda Tangan and Sensor. Object coordinates are PDF points of the page
   as displayed (origin top-left), so they map straight onto toUser() when saving. */
export const Editor=(()=>{
  const FONTS={
    Helvetica:{css:"Helvetica, Arial, sans-serif",base:.945,std:["Helvetica","HelveticaBold"]},
    Times:{css:"'Times New Roman', Times, serif",base:.937,std:["TimesRoman","TimesRomanBold"]},
    Courier:{css:"'Courier New', Courier, monospace",base:.866,std:["Courier","CourierBold"]},
    Unicode:{css:"PDFLokalUnicode, 'DejaVu Sans', sans-serif",base:.946,std:null}, // DejaVu Sans, for letters outside Western Latin
  };
  const TOOLDEF={
    select:["↖","Pilih"],text:["T","Teks"],image:["🖼","Gambar"],rect:["▭","Kotak"],whiteout:["◻","Tutup putih"],
    draw:["✎","Coretan"],sign:["✍","Tanda tangan"],date:["📅","Tanggal"],redact:["■","Kotak sensor"],
  };
  const S={cfg:null,doc:null,pages:[],objs:[],sel:null,mode:"select",uid:0,fontDoc:null,fonts:{},obs:null,token:0,lastSig:null};

  /* ---------- undo / redo ---------- */
  const H={stack:[[]],i:0};
  const clone=list=>list.map(o=>({...o,pts:o.pts?o.pts.map(p=>[...p]):undefined}));
  function commit(){H.stack=H.stack.slice(0,H.i+1);H.stack.push(clone(S.objs));if(H.stack.length>80)H.stack.shift();H.i=H.stack.length-1;updUndo();}
  let commitT=null;const commitSoon=()=>{clearTimeout(commitT);commitT=setTimeout(commit,450);};
  function restore(state){
    S.pages.forEach(p=>p.layer.querySelectorAll(".edobj").forEach(e=>e.remove()));
    S.objs=clone(state);S.sel=null;S.objs.forEach(drawObj);showProps();
  }
  function undo(){if(H.i<=0)return;H.i--;restore(H.stack[H.i]);updUndo();}
  function redo(){if(H.i>=H.stack.length-1)return;H.i++;restore(H.stack[H.i]);updUndo();}
  function updUndo(){const u=$("#edUndo"),r=$("#edRedo");if(u)u.disabled=H.i<=0;if(r)r.disabled=H.i>=H.stack.length-1;}

  /* ---------- helpers ---------- */
  const today=()=>{const b=["Januari","Februari","Maret","April","Mei","Juni","Juli","Agustus","September","Oktober","November","Desember"];const d=new Date();return `${d.getDate()} ${b[d.getMonth()]} ${d.getFullYear()}`;};
  const rgbOf=h=>{const n=parseInt(h.slice(1),16);return PL.rgb(((n>>16)&255)/255,((n>>8)&255)/255,(n&255)/255);};
  async function metrics(){ // exact text widths from the same standard fonts that pdf-lib writes
    if(S.fontDoc) return;
    S.fontDoc=await PL.PDFDocument.create();
    for(const f of Object.values(FONTS)) for(const k of (f.std||[])) S.fonts[k]=await S.fontDoc.embedFont(PL.StandardFonts[k]);
  }
  const fontKey=o=>o.font==="Unicode"?"Unicode":FONTS[o.font].std[o.bold?1:0];
  const txt=o=>o.font==="Unicode"?o.text:winAnsi(o.text);
  let uniLoading=null;
  function ensureUnicode(){ // metrics + on-screen font from the same DejaVu Sans bytes that go into the PDF
    if(S.fonts.Unicode) return Promise.resolve();
    if(!uniLoading) uniLoading=(async()=>{
      const bytes=await unicodeFontBytes();
      S.fontDoc.registerFontkit(window.fontkit.default||window.fontkit);S.fonts.Unicode=await S.fontDoc.embedFont(bytes,{subset:true});
      try{const ff=new FontFace("PDFLokalUnicode",bytes);await ff.load();document.fonts.add(ff);}catch(e){}
    })().catch(e=>{uniLoading=null;throw e;});
    return uniLoading;
  }
  async function useUnicode(o){
    try{await ensureUnicode();}catch(e){toast("Font Unicode tidak tersedia; huruf khusus akan diganti tanda tanya.");return;}
    const ta=document.activeElement&&document.activeElement.id==="ep_text"?document.activeElement:null;const pos=ta?ta.selectionStart:0;
    o.font="Unicode";o.bold=false;measureText(o);drawObj(o);showProps();
    if(ta){const n=$("#ep_text");if(n){n.focus();n.setSelectionRange(pos,pos);}}
    toast("Huruf khusus terdeteksi. Teks ini memakai font Unicode (DejaVu Sans).");
  }
  function winAnsi(t){ // keep only characters the standard PDF fonts can write
    return t.replace(/[‘’]/g,"'").replace(/[“”]/g,'"').replace(/[–—]/g,"-").replace(/…/g,"...")
      .replace(/[^\n\x20-\x7E -ÿ€]/g,"?");
  }
  function measureText(o){
    const f=S.fonts[fontKey(o)]||S.fonts.Helvetica;const lines=(txt(o)||" ").split("\n");
    o.w=Math.max(8,...lines.map(l=>f.widthOfTextAtSize(l||" ",o.size)));o.h=lines.length*o.size*1.2;
  }
  function pageAt(clientY){ // page under the middle of the view
    const sc=$("#edScroll").getBoundingClientRect();const y=clientY??(sc.top+sc.height/2);
    let best=0,bd=1e9;S.pages.forEach((p,i)=>{const r=p.el.getBoundingClientRect();const d=y<r.top?r.top-y:y>r.bottom?y-r.bottom:0;if(d<bd){bd=d;best=i;}});
    return best;
  }

  /* ---------- layout ---------- */
  async function workspace(box){
    box.innerHTML='<div class="empty">Memuat halaman…</div>';
    S.doc=null;
    S.objs=[];S.sel=null;S.pages=[];H.stack=[[]];H.i=0;const t=++S.token;
    await metrics();
    let doc;try{doc=await jsDoc(items[0]);}catch(e){box.innerHTML="";setStatus(e.message,true);return;}
    if(t!==S.token) return;
    S.doc=doc;
    const bar=el("div",{class:"edbar",id:"edBar"});
    for(const k of S.cfg.tools){const [ic,label]=TOOLDEF[k];
      bar.append(el("button",{type:"button",class:"tbtn","data-t":k,title:label,onclick:()=>toolClick(k)},el("span",{class:"ti"},ic),label));}
    bar.append(el("span",{class:"edsep"}),
      el("button",{type:"button",class:"tbtn",id:"edUndo",title:"Urungkan (Ctrl+Z)","aria-label":"Urungkan",disabled:"",onclick:undo},"↶"),
      el("button",{type:"button",class:"tbtn",id:"edRedo",title:"Ulangi (Ctrl+Y)","aria-label":"Ulangi",disabled:"",onclick:redo},"↷"));
    const scroll=el("div",{class:"edscroll",id:"edScroll"});
    box.replaceChildren(el("div",{class:"edwrap"},bar,scroll));
    for(let i=0;i<doc.numPages;i++){
      const p=await doc.getPage(i+1);const vp=p.getViewport({scale:1});
      const layer=el("div",{class:"edlayer"});
      const pel=el("div",{class:"edpage","data-i":String(i)},layer,el("div",{class:"edpn"},`Halaman ${i+1} / ${doc.numPages}`));
      S.pages.push({w:vp.width,h:vp.height,el:pel,layer,rendered:false});
      wireLayer(layer,i);scroll.append(pel);
    }
    layoutPages();
    S.obs=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting)renderPageCanvas(+e.target.dataset.i);}),{root:scroll,rootMargin:"800px 0px"});
    S.pages.forEach(p=>S.obs.observe(p.el));
    setMode(S.cfg.tools.includes("select")?"select":S.cfg.tools[0]);
    S.cfg.onReady&&S.cfg.onReady();
    showProps();
  }
  function layoutPages(){
    const sc=$("#edScroll");if(!sc) return;
    const avail=Math.min(sc.clientWidth-36,960);
    S.pages.forEach(p=>{p.s=avail/p.w;p.el.style.width=Math.round(p.w*p.s)+"px";p.el.style.height=Math.round(p.h*p.s)+"px";
      const c=p.el.querySelector("canvas");if(c){c.style.width=p.el.style.width;c.style.height=p.el.style.height;}});
    S.objs.forEach(drawObj);
  }
  async function renderPageCanvas(i){
    const p=S.pages[i];if(p.rendered||!S.doc) return;p.rendered=true;
    const dpr=Math.min(window.devicePixelRatio||1,2);
    try{const r=await renderPage(S.doc,i+1,p.s*dpr);r.canvas.style.width=p.el.style.width;r.canvas.style.height=p.el.style.height;p.el.prepend(r.canvas);}
    catch(e){p.rendered=false;}
  }

  /* ---------- modes & creation ---------- */
  function setMode(m){
    S.mode=m;document.querySelectorAll("#edBar .tbtn").forEach(b=>b.classList.toggle("on",b.dataset.t===m));
    S.pages.forEach(p=>p.layer.dataset.mode=m);
  }
  function toolClick(k){
    if(k==="image"){pickImage();return;}
    if(k==="sign"){openSignature();return;}
    if(k==="date"){const i=pageAt();const o=add({type:"text",page:i,text:today(),size:12,color:"#111111",font:"Helvetica",bold:false});
      o.x=Math.max(10,S.pages[i].w-o.w-60);o.y=S.pages[i].h-o.h-60;drawObj(o);select(o);setMode("select");commit();return;}
    setMode(k);
  }
  function add(o){
    o.id=++S.uid;if(o.type==="text")measureText(o);if(o.type==="draw")bboxDraw(o);S.objs.push(o);drawObj(o);return o;
  }
  function placeImage(bytes,kind,url,opts={}){
    const im=new Image();im.onload=()=>{
      const i=opts.page??pageAt();const pg=S.pages[i];
      let w=opts.width||Math.min(pg.w*0.4,im.naturalWidth*0.75);const h=w*im.naturalHeight/im.naturalWidth;
      const o=add({type:"image",page:i,bytes,kind,url,x:opts.x??(pg.w-w)/2,y:opts.y??(pg.h-h)/2,w,h,ratio:im.naturalWidth/im.naturalHeight,opacity:1,sig:!!opts.sig});
      select(o);setMode("select");commit();
    };im.src=url;
  }
  function pickImage(){
    const inp=el("input",{type:"file",accept:"image/*"});
    inp.onchange=async()=>{const f=inp.files[0];if(!f)return;
      const it={file:f,bytes:new Uint8Array(await f.arrayBuffer())};
      const {bytes,kind}=await normalizeImage(it);placeImage(bytes,kind,URL.createObjectURL(new Blob([bytes],{type:kind==="png"?"image/png":"image/jpeg"})));};
    inp.click();
  }
  async function normalizeImage(it){ // JPEG/PNG as-is (unless EXIF-rotated), anything else through a canvas to PNG
    const u=it.bytes;const isJpg=u[0]===0xFF&&u[1]===0xD8,isPng=u[0]===0x89&&u[1]===0x50;
    if(isPng) return {bytes:u,kind:"png"};
    if(isJpg&&jpegOrientation(u)===1) return {bytes:u,kind:"jpg"};
    const im=await loadImage(it.file);const c=el("canvas");c.width=im.naturalWidth;c.height=im.naturalHeight;c.getContext("2d").drawImage(im,0,0);
    return {bytes:new Uint8Array(await (await canvasBlob(c,"image/png")).arrayBuffer()),kind:"png"};
  }

  /* ---------- pointer handling on a page ---------- */
  function wireLayer(layer,i){
    let act=null;
    const pt=e=>{const r=layer.getBoundingClientRect();const s=S.pages[i].s;return {x:(e.clientX-r.left)/s,y:(e.clientY-r.top)/s};};
    layer.addEventListener("pointerdown",e=>{
      if(e.button>0) return;
      const objEl=e.target.closest(".edobj");const p=pt(e);
      if(objEl&&(S.mode==="select"||!["draw","rect","whiteout","redact"].includes(S.mode))){
        const o=S.objs.find(x=>x.id===+objEl.dataset.id);select(o);
        if(S.mode!=="select") setMode("select");
        const resize=e.target.classList.contains("rs");
        act={kind:resize?"resize":"move",o,start:p,orig:{x:o.x,y:o.y,w:o.w,h:o.h,size:o.size,pts:o.pts&&o.pts.map(q=>[...q])}};
      }else if(S.mode==="text"){
        const o=add({type:"text",page:i,text:"Teks baru",size:S.cfg.textSize||14,color:"#111111",font:"Helvetica",bold:false,x:p.x,y:p.y-8});
        select(o);setMode("select");commit();setTimeout(()=>inlineEdit(o),20);return;
      }else if(["rect","whiteout","redact"].includes(S.mode)){
        const st=S.mode==="whiteout"?{fill:"#ffffff",stroke:null}:S.mode==="redact"?{fill:"#000000",stroke:null,redact:true}:{fill:null,stroke:"#d9342b",sw:2};
        const o=add({type:"rect",page:i,x:p.x,y:p.y,w:1,h:1,opacity:1,...st});
        act={kind:"draw-rect",o,start:p};
      }else if(S.mode==="draw"){
        const o=add({type:"draw",page:i,pts:[[p.x,p.y]],color:S.cfg.penColor||"#1a3fb0",width:2});
        act={kind:"pen",o};
      }else{select(null);return;}
      e.preventDefault();layer.setPointerCapture(e.pointerId);
    });
    layer.addEventListener("pointermove",e=>{
      if(!act) return;const p=pt(e);const pg=S.pages[i];const o=act.o;
      if(act.kind==="move"){
        const dx=p.x-act.start.x,dy=p.y-act.start.y;
        if(o.type==="draw"){o.pts=act.orig.pts.map(([x,y])=>[x+dx,y+dy]);bboxDraw(o);}
        else{o.x=Math.min(Math.max(-o.w*0.8,act.orig.x+dx),pg.w-o.w*0.2);o.y=Math.min(Math.max(-o.h*0.8,act.orig.y+dy),pg.h-o.h*0.2);
          if(!e.altKey) snapTo(o,pg); else guides(pg,null,null);}
      }else if(act.kind==="resize"){
        const w=Math.max(8,act.orig.w+(p.x-act.start.x));
        if(o.type==="text"){o.size=Math.max(4,Math.min(200,act.orig.size*w/act.orig.w));measureText(o);}
        else if(o.type==="image"){o.w=w;o.h=w/o.ratio;}
        else{o.w=w;o.h=Math.max(4,act.orig.h+(p.y-act.start.y));}
      }else if(act.kind==="draw-rect"){
        o.x=Math.min(act.start.x,p.x);o.y=Math.min(act.start.y,p.y);o.w=Math.abs(p.x-act.start.x);o.h=Math.abs(p.y-act.start.y);
      }else if(act.kind==="pen"){o.pts.push([p.x,p.y]);bboxDraw(o);}
      drawObj(o);if(act.kind!=="pen"&&act.kind!=="draw-rect") showProps(true);
    });
    const end=()=>{
      if(!act) return;const o=act.o;let changed=true;
      if(act.kind==="draw-rect"){if(o.w<4||o.h<4){remove(o,true);changed=false;}else select(o);}
      if(act.kind==="pen"){if(o.pts.length<2){remove(o,true);changed=false;}}
      if(act.kind==="move"||act.kind==="resize"){const g=act.orig;changed=g.x!==o.x||g.y!==o.y||g.w!==o.w||g.h!==o.h;}
      guides(S.pages[i],null,null);
      act=null;showProps();if(changed)commit();
    };
    layer.addEventListener("dblclick",e=>{const oe=e.target.closest(".edobj.t-text");if(!oe)return;const o=S.objs.find(x=>x.id===+oe.dataset.id);if(o)inlineEdit(o);});
    layer.addEventListener("pointerup",end);layer.addEventListener("pointercancel",end);
  }
  // snap the moving object's edges/centre to the page and to other objects on the same page
  function snapTo(o,pg){
    const th=6/pg.s;const xs=[0,pg.w/2,pg.w],ys=[0,pg.h/2,pg.h];
    for(const q of S.objs) if(q!==o&&q.page===o.page){xs.push(q.x,q.x+q.w/2,q.x+q.w);ys.push(q.y,q.y+q.h/2,q.y+q.h);}
    const best=(pos,size,ts)=>{let b=null;for(const off of [0,size/2,size])for(const t of ts){const d=t-(pos+off);if(Math.abs(d)<th&&(!b||Math.abs(d)<Math.abs(b.d)))b={d,t};}return b;};
    const bx=best(o.x,o.w,xs),by=best(o.y,o.h,ys);if(bx)o.x+=bx.d;if(by)o.y+=by.d;
    guides(pg,bx&&bx.t,by&&by.t);
  }
  function guides(pg,x,y){
    if(!pg) return;let gv=pg.layer.querySelector(".guide.v"),gh=pg.layer.querySelector(".guide.h");
    if(!gv){gv=el("div",{class:"guide v"});gh=el("div",{class:"guide h"});pg.layer.append(gv,gh);}
    gv.style.display=x==null?"none":"block";gh.style.display=y==null?"none":"block";
    if(x!=null)gv.style.left=x*pg.s+"px";if(y!=null)gh.style.top=y*pg.s+"px";
  }
  // type straight into a text object (double-click it, or right after creating it)
  function inlineEdit(o){
    const pg=S.pages[o.page];const node=pg&&pg.layer.querySelector(`[data-id="${o.id}"]`);if(!node||pg.layer.querySelector(".edinline"))return;
    const s=pg.s;const ta=el("textarea",{class:"edinline","aria-label":"Ketik teks"});ta.value=o.text;
    const fit=()=>Object.assign(ta.style,{left:o.x*s-3+"px",top:o.y*s-3+"px",width:Math.max(80,o.w*s+24)+"px",height:o.h*s+8+"px",
      fontSize:o.size*s+"px",lineHeight:o.size*1.2*s+"px",fontFamily:FONTS[o.font].css,fontWeight:o.bold?"700":"400",color:o.color});
    fit();node.style.visibility="hidden";pg.layer.append(ta);ta.focus();ta.select();
    ta.addEventListener("pointerdown",e=>e.stopPropagation());
    ta.addEventListener("input",()=>{o.text=ta.value;if(o.font!=="Unicode"&&!fitsStd(null,o.text))useUnicode(o).then(fit);measureText(o);fit();
      const t=$("#ep_text");if(t&&t!==document.activeElement)t.value=o.text;});
    ta.addEventListener("keydown",e=>{e.stopPropagation();if(e.key==="Escape"||(e.key==="Enter"&&(e.ctrlKey||e.metaKey)))ta.blur();});
    ta.addEventListener("blur",e=>{
      ta.remove();node.style.visibility="";measureText(o);drawObj(o);
      const rt=e.relatedTarget;if(rt&&$("#edProps")&&$("#edProps").contains(rt)){const t=$("#ep_text");if(t)t.value=o.text;}else showProps();
      commit();
    });
  }
  function bboxDraw(o){const xs=o.pts.map(p=>p[0]),ys=o.pts.map(p=>p[1]);o.x=Math.min(...xs);o.y=Math.min(...ys);o.w=Math.max(1,Math.max(...xs)-o.x);o.h=Math.max(1,Math.max(...ys)-o.y);}

  /* ---------- drawing objects in the DOM ---------- */
  function drawObj(o){
    const pg=S.pages[o.page];if(!pg) return;const s=pg.s;
    let e=pg.layer.querySelector(`[data-id="${o.id}"]`);
    if(!e){e=el("div",{class:"edobj t-"+o.type,"data-id":String(o.id)});pg.layer.append(e);}
    e.classList.toggle("sel",S.sel===o);
    const pad=o.type==="draw"?o.width:0;
    Object.assign(e.style,{left:(o.x-pad)*s+"px",top:(o.y-pad)*s+"px",width:(o.w+2*pad)*s+"px",height:(o.h+2*pad)*s+"px",opacity:o.opacity??1});
    if(o.type==="text"){
      e.textContent=txt(o);
      Object.assign(e.style,{fontSize:o.size*s+"px",lineHeight:o.size*1.2*s+"px",fontFamily:FONTS[o.font].css,fontWeight:o.bold?"700":"400",color:o.color});
    }else if(o.type==="image"){
      if(!e.querySelector("img")) e.append(el("img",{src:o.url,draggable:"false"}));
    }else if(o.type==="rect"){
      Object.assign(e.style,{background:o.fill||"transparent",border:o.stroke?`${o.sw*s}px solid ${o.stroke}`:"none"});
      e.classList.toggle("redactbox",!!o.redact);
    }else if(o.type==="draw"){
      const w=o.w+2*pad,h=o.h+2*pad;
      e.innerHTML=`<svg viewBox="0 0 ${w} ${h}" width="100%" height="100%" preserveAspectRatio="none"><path d="${pathOf(o,o.x-pad,o.y-pad)}" fill="none" stroke="${o.color}" stroke-width="${o.width}" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
    }
    if(S.sel===o&&o.type!=="draw"&&!e.querySelector(".rs")) e.append(el("i",{class:"rs",title:"Ubah ukuran"}));
    if(S.sel!==o) e.querySelector(".rs")?.remove();
  }
  const pathOf=(o,ox,oy)=>o.pts.map((p,k)=>`${k?"L":"M"}${(p[0]-ox).toFixed(2)} ${(p[1]-oy).toFixed(2)}`).join(" ");
  function select(o){const prev=S.sel;S.sel=o;if(prev)drawObj(prev);if(o)drawObj(o);showProps();}
  function remove(o,silent){S.objs=S.objs.filter(x=>x!==o);S.pages[o.page].layer.querySelector(`[data-id="${o.id}"]`)?.remove();if(S.sel===o)S.sel=null;showProps();if(!silent)commit();}

  /* ---------- properties panel ---------- */
  function showProps(keepFocus){
    const box=$("#edProps");if(!box) return;
    if(keepFocus&&box.contains(document.activeElement)) return;
    const o=S.sel;
    const count=S.objs.length;
    if(!o){box.innerHTML=`<div class="help">${S.cfg.hint||"Pilih alat di atas halaman, lalu klik atau seret di halaman."}</div>${count?`<div class="help" style="margin-top:8px">${count} objek ditambahkan.</div>`:""}`;return;}
    const parts=[];
    if(o.type==="text") parts.push(`<div class="field"><label class="l">Teks</label><textarea id="ep_text" rows="3">${o.text.replace(/&/g,"&amp;").replace(/</g,"&lt;")}</textarea></div>
      <div class="row"><div class="field"><label class="l">Ukuran</label><input type="number" id="ep_size" min="4" max="200" value="${Math.round(o.size*10)/10}"></div>
      <div class="field"><label class="l">Warna</label><input type="color" id="ep_color" value="${o.color}" class="colorin"></div></div>
      <div class="row"><div class="field"><label class="l">Huruf</label><select id="ep_font">${Object.keys(FONTS).map(f=>`<option ${f===o.font?"selected":""}>${f}</option>`).join("")}</select></div>
      <div class="field"><label class="l">&nbsp;</label><label style="display:flex;gap:6px;font-size:14px;padding-top:8px"><input type="checkbox" id="ep_bold" ${o.bold?"checked":""} ${o.font==="Unicode"?"disabled":""}> Tebal</label></div></div>`);
    if(o.type==="rect"&&!o.redact) parts.push(`<div class="row"><div class="field"><label class="l">Isi</label><input type="color" id="ep_fill" value="${o.fill||"#ffffff"}" class="colorin"><label style="font-size:12px;display:flex;gap:5px;margin-top:4px"><input type="checkbox" id="ep_nofill" ${o.fill?"":"checked"}> tanpa isi</label></div>
      <div class="field"><label class="l">Garis</label><input type="color" id="ep_stroke" value="${o.stroke||"#d9342b"}" class="colorin"><label style="font-size:12px;display:flex;gap:5px;margin-top:4px"><input type="checkbox" id="ep_nostroke" ${o.stroke?"":"checked"}> tanpa garis</label></div></div>`);
    if(o.type==="draw") parts.push(`<div class="row"><div class="field"><label class="l">Warna</label><input type="color" id="ep_pcolor" value="${o.color}" class="colorin"></div>
      <div class="field"><label class="l">Tebal</label><input type="number" id="ep_pw" min="0.5" max="20" step="0.5" value="${o.width}"></div></div>`);
    if(o.type==="image"||(o.type==="rect"&&!o.redact)) parts.push(`<div class="field"><label class="l">Transparansi: <span id="ep_opv">${Math.round((o.opacity??1)*100)}%</span></label><input type="range" id="ep_op" min="10" max="100" value="${Math.round((o.opacity??1)*100)}"></div>`);
    parts.push(`<div class="btnrow">${o.type!=="draw"?`<button class="tbtn" type="button" id="ep_all">⧉ Salin ke semua halaman</button>`:""}<button class="tbtn" type="button" id="ep_del">🗑 Hapus</button></div>
      <div class="help">Seret untuk memindahkan${o.type!=="draw"?", tarik sudut kanan bawah untuk mengubah ukuran":""}. Tombol Delete juga menghapus.</div>`);
    box.innerHTML=`<div class="proptitle">${{text:"Teks",image:o.sig?"Tanda tangan":"Gambar",rect:o.redact?"Kotak sensor":"Kotak",draw:"Coretan"}[o.type]} · halaman ${o.page+1}</div>`+parts.join("");
    const on=(id,ev,fn)=>{const x=$("#"+id);if(x)x.addEventListener(ev,fn);};
    box.onchange=()=>commit();  // colour/number/select/checkbox changes, and the textarea when it loses focus
    const upd=()=>{if(o.type==="text")measureText(o);drawObj(o);};
    on("ep_text","input",e=>{o.text=e.target.value;upd();
      if(o.font!=="Unicode"&&!fitsStandardFont(S.fonts[fontKey(o)],o.text)) useUnicode(o);});
    on("ep_size","input",e=>{o.size=Math.max(4,Math.min(200,+e.target.value||o.size));upd();});
    on("ep_color","input",e=>{o.color=e.target.value;upd();});
    on("ep_font","change",async e=>{const v=e.target.value;
      if(v==="Unicode"){await useUnicode(o);return;}
      if(!fitsStandardFont(S.fonts[FONTS[v].std[0]],o.text)){toast("Teks ini berisi huruf khusus yang hanya bisa ditulis dengan font Unicode.");e.target.value=o.font;return;}
      o.font=v;upd();showProps();});
    on("ep_bold","change",e=>{o.bold=e.target.checked;upd();});
    on("ep_fill","input",e=>{o.fill=e.target.value;$("#ep_nofill").checked=false;upd();});
    on("ep_nofill","change",e=>{o.fill=e.target.checked?null:$("#ep_fill").value;upd();});
    on("ep_stroke","input",e=>{o.stroke=e.target.value;o.sw=o.sw||2;$("#ep_nostroke").checked=false;upd();});
    on("ep_nostroke","change",e=>{o.stroke=e.target.checked?null:$("#ep_stroke").value;o.sw=o.sw||2;upd();});
    on("ep_pcolor","input",e=>{o.color=e.target.value;upd();});
    on("ep_pw","input",e=>{o.width=+e.target.value||o.width;upd();});
    on("ep_op","input",e=>{o.opacity=+e.target.value/100;$("#ep_opv").textContent=e.target.value+"%";upd();});
    on("ep_del","click",()=>remove(o));
    on("ep_all","click",()=>{
      let n=0;S.pages.forEach((pg,i)=>{if(i===o.page)return;const c={...o,page:i};delete c.id;
        c.x=Math.min(o.x/S.pages[o.page].w*pg.w,pg.w-o.w);c.y=Math.min(o.y/S.pages[o.page].h*pg.h,pg.h-o.h);add(c);n++;});
      if(n)commit();
      setStatus(n?`Disalin ke ${n} halaman lain.`:"Dokumen ini hanya satu halaman.");showProps();
    });
  }

  /* ---------- signature dialog ---------- */
  function openSignature(){
    const opener=document.activeElement;
    const dlg=el("div",{class:"modal",role:"dialog","aria-modal":"true","aria-label":"Buat tanda tangan"});
    const close=()=>{dlg.remove();if(opener&&document.contains(opener))opener.focus();};
    dlg.addEventListener("keydown",e=>{if(e.key==="Escape"){e.stopPropagation();close();}else if(e.key==="Tab")trapFocus(e,dlg);});
    const pad=el("canvas",{class:"sigpad",width:"900",height:"300"});
    const typed=el("input",{type:"text",placeholder:"Ketik nama Anda",class:"siginput"});
    const fonts=["'Segoe Script','Brush Script MT','Lucida Handwriting',cursive","'Brush Script MT','Segoe Script',cursive","'Lucida Handwriting','Segoe Script',cursive","Georgia,'Times New Roman',serif"];
    const fontSel=el("div",{class:"sigfonts"});let fontIdx=0;
    const upFile=el("input",{type:"file",accept:"image/*"});const upPrev=el("canvas",{class:"sigpad",width:"900",height:"300"});
    const rmBg=el("input",{type:"checkbox",checked:"checked"});
    let color="#14286e",tab="draw",upImg=null;
    const colors=el("div",{class:"sigcolors"},...["#14286e","#111111","#b0201a"].map(c=>el("button",{type:"button",class:"sw"+(c===color?" on":""),style:`background:${c}`,onclick:e=>{color=c;colors.querySelectorAll(".sw").forEach(b=>b.classList.toggle("on",b===e.currentTarget));redrawTyped();redrawUp();}})));
    // draw tab
    const ctx=pad.getContext("2d");let drawing=false,last=null,dirty=false;
    const pp=e=>{const r=pad.getBoundingClientRect();return [(e.clientX-r.left)*pad.width/r.width,(e.clientY-r.top)*pad.height/r.height];};
    pad.addEventListener("pointerdown",e=>{drawing=true;last=pp(e);pad.setPointerCapture(e.pointerId);e.preventDefault();});
    pad.addEventListener("pointermove",e=>{if(!drawing)return;const p=pp(e);ctx.strokeStyle=color;ctx.lineWidth=5;ctx.lineCap=ctx.lineJoin="round";ctx.beginPath();ctx.moveTo(...last);ctx.lineTo(...p);ctx.stroke();last=p;dirty=true;});
    pad.addEventListener("pointerup",()=>drawing=false);
    // typed tab
    const tcan=el("canvas",{class:"sigpad",width:"900",height:"300"});
    function redrawTyped(){const c=tcan.getContext("2d");c.clearRect(0,0,900,300);const t=typed.value||"Nama Anda";c.fillStyle=typed.value?color:"#bbb";
      let sz=120;c.font=`${sz}px ${fonts[fontIdx]}`;while(c.measureText(t).width>840&&sz>30){sz-=6;c.font=`${sz}px ${fonts[fontIdx]}`;}
      c.textAlign="center";c.textBaseline="middle";c.fillText(t,450,160);}
    fonts.forEach((f,k)=>fontSel.append(el("button",{type:"button",class:"tbtn"+(k===0?" on":""),style:`font-family:${f};font-size:20px`,onclick:e=>{fontIdx=k;fontSel.querySelectorAll(".tbtn").forEach(b=>b.classList.toggle("on",b===e.currentTarget));redrawTyped();}},"Tanda Tangan")));
    typed.addEventListener("input",redrawTyped);
    // upload tab
    function redrawUp(){const c=upPrev.getContext("2d");c.clearRect(0,0,900,300);if(!upImg)return;
      const s=Math.min(880/upImg.naturalWidth,280/upImg.naturalHeight);const w=upImg.naturalWidth*s,h=upImg.naturalHeight*s;c.drawImage(upImg,(900-w)/2,(300-h)/2,w,h);
      if(rmBg.checked){const d=c.getImageData(0,0,900,300);for(let i=0;i<d.data.length;i+=4){const l=(d.data[i]+d.data[i+1]+d.data[i+2])/3;if(l>200)d.data[i+3]=0;else if(l>150)d.data[i+3]=Math.round(255*(200-l)/50);}c.putImageData(d,0,0);}}
    upFile.addEventListener("change",async()=>{if(!upFile.files[0])return;upImg=await loadImage(upFile.files[0]);redrawUp();});
    rmBg.addEventListener("change",redrawUp);
    const panes={draw:el("div",{class:"sigpane"},pad,el("div",{class:"sigrow"},el("span",{class:"help"},"Gambar tanda tangan dengan mouse, jari, atau pena."),el("button",{type:"button",class:"tbtn",onclick:()=>{ctx.clearRect(0,0,900,300);dirty=false;}},"Hapus"))),
      type:el("div",{class:"sigpane hidden"},typed,tcan,fontSel),
      upload:el("div",{class:"sigpane hidden"},upFile,upPrev,el("label",{class:"sigrow",style:"justify-content:flex-start;gap:8px;font-size:14px"},rmBg,"Hapus latar belakang putih"))};
    const tabs=el("div",{class:"sigtabs"},...[["draw","Gambar"],["type","Ketik"],["upload","Dari foto"]].map(([k,l])=>el("button",{type:"button",class:"tbtn"+(k==="draw"?" on":""),onclick:e=>{tab=k;tabs.querySelectorAll(".tbtn").forEach(b=>b.classList.toggle("on",b===e.currentTarget));Object.entries(panes).forEach(([pk,pe])=>pe.classList.toggle("hidden",pk!==k));if(k==="type")redrawTyped();}},l)));
    async function done(){
      const src=tab==="draw"?pad:tab==="type"?tcan:upPrev;
      if(tab==="draw"&&!dirty){toast("Gambar tanda tangan terlebih dahulu.");return;}
      if(tab==="type"&&!typed.value.trim()){toast("Ketik nama terlebih dahulu.");return;}
      if(tab==="upload"&&!upImg){toast("Pilih foto tanda tangan terlebih dahulu.");return;}
      const c=trimCanvas(src);if(!c){toast("Tanda tangan kosong.");return;}
      const bytes=new Uint8Array(await (await canvasBlob(c,"image/png")).arrayBuffer());
      S.lastSig={bytes,url:URL.createObjectURL(new Blob([bytes],{type:"image/png"}))};
      close();placeSig();
    }
    dlg.append(el("div",{class:"modalbox"},
      el("div",{class:"modalhead"},el("b",{},"Buat tanda tangan"),el("button",{type:"button",class:"tbtn",onclick:close},"✕")),
      tabs,...Object.values(panes),
      el("div",{class:"sigrow"},colors,el("button",{type:"button",class:"go",style:"width:auto;padding:11px 22px;margin:0",onclick:done},"Pakai tanda tangan ini"))));
    document.body.append(dlg);dlg.querySelector(".sigtabs .tbtn").focus();
  }
  function placeSig(){if(!S.lastSig)return;const i=pageAt();const pg=S.pages[i];placeImage(S.lastSig.bytes,"png",S.lastSig.url,{page:i,width:Math.min(170,pg.w*0.35),x:pg.w*0.58,y:pg.h*0.72,sig:true});}
  function trimCanvas(c){
    const x=c.getContext("2d");const {width:w,height:h}=c;const d=x.getImageData(0,0,w,h).data;let x0=w,y0=h,x1=-1,y1=-1;
    for(let y=0;y<h;y++)for(let xx=0;xx<w;xx++)if(d[(y*w+xx)*4+3]>8){if(xx<x0)x0=xx;if(xx>x1)x1=xx;if(y<y0)y0=y;if(y>y1)y1=y;}
    if(x1<0) return null;const m=6;x0=Math.max(0,x0-m);y0=Math.max(0,y0-m);x1=Math.min(w-1,x1+m);y1=Math.min(h-1,y1+m);
    const o=el("canvas");o.width=x1-x0+1;o.height=y1-y0+1;o.getContext("2d").drawImage(c,x0,y0,o.width,o.height,0,0,o.width,o.height);return o;
  }

  /* ---------- saving ---------- */
  async function saveOverlay(){
    if(!S.objs.length) throw new Error("Belum ada yang ditambahkan ke halaman.");
    const d=await loadPdfLib(items[0].bytes);const pages=d.getPages();const fonts={};const imgs=new Map();
    for(let k=0;k<S.objs.length;k++){
      const o=S.objs[k];const p=pages[o.page];const {vh,r}=visualBox(p);const rot=PL.degrees(r);
      progress(k/S.objs.length,"Menyimpan perubahan…");
      if(o.type==="text"){
        const key=fontKey(o);fonts[key]=fonts[key]||(key==="Unicode"?await embedUnicodeFont(d):await d.embedFont(PL.StandardFonts[key]));
        txt(o).split("\n").forEach((line,li)=>{
          if(!line) return;const by=o.y+li*o.size*1.2+FONTS[o.font].base*o.size;const u=toUser(p,o.x,vh-by);
          p.drawText(line,{x:u.x,y:u.y,size:o.size,font:fonts[key],color:rgbOf(o.color),rotate:rot});
        });
      }else if(o.type==="image"){
        let img=imgs.get(o.bytes);if(!img){img=o.kind==="png"?await d.embedPng(o.bytes):await d.embedJpg(o.bytes);imgs.set(o.bytes,img);}
        const u=toUser(p,o.x,vh-o.y-o.h);p.drawImage(img,{x:u.x,y:u.y,width:o.w,height:o.h,rotate:rot,opacity:o.opacity??1});
      }else if(o.type==="rect"){
        const u=toUser(p,o.x,vh-o.y-o.h);
        const opt={x:u.x,y:u.y,width:o.w,height:o.h,rotate:rot,opacity:o.opacity??1,borderOpacity:o.opacity??1};
        if(o.fill) opt.color=rgbOf(o.fill);
        if(o.stroke){opt.borderColor=rgbOf(o.stroke);opt.borderWidth=o.sw||2;}
        p.drawRectangle(opt);
      }else if(o.type==="draw"){
        const u=toUser(p,0,vh);
        p.drawSvgPath(pathOf(o,0,0),{x:u.x,y:u.y,rotate:rot,borderColor:rgbOf(o.color),borderWidth:o.width,borderLineCap:PL.LineCapStyle.Round});
      }
    }
    return d.save();
  }
  async function saveRedacted(dpi){
    const boxes=S.objs.filter(o=>o.type==="rect"&&o.redact);
    if(!boxes.length) throw new Error("Belum ada bagian yang ditandai untuk disensor.");
    const src=await loadPdfLib(items[0].bytes);const out=await PL.PDFDocument.create();
    const byPage={};boxes.forEach(b=>(byPage[b.page]=byPage[b.page]||[]).push(b));
    const n=src.getPageCount();const scale=dpi/72;
    for(let i=0;i<n;i++){
      progress(i/n,`Halaman ${i+1} dari ${n}…`);
      if(!byPage[i]){const [cp]=await out.copyPages(src,[i]);out.addPage(cp);continue;}
      const r=await renderPage(S.doc,i+1,scale);const c=r.canvas;const x=c.getContext("2d");x.fillStyle="#000";
      for(const b of byPage[i]) x.fillRect(Math.floor(b.x*scale),Math.floor(b.y*scale),Math.ceil(b.w*scale)+1,Math.ceil(b.h*scale)+1);
      const jpg=await out.embedJpg(await blobBytes(await encodeCanvas(c,"image/jpeg",.92)));
      out.addPage([r.width,r.height]).drawImage(jpg,{x:0,y:0,width:r.width,height:r.height});
      c.width=c.height=0;
    }
    out.setTitle("");out.setAuthor("");out.setSubject("");out.setKeywords([]);out.setCreator("PDF Lokal");out.setProducer("PDF Lokal");
    return {bytes:await out.save(),pages:Object.keys(byPage).length};
  }
  async function findAndMark(term){ // adds redaction boxes over every match of term
    term=term.trim().toLowerCase();if(!term) return 0;let count=0;
    for(let i=0;i<S.doc.numPages;i++){
      const page=await S.doc.getPage(i+1);const vp=page.getViewport({scale:1});const tc=await page.getTextContent();
      for(const it of tc.items){
        const s=(it.str||"").toLowerCase();if(!s) continue;let from=0,idx;
        while((idx=s.indexOf(term,from))>=0){
          from=idx+term.length;const t=it.transform;const fh=Math.hypot(t[2],t[3]);const len=s.length;
          const ux=Math.hypot(t[0],t[1])?[t[0]/Math.hypot(t[0],t[1]),t[1]/Math.hypot(t[0],t[1])]:[1,0];
          const vx=[-ux[1],ux[0]];
          const a=it.width*idx/len,b=it.width*(idx+term.length)/len;
          const corners=[[a,-0.25*fh],[b,-0.25*fh],[a,0.95*fh],[b,0.95*fh]].map(([dx,dy])=>vp.convertToViewportPoint(t[4]+ux[0]*dx+vx[0]*dy,t[5]+ux[1]*dx+vx[1]*dy));
          const xs=corners.map(q=>q[0]),ys=corners.map(q=>q[1]);
          add({type:"rect",page:i,x:Math.min(...xs)-1,y:Math.min(...ys)-1,w:Math.max(...xs)-Math.min(...xs)+2,h:Math.max(...ys)-Math.min(...ys)+2,fill:"#000000",stroke:null,redact:true,opacity:1});
          count++;
        }
      }
    }
    showProps();if(count)commit();return count;
  }

  /* ---------- keyboard & resize ---------- */
  document.addEventListener("keydown",e=>{
    if(!S.pages.length||/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)||document.querySelector(".modal")||V.o) return;
    const k=e.key.toLowerCase();
    if((e.ctrlKey||e.metaKey)&&k==="z"){e.preventDefault();e.shiftKey?redo():undo();return;}
    if((e.ctrlKey||e.metaKey)&&k==="y"){e.preventDefault();redo();return;}
    if(!S.sel) return;
    if(e.key==="Delete"||e.key==="Backspace"){remove(S.sel);e.preventDefault();}
    const mv={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
    if(mv&&!V.o){const st=e.shiftKey?10:1;const o=S.sel;if(o.type==="draw"){o.pts=o.pts.map(([x,y])=>[x+mv[0]*st,y+mv[1]*st]);bboxDraw(o);}else{o.x+=mv[0]*st;o.y+=mv[1]*st;}drawObj(o);commitSoon();e.preventDefault();}
    if(e.key==="Escape"){select(null);setMode("select");}
  });
  let rz;window.addEventListener("resize",()=>{clearTimeout(rz);rz=setTimeout(()=>{if(S.pages.length){S.pages.forEach(p=>{p.rendered=false;p.el.querySelector("canvas")?.remove();});layoutPages();S.pages.forEach(p=>{S.obs.unobserve(p.el);S.obs.observe(p.el);});}},250);});

  return {
    configure(cfg){S.cfg=cfg;},
    workspace,saveOverlay,saveRedacted,findAndMark,placeSig,
    count:()=>S.objs.length,
    hasSig:()=>!!S.lastSig,
    state:S,
  };
})();
