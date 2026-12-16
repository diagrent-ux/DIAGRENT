import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import JSZip from "npm:jszip@3.10.1";

const corsHeaders = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (data: unknown, status=200) => new Response(JSON.stringify(data), {status, headers:{...corsHeaders,"Content-Type":"application/json"}});
const env = (name:string) => { const v=Deno.env.get(name); if(!v) throw new Error("Missing "+name); return v; };
const b64 = (bytes: Uint8Array) => { let s=""; for(let i=0;i<bytes.length;i+=0x8000) s+=String.fromCharCode(...bytes.subarray(i,i+0x8000)); return btoa(s); };

async function listFiles(db:any,bucket:string,path=""):Promise<string[]> {
  const found:string[]=[]; let offset=0;
  while(true){
    const {data,error}=await db.storage.from(bucket).list(path,{limit:100,offset,sortBy:{column:"name",order:"asc"}});
    if(error) throw new Error("Storage list "+bucket+": "+error.message);
    const items=data??[];
    for(const item of items){
      const full=path?path+"/"+item.name:item.name;
      if(item.id===null) found.push(...await listFiles(db,bucket,full));
      else found.push(full);
    }
    if(items.length<100) break; offset+=100;
  }
  return found;
}

Deno.serve(async(req)=>{
  if(req.method==="OPTIONS") return new Response("ok",{headers:corsHeaders});
  if(req.method!=="POST") return json({error:"Method not allowed"},405);
  try{
    // Cron invokes at 06:00 and 07:00 UTC; proceed only at 08:00 Europe/Warsaw.
    const localParts = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Warsaw", weekday: "short", hour: "2-digit", hourCycle: "h23" }).formatToParts(new Date());
    const local = Object.fromEntries(localParts.map((part) => [part.type, part.value]));
    if (local.weekday !== "Sun" || local.hour !== "08") return json({ success: true, skipped: true, reason: "Not 08:00 Europe/Warsaw" });
    const auth=req.headers.get("authorization")??"";
    if(auth!=="Bearer "+env("DIAGRENT_BACKUP_SECRET")) return json({error:"Unauthorized"},401);
    const db=createClient(env("SUPABASE_URL"),env("SUPABASE_SERVICE_ROLE_KEY"),{auth:{persistSession:false}});
    const tables=["products","services","rental_inquiries","service_inquiries","availability_blocks"];
    const backup:any={application:"DIAGRENT",format_version:1,created_at:new Date().toISOString(),tables:{}};
    for(const table of tables){
      const rows:any[]=[]; let from=0;
      while(true){
        const {data,error}=await db.from(table).select("*").range(from,from+999);
        if(error) throw new Error("Database export "+table+": "+error.message);
        rows.push(...(data??[])); if(!data||data.length<1000) break; from+=1000;
      }
      backup.tables[table]=rows;
    }
    const jsonBytes=new TextEncoder().encode(JSON.stringify(backup,null,2));
    const zip=new JSZip(); let fileCount=0; let totalBytes=0;
    for(const bucket of ["product-images","service-attachments"]){
      const paths=await listFiles(db,bucket);
      for(const path of paths){
        const {data,error}=await db.storage.from(bucket).download(path);
        if(error||!data) throw new Error("Storage download "+bucket+"/"+path+": "+(error?.message??"empty file"));
        const bytes=new Uint8Array(await data.arrayBuffer()); totalBytes+=bytes.length;
        if(totalBytes>18*1024*1024) throw new Error("Storage archive exceeds safe Gmail attachment limit (18 MB). No email was sent.");
        zip.file(bucket+"/"+path,bytes); fileCount++;
      }
    }
    const zipBytes=await zip.generateAsync({type:"uint8array",compression:"DEFLATE",compressionOptions:{level:4}});
    if(jsonBytes.length+zipBytes.length>18*1024*1024) throw new Error("Combined backup exceeds safe Gmail attachment limit (18 MB). No email was sent.");
    const attachments=[
      {name:"diagrent-backup.json",mimeType:"application/json",base64:b64(jsonBytes)},
      {name:"diagrent-storage.zip",mimeType:"application/zip",base64:b64(zipBytes)}
    ];
    const endpoint=env("GOOGLE_APPS_SCRIPT_URL");
    const mailSecret=env("DIAGRENT_MAIL_SECRET");
    const response=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({
      secret:mailSecret,to:"diagrent@gmail.com",subject:"DIAGRENT – automatyczna kopia zapasowa",
      html:`<h2>Kopia zapasowa DIAGRENT</h2><p>Automatyczna kopia została przygotowana ${new Date().toLocaleString("pl-PL",{timeZone:"Europe/Warsaw"})}.</p><ul><li>Dane JSON: ${jsonBytes.length} bajtów</li><li>Archiwum Storage: ${fileCount} plików, ${zipBytes.length} bajtów</li></ul><p>Przechowuj tę wiadomość i załączniki w bezpiecznym miejscu.</p>`,
      attachments
    }),redirect:"follow"});
    if(!response.ok) throw new Error("Mailer HTTP "+response.status);
    const result=await response.json(); if(result?.success!==true) throw new Error("Mailer rejected backup email");
    return json({success:true,records:Object.values(backup.tables).reduce((n:any,rows:any)=>n+rows.length,0),storage_files:fileCount,json_bytes:jsonBytes.length,zip_bytes:zipBytes.length});
  }catch(e){console.error("scheduled-backup",e);return json({error:e instanceof Error?e.message:"Backup failed"},500);}
});
