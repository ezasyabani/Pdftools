import {fmtSize,baseName,parseRanges,rangesToIdx,WINANSI_RE,fitsStandardFont,CRC_T,crc32,deflateRaw,makeZip,uniqueNames,jpegOrientation,diffWords,myers,wordsToText,winAnsiText,linesToText,unpredictPng,numberText,mapVisual} from "./core.mjs";
export * from "./core.mjs";
/* PDF Lokal — shared code for every tool page.
   Pages load: pdf-lib.min.js, pdf.min.js, pdf-worker.js (sets PDFJS_WORKER_CODE), this file, then the tool script. */
export function b64ToBytes(b64){const s=atob(b64);const u=new Uint8Array(s.length);for(let i=0;i<s.length;i++)u[i]=s.charCodeAt(i);return u;}
/* load an extra script on demand (works from file:// too) */
export const _loaded={};
export function loadScript(src){
  if(_loaded[src]) return _loaded[src];
  return _loaded[src]=new Promise((res,rej)=>{const s=document.createElement("script");s.src=src;s.onload=res;s.onerror=()=>{delete _loaded[src];rej(new Error("Gagal memuat "+src));};document.head.appendChild(s);});
}
export let PL, pdfjs;
export function bootLibs(){
  PL=window.PDFLib; pdfjs=window.pdfjsLib;
  if(!PL||!pdfjs||!window.PDFJS_WORKER_CODE) throw new Error("Pustaka PDF tidak lengkap. Pastikan folder lib/ ada di samping folder alat/.");
  // Hand PDF.js a ready worker: given only a URL, it refuses blob workers on file:// pages
  // (origin "null") and silently parses on the main thread instead.
  const url=URL.createObjectURL(new Blob([window.PDFJS_WORKER_CODE],{type:"text/javascript"}));
  try{pdfjs.GlobalWorkerOptions.workerPort=new Worker(url);}catch(e){pdfjs.GlobalWorkerOptions.workerSrc=url;}
}

/* ---------------- Helpers ---------------- */
export const $=s=>document.querySelector(s);
export const el=(tag,attrs={},...kids)=>{const e=document.createElement(tag);for(const[k,v]of Object.entries(attrs)){if(k==="class")e.className=v;else if(k==="html")e.innerHTML=v;else if(k.startsWith("on"))e.addEventListener(k.slice(2),v);else e.setAttribute(k,v);}for(const k of kids)if(k!=null)e.append(k);return e;};


export const sleep=ms=>new Promise(r=>setTimeout(r,ms));
export const isPdf=f=>f.type==="application/pdf"||/\.pdf$/i.test(f.name);
export const isImg=f=>/^image\//.test(f.type)||/\.(jpe?g|png|gif|bmp|webp)$/i.test(f.name);




export async function loadPdfLib(bytes,password){
  try{
    return await PL.PDFDocument.load(bytes,password?{password}:{});
  }catch(e){
    if(/encrypted/i.test(e.message)) throw new Error("PDF ini dikunci password. Buka dulu dengan alat \"Buka Kunci PDF\".");
    if(/password/i.test(e.message)) throw new Error("Password salah.");
    throw new Error("File PDF tidak bisa dibaca (mungkin rusak).");
  }
}
export async function loadPdfJs(bytes,password){
  const task=pdfjs.getDocument({data:bytes.slice(0),password:password||undefined,isEvalSupported:false});
  try{return await task.promise;}
  catch(e){
    if(e&&e.name==="PasswordException") throw new Error("PDF ini dikunci password. Buka dulu dengan alat \"Buka Kunci PDF\".");
    throw new Error("File PDF tidak bisa dibaca (mungkin rusak).");
  }
}
/* Unicode text (letters outside Western Latin): DejaVu Sans + fontkit, loaded on first need */
export let _uni=null;
export function unicodeFontBytes(){
  if(!_uni){_uni=(async()=>{await loadScript("../extra/fontkit.min.js");await loadScript("../extra/font-unicode.js");return b64ToBytes(window.PDFLOKAL_UNICODE_FONT);})();
    _uni.catch(()=>{_uni=null;});}
  return _uni;
}
export async function embedUnicodeFont(doc){
  let bytes;try{bytes=await unicodeFontBytes();}catch(e){throw new Error("Font Unicode belum tersedia (folder \"extra\" tidak ditemukan). Hapus huruf khusus atau pakai versi lengkap.");}
  doc.registerFontkit(window.fontkit.default||window.fontkit);return doc.embedFont(bytes,{subset:true});
}
// characters the 14 standard PDF fonts can write (WinAnsi); anything else needs the Unicode font


// standard font when it can write the text, otherwise the Unicode font
export async function fontFor(doc,text,std){const f=await doc.embedFont(std);return fitsStandardFont(f,text)?f:embedUnicodeFont(doc);}

/* one PDF.js document per input file, shared by thumbnails, page grids, viewer and tools */
export function jsDoc(it){if(!it._js){it._js=loadPdfJs(it.bytes);it._js.catch(()=>{});}return it._js;}
export function releaseItems(list){for(const it of list)if(it&&it._js){it._js.then(d=>d.destroy()).catch(()=>{});it._js=null;}}

/* JPEG/PNG encoding off the main thread (OffscreenCanvas worker), with a plain fallback */
export let _encW=null,_encSeq=0;const _encJobs=new Map();
export function _encoder(){
  if(_encW!==null) return _encW;
  try{
    if(typeof OffscreenCanvas==="undefined"||!OffscreenCanvas.prototype.convertToBlob||typeof createImageBitmap==="undefined") throw 0;
    const code="self.onmessage=async e=>{const {id,bmp,type,q}=e.data;try{const c=new OffscreenCanvas(bmp.width,bmp.height);const x=c.getContext('2d');"+
      "if(type==='image/jpeg'){x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);}x.drawImage(bmp,0,0);bmp.close();"+
      "self.postMessage({id,b:await c.convertToBlob({type,quality:q})});}catch(err){self.postMessage({id,err:String(err)});}};";
    _encW=new Worker(URL.createObjectURL(new Blob([code],{type:"text/javascript"})));
    _encW.onmessage=e=>{const j=_encJobs.get(e.data.id);_encJobs.delete(e.data.id);if(e.data.err)j.rej(new Error(e.data.err));else j.res(e.data.b);};
    _encW.onerror=()=>{_encW=false;for(const j of _encJobs.values())j.retry();_encJobs.clear();};
  }catch(_){_encW=false;}
  return _encW;
}
export async function encodeCanvas(c,type,q){
  const w=_encoder();if(!w) return canvasBlob(c,type,q);
  const bmp=await createImageBitmap(c);const id=++_encSeq;
  return new Promise((res,rej)=>{_encJobs.set(id,{res,rej,retry:()=>canvasBlob(c,type,q).then(res,rej)});w.postMessage({id,bmp,type,q},[bmp]);});
}
export const blobBytes=async b=>new Uint8Array(await b.arrayBuffer());

