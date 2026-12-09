import {$,PL,baseName,items,loadPdfLib,pages,pdfBlob,renderPageGrid,reorderPages,startTool} from "../lib/common.js";
startTool({id:"organize",name:"Atur Halaman",desc:"Lihat semua halaman, lalu urutkan ulang, putar, atau hapus halaman tertentu.",
  accept:"pdf",multiple:false,pageGrid:true,organize:true,action:"Simpan perubahan",
  opts:()=>`<div class="help">Seret halaman untuk mengubah urutan. Tombol ↻ memutar halaman, ✕ menandai halaman untuk dihapus (klik lagi untuk membatalkan). Klik gambar halaman untuk memperbesar.</div>
   <div class="row" style="margin:14px 0"><button type="button" class="go" style="background:#555;font-size:14px;padding:9px" id="rotAll">Putar semua ↻</button></div>`,
  setup(){$("#rotAll").onclick=()=>{pages.forEach(p=>p.rot=(p.rot+90)%360);renderPageGrid();};},
  async run(){
    const keep=pages.filter(p=>!p.deleted);
    if(!keep.length) throw new Error("Semua halaman ditandai hapus. Sisakan minimal satu halaman.");
    const d=await loadPdfLib(items[0].bytes);const all=d.getPages();
    keep.forEach(p=>{if(p.rot)all[p.index].setRotation(PL.degrees((all[p.index].getRotation().angle+p.rot)%360));});
    reorderPages(d,keep.map(p=>all[p.index]));
    return {name:`${baseName(items[0].file.name)}_diatur.pdf`,blob:pdfBlob(await d.save())};
  }});
