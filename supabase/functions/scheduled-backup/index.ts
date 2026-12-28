import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import JSZip from "npm:jszip@3.10.1";
import { sendEmail, type EmailAttachment } from "../_shared/http.ts";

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
    const auth=req.headers.get("authorization")??"";
    if(auth!=="Bearer "+env("DIAGRENT_BACKUP_SECRET")) return json({error:"Unauthorized"},401);
    const requestBody = await req.json().catch(() => ({}));
    const manual = requestBody?.manual === true;
    // Scheduled runs proceed only at 08:00 Europe/Warsaw. An authenticated manual
    // invocation may bypass this time gate without changing the cron schedule.
    if (!manual) {
      const localParts = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Warsaw", weekday: "short", hour: "2-digit", hourCycle: "h23" }).formatToParts(new Date());
      const local = Object.fromEntries(localParts.map((part) => [part.type, part.value]));
      if (local.weekday !== "Sun" || local.hour !== "08") return json({ success: true, skipped: true, reason: "Not 08:00 Europe/Warsaw" });
    }
    const db=createClient(env("SUPABASE_URL"),env("SUPABASE_SERVICE_ROLE_KEY"),{auth:{persistSession:false}});
    // Snapshot every public application table, including transient state and security metadata.
    // Authentication credentials remain in auth.users and are not exported by this function.
    const tables=[
      "admin_mfa_recovery_attempts","admin_mfa_recovery_codes","availability_blocks","dn_records",
      "gdpr_requests","global_rental_time_blocks","lessor_settings","pickup_locations","product_categories",
      "products","profiles","rental_contracts","rental_coupon_redemptions","rental_coupons",
      "rental_customer_details","rental_documents","rental_email_log","rental_email_settings",
      "rental_email_templates","rental_extension_links","rental_extension_requests","rental_inquiries",
      "rental_invoices","rental_order_number_counters","rental_protocols","rental_receipts",
      "rental_retention_claims","rental_weekly_hours","request_rate_limits","retention_reports",
      "service_inquiries","service_retention_claims","services","site_events","test_diagrent"
    ];
    const backup:any={application:"DIAGRENT",format_version:2,created_at:new Date().toISOString(),manual_run:manual,tables:{}};
    for(const table of tables){
      const rows:any[]=[]; let from=0;
      while(true){
        const {data,error}=await db.from(table).select("*").range(from,from+999);
        if(error) throw new Error("Database export "+table+": "+error.message);
        rows.push(...(data??[])); if(!data||data.length<1000) break; from+=1000;
      }
      backup.tables[table]=rows;
    }
    const maxPartBytes=8*1024*1024;
    const storageBuckets=["product-images","product-manuals","service-attachments","rental-documents"];
    const storageManifest:{bucket:string;path:string;size_bytes:number}[]=[];
    const archives: {name:string;bytes:Uint8Array;files:number}[]=[];
    let currentZip=new JSZip(); let currentBytes=0; let currentFiles=0; let fileCount=0;
    for(const bucket of storageBuckets){
      const paths=await listFiles(db,bucket);
      for(const path of paths){
        const {data,error}=await db.storage.from(bucket).download(path);
        if(error||!data) throw new Error("Storage download "+bucket+"/"+path+": "+(error?.message??"empty file"));
        const bytes=new Uint8Array(await data.arrayBuffer());
        storageManifest.push({bucket,path,size_bytes:bytes.length});
        if(bytes.length>maxPartBytes) throw new Error("Pojedynczy plik przekracza 8 MB: "+bucket+"/"+path+". Nie wysłano kopii; plik wymaga osobnego podziału.");
        if(currentBytes+bytes.length>maxPartBytes && currentFiles>0){
          const packed=await currentZip.generateAsync({type:"uint8array",compression:"DEFLATE",compressionOptions:{level:4}});
          archives.push({name:"diagrent-storage-"+String(archives.length+1).padStart(2,"0")+".zip",bytes:packed,files:currentFiles});
          currentZip=new JSZip(); currentBytes=0; currentFiles=0;
        }
        currentZip.file(bucket+"/"+path,bytes); currentBytes+=bytes.length; currentFiles++; fileCount++;
      }
    }
    if(currentFiles>0){
      const packed=await currentZip.generateAsync({type:"uint8array",compression:"DEFLATE",compressionOptions:{level:4}});
      archives.push({name:"diagrent-storage-"+String(archives.length+1).padStart(2,"0")+".zip",bytes:packed,files:currentFiles});
    }
    backup.storage={buckets:storageBuckets,file_count:fileCount,objects:storageManifest};
    const jsonBytes=new TextEncoder().encode(JSON.stringify(backup,null,2));
    const backupRunKey = String(backup.created_at).replace(/[^A-Za-z0-9._-]/g, "-");
    const sendMail=async(subject:string,html:string,attachments:EmailAttachment[],idempotencyKey:string)=>{
      await sendEmail("diagrent@gmail.com",subject,html,{attachments,idempotencyKey});
    };
    if(jsonBytes.length>15*1024*1024) throw new Error("Plik JSON przekracza bezpieczny limit 15 MB; nie wysłano kopii.");
    // Send storage parts first. The JSON email is the completion marker and is sent only
    // after every ZIP part has been accepted by the mailer.
    for(let i=0;i<archives.length;i++){
      const part=archives[i];
      await sendMail("DIAGRENT – pliki "+(i+1)+"/"+archives.length,`<h2>Archiwum plików DIAGRENT</h2><p>Część ${i+1} z ${archives.length}. Zawiera ${part.files} plików.</p><p>To część ${i+1}/${archives.length} kopii DIAGRENT. Kompletność potwierdza osobny e-mail z kopią bazy JSON.</p>`,[
        {name:part.name,mimeType:"application/zip",base64:b64(part.bytes)}
      ],"diagrent-backup-"+backupRunKey+"-zip-"+(i+1));
    }
    await sendMail("DIAGRENT – kopia bazy danych (KONIEC KOPII)",`<h2>Kopia DIAGRENT zakończona</h2><p>Wygenerowano ${new Date().toLocaleString("pl-PL",{timeZone:"Europe/Warsaw"})}.</p><p>Eksport JSON zawiera ${Object.keys(backup.tables).length} tabel aplikacji. Wysłano również ${archives.length} archiwów ZIP zawierających ${fileCount} plików z bucketów product-images, product-manuals, service-attachments i rental-documents.</p><p>Jeśli nie otrzymałeś wszystkich wiadomości z częściami ZIP, kopia plików jest niekompletna.</p>`,[
      {name:"diagrent-backup.json",mimeType:"application/json",base64:b64(jsonBytes)}
    ],"diagrent-backup-"+backupRunKey+"-json");
    return json({success:true,manual,format_version:2,table_counts:Object.fromEntries(Object.entries(backup.tables).map(([name,rows]:[string,any])=>[name,rows.length])),records:Object.values(backup.tables).reduce((n:any,rows:any)=>n+rows.length,0),storage_files:fileCount,json_bytes:jsonBytes.length,archive_parts:archives.length});
  }catch(e){console.error("scheduled-backup",e);return json({error:e instanceof Error?e.message:"Backup failed"},500);}
});
