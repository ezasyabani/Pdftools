/* PDF Lokal — pure helpers (no DOM, no PDF libraries), shared by the app and the unit tests. */
export const fmtSize=b=>b<1024?b+" B":b<1048576?(b/1024).toFixed(0)+" KB":(b/1048576).toFixed(1)+" MB";

export const baseName=n=>n.replace(/\.[^.]+$/,"");

export function parseRanges(str,total){
  // "1-3, 5, 8-" -> [[1,3],[5,5],[8,total]] (1-based, validated)
  const out=[];
  const parts=str.split(/[,;]+/).map(s=>s.trim()).filter(Boolean);
  if(!parts.length) throw new Error("Isi nomor halaman terlebih dahulu.");
  for(const p of parts){
    const m=p.match(/^(\d*)\s*-\s*(\d*)$/);
    let a,b;
    if(m){a=m[1]?+m[1]:1;b=m[2]?+m[2]:total;}
    else if(/^\d+$/.test(p)){a=b=+p;}
    else throw new Error(`Format "${p}" tidak dikenali. Contoh: 1-3, 5, 8-10`);
    if(a<1||b<1||a>total||b>total) throw new Error(`Halaman "${p}" di luar jangkauan (dokumen punya ${total} halaman).`);
    if(a>b)[a,b]=[b,a];
    out.push([a,b]);
  }
  return out;
}

export const rangesToIdx=r=>{const s=[];for(const[a,b]of r)for(let i=a;i<=b;i++)s.push(i-1);return s;};

export const WINANSI_RE=/^[\t\n\r\x20-\x7E\xA0-\xFF€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]*$/;

export function fitsStandardFont(font,text){return WINANSI_RE.test(text||"");}

export const CRC_T=(()=>{const t=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xEDB88320^(c>>>1):c>>>1;t[n]=c>>>0;}return t;})();

export function crc32(u){let c=0xFFFFFFFF;for(let i=0;i<u.length;i++)c=CRC_T[(c^u[i])&255]^(c>>>8);return(c^0xFFFFFFFF)>>>0;}

export async function deflateRaw(u){const st=new Blob([u]).stream().pipeThrough(new CompressionStream("deflate-raw"));return new Uint8Array(await new Response(st).arrayBuffer());}

export async function makeZip(entries){ // [{name, blob}] -> ZIP; text-like files are compressed, PDF/JPG/PNG are stored as-is
  const enc=new TextEncoder();const parts=[];const central=[];let offset=0;
  const d=new Date();const dt=((d.getFullYear()-1980)<<25)|((d.getMonth()+1)<<21)|(d.getDate()<<16)|(d.getHours()<<11)|(d.getMinutes()<<5)|(d.getSeconds()>>1);
  const canDeflate=typeof CompressionStream!=="undefined";
  for(const e of entries){
    const data=new Uint8Array(await e.blob.arrayBuffer());const name=enc.encode(e.name);const crc=crc32(data);
    let body=data,method=0;
    if(canDeflate&&!/\.(pdf|jpe?g|png|zip|gz|webp)$/i.test(e.name)){try{const z=await deflateRaw(data);if(z.length<data.length*0.95){body=z;method=8;}}catch(_){}}
    const h=new DataView(new ArrayBuffer(30));
    h.setUint32(0,0x04034b50,true);h.setUint16(4,20,true);h.setUint16(6,0x0800,true);h.setUint16(8,method,true);
    h.setUint16(10,dt&0xFFFF,true);h.setUint16(12,dt>>>16,true);h.setUint32(14,crc,true);
    h.setUint32(18,body.length,true);h.setUint32(22,data.length,true);h.setUint16(26,name.length,true);h.setUint16(28,0,true);
    parts.push(h.buffer,name,body);
    const c=new DataView(new ArrayBuffer(46));
    c.setUint32(0,0x02014b50,true);c.setUint16(4,20,true);c.setUint16(6,20,true);c.setUint16(8,0x0800,true);c.setUint16(10,method,true);
    c.setUint16(12,dt&0xFFFF,true);c.setUint16(14,dt>>>16,true);c.setUint32(16,crc,true);c.setUint32(20,body.length,true);c.setUint32(24,data.length,true);
    c.setUint16(28,name.length,true);c.setUint32(42,offset,true);
    central.push(c.buffer,name);
    offset+=30+name.length+body.length;
  }
  const cdSize=central.reduce((s,p)=>s+(p.byteLength??p.length),0);
  const end=new DataView(new ArrayBuffer(22));
  end.setUint32(0,0x06054b50,true);end.setUint16(8,entries.length,true);end.setUint16(10,entries.length,true);end.setUint32(12,cdSize,true);end.setUint32(16,offset,true);
  return new Blob([...parts,...central,end.buffer],{type:"application/zip"});
}

