"use strict";
/* PDF Lokal — shared code for every tool page.
   Pages load: pdf-lib.min.js, pdf.min.js, pdf-worker.js (sets PDFJS_WORKER_CODE), this file, then the tool script. */
function b64ToBytes(b64){const s=atob(b64);const u=new Uint8Array(s.length);for(let i=0;i<s.length;i++)u[i]=s.charCodeAt(i);return u;}
/* load an extra script on demand (works from file:// too) */
const _loaded={};
function loadScript(src){
  if(_loaded[src]) return _loaded[src];
  return _loaded[src]=new Promise((res,rej)=>{const s=document.createElement("script");s.src=src;s.onload=res;s.onerror=()=>{delete _loaded[src];rej(new Error("Gagal memuat "+src));};document.head.appendChild(s);});
}
let PL, pdfjs;
function bootLibs(){
  PL=window.PDFLib; pdfjs=window.pdfjsLib;
  if(!PL||!pdfjs||!window.PDFJS_WORKER_CODE) throw new Error("Pustaka PDF tidak lengkap. Pastikan folder lib/ ada di samping folder alat/.");
  // Hand PDF.js a ready worker: given only a URL, it refuses blob workers on file:// pages
  // (origin "null") and silently parses on the main thread instead.
  const url=URL.createObjectURL(new Blob([window.PDFJS_WORKER_CODE],{type:"text/javascript"}));
  try{pdfjs.GlobalWorkerOptions.workerPort=new Worker(url);}catch(e){pdfjs.GlobalWorkerOptions.workerSrc=url;}
}

/* ---------------- Helpers ---------------- */
const $=s=>document.querySelector(s);
const el=(tag,attrs={},...kids)=>{const e=document.createElement(tag);for(const[k,v]of Object.entries(attrs)){if(k==="class")e.className=v;else if(k==="html")e.innerHTML=v;else if(k.startsWith("on"))e.addEventListener(k.slice(2),v);else e.setAttribute(k,v);}for(const k of kids)if(k!=null)e.append(k);return e;};
const fmtSize=b=>b<1024?b+" B":b<1048576?(b/1024).toFixed(0)+" KB":(b/1048576).toFixed(1)+" MB";
const baseName=n=>n.replace(/\.[^.]+$/,"");
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const isPdf=f=>f.type==="application/pdf"||/\.pdf$/i.test(f.name);
const isImg=f=>/^image\//.test(f.type)||/\.(jpe?g|png|gif|bmp|webp)$/i.test(f.name);

function parseRanges(str,total){
  // "1-3, 5, 8-" -> [[1,3],[5,5],[8,total]] (1-based, validated)
  const out=[];
  const parts=str.split(/[,;]+/).map(s=>s.trim()).filter(Boolean);
  if(!parts.length) throw new Error("Isi nomor halaman terlebih dahulu.");
  for(const p of parts){
    const m=p.match(/^(\d*)\s*-\s*(\d*)$/);
    let a,b;
    if(m){a=m[1]?+m[1]:1;b=m[2]?+m[2]:total;}
    else if(/^\d+$/.test(p)){a=b=+p;}
    else throw new Error(`Format "${p}" tidak dikenali. Contoh: 1-3, 5, 8-10`);
    if(a<1||b<1||a>total||b>total) throw new Error(`Halaman "${p}" di luar jangkauan (dokumen punya ${total} halaman).`);
    if(a>b)[a,b]=[b,a];
    out.push([a,b]);
  }
  return out;
}
const rangesToIdx=r=>{const s=[];for(const[a,b]of r)for(let i=a;i<=b;i++)s.push(i-1);return s;};