export async function renderPage(doc,num,scale,canvas){
  const page=await doc.getPage(num);
  const vp=page.getViewport({scale});
  canvas=canvas||document.createElement("canvas");
  canvas.width=Math.max(1,Math.floor(vp.width));canvas.height=Math.max(1,Math.floor(vp.height));
  const ctx=canvas.getContext("2d");
  ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);
  await page.render({canvasContext:ctx,viewport:vp}).promise;
  const base=page.getViewport({scale:1});
  page.cleanup();
  return {canvas,width:base.width,height:base.height};
}
export const canvasBlob=(c,type,q)=>new Promise(r=>c.toBlob(r,type,q));
export const pdfBlob=bytes=>new Blob([bytes],{type:"application/pdf"});

/* ---- tiny ZIP writer (store, no compression) ---- */





export async function packResults(entries,zipName){
  if(entries.length===1) return {...entries[0],entries};
  return {name:zipName,blob:await makeZip(uniqueNames(entries)),entries};
}

/* ---- map visual (as displayed) coords to PDF user space, honoring /Rotate ---- */
export function visualBox(page){ // the visible area (CropBox, else MediaBox) as displayed, honoring /Rotate
  const cb=page.getCropBox();const r=((page.getRotation().angle%360)+360)%360;
  return {W:cb.width,H:cb.height,x0:cb.x,y0:cb.y,r,vw:(r%180)?cb.height:cb.width,vh:(r%180)?cb.width:cb.height};
}
export function toUser(page,vx,vy){return mapVisual(visualBox(page),vx,vy);} // visual point -> PDF user space
export function hexToRgb(h){const n=parseInt(h.slice(1),16);return PL.rgb(((n>>16)&255)/255,((n>>8)&255)/255,(n&255)/255);}

/* ---- EXIF orientation for JPEG ---- */

export function loadImage(blob){return new Promise((res,rej)=>{const url=URL.createObjectURL(blob);const im=new Image();im.onload=()=>res(im);im.onerror=()=>rej(new Error("Gambar tidak bisa dibaca."));im.src=url;});}

/* ---------------- App state ---------------- */
export let current=null;      // current tool
export let items=[];          // [{id,file,bytes,thumbBox,pageCount}]
export let pages=[];          // page grid: [{index,rot,deleted,sel}]
export let pageThumbs=[];     // canvases, by original page index
export let gridToken=0;
export let lastUrl=null;
export let uid=0;

export const ZOOM_SVG='<svg viewBox="0 0 24 24" fill="none" stroke="#333" stroke-width="2.2" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5M10.5 8v5M8 10.5h5"/></svg>';
export const PV_HTML=`<div id="pvWrap" class="hidden"><label class="l" style="font-size:13px;font-weight:600;display:block;margin-bottom:6px">Pratinjau langsung</label>
  <div class="pv" id="pv" title="Klik untuk memperbesar"><div class="pvmsg">Memuat…</div></div>
  <div class="pvnav"><button type="button" id="pvPrev">‹</button><span id="pvInfo"></span><button type="button" id="pvNext">›</button></div></div>`;



export async function embedImage(doc,it,maxPx){ // used by Gambar ke PDF and OCR
  const u=it.bytes;const isJpg=u[0]===0xFF&&u[1]===0xD8;const isPng=u[0]===0x89&&u[1]===0x50;
  const im=(!isJpg&&!isPng)||maxPx||(isJpg&&jpegOrientation(u)!==1)?await loadImage(it.file):null;
  const big=!!(im&&maxPx&&Math.max(im.naturalWidth,im.naturalHeight)>maxPx);
  // keep the original bytes when no resize/rotation is needed (no quality loss)
  if(!big&&isJpg&&jpegOrientation(u)===1){const img=await doc.embedJpg(u);return{img,w:img.width,h:img.height};}
  if(!big&&isPng){try{const img=await doc.embedPng(u);return{img,w:img.width,h:img.height};}catch(e){}}
  const src=im||await loadImage(it.file);
  const s=big?maxPx/Math.max(src.naturalWidth,src.naturalHeight):1;
  const c=document.createElement("canvas");c.width=Math.round(src.naturalWidth*s);c.height=Math.round(src.naturalHeight*s);
  const ctx=c.getContext("2d");ctx.fillStyle="#fff";ctx.fillRect(0,0,c.width,c.height);ctx.imageSmoothingQuality="high";ctx.drawImage(src,0,0,c.width,c.height);
  const img=await doc.embedJpg(await blobBytes(await encodeCanvas(c,"image/jpeg",big?.82:.92)));
  // the page keeps the original pixel size, so layout does not change when shrinking
  return{img,w:src.naturalWidth,h:src.naturalHeight};
}