export function uniqueNames(entries){const seen={};for(const e of entries){let n=e.name,i=1;while(seen[n]){const m=e.name.match(/^(.*?)(\.[^.]+)?$/);n=`${m[1]} (${++i})${m[2]||""}`;}seen[n]=1;e.name=n;}return entries;}

export function jpegOrientation(u){
  if(u[0]!==0xFF||u[1]!==0xD8) return 1;
  let i=2;
  while(i<u.length-4){
    if(u[i]!==0xFF) return 1;
    const m=u[i+1],len=(u[i+2]<<8)|u[i+3];
    if(m===0xE1&&u[i+4]===0x45&&u[i+5]===0x78&&u[i+6]===0x69&&u[i+7]===0x66){
      const t=i+10;const le=u[t]===0x49;
      const r16=o=>le?u[o]|(u[o+1]<<8):(u[o]<<8)|u[o+1];
      const r32=o=>le?(u[o]|(u[o+1]<<8)|(u[o+2]<<16)|(u[o+3]<<24))>>>0:((u[o]<<24)|(u[o+1]<<16)|(u[o+2]<<8)|u[o+3])>>>0;
      const ifd=t+r32(t+4);const n=r16(ifd);
      for(let k=0;k<n;k++){const e=ifd+2+k*12;if(r16(e)===0x0112)return r16(e+8);}
      return 1;
    }
    if(m===0xDA) return 1;
    i+=2+len;
  }
  return 1;
}

export function diffWords(a,b,maxD=2500){
  let p=0;while(p<a.length&&p<b.length&&a[p]===b[p])p++;
  let s=0;while(s<a.length-p&&s<b.length-p&&a[a.length-1-s]===b[b.length-1-s])s++;
  const A=a.slice(p,a.length-s),B=b.slice(p,b.length-s);
  const head=a.slice(0,p).map(w=>[" ",w]),tail=a.slice(a.length-s).map(w=>[" ",w]);
  const mid=myers(A,B,maxD)||[...A.map(w=>["-",w]),...B.map(w=>["+",w])]; // too different: show as replaced
  return [...head,...mid,...tail];
}

export function myers(A,B,maxD){
  const n=A.length,m=B.length;if(!n)return B.map(w=>["+",w]);if(!m)return A.map(w=>["-",w]);
  const max=n+m,off=max+1;const v=new Int32Array(2*max+3);const trace=[];
  for(let d=0;d<=Math.min(max,maxD);d++){
    trace.push(v.slice(off-d-1,off+d+2)); // state before step d, for k in [-d-1, d+1]
    for(let k=-d;k<=d;k+=2){
      let x=(k===-d||(k!==d&&v[off+k-1]<v[off+k+1]))?v[off+k+1]:v[off+k-1]+1;let y=x-k;
      while(x<n&&y<m&&A[x]===B[y]){x++;y++;}
      v[off+k]=x;
      if(x>=n&&y>=m){ // walk back through the trace
        const ops=[];let cx=n,cy=m;
        for(let dd=d;dd>=0;dd--){
          const t=trace[dd],get=kk=>t[kk+dd+1],kk=cx-cy;
          const pk=(kk===-dd||(kk!==dd&&get(kk-1)<get(kk+1)))?kk+1:kk-1;
          const px=get(pk),py=px-pk;
          while(cx>px&&cy>py){ops.push([" ",A[cx-1]]);cx--;cy--;}
          if(dd>0){if(cx===px)ops.push(["+",B[cy-1]]);else ops.push(["-",A[cx-1]]);}
          cx=px;cy=py;
        }
        return ops.reverse();
      }
    }
  }
  return null;
}

