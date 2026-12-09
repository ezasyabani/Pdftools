import {$,baseName,items,loadPdfLib,packResults,pdfBlob,progress,startTool} from "../lib/common.js";
startTool({id:"protect",name:"Kunci PDF",desc:"Lindungi PDF dengan password (enkripsi AES-256).",
  accept:"pdf",multiple:true,action:"Kunci PDF",
  opts:()=>`<div class="field"><label class="l">Password</label><input type="password" id="o_p1" autocomplete="new-password"></div>
   <div class="field"><label class="l">Ulangi password</label><input type="password" id="o_p2" autocomplete="new-password"></div>
   <div class="note">Simpan password Anda baik-baik. Tanpa password, file yang terkunci tidak bisa dibuka lagi.</div>`,
  async run(){
    const p1=$("#o_p1").value,p2=$("#o_p2").value;
    if(!p1) throw new Error("Isi password terlebih dahulu.");if(p1!==p2) throw new Error("Kedua password tidak sama.");
    const res=[];
    for(let f=0;f<items.length;f++){
      progress(f/items.length,`Mengunci ${items[f].file.name}…`);
      const d=await loadPdfLib(items[f].bytes);d.encrypt({userPassword:p1,ownerPassword:p1});
      res.push({name:`${baseName(items[f].file.name)}_terkunci.pdf`,blob:pdfBlob(await d.save()),password:p1});
    }
    return packResults(res,"pdf_terkunci.zip");
  }});
