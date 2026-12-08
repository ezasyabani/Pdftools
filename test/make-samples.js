const {PDFDocument,StandardFonts,degrees}=require('@cantoo/pdf-lib');const fs=require('fs');
fs.mkdirSync(require('path').join(__dirname,'samples'),{recursive:true});
(async()=>{for(const [name,n,rot] of [['a.pdf',3,0],['b.pdf',5,0],['r.pdf',2,90]]){const d=await PDFDocument.create();const f=await d.embedFont(StandardFonts.Helvetica);
for(let i=1;i<=n;i++){const p=d.addPage([595,842]);p.drawText(`${name} page ${i}`,{x:60,y:760,size:28,font:f});p.drawRectangle({x:60,y:300,width:300,height:300,borderWidth:3});if(rot)p.setRotation(degrees(rot));}
fs.writeFileSync(require('path').join(__dirname,'samples')+'/'+name,await d.save());}
const l=await PDFDocument.load(fs.readFileSync(require('path').join(__dirname,'samples','a.pdf')));l.encrypt({userPassword:'rahasia',ownerPassword:'rahasia'});fs.writeFileSync(require('path').join(__dirname,'samples','locked.pdf'),await l.save());})();