/* ---------------- Full-screen viewer ---------------- */
// openViewer({bytes, password, name, start, order, rots})  for a PDF
// openViewer({images:[{blob,name}], start})                 for images
// openViewer({doc|bytes, password, name, start, order, rots})  a PDF
// openViewer({list:[{doc,index,rot}|{blank:{w,h}}], name, start}) pages from several sources (Atur Halaman)
// openViewer({images:[{blob,name}], start})                       images
export const V={o:null,doc:null,n:0,i:0,rt:0,zoom:1,back:null};
const ZOOMS=[1,1.5,2,3,4];
export async function openViewer(o){
  const opener=document.activeElement;closeViewer();
  V.o=o;V.zoom=1;V.back=opener;$("#viewer").classList.remove("hidden");document.body.style.overflow="hidden";
  $("#vName").textContent=o.name||"";$("#vPage").textContent="";
  $("#vCanvas").replaceChildren(el("div",{class:"vload"},"Memuat…"));
  $("#vClose").focus();
  try{
    if(o.list){V.doc=null;V.n=o.list.length;}
    else if(o.doc||o.bytes){
      const doc=o.doc?await o.doc:await loadPdfJs(o.bytes,o.password);
      if(V.o!==o){if(!o.doc)doc.destroy();return;}
      V.doc=doc;V.own=!o.doc;V.order=o.order||[...Array(doc.numPages).keys()];V.n=V.order.length;
    }else{V.doc=null;V.n=o.images.length;}
    V.i=Math.min(Math.max(o.start||0,0),V.n-1);
    renderViewer();
  }catch(e){$("#vCanvas").replaceChildren(el("div",{class:"vload"},e.message));}
}
export function closeViewer(){
  const was=!!V.o;
  $("#viewer").classList.add("hidden");$("#viewer").classList.remove("zoomed");document.body.style.overflow="";
  if(V.doc&&V.own)V.doc.destroy();V.doc=null;V.o=null;V.rt++;
  if(was&&V.back&&document.contains(V.back))V.back.focus();
}
export function stepViewer(d){if(!V.o)return;const j=V.i+d;if(j<0||j>=V.n)return;V.i=j;V.zoom=1;renderViewer();}
export function zoomViewer(z,keepCenter=true){
  if(!V.o) return;const box=$("#vCanvas");
  const cx=box.scrollLeft+box.clientWidth/2,cy=box.scrollTop+box.clientHeight/2,old=V.zoom;
  V.zoom=Math.max(1,Math.min(4,z));
  renderViewer().then(()=>{if(keepCenter&&V.zoom>1){const k=V.zoom/old;box.scrollLeft=cx*k-box.clientWidth/2;box.scrollTop=cy*k-box.clientHeight/2;}});
}
const stepZoom=d=>{const i=ZOOMS.findIndex(z=>z>=V.zoom-1e-6);zoomViewer(ZOOMS[Math.max(0,Math.min(ZOOMS.length-1,(i<0?0:i)+d))]);};
// "fit to screen" size: the viewer body minus the side buttons (stable whether zoomed or not)
const fitBox=()=>{const b=$("#vBody");return {w:Math.max(50,b.clientWidth-152),h:Math.max(50,b.clientHeight-20)};};
export async function renderViewer(){
  const t=++V.rt;const o=V.o;if(!o)return;
  $("#vPage").textContent=V.n>1?`Halaman ${V.i+1} / ${V.n}`:"";
  $("#vPrev").disabled=V.i<=0;$("#vNext").disabled=V.i>=V.n-1;
  $("#vZoom").textContent=Math.round(V.zoom*100)+"%";$("#vZoomOut").disabled=V.zoom<=1;$("#vZoomIn").disabled=V.zoom>=4;
  $("#viewer").classList.toggle("zoomed",V.zoom>1);
  const box=$("#vCanvas");
  try{
    let doc=V.doc,idx,extra=0;
    if(o.list){const e=o.list[V.i];if(e.blank){box.replaceChildren(el("div",{class:"vblank",style:`aspect-ratio:${e.blank.w}/${e.blank.h}`},"Halaman kosong"));return;}
      doc=await e.doc;idx=e.index;extra=e.rot||0;}
    if(doc){
      if(!o.list){idx=V.order[V.i];extra=(o.rots&&o.rots[idx])||0;}
      const page=await doc.getPage(idx+1);
      const rot=(page.rotate+extra)%360;
      const vp1=page.getViewport({scale:1,rotation:rot});
      const fb=fitBox();const fit=Math.max(.05,Math.min(fb.w/vp1.width,fb.h/vp1.height));
      const s=fit*V.zoom;const dpr=Math.min(window.devicePixelRatio||1,2);
      const vp=page.getViewport({scale:s*dpr,rotation:rot});
      const c=document.createElement("canvas");c.width=Math.floor(vp.width);c.height=Math.floor(vp.height);
      c.style.width=Math.floor(vp.width/dpr)+"px";c.style.height=Math.floor(vp.height/dpr)+"px";
      const ctx=c.getContext("2d");ctx.fillStyle="#fff";ctx.fillRect(0,0,c.width,c.height);
      await page.render({canvasContext:ctx,viewport:vp}).promise;
      if(t!==V.rt)return;box.replaceChildren(c);
    }else{
      const it=o.images[V.i];const im=await loadImage(it.blob);
      if(t!==V.rt)return;$("#vName").textContent=it.name||"";
      if(V.zoom>1){const fb=fitBox();im.style.width=Math.round(Math.min(fb.w/im.naturalWidth,fb.h/im.naturalHeight)*im.naturalWidth*V.zoom)+"px";}
      box.replaceChildren(im);
    }
  }catch(e){if(t===V.rt)box.replaceChildren(el("div",{class:"vload"},"Halaman tidak bisa ditampilkan."));}
}
function wireViewer(){
  $("#vClose").onclick=closeViewer;$("#vPrev").onclick=()=>stepViewer(-1);$("#vNext").onclick=()=>stepViewer(1);
  $("#vZoomIn").onclick=()=>stepZoom(1);$("#vZoomOut").onclick=()=>stepZoom(-1);$("#vZoom").onclick=()=>zoomViewer(1);
  const box=$("#vCanvas");
  $("#vBody").addEventListener("click",e=>{if(V.zoom===1&&(e.target.id==="vBody"||e.target.id==="vCanvas"))closeViewer();});
  box.addEventListener("dblclick",()=>zoomViewer(V.zoom>1?1:2));
  box.addEventListener("wheel",e=>{if(!V.o||!(e.ctrlKey||e.metaKey))return;e.preventDefault();stepZoom(e.deltaY<0?1:-1);},{passive:false});
  // drag to pan when zoomed; two fingers to pinch-zoom
  const pts=new Map();let pan=null,pinch=null;
  box.addEventListener("pointerdown",e=>{
    pts.set(e.pointerId,{x:e.clientX,y:e.clientY});
    if(pts.size===2){const [a,b]=[...pts.values()];pinch={d:Math.hypot(a.x-b.x,a.y-b.y),z:V.zoom};pan=null;}
    else if(V.zoom>1&&e.pointerType==="mouse"){pan={x:e.clientX,y:e.clientY,l:box.scrollLeft,t:box.scrollTop};box.setPointerCapture(e.pointerId);box.classList.add("panning");}
  });
  box.addEventListener("pointermove",e=>{
    if(pts.has(e.pointerId))pts.set(e.pointerId,{x:e.clientX,y:e.clientY});
    if(pinch&&pts.size===2){const [a,b]=[...pts.values()];const z=Math.max(1,Math.min(4,pinch.z*Math.hypot(a.x-b.x,a.y-b.y)/pinch.d));
      const cv=box.firstElementChild;if(cv)cv.style.transform=`scale(${z/V.zoom})`;pinch.next=z;}
    else if(pan){box.scrollLeft=pan.l-(e.clientX-pan.x);box.scrollTop=pan.t-(e.clientY-pan.y);}
  });
  const up=e=>{pts.delete(e.pointerId);pan=null;box.classList.remove("panning");
    if(pinch&&pts.size<2){const z=pinch.next||pinch.z;pinch=null;const cv=box.firstElementChild;if(cv)cv.style.transform="";if(Math.abs(z-V.zoom)>.05)zoomViewer(z);}};
  box.addEventListener("pointerup",up);box.addEventListener("pointercancel",up);
  document.addEventListener("keydown",e=>{
    if(!V.o)return;
    if(e.key==="Escape")closeViewer();
    else if(e.key==="ArrowLeft"&&V.zoom===1)stepViewer(-1);else if(e.key==="ArrowRight"&&V.zoom===1)stepViewer(1);
    else if(e.key==="+"||e.key==="=")stepZoom(1);else if(e.key==="-")stepZoom(-1);else if(e.key==="0")zoomViewer(1);
    else if(e.key==="Tab"){trapFocus(e,$("#viewer"));}
  });
  window.addEventListener("resize",()=>{if(V.o&&V.n)renderViewer();});
}
export function trapFocus(e,root){ // keep Tab inside a dialog
  const f=[...root.querySelectorAll("button:not([disabled]),input:not([disabled]),select,textarea,a[href],[tabindex]:not([tabindex='-1'])")].filter(x=>x.offsetParent!==null);
  if(!f.length)return;const first=f[0],last=f[f.length-1];
  if(e.shiftKey&&document.activeElement===first){last.focus();e.preventDefault();}
  else if(!e.shiftKey&&document.activeElement===last){first.focus();e.preventDefault();}
}

