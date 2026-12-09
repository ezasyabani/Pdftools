import {$,PL,PV_HTML,baseName,fontFor,hexToRgb,items,loadPdfLib,packResults,pdfBlob,progress,startTool,toUser,visualBox} from "../lib/common.js";
function readWm(){
  const text=$("#o_wt").value.trim();if(!text) throw new Error("Isi teks watermark.");
  return {text,size:+$("#o_ws").value||60,color:hexToRgb($("#o_wc").value),op:+$("#o_wo").value/100,ang:+$("#o_wa").value,tile:$("#o_wp").value==="tile"};
}
function drawWatermark(p,o,font){
  const tw=font.widthOfTextAtSize(o.text,o.size),th=o.size*0.7,t=o.ang*Math.PI/180;
  const {vw,vh,r}=visualBox(p);const centers=[];
  if(o.tile){const sx=tw*Math.abs(Math.cos(t))+o.size*2.2,sy=tw*Math.abs(Math.sin(t))+o.size*2.2;
    for(let y=sy/2;y<vh+sy/2;y+=sy)for(let x=sx/2;x<vw+sx/2;x+=sx)centers.push([x,y]);}
  else centers.push([vw/2,vh/2]);
  for(const[cx,cy]of centers){
    const vx=cx-(tw/2)*Math.cos(t)+(th/2)*Math.sin(t),vy=cy-(tw/2)*Math.sin(t)-(th/2)*Math.cos(t);
    const u=toUser(p,vx,vy);
    p.drawText(o.text,{x:u.x,y:u.y,size:o.size,font,color:o.color,opacity:o.op,rotate:PL.degrees(o.ang+r)});
  }
}
startTool({id:"watermark",name:"Watermark",desc:"Tambahkan teks watermark seperti RAHASIA atau DRAFT ke setiap halaman.",
  accept:"pdf",multiple:true,action:"Tambah watermark",
  opts:()=>PV_HTML+`<div class="field"><label class="l">Teks</label><input type="text" id="o_wt" value="RAHASIA"></div>
   <div class="row"><div class="field"><label class="l">Ukuran</label><input type="number" id="o_ws" value="60" min="8" max="300"></div>
   <div class="field"><label class="l">Warna</label><input type="color" id="o_wc" value="#d9342b" style="width:100%;height:40px;border:1px solid var(--line);border-radius:9px;background:#fff"></div></div>
   <div class="field"><label class="l">Transparansi: <span id="o_wov">30%</span></label><input type="range" id="o_wo" min="5" max="100" value="30" oninput="o_wov.textContent=this.value+'%'"></div>
   <div class="field"><label class="l">Kemiringan</label><select id="o_wa"><option value="45" selected>Diagonal (45°)</option><option value="0">Mendatar</option><option value="-45">Diagonal terbalik</option></select></div>
   <div class="field"><label class="l">Posisi</label><select id="o_wp"><option value="center">Tengah</option><option value="tile">Ulang memenuhi halaman</option></select></div>`,
  livePreview:true,
  async preview(d){const o=readWm();const font=await fontFor(d,o.text,PL.StandardFonts.HelveticaBold);drawWatermark(d.getPage(0),o,font);},
  async run(){
    const o=readWm();const res=[];
    for(let f=0;f<items.length;f++){
      progress(f/items.length,`Memproses ${items[f].file.name}…`);
      const d=await loadPdfLib(items[f].bytes);const font=await fontFor(d,o.text,PL.StandardFonts.HelveticaBold);
      for(const p of d.getPages()) drawWatermark(p,o,font);
      res.push({name:`${baseName(items[f].file.name)}_watermark.pdf`,blob:pdfBlob(await d.save())});
    }
    return packResults(res,"pdf_watermark.zip");
  }});
