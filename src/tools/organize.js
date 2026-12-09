import {$,PL,baseName,items,jsDoc,loadPdfLib,pages,pdfBlob,progress,renderPageGrid,reorderPages,setStatus,startTool,toast} from "../lib/common.js";
/* Atur Halaman: reorder, rotate, delete, insert blank pages and pages from other PDFs.
   Pages of the original document are moved in place (bookmarks/forms survive); added pages are copied in. */
let seq=0;

async function addBlank(){
  if(!pages.length) return;
  // same size as the original first page, as displayed
  const d=await jsDoc(items[0]);const vp=(await d.getPage(1)).getViewport({scale:1});
  pages.push({blank:{w:vp.width,h:vp.height},key:`b${++seq}`,rot:0,deleted:false});
  renderPageGrid();toast("Halaman kosong ditambahkan di akhir. Geser untuk memindahkannya.");
}
function addPdf(){
  const inp=document.createElement("input");inp.type="file";inp.accept="application/pdf,.pdf";inp.multiple=true;
  inp.onchange=async()=>{
    for(const f of inp.files){
      const it={id:`x${++seq}`,file:f,bytes:new Uint8Array(await f.arrayBuffer())};
      let doc;try{items.push(it);doc=await jsDoc(it);}catch(e){items.pop();setStatus(`${f.name}: ${e.message}`,true);continue;}
      const src=items.length-1;
      for(let i=0;i<doc.numPages;i++) pages.push({src,index:i,key:`${src}:${i}`,rot:0,deleted:false});
      toast(`${doc.numPages} halaman dari ${f.name} ditambahkan di akhir.`);
    }
    renderPageGrid();
  };
  inp.click();
}

startTool({
  accept:"pdf",multiple:false,pageGrid:true,organize:true,action:"Simpan perubahan",
  opts:()=>`<div class="help">Seret halaman (di HP: tekan lama lalu geser) atau pakai ◀ ▶ untuk mengubah urutan. ↻ memutar, ✕ menandai untuk dihapus. Klik gambar halaman untuk memperbesar.</div>
   <div class="btnrow" style="margin:14px 0">
     <button type="button" class="tbtn" id="rotAll">↻ Putar semua</button>
     <button type="button" class="tbtn" id="addBlank">＋ Halaman kosong</button>
     <button type="button" class="tbtn" id="addPdf">＋ Halaman dari PDF lain</button>
   </div>`,
  setup(){
    $("#rotAll").onclick=()=>{pages.forEach(p=>p.rot=(p.rot+90)%360);renderPageGrid();};
    $("#addBlank").onclick=addBlank;$("#addPdf").onclick=addPdf;
  },
  async run(){
    const keep=pages.filter(p=>!p.deleted);
    if(!keep.length) throw new Error("Semua halaman ditandai hapus. Sisakan minimal satu halaman.");
    progress(.1,"Menyusun halaman…");
    const d=await loadPdfLib(items[0].bytes);const main=d.getPages();
    // copy pages from other PDFs, one copyPages call per source so shared resources are copied once
    const copied=new Map();
    for(const src of [...new Set(keep.filter(p=>p.src>0).map(p=>p.src))]){
      const idx=[...new Set(keep.filter(p=>p.src===src).map(p=>p.index))];
      const sd=await loadPdfLib(items[src].bytes);const ps=await d.copyPages(sd,idx);
      ps.forEach((pg,k)=>{d.addPage(pg);copied.set(`${src}:${idx[k]}`,pg);});
    }
    const used=new Set();
    const order=keep.map(p=>{
      let page;
      if(p.blank) page=d.addPage([p.blank.w,p.blank.h]);
      else if(p.src>0){page=copied.get(p.key);if(used.has(page)){page=null;}}
      else page=main[p.index];
      if(!page) throw new Error("Halaman yang sama dari PDF tambahan dipakai dua kali.");
      used.add(page);
      if(p.rot) page.setRotation(PL.degrees((page.getRotation().angle+p.rot)%360));
      return page;
    });
    reorderPages(d,order);
    return {name:`${baseName(items[0].file.name)}_diatur.pdf`,blob:pdfBlob(await d.save())};
  }});
