import {$,baseName,encodeCanvas,items,jsDoc,packResults,parseRanges,progress,rangesToIdx,renderPage,startTool} from "../lib/common.js";
startTool({id:"pdf2img",name:"PDF ke Gambar",desc:"Simpan setiap halaman PDF sebagai gambar JPG atau PNG.",
  accept:"pdf",multiple:false,action:"Ubah ke gambar",
  opts:()=>`<div class="field"><label class="l">Format</label><select id="o_fmt"><option value="jpg">JPG</option><option value="png">PNG</option></select></div>
   <div class="field"><label class="l">Resolusi</label><select id="o_dpi"><option value="72">Rendah (72 dpi)</option><option value="150" selected>Normal (150 dpi)</option><option value="300">Tinggi (300 dpi)</option></select></div>
   <div class="field"><label class="l">Halaman (opsional)</label><input type="text" id="o_pg" placeholder="kosongkan untuk semua halaman"></div>`,
  async run(){
    const doc=await jsDoc(items[0]);const fmt=$("#o_fmt").value;const sc=+$("#o_dpi").value/72;
    const idx=$("#o_pg").value.trim()?rangesToIdx(parseRanges($("#o_pg").value,doc.numPages)):[...Array(doc.numPages).keys()];
    const b=baseName(items[0].file.name);const res=[];
    for(let k=0;k<idx.length;k++){
      progress(k/idx.length,`Halaman ${idx[k]+1}…`);
      const r=await renderPage(doc,idx[k]+1,sc);
      res.push({name:`${b}_hal-${idx[k]+1}.${fmt}`,blob:await encodeCanvas(r.canvas,fmt==="png"?"image/png":"image/jpeg",.9)});
      r.canvas.width=r.canvas.height=0;
    }
    return packResults(res,`${b}_gambar.zip`);
  }});
