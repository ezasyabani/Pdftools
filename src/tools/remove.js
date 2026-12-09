"use strict";
startTool({id:"remove",name:"Hapus Halaman",desc:"Buang halaman yang tidak diperlukan dari PDF.",
  accept:"pdf",multiple:false,pageGrid:true,selInput:"#o_del",selDeletes:true,action:"Hapus halaman",
  opts:()=>`<div class="field"><label class="l">Halaman yang dihapus</label><input type="text" id="o_del" placeholder="contoh: 2, 5-7">
   <div class="help">Klik halaman di sebelah kiri untuk menandainya, atau ketik nomornya.</div><div class="help" id="pcount"></div></div>`,
  selMode:()=>"pick",
  afterPages(n){$("#pcount").textContent=`Dokumen ini punya ${n} halaman.`;},
  async run(){
    const src=await loadPdfLib(items[0].bytes);const n=src.getPageCount();
    const del=new Set(rangesToIdx(parseRanges($("#o_del").value,n)));
    const keep=src.getPageIndices().filter(i=>!del.has(i));
    if(!keep.length) throw new Error("Tidak boleh menghapus semua halaman.");
    const out=await PL.PDFDocument.create();(await out.copyPages(src,keep)).forEach(p=>out.addPage(p));
    return {name:`${baseName(items[0].file.name)}_dihapus.pdf`,blob:pdfBlob(await out.save())};
  }});