/* ---------------- Tool page ---------------- */
export function startTool(def){
  const go=()=>{try{bootLibs();}catch(e){$("#loading").textContent=e.message;return;}
    $("#loading").remove();openTool(Object.assign({},def,window.TOOL_META||{}));wire();};
  if(document.readyState==="loading") document.addEventListener("DOMContentLoaded",go); else go();
}
export function openTool(def){
  closeViewer();
  releaseItems(items);current=def;items=[];pages=[];pageThumbs=[];gridToken++;LP.src=null;LP.id=null;
  $("#tTitle").textContent=current.name;$("#tDesc").textContent=current.desc;
  const acc=current.accept;
  $("#dropHint").textContent=current.dropHint||`atau seret ${acc==="pdf"?(current.multiple?"file PDF":"satu file PDF"):acc==="image"?"gambar":"file PDF atau gambar"} ke sini`;
  $("#dropArea").querySelector(".big").textContent=current.pickLabel||(acc==="pdf"?"Pilih file PDF":acc==="image"?"Pilih gambar":"Pilih file");
  $("#picker").accept=acc==="pdf"?"application/pdf,.pdf":acc==="image"?"image/*":"application/pdf,.pdf,image/*";
  $("#picker").multiple=!!current.multiple;
  $("#opts").innerHTML=current.opts?current.opts():"";current.setup&&current.setup();
  if(current.selInput) $(current.selInput).addEventListener("input",()=>{textToSel();renderPageGrid();});
  if(current.livePreview) wireLivePreview();
  $("#go").textContent=current.action;
  document.body.classList.toggle("wide",!!current.wide);
  showStage("drop");
}
export function showStage(s){
  $("#dropArea").classList.toggle("hidden",s!=="drop");
  $("#workArea").classList.toggle("hidden",s!=="work");
  $("#resultArea").classList.toggle("hidden",s!=="result");
  if(s!=="result"){setStatus("");$("#bar").style.display="none";}
}
export function toast(msg,opts){if(window.showToast)window.showToast(msg,opts);else setStatus(msg,true);}
export function setStatus(msg,err){const s=$("#status");s.textContent=msg;s.classList.toggle("err",!!err);}
export const RUN={active:false,cancel:false,start:0};
export class CancelError extends Error{constructor(){super("Dibatalkan.");this.cancelled=true;}}
export function showProgress(frac,msg){ // updates the bar; never throws (safe inside callbacks)
  $("#bar").style.display="block";$("#bar i").style.width=Math.round(Math.min(1,frac)*100)+"%";
  let eta="";const el=(performance.now()-RUN.start)/1000;
  if(RUN.active&&frac>0.04&&frac<0.99&&el>2){const left=el*(1-frac)/frac;eta=left<60?` · sisa ±${Math.max(1,Math.round(left))} dtk`:` · sisa ±${Math.round(left/60)} mnt`;}
  if(msg)setStatus(msg+eta);
}
export function progress(frac,msg){showProgress(frac,msg);if(RUN.cancel)throw new CancelError();}

export async function addFiles(list){
  const accOk=f=>current.accept==="pdf"?isPdf(f):current.accept==="image"?isImg(f):(isPdf(f)||isImg(f));
  const ok=[...list].filter(accOk);
  if(ok.length<list.length) toast(current.accept==="pdf"?"Sebagian file dilewati karena bukan PDF.":current.accept==="image"?"Sebagian file dilewati karena bukan gambar.":"Sebagian file dilewati karena bukan PDF atau gambar.");
  if(!ok.length) return;
  if(!current.multiple){releaseItems(items);items=[];}
  for(const f of (current.multiple?ok:ok.slice(0,1))) items.push({id:++uid,file:f,bytes:new Uint8Array(await f.arrayBuffer())});
  showStage("work");
  await filesChanged();
}
export async function filesChanged(){
  if(!items.length){showStage("drop");return;}
  if(current.workspace) await current.workspace($("#files")); else if(current.pageGrid) await initPageGrid(); else renderFiles();
  if(current.afterFiles) await current.afterFiles();
  if(current.livePreview) startLivePreview();
}

