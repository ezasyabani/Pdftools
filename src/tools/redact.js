import {$,baseName,items,pdfBlob,startTool} from "../lib/common.js";
import {Editor} from "../lib/editor.js";
Editor.configure({
  tools:["select","redact"],
  hint:"Pilih <b>Kotak sensor</b>, lalu seret di atas bagian yang ingin dihitamkan. Atau cari kata di bawah untuk menandai semuanya sekaligus.",
});
startTool({
  accept:"pdf",multiple:false,wide:true,action:"Sensor permanen",
  workspace:box=>Editor.workspace(box),
  opts:()=>`<div class="field"><label class="l">Cari dan tandai otomatis</label>
      <div style="display:flex;gap:6px"><input type="text" id="rd_q" placeholder="mis. nomor NIK, nama, rekening"><button class="tbtn" type="button" id="rd_go">Tandai</button></div>
      <div class="help" id="rd_msg">Hanya menemukan teks yang bisa dipilih (bukan hasil scan).</div></div>
    <div id="edProps"></div>
    <div class="field" style="margin-top:14px"><label class="l">Kualitas halaman yang disensor</label><select id="rd_dpi"><option value="110">Standar (file kecil)</option><option value="150" selected>Baik</option><option value="220">Tinggi</option></select></div>
    <div class="note">Halaman yang diberi kotak sensor diubah menjadi gambar, sehingga teks di balik kotak benar-benar hilang dan tidak bisa disalin atau dipulihkan. Teks di halaman itu juga tidak bisa dipilih lagi. Halaman lain tidak berubah. Metadata dokumen (judul, penulis) ikut dihapus.</div>`,
  setup(){
    const go=async()=>{const q=$("#rd_q").value;if(!q.trim())return;$("#rd_msg").textContent="Mencari…";
      try{const n=await Editor.findAndMark(q);$("#rd_msg").textContent=n?`${n} tempat ditandai. Periksa hasilnya di halaman.`:"Tidak ditemukan.";}catch(e){$("#rd_msg").textContent=e.message;}};
    $("#rd_go").onclick=go;$("#rd_q").addEventListener("keydown",e=>{if(e.key==="Enter")go();});
  },
  async run(){
    const r=await Editor.saveRedacted(+$("#rd_dpi").value);
    return {name:`${baseName(items[0].file.name)}_disensor.pdf`,blob:pdfBlob(r.bytes),info:`${r.pages} halaman disensor`};
  }
});
