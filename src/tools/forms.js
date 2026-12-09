import {$,PL,baseName,el,fontFor,items,loadPdfLib,openViewer,pdfBlob,progress,setStatus,startTool} from "../lib/common.js";
/* Isi Formulir: fills the fields of an AcroForm PDF with pdf-lib. */
let formFields=[]; // [{name,kind,options,multi}]

function fieldKind(f){
  if(f instanceof PL.PDFTextField) return "text";
  if(f instanceof PL.PDFCheckBox) return "check";
  if(f instanceof PL.PDFRadioGroup) return "radio";
  if(f instanceof PL.PDFDropdown) return "dropdown";
  if(f instanceof PL.PDFOptionList) return "list";
  return null; // buttons, signatures
}
const prettyName=n=>{const s=n.split(".").pop().replace(/[_]+/g," ").replace(/([a-z])([A-Z])/g,"$1 $2").trim();return s||n;};

async function readForm(){
  const d=await loadPdfLib(items[0].bytes);
  let form;try{form=d.getForm();}catch(e){return {d,list:[]};}
  const list=[];
  for(const f of form.getFields()){
    const kind=fieldKind(f);if(!kind) continue;
    const o={name:f.getName(),kind,readOnly:f.isReadOnly()};
    try{
      if(kind==="text"){o.value=f.getText()||"";o.multi=f.isMultiline();o.max=f.getMaxLength();}
      else if(kind==="check") o.value=f.isChecked();
      else if(kind==="radio"){o.options=f.getOptions();o.value=f.getSelected()||"";}
      else if(kind==="dropdown"){o.options=f.getOptions();o.value=(f.getSelected()||[])[0]||"";o.edit=f.isEditable();}
      else if(kind==="list"){o.options=f.getOptions();o.value=f.getSelected()||[];o.multi=f.isMultiselect();}
    }catch(e){continue;}
    list.push(o);
  }
  return {d,list};
}

async function formsWorkspace(box){
  box.innerHTML='<div class="empty">Membaca kolom formulir…</div>';
  let r;try{r=await readForm();}catch(e){box.innerHTML="";setStatus(e.message,true);return;}
  formFields=r.list;
  if(!formFields.length){
    box.innerHTML=`<div class="empty">PDF ini tidak punya kolom isian yang bisa diisi.<br><br>Untuk menulis di atasnya, pakai alat <a href="edit.html">Edit PDF</a>.</div>`;
    $("#go").disabled=true;return;
  }
  $("#go").disabled=false;
  const wrap=el("div",{class:"formlist"});
  wrap.append(el("div",{class:"formhead"},
    el("b",{},`${formFields.length} kolom isian`),
    el("button",{class:"tbtn",type:"button",onclick:previewFilled},"Lihat hasil isian")));
  formFields.forEach((f,i)=>{
    const id="ff"+i;let input;
    if(f.kind==="text"){
      input=f.multi?el("textarea",{id,rows:"3"}):el("input",{id,type:"text"});input.value=f.value;
      if(f.max) input.setAttribute("maxlength",f.max);
    }else if(f.kind==="check"){input=el("input",{id,type:"checkbox"});input.checked=f.value;}
    else if(f.kind==="radio"||f.kind==="dropdown"){
      input=el("select",{id},el("option",{value:""},"— pilih —"),...f.options.map(o=>el("option",{value:o},o)));input.value=f.value;
    }else if(f.kind==="list"){
      input=el("select",{id,size:String(Math.min(5,f.options.length))},...f.options.map(o=>el("option",{value:o},o)));
      if(f.multi) input.multiple=true;[...input.options].forEach(op=>op.selected=f.value.includes(op.value));
    }
    if(f.readOnly){input.disabled=true;}
    const row=el("div",{class:"frow"+(f.kind==="check"?" check":"")},
      el("label",{for:id,title:f.name},prettyName(f.name)+(f.readOnly?" (terkunci)":"")),input);
    wrap.append(row);
  });
  box.replaceChildren(wrap);
}

async function fillDoc(){
  const d=await loadPdfLib(items[0].bytes);const form=d.getForm();
  formFields.forEach((f,i)=>{
    if(f.readOnly) return;
    const inp=document.getElementById("ff"+i);const fld=form.getField(f.name);
    if(f.kind==="text") fld.setText(inp.value||undefined);
    else if(f.kind==="check") inp.checked?fld.check():fld.uncheck();
    else if(f.kind==="radio"){if(inp.value)fld.select(inp.value);else fld.clear();}
    else if(f.kind==="dropdown"){if(inp.value)fld.select(inp.value);else fld.clear();}
    else if(f.kind==="list"){const v=[...inp.selectedOptions].map(o=>o.value);if(v.length)fld.select(v);else fld.clear();}
  });
  // letters outside Western Latin get the Unicode font for the field appearances
  const typed=formFields.map((f,i)=>f.kind==="text"?document.getElementById("ff"+i).value:"").join(" ");
  const font=await fontFor(d,typed,PL.StandardFonts.Helvetica);
  try{
    form.updateFieldAppearances(font);
    if($("#o_flat").checked) form.flatten();
  }catch(e){
    if(/WinAnsi|encode|glyph/i.test(e.message)) throw new Error("Ada huruf yang tidak bisa ditulis (misalnya emoji). Hapus huruf tersebut lalu coba lagi.");
    throw e;
  }
  return d.save();
}
async function previewFilled(){
  try{setStatus("Menyiapkan pratinjau…");const bytes=await fillDoc();setStatus("");openViewer({bytes,name:"Pratinjau isian · "+items[0].file.name});}
  catch(e){setStatus(e.message,true);}
}

startTool({
  accept:"pdf",multiple:false,action:"Simpan isian",
  workspace:formsWorkspace,
  opts:()=>`<div class="help" style="margin-bottom:12px">Isi kolom di sebelah kiri. Klik <b>Lihat hasil isian</b> untuk memeriksa tampilannya di halaman.</div>
   <div class="field"><label style="display:flex;gap:8px;font-size:14px;align-items:flex-start"><input type="checkbox" id="o_flat"> <span>Kunci isian (ratakan)<br><small style="color:var(--muted)">Isian menyatu dengan halaman dan tidak bisa diubah lagi.</small></span></label></div>`,
  async run(){
    progress(.3,"Mengisi formulir…");
    return {name:`${baseName(items[0].file.name)}_terisi.pdf`,blob:pdfBlob(await fillDoc())};
  }});