/* file cards (multi-file tools) */
export function renderFiles(){
  const box=$("#files");box.innerHTML="";
  items.forEach((it,i)=>{
    if(!it.thumbBox){
      it.thumbBox=el("div",{class:"thumb",title:"Klik untuk melihat"},"…");
      it.thumbBox.addEventListener("click",()=>viewItem(it));
      makeThumb(it);
    }
    const card=el("div",{class:"fcard"},
      el("button",{class:"x",type:"button",title:"Hapus file ini","aria-label":"Hapus "+it.file.name,onclick:()=>{releaseItems(items.splice(i,1));filesChanged();}},"×"),
      el("button",{class:"zoom",type:"button",title:"Perbesar","aria-label":"Lihat "+it.file.name,html:ZOOM_SVG,onclick:()=>viewItem(it)}),
      it.thumbBox,el("div",{class:"name"},it.file.name),el("div",{class:"meta",id:"meta"+it.id},metaText(it)));
    if(current.reorder&&items.length>1){card.append(el("div",{class:"tools"},...moveBtns(items,i,renderFiles,"file")));sortable(card,i,items,renderFiles);}
    box.append(card);
  });
  if(current.multiple) box.append(el("button",{class:"addmore",type:"button",onclick:()=>$("#picker").click()},"+ Tambah file"));
}
export const metaText=it=>fmtSize(it.file.size)+(it.pageCount?` · ${it.pageCount} hal.`:"");
export async function makeThumb(it){
  const box=it.thumbBox;
  try{
    if(isImg(it.file)){const im=await loadImage(it.file);box.replaceChildren(im);return;}
    const doc=await jsDoc(it);it.pageCount=doc.numPages;
    const m=document.getElementById("meta"+it.id);if(m)m.textContent=metaText(it);
    const p=await doc.getPage(1);const vp=p.getViewport({scale:1});
    const r=await renderPage(doc,1,Math.min(2,260/vp.height));box.replaceChildren(r.canvas);
  }catch(e){it.locked=/password/i.test(e.message);box.innerHTML=`<span style="font-size:12px;color:var(--muted);padding:8px;text-align:center">${it.locked?"🔒 Terkunci":"Pratinjau tidak tersedia"}</span>`;}
}
export function viewItem(it){
  if(isImg(it.file)){const imgs=items.map(x=>({blob:x.file,name:x.file.name}));openViewer({images:imgs,start:items.indexOf(it)});return;}
  if(it.locked){setStatus("File ini dikunci password, jadi tidak bisa dipratinjau.",true);return;}
  openViewer({doc:jsDoc(it),name:it.file.name});
}

/* reorder: mouse = drag; touch/pen = long-press, then drag. Arrow buttons are the keyboard/fallback way. */
export function sortable(card,i,arr,rerender){
  card.classList.add("sortable");card.dataset.idx=i;
  card.addEventListener("contextmenu",e=>{if(e.pointerType!=="mouse")e.preventDefault();});
  card.addEventListener("pointerdown",e=>{
    if(e.button>0||e.target.closest("button,input,select,textarea,a")) return;
    const touch=e.pointerType!=="mouse";
    const st={x:e.clientX,y:e.clientY,id:e.pointerId,on:false,timer:null,target:null,after:false};
    const begin=()=>{st.on=true;card.classList.add("dragging");if(touch&&navigator.vibrate)navigator.vibrate(15);};
    const clear=()=>document.querySelectorAll(".dropbefore,.dropafter").forEach(x=>x.classList.remove("dropbefore","dropafter"));
    const move=ev=>{
      if(ev.pointerId!==st.id) return;
      const dx=ev.clientX-st.x,dy=ev.clientY-st.y;
      if(!st.on){if(!touch&&Math.hypot(dx,dy)>6)begin();else if(touch&&Math.hypot(dx,dy)>10){end();return;}if(!st.on)return;}
      ev.preventDefault();
      Object.assign(card.style,{transform:`translate(${dx}px,${dy}px)`,zIndex:5,pointerEvents:"none"});
      const under=document.elementFromPoint(ev.clientX,ev.clientY);const tc=under&&under.closest(".sortable");
      clear();st.target=null;
      if(tc&&tc!==card&&tc.parentNode===card.parentNode){const r=tc.getBoundingClientRect();st.after=ev.clientX>r.left+r.width/2;tc.classList.add(st.after?"dropafter":"dropbefore");st.target=+tc.dataset.idx;}
    };
    const block=ev=>{if(st.on)ev.preventDefault();};
    const end=()=>{
      clearTimeout(st.timer);
      window.removeEventListener("pointermove",move);window.removeEventListener("pointerup",end);window.removeEventListener("pointercancel",end);window.removeEventListener("touchmove",block);
      clear();card.classList.remove("dragging");Object.assign(card.style,{transform:"",zIndex:"",pointerEvents:""});
      if(st.on){
        suppressClick();
        if(st.target!==null){let to=st.target+(st.after?1:0);const [m]=arr.splice(i,1);if(i<to)to--;arr.splice(to,0,m);rerender();}
      }
    };
    if(touch) st.timer=setTimeout(begin,350);
    window.addEventListener("pointermove",move,{passive:false});window.addEventListener("pointerup",end);window.addEventListener("pointercancel",end);
    window.addEventListener("touchmove",block,{passive:false});
  });
}
export function suppressClick(){const h=e=>{e.stopPropagation();e.preventDefault();};window.addEventListener("click",h,true);setTimeout(()=>window.removeEventListener("click",h,true),60);}
export function moveBtns(arr,i,rerender,label){
  const mv=d=>{const j=i+d;if(j<0||j>=arr.length)return;[arr[i],arr[j]]=[arr[j],arr[i]];rerender();
    requestAnimationFrame(()=>{const b=document.querySelector(`.sortable[data-idx="${j}"] .mv${d<0?"l":"r"}`);if(b)b.focus();});};
  return [el("button",{type:"button",class:"mvl",title:`Pindah ${label} ke kiri`,"aria-label":`Pindah ${label} ke kiri`,onclick:()=>mv(-1)},"◀"),
          el("button",{type:"button",class:"mvr",title:`Pindah ${label} ke kanan`,"aria-label":`Pindah ${label} ke kanan`,onclick:()=>mv(1)},"▶")];
}

