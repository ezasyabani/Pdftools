"use strict";
/* Bandingkan PDF: word-level text diff + pixel diff, page by page. */

async function pageWords(doc,i){
  if(i>=doc.numPages) return [];
  const tc=await (await doc.getPage(i+1)).getTextContent();
  return tc.items.map(it=>it.str||"").join(" ").split(/\s+/).filter(Boolean);
}
// LCS on words -> list of [op, word] with op " " same, "-" removed (only in A), "+" added (only in B)
function diffWords(a,b){
  let p=0;while(p<a.length&&p<b.length&&a[p]===b[p])p++;
  let s=0;while(s<a.length-p&&s<b.length-p&&a[a.length-1-s]===b[b.length-1-s])s++;
  const A=a.slice(p,a.length-s),B=b.slice(p,b.length-s);
  const head=a.slice(0,p).map(w=>[" ",w]),tail=a.slice(a.length-s).map(w=>[" ",w]);
  const n=A.length,m=B.length;
  if(n*m>16e6){ // too big: show as replaced block
    return [...head,...A.map(w=>["-",w]),...B.map(w=>["+",w]),...tail];
  }
  const L=new Uint32Array((n+1)*(m+1));
  for(let i=n-1;i>=0;i--)for(let j=m-1;j>=0;j--)L[i*(m+1)+j]=A[i]===B[j]?L[(i+1)*(m+1)+j+1]+1:Math.max(L[(i+1)*(m+1)+j],L[i*(m+1)+j+1]);
  const out=[...head];let i=0,j=0;
  while(i<n&&j<m){if(A[i]===B[j]){out.push([" ",A[i]]);i++;j++;}else if(L[(i+1)*(m+1)+j]>=L[i*(m+1)+j+1])out.push(["-",A[i++]]);else out.push(["+",B[j++]]);}
  while(i<n)out.push(["-",A[i++]]);while(j<m)out.push(["+",B[j++]]);
  return out.concat(tail);
}
function diffView(ops){ // show changes with a little context; collapse long unchanged runs
  const box=el("div",{class:"diffText"});const CTX=8;let k=0;
  while(k<ops.length){
    if(ops[k][0]===" "){
      let e=k;while(e<ops.length&&ops[e][0]===" ")e++;
      const run=ops.slice(k,e).map(o=>o[1]);
      if(run.length>CTX*2+3&&k>0&&e<ops.length){box.append(run.slice(0,CTX).join(" ")+" ",el("span",{class:"gap"},` … ${run.length-CTX*2} kata sama … `),run.slice(-CTX).join(" ")+" ");}
      else if(run.length>CTX&&k===0){box.append(el("span",{class:"gap"},"… "),run.slice(-CTX).join(" ")+" ");}
      else if(run.length>CTX&&e===ops.length){box.append(run.slice(0,CTX).join(" "),el("span",{class:"gap"}," …"));}
      else box.append(run.join(" ")+" ");
      k=e;
    }else{
      const op=ops[k][0];let e=k;while(e<ops.length&&ops[e][0]===op)e++;
      box.append(el(op==="-"?"del":"ins",{},ops.slice(k,e).map(o=>o[1]).join(" ")),' ');k=e;
    }
  }
  return box;
}
async function renderAt(doc,i,w){ // render page i to a fixed width
  const p=await doc.getPage(i+1);const vp=p.getViewport({scale:1});
  return (await renderPage(doc,i+1,w/vp.width)).canvas;
}
function pixelDiff(ca,cb){ // returns {canvas, ratio}
  const w=Math.max(ca.width,cb.width),h=Math.max(ca.height,cb.height);
  const get=c=>{const t=document.createElement("canvas");t.width=w;t.height=h;const x=t.getContext("2d");x.fillStyle="#fff";x.fillRect(0,0,w,h);x.drawImage(c,0,0);return x.getImageData(0,0,w,h);};
  const A=get(ca),B=get(cb);const out=new ImageData(w,h);let diff=0;
  for(let i=0;i<A.data.length;i+=4){
    const d=Math.abs(A.data[i]-B.data[i])+Math.abs(A.data[i+1]-B.data[i+1])+Math.abs(A.data[i+2]-B.data[i+2]);
    const g=(B.data[i]+B.data[i+1]+B.data[i+2])/3;const fade=255-(255-g)*0.25;
    if(d>60){diff++;out.data[i]=225;out.data[i+1]=30;out.data[i+2]=30;out.data[i+3]=255;}
    else{out.data[i]=out.data[i+1]=out.data[i+2]=fade;out.data[i+3]=255;}
  }
  const c=document.createElement("canvas");c.width=w;c.height=h;c.getContext("2d").putImageData(out,0,0);
  return {canvas:c,ratio:diff/(w*h)};
}
const toBlob=c=>new Promise(r=>c.toBlob(r,"image/png"));

