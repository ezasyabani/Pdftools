import {$,PL,copyInfo,items,loadPdfLib,pdfBlob,progress,startTool} from "../lib/common.js";
startTool({id:"merge",name:"Gabung PDF",desc:"Satukan beberapa PDF menjadi satu file, dengan urutan yang Anda tentukan.",
  accept:"pdf",multiple:true,reorder:true,min:2,action:"Gabungkan PDF",
  opts:()=>`<div class="help" style="margin-bottom:12px">Seret kartu file untuk mengubah urutan. File paling kiri akan menjadi bagian awal. Klik thumbnail untuk melihat isinya.</div>`,
  async run(){
    const out=await PL.PDFDocument.create();
    for(let i=0;i<items.length;i++){
      progress(i/items.length,`Menggabungkan ${items[i].file.name}…`);
      const src=await loadPdfLib(items[i].bytes);
      if(i===0) copyInfo(src,out);
      const ps=await out.copyPages(src,src.getPageIndices());ps.forEach(p=>out.addPage(p));
    }
    return {name:"gabungan.pdf",blob:pdfBlob(await out.save())};
  }});
