"use strict";
startTool({id:"compress",name:"Kompres PDF",desc:"Perkecil ukuran file PDF, cocok untuk hasil scan dan dokumen penuh gambar.",
  accept:"pdf",multiple:true,action:"Kompres PDF",
  opts:()=>`<div class="field seg">
    <label><input type="radio" name="lvl" value="low"> <span><b>Ringan</b><br><small>Kualitas tinggi, pengecilan sedikit</small></span></label>
    <label><input type="radio" name="lvl" value="mid" checked> <span><b>Sedang</b><br><small>Seimbang (disarankan)</small></span></label>
    <label><input type="radio" name="lvl" value="high"> <span><b>Kuat</b><br><small>File paling kecil, kualitas turun</small></span></label></div>
    <div class="note">Halaman diubah menjadi gambar, jadi teks di hasilnya tidak bisa dipilih atau dicari lagi. Paling efektif untuk hasil scan. Kalau hasilnya justru lebih besar, file asli yang dipakai. Periksa ketajamannya di pratinjau hasil sebelum mengunduh.</div>`,
  async run(){
    const L={low:[2,.75],mid:[1.5,.6],high:[1.1,.42]}[document.querySelector('input[name=lvl]:checked').value];
    const res=[];let before=0,after=0;
    for(let f=0;f<items.length;f++){
      const doc=await loadPdfJs(items[f].bytes);const out=await PL.PDFDocument.create();
      for(let i=1;i<=doc.numPages;i++){
        progress(((f+(i-1)/doc.numPages)/items.length),`${items[f].file.name}: halaman ${i}/${doc.numPages}`);
        const r=await renderPage(doc,i,L[0]);
        const jpg=await out.embedJpg(new Uint8Array(await (await canvasBlob(r.canvas,"image/jpeg",L[1])).arrayBuffer()));
        out.addPage([r.width,r.height]).drawImage(jpg,{x:0,y:0,width:r.width,height:r.height});
        r.canvas.width=r.canvas.height=0;
      }
      doc.destroy();
      let bytes=await out.save();
      if(bytes.length>=items[f].bytes.length) bytes=items[f].bytes;
      before+=items[f].bytes.length;after+=bytes.length;
      res.push({name:`${baseName(items[f].file.name)}_kompres.pdf`,blob:pdfBlob(bytes)});
    }
    const r=await packResults(res,"pdf_kompres.zip");
    r.info=`Ukuran: ${fmtSize(before)} → ${fmtSize(after)} (${before?Math.round((1-after/before)*100):0}% lebih kecil)`;
    return r;
  }});