/* ---- PDF structure helpers ---- */
// Put pages in a new order (PDFPage objects of this doc) without copying them, so bookmarks,
// forms, links and metadata survive. Inheritable attributes are pushed down to each page first.
export function reorderPages(doc,list){
  const N=PL.PDFName.of;const root=doc.catalog.Pages();const rootRef=doc.catalog.get(N("Pages"));
  for(const p of doc.getPages()) for(const k of ["MediaBox","CropBox","Rotate","Resources"]){
    if(!p.node.get(N(k))){const v=p.node.getInheritableAttribute(N(k));if(v)p.node.set(N(k),v);}
  }
  const keep=new Set(list.map(p=>p.ref));
  const dropped=doc.getPages().filter(p=>!keep.has(p.ref)).map(p=>p.ref);
  root.set(N("Kids"),doc.context.obj(list.map(p=>p.ref)));root.set(N("Count"),PL.PDFNumber.of(list.length));
  for(const p of list) p.node.set(N("Parent"),rootRef);
  for(const ref of dropped) doc.context.delete(ref); // links/bookmarks to removed pages simply stop working
  if(doc.pageCache&&doc.pageCache.invalidate) doc.pageCache.invalidate();
  pruneUnreachable(doc);
}
export function copyInfo(src,out){ // title, author, subject, keywords
  try{const t=src.getTitle();if(t)out.setTitle(t);const a=src.getAuthor();if(a)out.setAuthor(a);
    const s=src.getSubject();if(s)out.setSubject(s);const k=src.getKeywords();if(k)out.setKeywords([k]);}catch(e){}
}
// Remove objects nothing points to any more (removed pages, their images, old xref/encryption data).
export function pruneUnreachable(doc){
  const ctx=doc.context;const seen=new Set();const stack=[];
  const visit=v=>{
    if(!v) return;
    if(v instanceof PL.PDFRef){const k=v.tag||v.toString();if(seen.has(k))return;seen.add(k);stack.push(ctx.lookup(v));return;}
    if(v instanceof PL.PDFDict){for(const [,x] of v.entries())visit(x);return;}
    if(v instanceof PL.PDFArray){for(const x of v.asArray())visit(x);return;}
    if(v.dict instanceof PL.PDFDict) visit(v.dict);
  };
  const t=ctx.trailerInfo;[t.Root,t.Info,t.ID].forEach(visit);
  while(stack.length) visit(stack.pop());
  for(const [ref] of ctx.enumerateIndirectObjects()) if(!seen.has(ref.tag||ref.toString())) ctx.delete(ref);
}

/* page grid (organize, split, remove) */
export let gridIO=null,gridChain=Promise.resolve();
export async function initPageGrid(){
  const box=$("#files");box.innerHTML="Memuat halaman…";const token=++gridToken;
  let doc;
  try{doc=await jsDoc(items[0]);}catch(e){box.innerHTML="";setStatus(e.message,true);return;}
  if(token!==gridToken) return;
  pages=[...Array(doc.numPages).keys()].map(i=>({src:0,index:i,key:`0:${i}`,rot:0,deleted:false,sel:false}));
  pageThumbs=new Map();
  if(current.afterPages) current.afterPages(doc.numPages);
  if(current.selInput) textToSel();
  renderPageGrid();
}
// thumbnails are drawn only when their card comes near the screen, one at a time
export function thumbOf(pg){let c=pageThumbs.get(pg.key);if(!c){c=document.createElement("canvas");pageThumbs.set(pg.key,c);}return c;}
export function queueThumb(pg){
  const c=thumbOf(pg);if(c.dataset.state)return;c.dataset.state="queued";const token=gridToken;
  if(pg.blank){ // white page with a label
    const s=150/Math.max(pg.blank.w,pg.blank.h);c.width=Math.round(pg.blank.w*s);c.height=Math.round(pg.blank.h*s);
    const x=c.getContext("2d");x.fillStyle="#fff";x.fillRect(0,0,c.width,c.height);x.fillStyle="#aaa";x.font="12px system-ui,sans-serif";x.textAlign="center";x.fillText("kosong",c.width/2,c.height/2);
    c.dataset.state="done";return;
  }
  gridChain=gridChain.then(async()=>{
    if(token!==gridToken) return;
    try{const doc=await jsDoc(items[pg.src]);const p=await doc.getPage(pg.index+1);const vp=p.getViewport({scale:1});
      await renderPage(doc,pg.index+1,Math.min(1.5,240/Math.max(vp.width,vp.height)),c);c.dataset.state="done";}
    catch(e){c.dataset.state="";}
  });
}
export function viewPage(i){
  if(current.organize){
    const list=pages.map(p=>p.blank?{blank:p.blank}:{doc:jsDoc(items[p.src]),index:p.index,rot:p.rot});
    openViewer({list,name:items[0].file.name,start:i});return;
  }
  openViewer({doc:jsDoc(items[0]),name:items[0].file.name,start:i});
}
const pageLabel=pg=>pg.blank?"Halaman kosong":pg.src?`${items[pg.src].file.name.length>14?items[pg.src].file.name.slice(0,12)+"…":items[pg.src].file.name} · ${pg.index+1}`:`Halaman ${pg.index+1}`;
export function renderPageGrid(){
  if(!pages.length) return;
  const box=$("#files");box.innerHTML="";
  const mode=current.organize?"organize":current.selMode();
  if(gridIO) gridIO.disconnect();
  const byKey=new Map(pages.map(p=>[p.key,p]));
  gridIO=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting){gridIO.unobserve(e.target);queueThumb(byKey.get(e.target.dataset.pk));}}),{rootMargin:"500px 0px"});
  pages.forEach((pg,i)=>{
    const c=thumbOf(pg);const sw=pg.rot%180!==0;
    c.style.transform=pg.rot?`rotate(${pg.rot}deg)`:"";c.style.maxWidth=sw?"168px":"";c.style.maxHeight=sw?"126px":"";
    const thumb=el("div",{class:"thumb"},c);
    const zoom=el("button",{class:"zoom",type:"button",title:"Perbesar",html:ZOOM_SVG,onclick:e=>{e.stopPropagation();viewPage(i);}});
    let card;
    if(mode==="organize"){
      thumb.addEventListener("click",()=>viewPage(i));
      const [ml,mr]=moveBtns(pages,i,renderPageGrid,"halaman");
      card=el("div",{class:"fcard"+(pg.deleted?" deleted":"")},zoom,thumb,
        el("div",{class:"pn"},pageLabel(pg)),
        el("div",{class:"tools"},ml,
          el("button",{type:"button",title:"Putar","aria-label":`Putar halaman ${pg.index+1}`,onclick:()=>{pg.rot=(pg.rot+90)%360;renderPageGrid();}},"↻"),
          el("button",{type:"button",title:pg.deleted?"Batal hapus":"Hapus","aria-label":`${pg.deleted?"Batal hapus":"Hapus"} halaman ${pg.index+1}`,onclick:()=>{pg.deleted=!pg.deleted;renderPageGrid();}},pg.deleted?"↺":"✕"),mr));
      sortable(card,i,pages,renderPageGrid);
    }else{
      const on=mode!=="off"&&pg.sel;
      const cls="fcard"+(mode==="pick"?" pick":"")+(on?(current.selDeletes?" deleted":" sel"):"");
      card=el("div",{class:cls},zoom,thumb,el("div",{class:"pn"},`Halaman ${pg.index+1}`));
      if(on) card.append(el("div",{class:"check",style:current.selDeletes?"background:#333":""},current.selDeletes?"✕":"✓"));
      if(mode==="pick") card.addEventListener("click",()=>{pg.sel=!pg.sel;selToText();renderPageGrid();});
      else thumb.addEventListener("click",()=>viewPage(i));
    }
    card.dataset.pk=pg.key;if(!c.dataset.state)gridIO.observe(card);
    box.append(card);
  });
}
export function selToText(){
  const idx=pages.filter(p=>p.sel).map(p=>p.index+1);const parts=[];
  for(let k=0;k<idx.length;){let j=k;while(j+1<idx.length&&idx[j+1]===idx[j]+1)j++;parts.push(j>k?`${idx[k]}-${idx[j]}`:`${idx[k]}`);k=j+1;}
  $(current.selInput).value=parts.join(", ");
}
export function textToSel(){
  if(!pages.length) return;
  let set=new Set();
  try{set=new Set(rangesToIdx(parseRanges($(current.selInput).value,pages.length)));}catch(e){}
  pages.forEach(p=>p.sel=set.has(p.index));
}

