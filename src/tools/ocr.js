"use strict";
/* OCR: recognizes text with Tesseract (WebAssembly, runs in a worker) and either adds an invisible
   text layer to the PDF (so it can be searched and copied) or exports plain text.
   The engine and language data live in ../ocr/ and are loaded only when needed. */
const OCRW={worker:null,lang:null,busy:null};

async function gunzip(u){
  if(u[0]!==0x1f||u[1]!==0x8b) return u; // already decompressed (e.g. by the web server)
  const st=new Blob([u]).stream().pipeThrough(new DecompressionStream("gzip"));return new Uint8Array(await new Response(st).arrayBuffer());
}
function simdSupported(){try{return WebAssembly.validate(new Uint8Array([0,97,115,109,1,0,0,0,1,5,1,96,0,1,123,3,2,1,0,10,10,1,8,0,65,0,253,15,253,98,11]));}catch(e){return false;}}
const MISSING_OCR="Paket OCR belum tersedia. Di versi folder, pastikan folder \"ocr\" ada di samping folder \"alat\" (pakai ZIP lengkap). Di versi web, buka alat ini sekali saat ada internet agar paketnya tersimpan.";
async function fetchBin(url){const r=await fetch(url);if(!r.ok)throw new Error(r.status);return new Uint8Array(await r.arrayBuffer());}
// Web: fetch the binary files (smaller, cached by the offline app). Folder (file://): load the .js-wrapped copies.
async function loadOcrData(lang,kind){
  if(/^https?:$/.test(location.protocol)){
    try{
      const [w,wasm,model]=await Promise.all([fetch("../ocr/ocr-worker.js").then(r=>{if(!r.ok)throw 0;return r.text();}),
        fetchBin(`../ocr/tesseract-core-${kind}.wasm`),fetchBin(`../ocr/${lang}.traineddata.gz`)]);
      return {worker:w,wasm,model:await gunzip(model)};
    }catch(e){throw new Error(MISSING_OCR);}
  }
  try{await loadScript(`../ocr/engine-${kind}.js`);await loadScript(`../ocr/lang-${lang}.js`);}catch(e){throw new Error(MISSING_OCR);}
  const P=window.PDFLOKAL_OCR;
  return {worker:P.worker,wasm:b64ToBytes(P.wasm),model:await gunzip(b64ToBytes(P.langs[lang]))};
}
async function ocrEngine(lang){
  if(OCRW.worker&&OCRW.lang===lang) return OCRW.worker;
  setStatus("Menyiapkan mesin OCR…");
  if(!("DecompressionStream" in window)) throw new Error("Browser ini terlalu lama untuk OCR. Pakai Chrome, Edge, Firefox, atau Safari versi terbaru.");
  const d=await loadOcrData(lang,simdSupported()?"simd":"basic");
  if(OCRW.worker) OCRW.worker.terminate();
  const w=new Worker(URL.createObjectURL(new Blob([d.worker],{type:"text/javascript"})));
  await new Promise((res,rej)=>{
    w.onmessage=e=>{if(e.data.type==="ready")res();else if(e.data.type==="error")rej(new Error("Mesin OCR gagal dimulai: "+e.data.message));};
    w.onerror=()=>rej(new Error("Mesin OCR gagal dimulai."));
    w.postMessage({type:"init",wasm:d.wasm.buffer,model:d.model},[d.wasm.buffer]);
  });
  OCRW.worker=w;OCRW.lang=lang;return w;
}
let ocrSeq=0;
function ocrImage(w,imageData,onProgress){
  const id=++ocrSeq;
  return new Promise((res,rej)=>{
    w.onmessage=e=>{const m=e.data;if(m.id!==id)return;
      if(m.type==="progress")onProgress&&onProgress(m.p/100);else if(m.type==="result")res(m.words);else if(m.type==="error")rej(new Error("OCR gagal: "+m.message));};
    w.postMessage({type:"ocr",id,image:imageData});
  });
}
function canvasData(c){return c.getContext("2d").getImageData(0,0,c.width,c.height);}
function winAnsiText(t){return t.replace(/[‘’]/g,"'").replace(/[“”]/g,'"').replace(/[–—]/g,"-").replace(/[^\x20-\x7E -ÿ€]/g,"");}

