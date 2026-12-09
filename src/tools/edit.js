import {$,baseName,items,pdfBlob,startTool} from "../lib/common.js";
import {Editor} from "../lib/editor.js";
Editor.configure({
  tools:["select","text","image","rect","whiteout","draw","sign","date"],
  hint:"Pilih alat di atas halaman: <b>Teks</b> lalu klik di halaman, <b>Kotak</b>/<b>Tutup putih</b>/<b>Coretan</b> lalu seret. Klik objek untuk mengubah atau memindahkannya.",
});
startTool({
  accept:"pdf",multiple:false,wide:true,action:"Simpan PDF",
  workspace:box=>Editor.workspace(box),
  opts:()=>`<div id="edProps"></div>
    <div class="note" style="margin-top:14px">Teks asli di PDF tidak bisa diubah langsung. Untuk mengganti tulisan, tutup dengan <b>Tutup putih</b>, lalu tulis teks baru di atasnya.</div>`,
  async run(){return {name:`${baseName(items[0].file.name)}_diedit.pdf`,blob:pdfBlob(await Editor.saveOverlay())};}
});
