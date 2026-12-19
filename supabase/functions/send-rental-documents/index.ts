import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const cors={ "Access-Control-Allow-Origin":Deno.env.get("SITE_ORIGIN")??"*","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS" };
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
Deno.serve(async(req)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return reply({success:false,error:"Method not allowed"},405);
 try{
  const url=Deno.env.get("SUPABASE_URL")!,anon=Deno.env.get("SUPABASE_ANON_KEY")!,service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const auth=req.headers.get("Authorization")||"";
  if(!auth.startsWith("Bearer "))return reply({success:false,error:"Unauthorized"},401);
  const userClient=createClient(url,anon,{global:{headers:{Authorization:auth}}});
  const {data:{user},error:userError}=await userClient.auth.getUser();
  if(userError||!user)return reply({success:false,error:"Unauthorized"},401);
  const admin=createClient(url,service);
  const {data:profile,error:profileError}=await admin.from("profiles").select("role").eq("id",user.id).maybeSingle();
  if(profileError||profile?.role!=="admin")return reply({success:false,error:"Forbidden"},403);
  const data=await req.json();
  const to=String(data.to||"").trim(),subject=String(data.subject||"").trim(),html=String(data.html||"");
  if(!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(to)||!subject||subject.length>200||!html||html.length>50000)return reply({success:false,error:"Invalid message"},400);
  if(!Array.isArray(data.attachments)||data.attachments.length!==5)return reply({success:false,error:"Pakiet musi zawierać dokładnie pięć dokumentów."},400);
  const attachments=[];let total=0;
  for(const file of data.attachments){
   if(!file||file.mimeType!=="application/pdf"||!/^[a-zA-Z0-9._-]{1,100}\\.pdf$/i.test(String(file.name||""))||typeof file.base64!=="string")return reply({success:false,error:"Invalid PDF attachment"},400);
   const raw=atob(file.base64);total+=raw.length;if(total>18*1024*1024)return reply({success:false,error:"Attachments exceed size limit"},413);
   attachments.push({name:String(file.name),mimeType:"application/pdf",base64:file.base64});
  }
  const endpoint=Deno.env.get("GOOGLE_APPS_SCRIPT_URL"),secret=Deno.env.get("DIAGRENT_MAIL_SECRET");
  if(!endpoint||!secret)return reply({success:false,error:"Email service is not configured"},500);
  const sent=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({secret,to,subject,html,attachments}),redirect:"follow"});
  if(!sent.ok)return reply({success:false,error:"Email provider HTTP error: "+sent.status},502);
  const result=await sent.json();if(result?.success!==true)return reply({success:false,error:"Email provider rejected the message"},502);
  return reply({success:true});
 }catch(error){console.error("send-rental-documents",error);return reply({success:false,error:"Email sending failed"},500);}
});