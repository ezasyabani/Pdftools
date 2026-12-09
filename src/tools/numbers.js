"use strict";
function readNum(){return {pos:$("#o_np").value,fmt:$("#o_nf").value,start:+$("#o_ns").value||1,size:+$("#o_nz").value||11,skip:$("#o_nskip").checked};}
function numberText(i,count,o){ // i = 0-based page index, count = page count
  if(o.skip&&i===0) return null;
  const total=count-(o.skip?1:0)+o.start-1;
  return o.fmt.replace("{n}",i-(o.skip?1:0)+o.start).replace("{t}",total);
}
function drawNumber(p,txt,o,font){
  const {vw,vh,r}=visualBox(p);const m=Math.max(24,Math.min(vw,vh)*0.045);const w=font.widthOfTextAtSize(txt,o.size);
  const vx=o.pos[1]==="c"?(vw-w)/2:o.pos[1]==="r"?vw-m-w:m;
  const vy=o.pos[0]==="b"?m*0.8:vh-m*0.8-o.size*0.7;
  const u=toUser(p,vx,vy);
  p.drawText(txt,{x:u.x,y:u.y,size:o.size,font,color:PL.rgb(.15,.15,.15),rotate:PL.degrees(r)});
}

startTool({id:"numbers",name:"Nomor Halaman",desc:"Tambahkan nomor halaman dengan posisi dan format pilihan Anda.",
  accept:"pdf",multiple:true,action:"Tambah nomor halaman",
  opts:()=>PV_HTML+`<div class="field"><label class="l">Posisi</label><select id="o_np">
     <option value="bc" selected>Bawah tengah</option><option value="br">Bawah kanan</option><option value="bl">Bawah kiri</option>
     <option value="tc">Atas tengah</option><option value="tr">Atas kanan</option><option value="tl">Atas kiri</option></select></div>
   <div class="field"><label class="l">Format</label><select id="o_nf">
     <option value="{n}">1</option><option value="Halaman {n}">Halaman 1</option><option value="{n} / {t}">1 / 10</option><option value="Halaman {n} dari {t}">Halaman 1 dari 10</option><option value="- {n} -">- 1 -</option></select></div>
   <div class="row"><div class="field"><label class="l">Mulai dari</label><input type="number" id="o_ns" value="1"></div>
   <div class="field"><label class="l">Ukuran</label><input type="number" id="o_nz" value="11" min="6" max="48"></div></div>
   <div class="field"><label style="display:flex;gap:8px;font-size:14px"><input type="checkbox" id="o_nskip"> Lewati halaman pertama (sampul)</label></div>`,
  livePreview:true,
  async preview(d,idx,count){const o=readNum();const txt=numberText(idx,count,o);if(!txt)return "Halaman ini dilewati (sampul), jadi tidak diberi nomor.";const font=await fontFor(d,txt,PL.StandardFonts.Helvetica);drawNumber(d.getPage(0),txt,o,font);},
  async run(){
    const o=readNum();const res=[];
    for(let f=0;f<items.length;f++){
      progress(f/items.length,`Memproses ${items[f].file.name}…`);
      const d=await loadPdfLib(items[f].bytes);const font=await d.embedFont(PL.StandardFonts.Helvetica);
      const ps=d.getPages();
      ps.forEach((p,i)=>{const txt=numberText(i,ps.length,o);if(txt)drawNumber(p,txt,o,font);});
      res.push({name:`${baseName(items[f].file.name)}_bernomor.pdf`,blob:pdfBlob(await d.save())});
    }
    return packResults(res,"pdf_bernomor.zip");
  }});
