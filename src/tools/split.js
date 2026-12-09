import {$,PL,baseName,copyInfo,items,loadPdfLib,packResults,pages,parseRanges,pdfBlob,progress,rangesToIdx,renderPageGrid,startTool,textToSel} from "../lib/common.js";
startTool({id:"split",name:"Pisah PDF",desc:"Pisahkan halaman menjadi beberapa file, atau ambil halaman tertentu saja.",
  accept:"pdf",multiple:false,pageGrid:true,selInput:"#o_ranges",action:"Pisahkan PDF",
  opts:()=>`
   <div class="field seg">
     <label><input type="radio" name="mode" value="each" checked> <span>Setiap halaman jadi file terpisah</span></label>
     <label><input type="radio" name="mode" value="ranges"> <span>Per rentang (tiap rentang jadi satu file)</span></label>
     <label><input type="radio" name="mode" value="extract"> <span>Ambil halaman tertentu ke satu file</span></label>
   </div>
   <div class="field" id="rangeField"><label class="l" id="rangeLabel">Halaman</label><input type="text" id="o_ranges" placeholder="contoh: 1-3, 4-6, 7">
   <div class="help" id="rangeHelp"></div></div>`,
  selMode(){const m=document.querySelector('input[name=mode]:checked').value;return m==="extract"?"pick":m==="ranges"?"show":"off";},
  setup(){
    const f=()=>{
      const m=document.querySelector('input[name=mode]:checked').value;
      $("#rangeField").classList.toggle("hidden",m==="each");
      $("#rangeLabel").textContent=m==="extract"?"Halaman yang diambil":"Rentang halaman";
      $("#o_ranges").placeholder=m==="extract"?"contoh: 1, 3, 5-7":"contoh: 1-3, 4-6, 7";
      $("#rangeHelp").textContent=m==="extract"?"Klik halaman di sebelah kiri untuk memilih, atau ketik nomornya.":"Pisahkan rentang dengan koma. \"8-\" berarti halaman 8 sampai akhir. Halaman yang tercakup ditandai di sebelah kiri.";
      if(pages.length){textToSel();renderPageGrid();}
    };
    document.querySelectorAll('input[name=mode]').forEach(r=>r.onchange=f);f();
  },
  async run(){
    const src=await loadPdfLib(items[0].bytes);const n=src.getPageCount();
    const mode=document.querySelector('input[name=mode]:checked').value;const b=baseName(items[0].file.name);
    let groups;
    if(mode==="each") groups=src.getPageIndices().map(i=>({idx:[i],label:`hal-${i+1}`}));
    else{
      const r=parseRanges($("#o_ranges").value,n);
      groups=mode==="ranges"?r.map(([a,c])=>({idx:rangesToIdx([[a,c]]),label:a===c?`hal-${a}`:`hal-${a}-${c}`})):[{idx:rangesToIdx(r),label:"terpilih"}];
    }
    const res=[];
    for(let g=0;g<groups.length;g++){
      progress(g/groups.length,`Membuat file ${g+1} dari ${groups.length}…`);
      const out=await PL.PDFDocument.create();copyInfo(src,out);const ps=await out.copyPages(src,groups[g].idx);ps.forEach(p=>out.addPage(p));
      res.push({name:`${b}_${groups[g].label}.pdf`,blob:pdfBlob(await out.save())});
    }
    return packResults(res,`${b}_terpisah.zip`);
  }});
