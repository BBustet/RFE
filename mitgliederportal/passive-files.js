/* Local file conversion. No data leaves this browser except approved portal API writes. */
(()=>{
 const encode=s=>new TextEncoder().encode(s), xml=s=>String(s??"").replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;"}[c]));
 const parse=s=>{const d=new DOMParser().parseFromString(s,"application/xml");if(d.getElementsByTagName("parsererror").length||d.doctype)throw Error("Ungültige Excel-Datei.");return d};
 const all=(d,name)=>Array.from(d.getElementsByTagNameNS("*",name));
 const col=n=>{let s="";for(n++;n;n=Math.floor((n-1)/26))s=String.fromCharCode(65+(n-1)%26)+s;return s};
 const colIndex=s=>{let n=0;for(const c of s)n=n*26+c.charCodeAt(0)-64;return n-1};
 const root="http://schemas.openxmlformats.org/spreadsheetml/2006/main";
 const rel="http://schemas.openxmlformats.org/officeDocument/2006/relationships";
 const pkg="http://schemas.openxmlformats.org/package/2006/relationships";
 const decl='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
 const crcTable=Uint32Array.from({length:256},(_,i)=>{for(let k=0;k<8;k++)i=(i&1)?(0xedb88320^(i>>>1)):(i>>>1);return i>>>0});
 function crc32(bytes){let x=0xffffffff;for(const b of bytes)x=crcTable[(x^b)&255]^(x>>>8);return (x^0xffffffff)>>>0}
 function openZip(buf){
  const v=new DataView(buf),bytes=new Uint8Array(buf);if(buf.byteLength<22||buf.byteLength>8*1024*1024)throw Error("Excel-Dateien dürfen maximal 8 MB groß sein.");
  let e=-1;for(let i=buf.byteLength-22;i>=Math.max(0,buf.byteLength-65557);i--)if(v.getUint32(i,true)===0x06054b50&&i+22+v.getUint16(i+20,true)===buf.byteLength){e=i;break}
  if(e<0||v.getUint16(e+4,true)!==0||v.getUint16(e+6,true)!==0)throw Error("Keine unterstützte XLSX-Datei.");
  const n=v.getUint16(e+10,true);let offset=v.getUint32(e+16,true),total=0;const start=offset,entries=new Map();
  if(n>256||offset>=e||v.getUint16(e+8,true)!==n)throw Error("Excel-Datei ist zu komplex.");
  for(let i=0;i<n;i++){
   if(offset+46>e||v.getUint32(offset,true)!==0x02014b50)throw Error("Beschädigte Excel-Datei.");
   const size=v.getUint32(offset+24,true),compressed=v.getUint32(offset+20,true),method=v.getUint16(offset+10,true),crc=v.getUint32(offset+16,true),local=v.getUint32(offset+42,true),nl=v.getUint16(offset+28,true),extra=v.getUint16(offset+30,true),comment=v.getUint16(offset+32,true);
   total+=size;if(size>16*1024*1024||total>32*1024*1024)throw Error("Excel-Datei enthält zu viele Daten.");if(v.getUint16(offset+8,true)&1)throw Error("Passwortgeschützte Dateien werden nicht unterstützt.");
   if(offset+46+nl+extra+comment>e||local+30>start||v.getUint32(local,true)!==0x04034b50)throw Error("Beschädigte Excel-Datei.");
   const name=new TextDecoder().decode(bytes.subarray(offset+46,offset+46+nl)),at=local+30+v.getUint16(local+26,true)+v.getUint16(local+28,true);
   if(entries.has(name)||at+compressed>start||![0,8].includes(method))throw Error("Nicht unterstützte Excel-Datei.");
   entries.set(name,{size,compressed,method,crc,at});offset+=46+nl+extra+comment
  }
  if(offset!==e)throw Error("Nicht unterstützte Excel-Datei.");
  return {has:name=>entries.has(name),async text(name){
   const f=entries.get(name);if(!f)throw Error("Excel-Datei ist unvollständig.");
   let result;if(f.method===0){result=bytes.subarray(f.at,f.at+f.compressed)}else{
    if(typeof DecompressionStream==="undefined")throw Error("Bitte einen aktuellen Browser für den Excel-Import verwenden.");
    const reader=new Blob([bytes.subarray(f.at,f.at+f.compressed)]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();let count=0;const parts=[];
    try{while(true){const {value,done}=await reader.read();if(done)break;count+=value.byteLength;if(count>f.size)throw Error("Ungültige Excel-Komprimierung.");parts.push(value)}}finally{await reader.cancel().catch(()=>{})}
    result=new Uint8Array(count);let p=0;for(const part of parts){result.set(part,p);p+=part.length}
   }
   if(result.length!==f.size||crc32(result)!==f.crc)throw Error("Beschädigte Excel-Datei.");return new TextDecoder().decode(result)
  }}
 }
 function makeZip(files){
  const parts=[],central=[];let offset=0,centralSize=0;for(const [name,value] of files){const n=encode(name),b=encode(value),crc=crc32(b);const local=new Uint8Array(30+n.length),v=new DataView(local.buffer);v.setUint32(0,0x04034b50,true);v.setUint16(4,20,true);v.setUint32(14,crc,true);v.setUint32(18,b.length,true);v.setUint32(22,b.length,true);v.setUint16(26,n.length,true);local.set(n,30);
   const c=new Uint8Array(46+n.length),cv=new DataView(c.buffer);cv.setUint32(0,0x02014b50,true);cv.setUint16(4,20,true);cv.setUint16(6,20,true);cv.setUint32(16,crc,true);cv.setUint32(20,b.length,true);cv.setUint32(24,b.length,true);cv.setUint16(28,n.length,true);cv.setUint32(42,offset,true);c.set(n,46);
   parts.push(local,b);central.push(c);offset+=local.length+b.length;centralSize+=c.length
  }
  const end=new Uint8Array(22),ev=new DataView(end.buffer);ev.setUint32(0,0x06054b50,true);ev.setUint16(8,files.size,true);ev.setUint16(10,files.size,true);ev.setUint32(12,centralSize,true);ev.setUint32(16,offset,true);
  return new Blob([...parts,...central,end],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"})
 }
 async function readXlsx(file){
  if(!/\.xlsx$/i.test(file.name))throw Error("Bitte eine .xlsx-Datei auswählen.");
  if(file.size>8*1024*1024)throw Error("Die Datei ist größer als 8 MB.");
  const bytes=await file.arrayBuffer(),zip=openZip(bytes);
  const get=async path=>parse(await zip.text(path));
  const book=await get("xl/workbook.xml"),rels=await get("xl/_rels/workbook.xml.rels");
  const targets=new Map(all(rels,"Relationship").filter(r=>r.getAttribute("TargetMode")!=="External").map(r=>[r.getAttribute("Id"),r.getAttribute("Target")]));
  const shared=zip.has("xl/sharedStrings.xml")?all(await get("xl/sharedStrings.xml"),"si").map(si=>all(si,"t").map(x=>x.textContent).join("")):[];
  const date1904=all(book,"workbookPr")[0]?.getAttribute("date1904")==="1"||all(book,"workbookPr")[0]?.getAttribute("date1904")==="true";
  const sheets=[];for(const s of all(book,"sheet").slice(0,40)){
   const raw=targets.get(s.getAttributeNS(rel,"id")||s.getAttribute("r:id"));if(!raw)continue;
   const path=raw.startsWith("/")?raw.slice(1):"xl/"+raw;
   if(!/^xl\/worksheets\/[a-zA-Z0-9_.-]+\.xml$/.test(path))continue;
   sheets.push({name:s.getAttribute("name")||"Tabelle",path});
  }
  if(!sheets.length)throw Error("Keine Tabellenblätter gefunden.");
  return {sheets,date1904,async rows(i){
   const doc=await get(sheets[i].path),rows=[];let cells=0;
   for(const r of all(doc,"row")){
    const ri=Number(r.getAttribute("r"))-1;if(!Number.isInteger(ri)||ri<0||ri>=5000)throw Error("Maximal 5.000 Excel-Zeilen pro Import.");
    const row=[];for(const c of all(r,"c")){
     const m=/^([A-Z]+)\d+$/.exec(c.getAttribute("r")||"");if(!m)continue;const ci=colIndex(m[1]);if(ci<0||ci>=128||++cells>100000)throw Error("Zu viele Excel-Spalten oder Zellen.");
     const t=c.getAttribute("t"),v=all(c,"v")[0]?.textContent??"";let val;
     // Never execute formulas. A stored cached result is usable; an uncached formula is invalid.
     if(all(c,"f").length&&!v&&t!=="inlineStr"){val={invalid:true}}
     else if(t==="s")val=shared[Number(v)]??"";
     else if(t==="inlineStr")val=all(c,"t").map(x=>x.textContent).join("");
     else if(t==="e")val={invalid:true};
     else if(t==="b")val=v==="1"?"Ja":"Nein";
     else if(!t||t==="n")val=v!==""&&Number.isFinite(Number(v))?Number(v):v;
     else val=v;
     row[ci]=val;
    }rows[ri]=row;
   }return Array.from(rows,x=>x||[])
  }}
 }
 async function xlsx(sheets){
  const zip=new Map(),ns="http://schemas.openxmlformats.org/package/2006/content-types";
  zip.set("[Content_Types].xml",decl+'<Types xmlns="'+ns+'"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'+sheets.map((_,i)=>'<Override PartName="/xl/worksheets/sheet'+(i+1)+'.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join("")+'</Types>');
  zip.set("_rels/.rels",decl+'<Relationships xmlns="'+pkg+'"><Relationship Id="rId1" Type="'+rel+'/officeDocument" Target="xl/workbook.xml"/></Relationships>');
  zip.set("xl/workbook.xml",decl+'<workbook xmlns="'+root+'" xmlns:r="'+rel+'"><sheets>'+sheets.map((s,i)=>'<sheet name="'+xml(s.name.slice(0,31))+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>').join("")+'</sheets></workbook>');
  zip.set("xl/_rels/workbook.xml.rels",decl+'<Relationships xmlns="'+pkg+'">'+sheets.map((_,i)=>'<Relationship Id="rId'+(i+1)+'" Type="'+rel+'/worksheet" Target="worksheets/sheet'+(i+1)+'.xml"/>').join("")+'</Relationships>');
  for(const [i,s] of sheets.entries()){
   const rows=s.rows.map((r,j)=>'<row r="'+(j+1)+'">'+r.map((v,k)=>{if(v===null||v===undefined||v==="")return "";const ref=col(k)+(j+1);return typeof v==="number"&&Number.isFinite(v)?'<c r="'+ref+'"><v>'+v+'</v></c>':'<c r="'+ref+'" t="inlineStr"><is><t xml:space="preserve">'+xml(v)+'</t></is></c>'}).join("")+'</row>').join("");
   const widths=s.rows[0].map((h,k)=>'<col min="'+(k+1)+'" max="'+(k+1)+'" width="'+Math.min(50,Math.max(12,String(h).length+2))+'" customWidth="1"/>').join("");
   zip.set("xl/worksheets/sheet"+(i+1)+".xml",decl+'<worksheet xmlns="'+root+'"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>'+widths+'</cols><sheetData>'+rows+'</sheetData><autoFilter ref="A1:'+col(s.rows[0].length-1)+Math.max(1,s.rows.length)+'"/></worksheet>');
  }
  return makeZip(zip)
 }
 // A compact multipage PDF with WinAnsi encoding (German accents, €, and normal Latin characters).
 const cp1252={"€":128,"‚":130,"„":132,"…":133,"–":150,"—":151,"’":146,"“":147,"”":148,"™":153,"Œ":140,"œ":156,"Š":138,"š":154,"Ž":142,"ž":158,"Ÿ":159};
 function hex(s){return Array.from(String(s).normalize("NFC"),c=>{const v=c.codePointAt(0);return (cp1252[c]??(v>=32&&v<=255?v:63)).toString(16).padStart(2,"0")}).join("")}
 function pdf(title,blocks){const pages=[];let stream="",y=0;const line=(x,y,size,s)=>"BT /F1 "+size+" Tf "+x+" "+y+" Td <"+hex(s)+"> Tj ET\n";
  const newPage=()=>{if(stream)pages.push(stream);stream="0.03 0.18 0.31 rg\n"+line(40,800,20,title)+line(40,780,9,"Rhythmikfanfaren Eller · Vertraulich · Seite "+(pages.length+1))+"0.12 0.12 0.12 rg\n";y=750};
  const wrap=(s,max=94)=>{const a=[];for(const para of String(s).split(/\r?\n/)){let b=para;while(b.length>max){let cut=b.lastIndexOf(" ",max);if(cut<20)cut=max;a.push(b.slice(0,cut));b=b.slice(cut).trimStart()}a.push(b)}return a};
  newPage();for(const block of blocks){const rows=block.lines.flatMap(s=>wrap(s));if(y<60+Math.min(rows.length,5)*14+30)newPage();stream+=line(40,y,12,block.title);y-=19;for(const row of rows){if(y<45){newPage();stream+=line(40,y,11,block.title+" (Fortsetzung)");y-=19}stream+=line(42,y,9,row);y-=14}y-=12}pages.push(stream);
  const objs=["<< /Type /Catalog /Pages 2 0 R >>","", "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>"];const kids=[];
  for(const st of pages){const pn=objs.length+1; kids.push(pn+" 0 R");objs.push("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents "+(pn+1)+" 0 R >>","<< /Length "+st.length+" >>\nstream\n"+st+"endstream")}
  objs[1]="<< /Type /Pages /Kids ["+kids.join(" ")+"] /Count "+pages.length+" >>";let out="%PDF-1.4\n",offsets=[0];for(const [i,o] of objs.entries()){offsets.push(out.length);out+=(i+1)+" 0 obj\n"+o+"\nendobj\n"}const xx=out.length;out+="xref\n0 "+offsets.length+"\n0000000000 65535 f \n"+offsets.slice(1).map(x=>String(x).padStart(10,"0")+" 00000 n \n").join("")+"trailer\n<< /Size "+offsets.length+" /Root 1 0 R >>\nstartxref\n"+xx+"\n%%EOF\n";return new Blob([encode(out)],{type:"application/pdf"})
 }
 function download(blob,name){const url=globalThis.URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=name;a.click();setTimeout(()=>globalThis.URL.revokeObjectURL(url),5000)}
 window.rfePassiveFiles={readXlsx,xlsx,pdf,download}
})();