/* live preview (watermark, page numbers) */
export const LP={src:null,page:0,n:0,timer:null,token:0,bytes:null};
export function wireLivePreview(){
  const sched=()=>{clearTimeout(LP.timer);LP.timer=setTimeout(renderLivePreview,180);};
  $("#opts").addEventListener("input",sched);$("#opts").addEventListener("change",sched);
  $("#pvPrev").onclick=()=>{if(LP.page>0){LP.page--;renderLivePreview();}};
  $("#pvNext").onclick=()=>{if(LP.page<LP.n-1){LP.page++;renderLivePreview();}};
  $("#pv").onclick=()=>{if(LP.bytes)openViewer({bytes:LP.bytes,name:`Pratinjau · ${items[0].file.name} · halaman ${LP.page+1}`});};
}
export async function startLivePreview(){
  $("#pvWrap").classList.remove("hidden");
  const it=items[0];
  if(LP.id===it.id&&LP.src){renderLivePreview();return;}
  LP.src=null;LP.id=it.id;LP.page=0;LP.bytes=null;
  try{LP.src=await loadPdfLib(it.bytes);LP.n=LP.src.getPageCount();}
  catch(e){$("#pv").replaceChildren(el("div",{class:"pvmsg"},e.message));$("#pvInfo").textContent="";return;}
  renderLivePreview();
}
export async function renderLivePreview(){
  if(!LP.src||!current||!current.livePreview) return;
  const t=++LP.token;
  $("#pvInfo").textContent=`${items[0].file.name.length>22?items[0].file.name.slice(0,20)+"…":items[0].file.name} · hal. ${LP.page+1}/${LP.n}`;
  $("#pvPrev").disabled=LP.page<=0;$("#pvNext").disabled=LP.page>=LP.n-1;
  try{
    const d=await PL.PDFDocument.create();const [p]=await d.copyPages(LP.src,[LP.page]);d.addPage(p);
    const msg=await current.preview(d,LP.page,LP.n);
    const bytes=await d.save();if(t!==LP.token)return;
    const doc=await loadPdfJs(bytes);const pg=await doc.getPage(1);const vp=pg.getViewport({scale:1});
    const dpr=Math.min(window.devicePixelRatio||1,2);
    const r=await renderPage(doc,1,Math.min(2.5,(280*dpr)/vp.width,(360*dpr)/vp.height));doc.destroy();
    if(t!==LP.token)return;
    r.canvas.style.width=Math.round(r.canvas.width/dpr)+"px";
    LP.bytes=bytes;
    const kids=[r.canvas];if(msg)kids.push(el("div",{class:"pvmsg"},msg));
    $("#pv").replaceChildren(...kids);
  }catch(e){if(t===LP.token)$("#pv").replaceChildren(el("div",{class:"pvmsg"},e.message));}
}

