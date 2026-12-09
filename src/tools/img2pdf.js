import {$,PL,baseName,embedImage,items,pdfBlob,progress,startTool} from "../lib/common.js";
startTool({id:"img2pdf",name:"Gambar ke PDF",desc:"Ubah foto JPG, PNG, dan lainnya menjadi satu file PDF.",
  accept:"image",multiple:true,reorder:true,action:"Buat PDF",
  opts:()=>`<div class="field"><label class="l">Ukuran halaman</label><select id="o_size">
     <option value="fit">Sesuai ukuran gambar</option><option value="a4" selected>A4</option><option value="letter">Letter</option><option value="f4">F4 / Folio</option></select></div>
   <div class="field"><label class="l">Orientasi</label><select id="o_orient"><option value="auto">Otomatis</option><option value="p">Potret</option><option value="l">Lanskap</option></select></div>
   <div class="field"><label class="l">Margin</label><select id="o_margin"><option value="0">Tanpa margin</option><option value="20" selected>Kecil</option><option value="50">Besar</option></select></div>
   <div class="field"><label class="l">Ukuran gambar</label><select id="o_shrink"><option value="0">Asli (file besar)</option><option value="2000" selected>Perkecil, kualitas baik (disarankan)</option><option value="1400">Perkecil lagi (file kecil)</option></select>
   <div class="help">Foto dari HP biasanya jauh lebih besar dari yang dibutuhkan untuk dicetak atau dikirim.</div></div>
   <div class="help">Seret kartu (di HP: tekan lama lalu geser) atau pakai tombol ◀ ▶ untuk mengubah urutan.</div>`,
  async run(){
    const SZ={a4:[595.28,841.89],letter:[612,792],f4:[609.45,935.43]};
    const size=$("#o_size").value,orient=$("#o_orient").value,mg=+$("#o_margin").value,maxPx=+$("#o_shrink").value;
    const out=await PL.PDFDocument.create();
    for(let i=0;i<items.length;i++){
      progress(i/items.length,`Menambahkan ${items[i].file.name}…`);
      const {img,w,h}=await embedImage(out,items[i],maxPx);
      let pw,ph;
      if(size==="fit"){pw=w+2*mg;ph=h+2*mg;}
      else{[pw,ph]=SZ[size];const land=orient==="l"||(orient==="auto"&&w>h);if(land)[pw,ph]=[ph,pw];}
      const s=Math.min((pw-2*mg)/w,(ph-2*mg)/h,size==="fit"?1:Infinity);
      const dw=w*s,dh=h*s;
      out.addPage([pw,ph]).drawImage(img,{x:(pw-dw)/2,y:(ph-dh)/2,width:dw,height:dh});
    }
    return {name:items.length===1?`${baseName(items[0].file.name)}.pdf`:"gambar.pdf",blob:pdfBlob(await out.save())};
  }});
