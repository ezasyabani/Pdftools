"use strict";
/* Kompres PDF.
   Default: shrink only the images inside the PDF (lower resolution + JPEG), so text and vector
   graphics stay sharp and selectable. Optional "extreme" mode turns every page into an image. */
const N=n=>PL.PDFName.of(n);
const LEVELS={low:{px:2400,q:.8,dpi:2,rq:.75},mid:{px:1600,q:.7,dpi:1.5,rq:.6},high:{px:1100,q:.55,dpi:1.1,rq:.42}};

function colorKind(cs,ctx){ // "rgb" | "gray" | null (unsupported color space)
  cs=ctx.lookup(cs);
  if(cs===N("DeviceRGB")||cs===N("CalRGB")) return "rgb";
  if(cs===N("DeviceGray")||cs===N("CalGray")) return "gray";
  if(cs instanceof PL.PDFArray){
    const t=cs.get(0);
    if(t===N("ICCBased")){const s=ctx.lookup(cs.get(1));const n=s&&s.dict&&s.dict.get(N("N"));const v=n&&n.asNumber?n.asNumber():0;return v===3?"rgb":v===1?"gray":null;}
    if(t===N("CalRGB")) return "rgb";if(t===N("CalGray")) return "gray";
  }
  return null;
}
async function inflate(bytes){const st=new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate"));return new Uint8Array(await new Response(st).arrayBuffer());}
function unpredictPng(data,w,ch){ // undo PNG row filters (Predictor >= 10): each row = 1 filter byte + w*ch bytes
  const row=w*ch,rows=Math.floor(data.length/(row+1)),out=new Uint8Array(row*rows);let prev=new Uint8Array(row);
  for(let y=0;y<rows;y++){
    let i=y*(row+1);const f=data[i++];const cur=out.subarray(y*row,(y+1)*row);
    for(let x=0;x<row;x++){
      const a=x>=ch?cur[x-ch]:0,b=prev[x],c=x>=ch?prev[x-ch]:0;let v=data[i++];
      if(f===1)v+=a;else if(f===2)v+=b;else if(f===3)v+=(a+b)>>1;
      else if(f===4){const p=a+b-c,pa=Math.abs(p-a),pb=Math.abs(p-b),pc=Math.abs(p-c);v+=(pa<=pb&&pa<=pc)?a:(pb<=pc?b:c);}
      cur[x]=v&255;
    }
    prev=cur;
  }
  return out;
}
async function decodeImage(obj,ctx){ // -> ImageBitmap/canvas source, or null when not supported
  const d=obj.dict;const filter=ctx.lookup(d.get(N("Filter")));
  if(d.get(N("ImageMask"))===PL.PDFBool.True||d.get(N("Decode"))||d.get(N("Mask"))instanceof PL.PDFArray) return null;
  const kind=colorKind(d.get(N("ColorSpace")),ctx);if(!kind) return null;
  const W=ctx.lookup(d.get(N("Width"))).asNumber(),H=ctx.lookup(d.get(N("Height"))).asNumber();
  if(filter===N("DCTDecode")){
    return {src:await createImageBitmap(new Blob([obj.contents],{type:"image/jpeg"})),W,H};
  }
  if(filter===N("FlateDecode")){
    const bpc=ctx.lookup(d.get(N("BitsPerComponent")));if(!bpc||bpc.asNumber()!==8) return null;
    const ch=kind==="rgb"?3:1;let raw=await inflate(obj.contents);
    const dp=ctx.lookup(d.get(N("DecodeParms")));
    if(dp instanceof PL.PDFDict){const pr=dp.get(N("Predictor"));const v=pr?pr.asNumber():1;if(v>=10)raw=unpredictPng(raw,W,ch);else if(v!==1)return null;}
    if(raw.length<W*H*ch) return null;
    const id=new ImageData(W,H);const px=id.data;
    for(let i=0,j=0;i<W*H;i++,j+=ch){const o=i*4;if(ch===3){px[o]=raw[j];px[o+1]=raw[j+1];px[o+2]=raw[j+2];}else{px[o]=px[o+1]=px[o+2]=raw[j];}px[o+3]=255;}
    return {src:await createImageBitmap(id),W,H};
  }
  return null;
}
async function shrinkImages(doc,L,label){
  const ctx=doc.context;const list=[];
  for(const [ref,obj] of ctx.enumerateIndirectObjects()){
    if(obj instanceof PL.PDFRawStream&&obj.dict.get(N("Subtype"))===N("Image")&&obj.contents.length>20000) list.push([ref,obj]);
  }
  let done=0,before=0,after=0;
  for(let k=0;k<list.length;k++){
    progress(k/Math.max(1,list.length),`${label}: gambar ${k+1} dari ${list.length}`);
    const [ref,obj]=list[k];
    try{
      const img=await decodeImage(obj,ctx);if(!img) continue;
      const s=Math.min(1,L.px/Math.max(img.W,img.H));const w=Math.max(1,Math.round(img.W*s)),h=Math.max(1,Math.round(img.H*s));
      const c=document.createElement("canvas");c.width=w;c.height=h;const x=c.getContext("2d");
      x.fillStyle="#fff";x.fillRect(0,0,w,h);x.imageSmoothingQuality="high";x.drawImage(img.src,0,0,w,h);img.src.close&&img.src.close();
      const jpg=await blobBytes(await encodeCanvas(c,"image/jpeg",L.q));c.width=c.height=0;
      if(jpg.length>obj.contents.length*0.9) continue; // not worth it
      const nd=obj.dict.clone(ctx);
      nd.set(N("Filter"),N("DCTDecode"));nd.delete(N("DecodeParms"));nd.set(N("Width"),PL.PDFNumber.of(w));nd.set(N("Height"),PL.PDFNumber.of(h));
      nd.set(N("ColorSpace"),N("DeviceRGB"));nd.set(N("BitsPerComponent"),PL.PDFNumber.of(8));
      ctx.assign(ref,PL.PDFRawStream.of(nd,jpg));
      done++;before+=obj.contents.length;after+=jpg.length;
    }catch(e){if(e&&e.cancelled)throw e;/* leave this image as it was */}
  }
  for(const p of doc.getPages()) p.node.delete(N("Thumb")); // embedded page thumbnails are never needed
  pruneUnreachable(doc);
  return {done,total:list.length};
}
async function rasterize(it,L,label){
  const doc=await jsDoc(it);const out=await PL.PDFDocument.create();
  for(let i=1;i<=doc.numPages;i++){
    progress((i-1)/doc.numPages,`${label}: halaman ${i}/${doc.numPages}`);
    const r=await renderPage(doc,i,L.dpi);
    const jpg=await out.embedJpg(await blobBytes(await encodeCanvas(r.canvas,"image/jpeg",L.rq)));
    out.addPage([r.width,r.height]).drawImage(jpg,{x:0,y:0,width:r.width,height:r.height});
    r.canvas.width=r.canvas.height=0;
  }
  return out.save();
}

startTool({
  accept:"pdf",multiple:true,action:"Kompres PDF",
  opts:()=>`<div class="field seg">
    <label><input type="radio" name="lvl" value="low"> <span><b>Ringan</b><br><small>Gambar tetap tajam, pengecilan sedikit</small></span></label>
    <label><input type="radio" name="lvl" value="mid" checked> <span><b>Sedang</b><br><small>Seimbang (disarankan)</small></span></label>
    <label><input type="radio" name="lvl" value="high"> <span><b>Kuat</b><br><small>File paling kecil, gambar lebih buram</small></span></label></div>
    <div class="field"><label style="display:flex;gap:8px;font-size:14px;align-items:flex-start"><input type="checkbox" id="o_raster"> <span>Mode ekstrem: ubah setiap halaman menjadi gambar<br><small style="color:var(--muted)">Untuk hasil scan yang tetap besar. Teks tidak bisa dipilih lagi.</small></span></label></div>
    <div class="help">Biasanya hanya gambar di dalam PDF yang dikecilkan; teks dan garis tetap tajam dan bisa dipilih. Kalau hasilnya tidak lebih kecil, file asli yang dipakai.</div>`,
  async run(){
    const L=LEVELS[document.querySelector('input[name=lvl]:checked').value];const raster=$("#o_raster").checked;
    const res=[];let before=0,after=0,imgs=0,imgsAll=0;
    for(let f=0;f<items.length;f++){
      const it=items[f];const label=items.length>1?it.file.name:"Memproses";
      let bytes;
      if(raster) bytes=await rasterize(it,L,label);
      else{const d=await loadPdfLib(it.bytes);const r=await shrinkImages(d,L,label);imgs+=r.done;imgsAll+=r.total;bytes=await d.save({useObjectStreams:true});}
      if(bytes.length>=it.bytes.length) bytes=it.bytes;
      before+=it.bytes.length;after+=bytes.length;
      res.push({name:`${baseName(it.file.name)}_kompres.pdf`,blob:pdfBlob(bytes)});
    }
    const r=await packResults(res,"pdf_kompres.zip");
    const pct=before?Math.round((1-after/before)*100):0;
    r.info=`Ukuran: ${fmtSize(before)} → ${fmtSize(after)} (${pct}% lebih kecil)`+(!raster&&imgsAll?` · ${imgs} dari ${imgsAll} gambar dikecilkan`:"");
    if(!raster&&pct<5) r.info+=". PDF ini hampir tidak berisi gambar besar; coba mode ekstrem bila isinya hasil scan.";
    return r;
  }});