async function loadPdfLib(bytes,password){
  try{
    return await PL.PDFDocument.load(bytes,password?{password}:{});
  }catch(e){
    if(/encrypted/i.test(e.message)) throw new Error("PDF ini dikunci password. Buka dulu dengan alat \"Buka Kunci PDF\".");
    if(/password/i.test(e.message)) throw new Error("Password salah.");
    throw new Error("File PDF tidak bisa dibaca (mungkin rusak).");
  }
}
async function loadPdfJs(bytes,password){
  const task=pdfjs.getDocument({data:bytes.slice(0),password:password||undefined,isEvalSupported:false});
  try{return await task.promise;}
  catch(e){
    if(e&&e.name==="PasswordException") throw new Error("PDF ini dikunci password. Buka dulu dengan alat \"Buka Kunci PDF\".");
    throw new Error("File PDF tidak bisa dibaca (mungkin rusak).");
  }
}
/* Unicode text (letters outside Western Latin): DejaVu Sans + fontkit, loaded on first need */
let _uni=null;
function unicodeFontBytes(){
  if(!_uni){_uni=(async()=>{await loadScript("../extra/fontkit.min.js");await loadScript("../extra/font-unicode.js");return b64ToBytes(window.PDFLOKAL_UNICODE_FONT);})();
    _uni.catch(()=>{_uni=null;});}
  return _uni;
}
async function embedUnicodeFont(doc){
  let bytes;try{bytes=await unicodeFontBytes();}catch(e){throw new Error("Font Unicode belum tersedia (folder \"extra\" tidak ditemukan). Hapus huruf khusus atau pakai versi lengkap.");}
  doc.registerFontkit(window.fontkit.default||window.fontkit);return doc.embedFont(bytes,{subset:true});
}
// characters the 14 standard PDF fonts can write (WinAnsi); anything else needs the Unicode font
const WINANSI_RE=/^[\t\n\r\x20-\x7E\xA0-\xFF€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]*$/;
function fitsStandardFont(font,text){return WINANSI_RE.test(text||"");}
// standard font when it can write the text, otherwise the Unicode font
async function fontFor(doc,text,std){const f=await doc.embedFont(std);return fitsStandardFont(f,text)?f:embedUnicodeFont(doc);}

/* one PDF.js document per input file, shared by thumbnails, page grids, viewer and tools */
function jsDoc(it){if(!it._js){it._js=loadPdfJs(it.bytes);it._js.catch(()=>{});}return it._js;}
function releaseItems(list){for(const it of list)if(it&&it._js){it._js.then(d=>d.destroy()).catch(()=>{});it._js=null;}}