/* run + result preview */
export let resToken=0;
export async function runTool(){
  if(current.min&&items.length<current.min){setStatus(`Tambahkan minimal ${current.min} file.`,true);return;}
  const btn=$("#go");btn.disabled=true;RUN.active=true;RUN.cancel=false;RUN.start=performance.now();
  const cancel=$("#cancel");cancel.classList.remove("hidden");cancel.disabled=false;
  setStatus("Memproses…");showProgress(0);
  await sleep(30);
  try{
    const r=await current.run();
    if(!r) return;
    progress(1,"Selesai");
    if(lastUrl)URL.revokeObjectURL(lastUrl);
    const a=$("#dl");
    $("#resultTitle").textContent=r.title||"Hasilnya siap";
    if(r.blob){
      lastUrl=URL.createObjectURL(r.blob);a.href=lastUrl;a.download=r.name;a.classList.remove("hidden");
      a.textContent=/\.zip$/i.test(r.name)?"Unduh hasil (ZIP)":"Unduh hasil";
      $("#resultInfo").textContent=(r.info?r.info+" · ":"")+`${r.name} · ${fmtSize(r.blob.size)}. Periksa pratinjau di bawah, lalu unduh.`;
    }else{lastUrl=null;a.classList.add("hidden");$("#resultInfo").textContent=r.info||"";}
    showStage("result");window.scrollTo(0,0);
    if(r.view){resToken++;const g=$("#rgrid");g.className="rview";g.replaceChildren(r.view);}
    else{$("#rgrid").className="rgrid";renderResult(r.entries||[r]);}
  }catch(e){
    if(e&&e.cancelled){setStatus("Dibatalkan.");}else{console.error(e);setStatus(e.message||String(e),true);}
    $("#bar").style.display="none";
  }
  finally{btn.disabled=false;RUN.active=false;$("#cancel").classList.add("hidden");}
}
export async function renderResult(entries){
  const t=++resToken;const grid=$("#rgrid");grid.innerHTML="";
  const MAX=40;
  const pdfName=n=>/\.pdf$/i.test(n);
  if(entries.length===1&&/\.(txt|md)$/i.test(entries[0].name)){
    const txt=await entries[0].blob.text();
    grid.append(el("pre",{class:"textprev"},txt.length>60000?txt.slice(0,60000)+"\n\n… (teks dipotong di pratinjau; file unduhan berisi semuanya)":txt||"(Tidak ada teks yang ditemukan.)"));
    return;
  }
  if(entries.length===1&&pdfName(entries[0].name)){
    // one PDF: show its pages
    const e=entries[0];const bytes=new Uint8Array(await e.blob.arrayBuffer());
    let doc;try{doc=await loadPdfJs(bytes,e.password);}catch(err){grid.innerHTML=`<div class="more">Pratinjau tidak tersedia.</div>`;return;}
    const n=doc.numPages;
    const cards=[];
    for(let i=0;i<Math.min(n,MAX);i++){
      const th=el("div",{class:"thumb"},"…");
      const card=el("div",{class:"fcard view",title:"Klik untuk memperbesar",onclick:()=>openViewer({bytes,password:e.password,name:e.name,start:i})},th,el("div",{class:"pn"},`Halaman ${i+1}`));
      grid.append(card);cards.push(th);
    }
    if(n>MAX) grid.append(el("button",{class:"btn2 more",type:"button",onclick:()=>openViewer({bytes,password:e.password,name:e.name,start:MAX})},`+${n-MAX} halaman lagi (lihat)`));
    try{
      for(let i=0;i<cards.length;i++){
        if(t!==resToken) break;
        const p=await doc.getPage(i+1);const vp=p.getViewport({scale:1});
        const r=await renderPage(doc,i+1,Math.min(1.5,240/Math.max(vp.width,vp.height)));cards[i].replaceChildren(r.canvas);
      }
    }finally{doc.destroy();}
    return;
  }
  // several files (ZIP) or images: one card per file
  const imgs=entries.filter(e=>!pdfName(e.name)).map(e=>({blob:e.blob,name:e.name}));
  const jobs=[];
  entries.slice(0,MAX).forEach(e=>{
    const th=el("div",{class:"thumb"},"…");const meta=el("div",{class:"meta"},fmtSize(e.blob.size));
    let open;
    if(pdfName(e.name)) open=async()=>openViewer({bytes:new Uint8Array(await e.blob.arrayBuffer()),password:e.password,name:e.name});
    else open=()=>openViewer({images:imgs,start:imgs.findIndex(x=>x.blob===e.blob)});
    grid.append(el("div",{class:"fcard view",title:"Klik untuk memperbesar",onclick:open},th,el("div",{class:"name"},e.name),meta));
    jobs.push({e,th,meta});
  });
  if(entries.length>MAX) grid.append(el("div",{class:"more"},`+${entries.length-MAX} file lainnya ada di dalam ZIP`));
  for(const {e,th,meta} of jobs){
    if(t!==resToken) break;
    try{
      if(!pdfName(e.name)){const im=await loadImage(e.blob);th.replaceChildren(im);continue;}
      const doc=await loadPdfJs(new Uint8Array(await e.blob.arrayBuffer()),e.password);
      meta.textContent=`${fmtSize(e.blob.size)} · ${doc.numPages} hal.`;
      const p=await doc.getPage(1);const vp=p.getViewport({scale:1});
      const r=await renderPage(doc,1,Math.min(1.5,240/Math.max(vp.width,vp.height)));th.replaceChildren(r.canvas);doc.destroy();
    }catch(err){th.innerHTML='<span style="font-size:12px;color:var(--muted)">Pratinjau tidak tersedia</span>';}
  }
}

/* ---------------- wiring ---------------- */
export function wire(){
  wireViewer();
  $("#again").onclick=()=>openTool(current);
  $("#edit").onclick=()=>{resToken++;showStage("work");};
  $("#go").onclick=runTool;
  $("#cancel").onclick=()=>{RUN.cancel=true;$("#cancel").disabled=true;setStatus("Membatalkan…");};
  const drop=$("#dropArea"),picker=$("#picker");
  drop.onclick=()=>picker.click();
  picker.onchange=()=>{if(picker.files.length)addFiles(picker.files);picker.value="";};
  ["dragenter","dragover"].forEach(ev=>document.addEventListener(ev,e=>{if(current&&e.dataTransfer&&[...e.dataTransfer.types].includes("Files")){e.preventDefault();drop.classList.add("over");}}));
  ["dragleave","drop"].forEach(ev=>document.addEventListener(ev,()=>drop.classList.remove("over")));
  document.addEventListener("drop",e=>{if(current&&e.dataTransfer&&e.dataTransfer.files.length){e.preventDefault();addFiles(e.dataTransfer.files);}});
}