startTool({
  accept:"pdf",multiple:true,min:2,action:"Bandingkan",
  dropHint:"atau seret dua file PDF ke sini (versi lama dan versi baru)",pickLabel:"Pilih 2 file PDF",
  reorder:true,
  opts:()=>`<div class="help" style="margin-bottom:12px">File pertama dianggap <b>versi lama (A)</b>, file kedua <b>versi baru (B)</b>. Seret kartu untuk menukar urutan.</div>
   <div class="field seg">
     <label><input type="checkbox" id="o_txt" checked> <span>Bandingkan teks</span></label>
     <label><input type="checkbox" id="o_vis" checked> <span>Bandingkan tampilan (gambar, tata letak)</span></label></div>`,
  async run(){
    if(items.length>2) setStatus("Hanya dua file pertama yang dibandingkan.");
    const [ia,ib]=items;const wantT=$("#o_txt").checked,wantV=$("#o_vis").checked;
    if(!wantT&&!wantV) throw new Error("Pilih minimal satu jenis perbandingan.");
    const A=await loadPdfJs(ia.bytes),B=await loadPdfJs(ib.bytes);
    const n=Math.max(A.numPages,B.numPages);const sections=[];let changed=0;
    for(let i=0;i<n;i++){
      progress(i/n,`Membandingkan halaman ${i+1} dari ${n}…`);
      const sec=el("div",{class:"cmpPage"});let pageChanged=false;const notes=[];
      if(i>=A.numPages||i>=B.numPages){pageChanged=true;notes.push(i>=A.numPages?"Halaman ini hanya ada di versi baru (B).":"Halaman ini hanya ada di versi lama (A).");}
      if(wantT){
        const ops=diffWords(await pageWords(A,i),await pageWords(B,i));
        const nd=ops.filter(o=>o[0]!==" ").length;
        if(nd){pageChanged=true;notes.push(`${ops.filter(o=>o[0]==="-").length} kata dihapus, ${ops.filter(o=>o[0]==="+").length} kata ditambahkan.`);sec.append(diffView(ops));}
      }
      if(wantV&&i<A.numPages&&i<B.numPages){
        const ca=await renderAt(A,i,700),cb=await renderAt(B,i,700);const d=pixelDiff(ca,cb);
        if(d.ratio>0.0002){
          pageChanged=true;notes.push(`Tampilan berbeda (${(d.ratio*100).toFixed(1)}% area).`);
          const imgs=[{blob:await toBlob(ca),name:`Halaman ${i+1} · versi lama (A)`},{blob:await toBlob(cb),name:`Halaman ${i+1} · versi baru (B)`},{blob:await toBlob(d.canvas),name:`Halaman ${i+1} · perbedaan ditandai merah`}];
          const strip=el("div",{class:"cmpStrip"});
          imgs.forEach((im,k)=>{const c=[ca,cb,d.canvas][k];c.className="cmpImg";strip.append(el("figure",{onclick:()=>openViewer({images:imgs,start:k})},c,el("figcaption",{},["A (lama)","B (baru)","Perbedaan"][k])));});
          sec.append(strip);
        }
      }
      if(pageChanged){changed++;sec.prepend(el("h4",{},`Halaman ${i+1}`),el("p",{class:"cmpNote"},notes.join(" ")));sections.push(sec);}
    }
    A.destroy();B.destroy();
    const view=el("div",{class:"cmpReport"},
      el("div",{class:"cmpSum"},
        el("div",{},el("b",{},"A (lama): "),`${ia.file.name} · ${A.numPages||"?"} hal.`),
        el("div",{},el("b",{},"B (baru): "),`${ib.file.name} · ${B.numPages||"?"} hal.`)),
      ...(sections.length?sections:[el("div",{class:"empty"},"Tidak ditemukan perbedaan. Kedua file sama, baik teks maupun tampilannya.")]));
    return {title:changed?`${changed} halaman berbeda`:"Tidak ada perbedaan",info:"Teks yang dihapus ditandai merah dicoret, teks baru ditandai hijau. Klik gambar untuk memperbesar.",view};
  }});
