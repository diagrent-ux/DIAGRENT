import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { sendRentalTemplateEmail } from "../_shared/rental-emails.ts";
const cors={ "Access-Control-Allow-Origin":Deno.env.get("SITE_ORIGIN")??"*","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS" };
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
const describeError=(error:unknown)=>{
 if(error instanceof Error)return error.message;
 if(error&&typeof error==="object"){
  const value=error as Record<string,unknown>;
  const parts=[value.message,value.details,value.hint,value.code].filter((part)=>typeof part==="string"&&part.trim()).map(String);
  if(parts.length)return parts.join(" | ");
  try{return JSON.stringify(value);}catch{return "Unknown structured email error";}
 }
 return String(error||"Email sending failed");
};

Deno.serve(async(req)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return reply({success:false,error:"Method not allowed"},405);
 try{
  const url=Deno.env.get("SUPABASE_URL")!,anon=Deno.env.get("SUPABASE_ANON_KEY")!,service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const auth=req.headers.get("Authorization")||"";
  if(!auth.startsWith("Bearer "))return reply({success:false,error:"Unauthorized"},401);
  const userClient=createClient(url,anon);
  const {data:{user},error:userError}=await userClient.auth.getUser(auth.replace(/^Bearer\s+/i,""));
  if(userError||!user)return reply({success:false,error:"Unauthorized"},401);
  const admin=createClient(url,service);
  const {data:profile,error:profileError}=await admin.from("profiles").select("role").eq("id",user.id).maybeSingle();
  if(profileError||profile?.role!=="admin")return reply({success:false,error:"Forbidden"},403);
  const data=await req.json(),rentalId=String(data.rental_id||""),requestId=String(data.request_id||"");
  if(!/^[0-9a-f-]{36}$/i.test(rentalId)||!/^[0-9a-f-]{36}$/i.test(requestId))return reply({success:false,error:"Nieprawidłowy identyfikator wynajmu lub żądania."},400);
  if(!Array.isArray(data.attachments)||data.attachments.length!==5)return reply({success:false,error:"Pakiet musi zawierać dokładnie pięć dokumentów."},400);
  const attachments=[];let total=0;
  for(const file of data.attachments){
   if(!file||file.mimeType!=="application/pdf"||!/^[a-zA-Z0-9._-]{1,100}\.pdf$/i.test(String(file.name||""))||typeof file.base64!=="string"||file.base64.length>25*1024*1024)return reply({success:false,error:"Nieprawidłowy załącznik PDF."},400);
   const raw=atob(file.base64);total+=raw.length;if(total>18*1024*1024)return reply({success:false,error:"Załączniki przekraczają limit 18 MB."},413);
   attachments.push({name:String(file.name),mimeType:"application/pdf",base64:file.base64});
  }
  const {data:rental,error:rentalError}=await admin.from("rental_inquiries").select("status").eq("id",rentalId).single();
  if(rentalError||!rental||!["confirmed","completed"].includes(rental.status))return reply({success:false,error:"Dokumenty można wysłać wyłącznie dla potwierdzonego lub zakończonego wynajmu."},409);
  const {data:previous,error:previousError}=await admin.from("rental_email_log").select("id").eq("rental_id",rentalId).eq("template_code","documents").eq("status","sent").limit(1);
  if(previousError)throw previousError;
  if(previous?.length&&!data.allow_resend)return reply({success:false,already_sent:true,error:"Pakiet dokumentów był już wysłany. Czy chcesz wysłać go ponownie?"},409);
  const result=await sendRentalTemplateEmail(admin,rentalId,"documents","documents:"+rentalId+":"+requestId,attachments);
  if(result.duplicate)return reply({success:false,error:"To żądanie wysyłki zostało już przetworzone. Odśwież historię wiadomości."},409);
  return reply({success:true});
 }catch(error){console.error("send-rental-documents",error);return reply({success:false,error:describeError(error)},500);}
});