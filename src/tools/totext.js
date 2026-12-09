"use strict";
/* PDF ke Teks: extracts text with PDF.js and rebuilds lines, paragraphs and (for Markdown) headings. */

async function pageLines(page){
  const tc=await page.getTextContent();
  const lines=[];let cur=null;
  const push=()=>{if(cur&&cur.text.trim()){cur.text=cur.text.replace(/\s+/g," ").trim();lines.push(cur);}cur=null;};
  for(const it of tc.items){
    if(it.str===undefined) continue;
    const t=it.transform;const size=Math.hypot(t[2],t[3])||it.height||10;const x=t[4],y=t[5];
    if(cur&&Math.abs(y-cur.y)>size*0.6&&it.str.trim()) push();   // moved to another line
    if(!cur) cur={text:"",y,x,size:0,n:0};
    if(it.str){
      if(cur.text&&!/\s$/.test(cur.text)&&cur.lastEnd!==undefined&&x-cur.lastEnd>size*0.15) cur.text+=" ";
      cur.text+=it.str;cur.size=Math.max(cur.size,it.str.trim()?size:0);cur.lastEnd=x+(it.width||0);
    }
    if(it.hasEOL) push();
  }
  push();
  return lines;
}

function linesToText(lines,md,median){
  const out=[];let para=[];
  const flush=()=>{if(!para.length)return;
    if(md){let s="";for(const l of para){if(s.endsWith("-")&&/^[a-z]/.test(l))s=s.slice(0,-1)+l;else s+=(s?" ":"")+l;}out.push(s);}
    else out.push(para.join("\n"));
    para=[];};
  for(let i=0;i<lines.length;i++){
    const l=lines[i],prev=lines[i-1];
    const gap=prev?prev.y-l.y:0;
    const big=l.size>=median*1.75,mid=l.size>=median*1.18;
    if(md&&(big||mid)&&l.text.length<140){flush();out.push((big?"# ":"## ")+l.text);continue;}
    if(prev&&(gap>Math.max(l.size,prev.size)*1.75||gap<-2)) flush();
    let t=l.text;
    if(md&&/^[•●▪◦·\-–]\s*/.test(t)){flush();out.push("- "+t.replace(/^[•●▪◦·\-–]\s*/,""));continue;}
    if(md&&/^\d{1,3}[.)]\s+/.test(t)){flush();out.push(t.replace(/^(\d{1,3})[.)]\s+/,"$1. "));continue;}
    para.push(t);
  }
  flush();
  if(!md) return out.join("\n\n");
  const isItem=t=>/^(- |\d{1,3}\. )/.test(t);
  return out.reduce((acc,t,k)=>acc+(k?(isItem(t)&&isItem(out[k-1])?"\n":"\n\n"):"")+t,"");
}

startTool({
  accept:"pdf",multiple:false,action:"Ambil teks",
  opts:()=>`<div class="field seg">
     <label><input type="radio" name="fmt" value="txt" checked> <span><b>Teks biasa (.txt)</b><br><small>Baris dipertahankan seperti di PDF</small></span></label>
     <label><input type="radio" name="fmt" value="md"> <span><b>Markdown (.md)</b><br><small>Judul, daftar, dan paragraf dirapikan</small></span></label></div>
   <div class="field"><label class="l">Halaman (opsional)</label><input type="text" id="o_pg" placeholder="kosongkan untuk semua halaman"></div>
   <div class="field"><label style="display:flex;gap:8px;font-size:14px"><input type="checkbox" id="o_sep" checked> Tandai batas setiap halaman</label></div>
   <div class="note">Hanya untuk PDF yang teksnya bisa dipilih. Untuk PDF hasil scan, pakai alat <a href="ocr.html">OCR</a>.</div>`,
  async run(){
    const doc=await loadPdfJs(items[0].bytes);const md=document.querySelector('input[name=fmt]:checked').value==="md";
    const idx=$("#o_pg").value.trim()?rangesToIdx(parseRanges($("#o_pg").value,doc.numPages)):[...Array(doc.numPages).keys()];
    const per=[];const sizes=[];
    for(let k=0;k<idx.length;k++){
      progress(k/idx.length,`Membaca halaman ${idx[k]+1}…`);
      const lines=await pageLines(await doc.getPage(idx[k]+1));per.push(lines);
      for(const l of lines) for(let c=0;c<Math.min(l.text.length,200);c+=20) sizes.push(l.size);
    }
    doc.destroy();
    sizes.sort((a,b)=>a-b);const median=sizes.length?sizes[sizes.length>>1]:10;
    const sep=$("#o_sep").checked;let chars=0;
    const parts=per.map((lines,k)=>{const t=linesToText(lines,md,median);chars+=t.length;
      if(!sep) return t;
      return (md?`<!-- Halaman ${idx[k]+1} -->\n\n`:`===== Halaman ${idx[k]+1} =====\n\n`)+t;});
    const text=parts.join("\n\n")+"\n";
    const b=baseName(items[0].file.name);
    const res={name:`${b}.${md?"md":"txt"}`,blob:new Blob([text],{type:md?"text/markdown;charset=utf-8":"text/plain;charset=utf-8"})};
    if(chars<idx.length*5) res.info="Hampir tidak ada teks yang bisa diambil. PDF ini kemungkinan hasil scan; coba alat OCR.";
    return res;
  }});