/* JPEG/PNG encoding off the main thread (OffscreenCanvas worker), with a plain fallback */
let _encW=null,_encSeq=0;const _encJobs=new Map();
function _encoder(){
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
async function encodeCanvas(c,type,q){
  const w=_encoder();if(!w) return canvasBlob(c,type,q);
  const bmp=await createImageBitmap(c);const id=++_encSeq;
  return new Promise((res,rej)=>{_encJobs.set(id,{res,rej,retry:()=>canvasBlob(c,type,q).then(res,rej)});w.postMessage({id,bmp,type,q},[bmp]);});
}
const blobBytes=async b=>new Uint8Array(await b.arrayBuffer());

async function renderPage(doc,num,scale,canvas){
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
const canvasBlob=(c,type,q)=>new Promise(r=>c.toBlob(r,type,q));
const pdfBlob=bytes=>new Blob([bytes],{type:"application/pdf"});

/* ---- tiny ZIP writer (store, no compression) ---- */
const CRC_T=(()=>{const t=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xEDB88320^(c>>>1):c>>>1;t[n]=c>>>0;}return t;})();
function crc32(u){let c=0xFFFFFFFF;for(let i=0;i<u.length;i++)c=CRC_T[(c^u[i])&255]^(c>>>8);return(c^0xFFFFFFFF)>>>0;}
async function deflateRaw(u){const st=new Blob([u]).stream().pipeThrough(new CompressionStream("deflate-raw"));return new Uint8Array(await new Response(st).arrayBuffer());}
async function makeZip(entries){ // [{name, blob}] -> ZIP; text-like files are compressed, PDF/JPG/PNG are stored as-is
  const enc=new TextEncoder();const parts=[];const central=[];let offset=0;
  const d=new Date();const dt=((d.getFullYear()-1980)<<25)|((d.getMonth()+1)<<21)|(d.getDate()<<16)|(d.getHours()<<11)|(d.getMinutes()<<5)|(d.getSeconds()>>1);
  const canDeflate=typeof CompressionStream!=="undefined";
  for(const e of entries){
    const data=new Uint8Array(await e.blob.arrayBuffer());const name=enc.encode(e.name);const crc=crc32(data);
    let body=data,method=0;
    if(canDeflate&&!/\.(pdf|jpe?g|png|zip|gz|webp)$/i.test(e.name)){try{const z=await deflateRaw(data);if(z.length<data.length*0.95){body=z;method=8;}}catch(_){}}
    const h=new DataView(new ArrayBuffer(30));
    h.setUint32(0,0x04034b50,true);h.setUint16(4,20,true);h.setUint16(6,0x0800,true);h.setUint16(8,method,true);
    h.setUint16(10,dt&0xFFFF,true);h.setUint16(12,dt>>>16,true);h.setUint32(14,crc,true);
    h.setUint32(18,body.length,true);h.setUint32(22,data.length,true);h.setUint16(26,name.length,true);h.setUint16(28,0,true);
    parts.push(h.buffer,name,body);
    const c=new DataView(new ArrayBuffer(46));
    c.setUint32(0,0x02014b50,true);c.setUint16(4,20,true);c.setUint16(6,20,true);c.setUint16(8,0x0800,true);c.setUint16(10,method,true);
    c.setUint16(12,dt&0xFFFF,true);c.setUint16(14,dt>>>16,true);c.setUint32(16,crc,true);c.setUint32(20,body.length,true);c.setUint32(24,data.length,true);
    c.setUint16(28,name.length,true);c.setUint32(42,offset,true);
    central.push(c.buffer,name);
    offset+=30+name.length+body.length;
  }
  const cdSize=central.reduce((s,p)=>s+(p.byteLength??p.length),0);
  const end=new DataView(new ArrayBuffer(22));
  end.setUint32(0,0x06054b50,true);end.setUint16(8,entries.length,true);end.setUint16(10,entries.length,true);end.setUint32(12,cdSize,true);end.setUint32(16,offset,true);
  return new Blob([...parts,...central,end.buffer],{type:"application/zip"});
}
function uniqueNames(entries){const seen={};for(const e of entries){let n=e.name,i=1;while(seen[n]){const m=e.name.match(/^(.*?)(\.[^.]+)?$/);n=`${m[1]} (${++i})${m[2]||""}`;}seen[n]=1;e.name=n;}return entries;}
async function packResults(entries,zipName){
  if(entries.length===1) return {...entries[0],entries};
  return {name:zipName,blob:await makeZip(uniqueNames(entries)),entries};
}

/* ---- map visual (as displayed) coords to PDF user space, honoring /Rotate ---- */
function visualBox(page){ // the visible area (CropBox, else MediaBox) as displayed, honoring /Rotate
  const cb=page.getCropBox();const r=((page.getRotation().angle%360)+360)%360;
  return {W:cb.width,H:cb.height,x0:cb.x,y0:cb.y,r,vw:(r%180)?cb.height:cb.width,vh:(r%180)?cb.width:cb.height};
}
function toUser(page,vx,vy){ // visual point (origin bottom-left of the displayed page) -> PDF user space
  const {W,H,r,x0,y0}=visualBox(page);
  let x,y;
  if(r===90){x=W-vy;y=vx;}else if(r===180){x=W-vx;y=H-vy;}else if(r===270){x=vy;y=H-vx;}else{x=vx;y=vy;}
  return {x:x+x0,y:y+y0};
}
function hexToRgb(h){const n=parseInt(h.slice(1),16);return PL.rgb(((n>>16)&255)/255,((n>>8)&255)/255,(n&255)/255);}

/* ---- EXIF orientation for JPEG ---- */
function jpegOrientation(u){
  if(u[0]!==0xFF||u[1]!==0xD8) return 1;
  let i=2;
  while(i<u.length-4){
    if(u[i]!==0xFF) return 1;
    const m=u[i+1],len=(u[i+2]<<8)|u[i+3];
    if(m===0xE1&&u[i+4]===0x45&&u[i+5]===0x78&&u[i+6]===0x69&&u[i+7]===0x66){
      const t=i+10;const le=u[t]===0x49;
      const r16=o=>le?u[o]|(u[o+1]<<8):(u[o]<<8)|u[o+1];
      const r32=o=>le?(u[o]|(u[o+1]<<8)|(u[o+2]<<16)|(u[o+3]<<24))>>>0:((u[o]<<24)|(u[o+1]<<16)|(u[o+2]<<8)|u[o+3])>>>0;
      const ifd=t+r32(t+4);const n=r16(ifd);
      for(let k=0;k<n;k++){const e=ifd+2+k*12;if(r16(e)===0x0112)return r16(e+8);}
      return 1;
    }
    if(m===0xDA) return 1;
    i+=2+len;
  }
  return 1;
}
function loadImage(blob){return new Promise((res,rej)=>{const url=URL.createObjectURL(blob);const im=new Image();im.onload=()=>res(im);im.onerror=()=>rej(new Error("Gambar tidak bisa dibaca."));im.src=url;});}

/* ---------------- App state ---------------- */
let current=null;      // current tool
let items=[];          // [{id,file,bytes,thumbBox,pageCount}]
let pages=[];          // page grid: [{index,rot,deleted,sel}]
let pageThumbs=[];     // canvases, by original page index
let gridToken=0;
let lastUrl=null;
let uid=0;

const ZOOM_SVG='<svg viewBox="0 0 24 24" fill="none" stroke="#333" stroke-width="2.2" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5M10.5 8v5M8 10.5h5"/></svg>';
const PV_HTML=`<div id="pvWrap" class="hidden"><label class="l" style="font-size:13px;font-weight:600;display:block;margin-bottom:6px">Pratinjau langsung</label>
  <div class="pv" id="pv" title="Klik untuk memperbesar"><div class="pvmsg">Memuat…</div></div>
  <div class="pvnav"><button type="button" id="pvPrev">‹</button><span id="pvInfo"></span><button type="button" id="pvNext">›</button></div></div>`;



async function embedImage(doc,it,maxPx){ // used by Gambar ke PDF and OCR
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
const V={o:null,doc:null,n:0,i:0,rt:0};
async function openViewer(o){
  closeViewer();
  V.o=o;$("#viewer").classList.remove("hidden");document.body.style.overflow="hidden";
  $("#vName").textContent=o.name||"";$("#vPage").textContent="";
  $("#vCanvas").innerHTML='<div class="vload">Memuat…</div>';
  try{
    if(o.doc||o.bytes){
      const doc=o.doc?await o.doc:await loadPdfJs(o.bytes,o.password);
      if(V.o!==o){if(!o.doc)doc.destroy();return;}
      V.doc=doc;V.own=!o.doc;V.order=o.order||[...Array(doc.numPages).keys()];V.n=V.order.length;
    }else{V.doc=null;V.n=o.images.length;}
    V.i=Math.min(Math.max(o.start||0,0),V.n-1);
    renderViewer();
  }catch(e){$("#vCanvas").innerHTML=`<div class="vload">${e.message}</div>`;}
}
function closeViewer(){
  $("#viewer").classList.add("hidden");document.body.style.overflow="";
  if(V.doc&&V.own)V.doc.destroy();V.doc=null;V.o=null;V.rt++;
}
function stepViewer(d){if(!V.o)return;const j=V.i+d;if(j<0||j>=V.n)return;V.i=j;renderViewer();}
async function renderViewer(){
  const t=++V.rt;const o=V.o;
  $("#vPage").textContent=V.n>1?`Halaman ${V.i+1} / ${V.n}`:"";
  $("#vPrev").disabled=V.i<=0;$("#vNext").disabled=V.i>=V.n-1;
  const box=$("#vCanvas");
  try{
    if(V.doc){
      const idx=V.order[V.i];const page=await V.doc.getPage(idx+1);
      const rot=(page.rotate+((o.rots&&o.rots[idx])||0))%360;
      const vp1=page.getViewport({scale:1,rotation:rot});
      const s=Math.max(.05,Math.min(box.clientWidth/vp1.width,box.clientHeight/vp1.height));
      const dpr=Math.min(window.devicePixelRatio||1,2);
      const vp=page.getViewport({scale:s*dpr,rotation:rot});
      const c=document.createElement("canvas");c.width=Math.floor(vp.width);c.height=Math.floor(vp.height);
      c.style.width=Math.floor(vp.width/dpr)+"px";c.style.height=Math.floor(vp.height/dpr)+"px";
      const ctx=c.getContext("2d");ctx.fillStyle="#fff";ctx.fillRect(0,0,c.width,c.height);
      await page.render({canvasContext:ctx,viewport:vp}).promise;
      if(t!==V.rt)return;box.replaceChildren(c);
    }else{
      const it=o.images[V.i];const im=await loadImage(it.blob);
      if(t!==V.rt)return;$("#vName").textContent=it.name||"";box.replaceChildren(im);
    }
  }catch(e){if(t===V.rt)box.innerHTML=`<div class="vload">Halaman tidak bisa ditampilkan.</div>`;}
}

/* ---------------- Tool page ---------------- */
function startTool(def){
  const go=()=>{try{bootLibs();}catch(e){$("#loading").textContent=e.message;return;}
    $("#loading").remove();openTool(Object.assign({},def,window.TOOL_META||{}));wire();};
  if(document.readyState==="loading") document.addEventListener("DOMContentLoaded",go); else go();
}
function openTool(def){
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
function showStage(s){
  $("#dropArea").classList.toggle("hidden",s!=="drop");
  $("#workArea").classList.toggle("hidden",s!=="work");
  $("#resultArea").classList.toggle("hidden",s!=="result");
  if(s!=="result"){setStatus("");$("#bar").style.display="none";}
}
function toast(msg,opts){if(window.showToast)window.showToast(msg,opts);else setStatus(msg,true);}
function setStatus(msg,err){const s=$("#status");s.textContent=msg;s.classList.toggle("err",!!err);}
const RUN={active:false,cancel:false,start:0};
class CancelError extends Error{constructor(){super("Dibatalkan.");this.cancelled=true;}}
function showProgress(frac,msg){ // updates the bar; never throws (safe inside callbacks)
  $("#bar").style.display="block";$("#bar i").style.width=Math.round(Math.min(1,frac)*100)+"%";
  let eta="";const el=(performance.now()-RUN.start)/1000;
  if(RUN.active&&frac>0.04&&frac<0.99&&el>2){const left=el*(1-frac)/frac;eta=left<60?` · sisa ±${Math.max(1,Math.round(left))} dtk`:` · sisa ±${Math.round(left/60)} mnt`;}
  if(msg)setStatus(msg+eta);
}
function progress(frac,msg){showProgress(frac,msg);if(RUN.cancel)throw new CancelError();}

async function addFiles(list){
  const accOk=f=>current.accept==="pdf"?isPdf(f):current.accept==="image"?isImg(f):(isPdf(f)||isImg(f));
  const ok=[...list].filter(accOk);
  if(ok.length<list.length) toast(current.accept==="pdf"?"Sebagian file dilewati karena bukan PDF.":current.accept==="image"?"Sebagian file dilewati karena bukan gambar.":"Sebagian file dilewati karena bukan PDF atau gambar.");
  if(!ok.length) return;
  if(!current.multiple){releaseItems(items);items=[];}
  for(const f of (current.multiple?ok:ok.slice(0,1))) items.push({id:++uid,file:f,bytes:new Uint8Array(await f.arrayBuffer())});
  showStage("work");
  await filesChanged();
}
async function filesChanged(){
  if(!items.length){showStage("drop");return;}
  if(current.workspace) await current.workspace($("#files")); else if(current.pageGrid) await initPageGrid(); else renderFiles();
  if(current.afterFiles) await current.afterFiles();
  if(current.livePreview) startLivePreview();
}

/* file cards (multi-file tools) */
function renderFiles(){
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
const metaText=it=>fmtSize(it.file.size)+(it.pageCount?` · ${it.pageCount} hal.`:"");
async function makeThumb(it){
  const box=it.thumbBox;
  try{
    if(isImg(it.file)){const im=await loadImage(it.file);box.replaceChildren(im);return;}
    const doc=await jsDoc(it);it.pageCount=doc.numPages;
    const m=document.getElementById("meta"+it.id);if(m)m.textContent=metaText(it);
    const p=await doc.getPage(1);const vp=p.getViewport({scale:1});
    const r=await renderPage(doc,1,Math.min(2,260/vp.height));box.replaceChildren(r.canvas);
  }catch(e){it.locked=/password/i.test(e.message);box.innerHTML=`<span style="font-size:12px;color:var(--muted);padding:8px;text-align:center">${it.locked?"🔒 Terkunci":"Pratinjau tidak tersedia"}</span>`;}
}
function viewItem(it){
  if(isImg(it.file)){const imgs=items.map(x=>({blob:x.file,name:x.file.name}));openViewer({images:imgs,start:items.indexOf(it)});return;}
  if(it.locked){setStatus("File ini dikunci password, jadi tidak bisa dipratinjau.",true);return;}
  openViewer({doc:jsDoc(it),name:it.file.name});
}

/* reorder: mouse = drag; touch/pen = long-press, then drag. Arrow buttons are the keyboard/fallback way. */
function sortable(card,i,arr,rerender){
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
function suppressClick(){const h=e=>{e.stopPropagation();e.preventDefault();};window.addEventListener("click",h,true);setTimeout(()=>window.removeEventListener("click",h,true),60);}
function moveBtns(arr,i,rerender,label){
  const mv=d=>{const j=i+d;if(j<0||j>=arr.length)return;[arr[i],arr[j]]=[arr[j],arr[i]];rerender();
    requestAnimationFrame(()=>{const b=document.querySelector(`.sortable[data-idx="${j}"] .mv${d<0?"l":"r"}`);if(b)b.focus();});};
  return [el("button",{type:"button",class:"mvl",title:`Pindah ${label} ke kiri`,"aria-label":`Pindah ${label} ke kiri`,onclick:()=>mv(-1)},"◀"),
          el("button",{type:"button",class:"mvr",title:`Pindah ${label} ke kanan`,"aria-label":`Pindah ${label} ke kanan`,onclick:()=>mv(1)},"▶")];
}

/* ---- PDF structure helpers ---- */
// Put pages in a new order (PDFPage objects of this doc) without copying them, so bookmarks,
// forms, links and metadata survive. Inheritable attributes are pushed down to each page first.
function reorderPages(doc,list){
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
function copyInfo(src,out){ // title, author, subject, keywords
  try{const t=src.getTitle();if(t)out.setTitle(t);const a=src.getAuthor();if(a)out.setAuthor(a);
    const s=src.getSubject();if(s)out.setSubject(s);const k=src.getKeywords();if(k)out.setKeywords([k]);}catch(e){}
}
// Remove objects nothing points to any more (removed pages, their images, old xref/encryption data).
function pruneUnreachable(doc){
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
let gridIO=null,gridChain=Promise.resolve();
async function initPageGrid(){
  const box=$("#files");box.innerHTML="Memuat halaman…";const token=++gridToken;
  let doc;
  try{doc=await jsDoc(items[0]);}catch(e){box.innerHTML="";setStatus(e.message,true);return;}
  if(token!==gridToken) return;
  pages=[...Array(doc.numPages).keys()].map(i=>({index:i,rot:0,deleted:false,sel:false}));
  pageThumbs=pages.map(()=>document.createElement("canvas"));
  if(current.afterPages) current.afterPages(doc.numPages);
  if(current.selInput) textToSel();
  renderPageGrid();
}
// thumbnails are drawn only when their card comes near the screen, one at a time
function queueThumb(idx){
  const c=pageThumbs[idx];if(!c||c.dataset.state)return;c.dataset.state="queued";const token=gridToken;
  gridChain=gridChain.then(async()=>{
    if(token!==gridToken) return;
    try{const doc=await jsDoc(items[0]);const p=await doc.getPage(idx+1);const vp=p.getViewport({scale:1});
      await renderPage(doc,idx+1,Math.min(1.5,240/Math.max(vp.width,vp.height)),c);c.dataset.state="done";}
    catch(e){c.dataset.state="";}
  });
}
function viewPage(i){
  const o={doc:jsDoc(items[0]),name:items[0].file.name,start:i};
  if(current.organize){o.order=pages.map(p=>p.index);o.rots={};pages.forEach(p=>o.rots[p.index]=p.rot);}
  openViewer(o);
}
function renderPageGrid(){
  if(!pages.length) return;
  const box=$("#files");box.innerHTML="";
  const mode=current.organize?"organize":current.selMode();
  if(gridIO) gridIO.disconnect();
  gridIO=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting){gridIO.unobserve(e.target);queueThumb(+e.target.dataset.pi);}}),{rootMargin:"500px 0px"});
  pages.forEach((pg,i)=>{
    const c=pageThumbs[pg.index];const sw=pg.rot%180!==0;
    c.style.transform=pg.rot?`rotate(${pg.rot}deg)`:"";c.style.maxWidth=sw?"168px":"";c.style.maxHeight=sw?"126px":"";
    const thumb=el("div",{class:"thumb"},c);
    const zoom=el("button",{class:"zoom",type:"button",title:"Perbesar",html:ZOOM_SVG,onclick:e=>{e.stopPropagation();viewPage(i);}});
    let card;
    if(mode==="organize"){
      thumb.addEventListener("click",()=>viewPage(i));
      const [ml,mr]=moveBtns(pages,i,renderPageGrid,"halaman");
      card=el("div",{class:"fcard"+(pg.deleted?" deleted":"")},zoom,thumb,
        el("div",{class:"pn"},`Halaman ${pg.index+1}`),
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
    card.dataset.pi=pg.index;if(!c.dataset.state)gridIO.observe(card);
    box.append(card);
  });
}
function selToText(){
  const idx=pages.filter(p=>p.sel).map(p=>p.index+1);const parts=[];
  for(let k=0;k<idx.length;){let j=k;while(j+1<idx.length&&idx[j+1]===idx[j]+1)j++;parts.push(j>k?`${idx[k]}-${idx[j]}`:`${idx[k]}`);k=j+1;}
  $(current.selInput).value=parts.join(", ");
}
function textToSel(){
  if(!pages.length) return;
  let set=new Set();
  try{set=new Set(rangesToIdx(parseRanges($(current.selInput).value,pages.length)));}catch(e){}
  pages.forEach(p=>p.sel=set.has(p.index));
}

/* live preview (watermark, page numbers) */
const LP={src:null,page:0,n:0,timer:null,token:0,bytes:null};
function wireLivePreview(){
  const sched=()=>{clearTimeout(LP.timer);LP.timer=setTimeout(renderLivePreview,180);};
  $("#opts").addEventListener("input",sched);$("#opts").addEventListener("change",sched);
  $("#pvPrev").onclick=()=>{if(LP.page>0){LP.page--;renderLivePreview();}};
  $("#pvNext").onclick=()=>{if(LP.page<LP.n-1){LP.page++;renderLivePreview();}};
  $("#pv").onclick=()=>{if(LP.bytes)openViewer({bytes:LP.bytes,name:`Pratinjau · ${items[0].file.name} · halaman ${LP.page+1}`});};
}
async function startLivePreview(){
  $("#pvWrap").classList.remove("hidden");
  const it=items[0];
  if(LP.id===it.id&&LP.src){renderLivePreview();return;}
  LP.src=null;LP.id=it.id;LP.page=0;LP.bytes=null;
  try{LP.src=await loadPdfLib(it.bytes);LP.n=LP.src.getPageCount();}
  catch(e){$("#pv").innerHTML=`<div class="pvmsg">${e.message}</div>`;$("#pvInfo").textContent="";return;}
  renderLivePreview();
}
async function renderLivePreview(){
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
  }catch(e){if(t===LP.token)$("#pv").innerHTML=`<div class="pvmsg">${e.message}</div>`;}
}

/* run + result preview */
let resToken=0;
async function runTool(){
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
async function renderResult(entries){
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
function wire(){
  $("#again").onclick=()=>openTool(current);
  $("#edit").onclick=()=>{resToken++;showStage("work");};
  $("#go").onclick=runTool;
  $("#cancel").onclick=()=>{RUN.cancel=true;$("#cancel").disabled=true;setStatus("Membatalkan…");};
  $("#vClose").onclick=closeViewer;$("#vPrev").onclick=()=>stepViewer(-1);$("#vNext").onclick=()=>stepViewer(1);
  $("#vBody").addEventListener("click",e=>{if(e.target.id==="vBody"||e.target.id==="vCanvas")closeViewer();});
  document.addEventListener("keydown",e=>{if(!V.o)return;if(e.key==="Escape")closeViewer();else if(e.key==="ArrowLeft")stepViewer(-1);else if(e.key==="ArrowRight")stepViewer(1);});
  window.addEventListener("resize",()=>{if(V.o&&V.n)renderViewer();});
  const drop=$("#dropArea"),picker=$("#picker");
  drop.onclick=()=>picker.click();
  picker.onchange=()=>{if(picker.files.length)addFiles(picker.files);picker.value="";};
  ["dragenter","dragover"].forEach(ev=>document.addEventListener(ev,e=>{if(current&&e.dataTransfer&&[...e.dataTransfer.types].includes("Files")){e.preventDefault();drop.classList.add("over");}}));
  ["dragleave","drop"].forEach(ev=>document.addEventListener(ev,()=>drop.classList.remove("over")));
  document.addEventListener("drop",e=>{if(current&&e.dataTransfer&&e.dataTransfer.files.length){e.preventDefault();addFiles(e.dataTransfer.files);}});
}

