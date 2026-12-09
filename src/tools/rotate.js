import {$,PL,baseName,items,loadPdfLib,packResults,pdfBlob,progress,startTool} from "../lib/common.js";
startTool({id:"rotate",name:"Putar PDF",desc:"Putar semua halaman sekaligus. Bisa untuk banyak file.",
  accept:"pdf",multiple:true,action:"Putar PDF",
  opts:()=>`<div class="field seg">
    <label><input type="radio" name="ang" value="90" checked> <span>90° searah jarum jam</span></label>
    <label><input type="radio" name="ang" value="180"> <span>180°</span></label>
    <label><input type="radio" name="ang" value="270"> <span>90° berlawanan jarum jam</span></label></div>`,
  async run(){
    const a=+document.querySelector('input[name=ang]:checked').value;const res=[];
    for(let i=0;i<items.length;i++){
      progress(i/items.length,`Memutar ${items[i].file.name}…`);
      const d=await loadPdfLib(items[i].bytes);d.getPages().forEach(p=>p.setRotation(PL.degrees((p.getRotation().angle+a)%360)));
      res.push({name:`${baseName(items[i].file.name)}_diputar.pdf`,blob:pdfBlob(await d.save())});
    }
    return packResults(res,"pdf_diputar.zip");
  }});
