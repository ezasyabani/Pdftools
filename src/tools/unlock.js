import {$,PL,baseName,current,items,pdfBlob,pruneUnreachable,startTool} from "../lib/common.js";
startTool({id:"unlock",name:"Buka Kunci PDF",desc:"Hapus password dari PDF milik Anda (Anda perlu tahu password-nya).",
  accept:"pdf",multiple:false,action:"Buka kunci",
  opts:()=>`<div class="field"><label class="l">Password PDF</label><input type="password" id="o_up" autocomplete="current-password"></div>
   <div class="help">Hasilnya berupa PDF tanpa password. Alat ini tidak membobol password yang tidak Anda ketahui.</div>`,
  async run(){
    const pw=$("#o_up").value;
    let src;
    try{src=await PL.PDFDocument.load(items[0].bytes,{password:pw});}
    catch(e){throw new Error(/password/i.test(e.message)||/encrypt/i.test(e.message)?"Password salah.":"File PDF tidak bisa dibaca.");}
    // Save the same document without encryption (keeps bookmarks, forms, links and metadata).
    src.context.trailerInfo.Encrypt=undefined;
    pruneUnreachable(src); // drops the old encryption dictionary and stale cross-reference streams
    return {name:`${baseName(items[0].file.name)}_terbuka.pdf`,blob:pdfBlob(await src.save())};
  }});