/* invisible, selectable text over each recognized word */
function addTextLayer(page,font,words,pxToPt){
  const {vh,r}=visualBox(page);page.setFont(font);const key=page.fontKey;
  const rad=r*Math.PI/180,cos=Math.cos(rad),sin=Math.sin(rad);
  const ops=[PL.pushGraphicsState(),PL.beginText(),PL.setTextRenderingMode(PL.TextRenderingMode.Invisible)];
  for(const wd of words){
    const text=winAnsiText(wd.text||"").trim();if(!text) continue;
    const x=wd.rect.left*pxToPt,top=wd.rect.top*pxToPt,w=(wd.rect.right-wd.rect.left)*pxToPt,h=(wd.rect.bottom-wd.rect.top)*pxToPt;
    if(w<=0||h<=0) continue;
    const size=Math.max(1,h*0.9);const natural=font.widthOfTextAtSize(text,size)||1;
    const u=toUser(page,x,vh-(top+h)+h*0.18);
    ops.push(PL.setFontAndSize(key,size),
      PL.PDFOperator.of(PL.PDFOperatorNames.SetTextHorizontalScaling,[PL.PDFNumber.of(Math.max(1,Math.min(1000,w/natural*100)))]),
      PL.setTextMatrix(cos,sin,-sin,cos,u.x,u.y),PL.showText(font.encodeText(text)));
  }
  ops.push(PL.endText(),PL.popGraphicsState());
  page.pushOperators(...ops);
}
function wordsToText(words){
  const lines=[];let cur=null,lastBottom=null,lastH=0;
  for(const wd of words){
    const t=(wd.text||"").trim();if(!t) continue;
    if(!cur||(wd.flags&1)){
      if(cur) lines.push(cur.join(" "));
      if(lastBottom!==null&&wd.rect.top-lastBottom>lastH*0.9) lines.push("");
      cur=[];
    }
    cur.push(t);lastBottom=wd.rect.bottom;lastH=wd.rect.bottom-wd.rect.top;
  }
  if(cur) lines.push(cur.join(" "));
  return lines.join("\n");
}