export function wordsToText(words){
  const lines=[];let cur=null,lastBottom=null,lastH=0;
  for(const wd of words){
    const t=(wd.text||"").trim();if(!t) continue;
    if(!cur||(wd.flags&1)){
      if(cur) lines.push(cur.join(" "));
      if(lastBottom!==null&&wd.rect.top-lastBottom>lastH*0.9) lines.push("");
      cur=[];
    }
    cur.push(t);lastBottom=wd.rect.bottom;lastH=wd.rect.bottom-wd.rect.top;
  }
  if(cur) lines.push(cur.join(" "));
  return lines.join("\n");
}

export function winAnsiText(t){return t.replace(/[‘’]/g,"'").replace(/[“”]/g,'"').replace(/[–—]/g,"-").replace(/[^\x20-\x7E -ÿ€]/g,"");}

export function linesToText(lines,md,median){
  const out=[];let para=[];
  const flush=()=>{if(!para.length)return;
    if(md){let s="";for(const l of para){if(s.endsWith("-")&&/^[a-z]/.test(l))s=s.slice(0,-1)+l;else s+=(s?" ":"")+l;}out.push(s);}
    else out.push(para.join("\n"));
    para=[];};
  for(let i=0;i<lines.length;i++){
    const l=lines[i],prev=lines[i-1];
    const gap=prev?prev.y-l.y:0;
    const big=l.size>=median*1.75,mid=l.size>=median*1.18;
    if(md&&(big||mid)&&l.text.length<140){flush();out.push((big?"# ":"## ")+l.text);continue;}
    if(prev&&(gap>Math.max(l.size,prev.size)*1.75||gap<-2)) flush();
    let t=l.text;
    if(md&&/^[•●▪◦·\-–]\s*/.test(t)){flush();out.push("- "+t.replace(/^[•●▪◦·\-–]\s*/,""));continue;}
    if(md&&/^\d{1,3}[.)]\s+/.test(t)){flush();out.push(t.replace(/^(\d{1,3})[.)]\s+/,"$1. "));continue;}
    para.push(t);
  }
  flush();
  if(!md) return out.join("\n\n");
  const isItem=t=>/^(- |\d{1,3}\. )/.test(t);
  return out.reduce((acc,t,k)=>acc+(k?(isItem(t)&&isItem(out[k-1])?"\n":"\n\n"):"")+t,"");
}


export function unpredictPng(data,w,ch){ // undo PNG row filters (Predictor >= 10): each row = 1 filter byte + w*ch bytes
  const row=w*ch,rows=Math.floor(data.length/(row+1)),out=new Uint8Array(row*rows);let prev=new Uint8Array(row);
  for(let y=0;y<rows;y++){
    let i=y*(row+1);const f=data[i++];const cur=out.subarray(y*row,(y+1)*row);
    for(let x=0;x<row;x++){
      const a=x>=ch?cur[x-ch]:0,b=prev[x],c=x>=ch?prev[x-ch]:0;let v=data[i++];
      if(f===1)v+=a;else if(f===2)v+=b;else if(f===3)v+=(a+b)>>1;
      else if(f===4){const p=a+b-c,pa=Math.abs(p-a),pb=Math.abs(p-b),pc=Math.abs(p-c);v+=(pa<=pb&&pa<=pc)?a:(pb<=pc?b:c);}
      cur[x]=v&255;
    }
    prev=cur;
  }
  return out;
}

export function numberText(i,count,o){ // i = 0-based page index, count = page count
  if(o.skip&&i===0) return null;
  const total=count-(o.skip?1:0)+o.start-1;
  return o.fmt.replace("{n}",i-(o.skip?1:0)+o.start).replace("{t}",total);
}

// visual point (origin bottom-left of the page as displayed) -> PDF user space.
// box = {W,H,x0,y0,r}: visible box size/offset and /Rotate (0, 90, 180, 270)
export function mapVisual(box,vx,vy){
  const {W,H,r,x0=0,y0=0}=box;let x,y;
  if(r===90){x=W-vy;y=vx;}else if(r===180){x=W-vx;y=H-vy;}else if(r===270){x=vy;y=H-vx;}else{x=vx;y=vy;}
  return {x:x+x0,y:y+y0};
}
