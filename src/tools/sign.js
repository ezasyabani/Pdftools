import {$,baseName,items,pdfBlob,startTool} from "../lib/common.js";
import {Editor} from "../lib/editor.js";
Editor.configure({
  tools:["select","sign","date","text"],
  hint:"Klik <b>Tanda tangan</b> untuk membuat tanda tangan, lalu seret ke tempatnya. Tambahkan <b>Tanggal</b> atau <b>Teks</b> (misalnya nama terang) bila perlu.",
  onReady(){ if(Editor.hasSig()) $("#sg_again").classList.remove("hidden"); },
});
startTool({
  accept:"pdf",multiple:false,wide:true,action:"Simpan PDF bertanda tangan",
  workspace:box=>Editor.workspace(box),
  opts:()=>`<div id="edProps"></div>
    <button class="tbtn hidden" id="sg_again" type="button" style="margin-top:10px">✍ Tempel tanda tangan yang sama lagi</button>
    <div class="note" style="margin-top:14px">Ini tanda tangan <b>visual</b> (gambar di halaman), bukan tanda tangan digital bersertifikat (TTE). Untuk dokumen yang mewajibkan TTE, gunakan layanan penyelenggara sertifikasi elektronik resmi.</div>`,
  setup(){
    $("#sg_again").onclick=()=>Editor.placeSig();
    const obs=new MutationObserver(()=>{if(Editor.hasSig())$("#sg_again").classList.remove("hidden");});
    obs.observe(document.body,{childList:true});
  },
  async run(){return {name:`${baseName(items[0].file.name)}_ditandatangani.pdf`,blob:pdfBlob(await Editor.saveOverlay())};}
});