startTool({
  accept:"any",multiple:true,reorder:true,action:"Jalankan OCR",
  pickLabel:"Pilih PDF atau gambar",dropHint:"atau seret PDF hasil scan atau foto dokumen ke sini",
  opts:()=>`<div class="field"><label class="l">Bahasa dokumen</label><select id="oc_lang"><option value="ind" selected>Bahasa Indonesia</option><option value="eng">English</option></select></div>
   <div class="field seg">
     <label><input type="radio" name="oc_out" value="pdf" checked> <span><b>PDF yang bisa dicari</b><br><small>Tampilan tetap sama, teks bisa dicari dan disalin</small></span></label>
     <label><input type="radio" name="oc_out" value="txt"> <span><b>Teks saja (.txt)</b></span></label></div>
   <div class="field"><label class="l">Ketelitian</label><select id="oc_dpi"><option value="200">Normal (lebih cepat)</option><option value="300" selected>Tinggi (disarankan)</option></select></div>
   <div class="field"><label style="display:flex;gap:8px;font-size:14px"><input type="checkbox" id="oc_skip" checked> Lewati halaman yang sudah punya teks</label></div>
   <div class="help">Beberapa file akan digabung menjadi satu hasil, sesuai urutan kartu. Semua proses berjalan di perangkat ini; waktu proses sekitar 2–10 detik per halaman.</div>`,
  async run(){
    const lang=$("#oc_lang").value,toPdf=document.querySelector('input[name=oc_out]:checked').value==="pdf";
    const dpi=+$("#oc_dpi").value,skip=$("#oc_skip").checked;
    const w=await ocrEngine(lang);
    const out=await PL.PDFDocument.create();const font=await out.embedFont(PL.StandardFonts.Helvetica);
    const texts=[];let done=0,skipped=0,total=0;
    // count pages for progress
    const plan=[];
    for(const it of items){
      if(isPdf(it.file)){const d=await jsDoc(it);plan.push({it,n:d.numPages});total+=d.numPages;}
      else{plan.push({it,n:1});total+=1;}
    }
    for(const {it,n} of plan){
      if(isPdf(it.file)){
        const doc=await jsDoc(it);const src=toPdf?await loadPdfLib(it.bytes):null;
        for(let i=0;i<n;i++){
          const label=`${it.file.name}: halaman ${i+1}/${n}`;progress(done/total,label);
          const pg=await doc.getPage(i+1);
          let copied=null;if(toPdf){[copied]=await out.copyPages(src,[i]);out.addPage(copied);}
          if(skip){const tc=await pg.getTextContent();const chars=tc.items.reduce((s,x)=>s+(x.str||"").trim().length,0);
            if(chars>40){skipped++;done++;if(!toPdf)texts.push(tc.items.map(x=>x.str).join(" "));continue;}}
          const vp=pg.getViewport({scale:1});let sc=dpi/72;const maxSide=4200;if(Math.max(vp.width,vp.height)*sc>maxSide)sc=maxSide/Math.max(vp.width,vp.height);
          const r=await renderPage(doc,i+1,sc);
          const words=await ocrImage(w,canvasData(r.canvas),p=>showProgress((done+p)/total,`${label} · mengenali teks ${Math.round(p*100)}%`));
          r.canvas.width=r.canvas.height=0;
          if(toPdf) addTextLayer(copied,font,words,1/sc); else texts.push(wordsToText(words));
          done++;
        }
      }else{
        progress(done/total,`${it.file.name}…`);
        const im=await loadImage(it.file);let sc=1;const maxSide=4200;if(Math.max(im.naturalWidth,im.naturalHeight)>maxSide)sc=maxSide/Math.max(im.naturalWidth,im.naturalHeight);
        const c=el("canvas");c.width=Math.round(im.naturalWidth*sc);c.height=Math.round(im.naturalHeight*sc);
        const x=c.getContext("2d");x.fillStyle="#fff";x.fillRect(0,0,c.width,c.height);x.drawImage(im,0,0,c.width,c.height);
        const words=await ocrImage(w,canvasData(c),p=>showProgress((done+p)/total,`${it.file.name} · mengenali teks ${Math.round(p*100)}%`));
        if(toPdf){
          let ptPerPx=72/200;const long=Math.max(c.width,c.height)*ptPerPx;if(long>1190)ptPerPx*=1190/long;if(long<400)ptPerPx*=400/long;
          const {img}=await embedImage(out,it);const pw=c.width*ptPerPx,ph=c.height*ptPerPx;
          const page=out.addPage([pw,ph]);page.drawImage(img,{x:0,y:0,width:pw,height:ph});
          addTextLayer(page,font,words,ptPerPx);
        }else texts.push(wordsToText(words));
        c.width=c.height=0;done++;
      }
    }
    const b=items.length===1?baseName(items[0].file.name):"hasil_ocr";
    const info=skipped?`${skipped} halaman dilewati karena sudah berisi teks`:"";
    if(toPdf) return {name:`${b}_ocr.pdf`,blob:pdfBlob(await out.save()),info};
    return {name:`${b}_ocr.txt`,blob:new Blob([texts.join("\n\n")+"\n"],{type:"text/plain;charset=utf-8"}),info};
  }
});

async function embedImage(doc,it){ // same rules as Gambar ke PDF
  const u=it.bytes;const isJpg=u[0]===0xFF&&u[1]===0xD8;const isPng=u[0]===0x89&&u[1]===0x50;
  if(isJpg&&jpegOrientation(u)===1){const img=await doc.embedJpg(u);return{img};}
  if(isPng){try{return{img:await doc.embedPng(u)};}catch(e){}}
  const im=await loadImage(it.file);const c=el("canvas");c.width=im.naturalWidth;c.height=im.naturalHeight;
  const x=c.getContext("2d");x.fillStyle="#fff";x.fillRect(0,0,c.width,c.height);x.drawImage(im,0,0);
  return{img:await doc.embedJpg(new Uint8Array(await (await canvasBlob(c,"image/jpeg",.92)).arrayBuffer()))};
}
