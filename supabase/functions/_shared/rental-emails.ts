import { escapeHtml, sendEmail } from "./http.ts";

function describeEmailError(error: unknown): string {
 if (error instanceof Error) return error.message;
 if (error && typeof error === "object") {
  const value = error as Record<string, unknown>;
  const parts = [value.message, value.details, value.hint, value.code].filter((part) => typeof part === "string" && part.trim()).map(String);
  if (parts.length) return parts.join(" | ");
  try { return JSON.stringify(value); } catch { return "Unknown structured email error"; }
 }
 return String(error || "Email delivery failed");
}

export async function sendRentalTemplateEmail(admin:any,rentalId:string,code:"received"|"confirmation"|"documents"|"completion"|"rejection"|"date_changed",eventKey:string,attachments?:Array<{name:string,mimeType:string,base64:string}>){
 const [{data:rental,error:rentalError},{data:template,error:templateError},{data:lessor},{data:emailSettings}]=await Promise.all([
  admin.from("rental_inquiries").select("*,products(name)").eq("id",rentalId).single(),
  admin.from("rental_email_templates").select("subject,html_body").eq("code",code).single(),
  admin.from("lessor_settings").select("email,phone,postal_address,default_pickup_place").eq("id",1).maybeSingle(),
  admin.from("rental_email_settings").select("review_url").eq("id",1).maybeSingle()
 ]);
 if(rentalError||!rental)throw new Error("Nie znaleziono wynajmu.");
 if(templateError||!template){
  const {data:availableTemplates,error:diagnosticError}=await admin
   .from("rental_email_templates")
   .select("code")
   .order("code",{ascending:true});
  const projectUrl=String(Deno.env.get("SUPABASE_URL")||"");
  const projectRef=projectUrl?new URL(projectUrl).hostname.split(".")[0]:"unknown";
  const availableCodes=Array.isArray(availableTemplates)?availableTemplates.map((row:any)=>String(row.code)).filter(Boolean):[];
  const diagnostic={
   event:"RENTAL_EMAIL_TEMPLATE_MISSING",
   requested_code:code,
   project_ref:projectRef,
   lookup_error:templateError?describeEmailError(templateError):null,
   diagnostic_query_error:diagnosticError?describeEmailError(diagnosticError):null,
   available_codes:availableCodes,
   available_count:availableCodes.length,
   checked_at:new Date().toISOString()
  };
  console.error(JSON.stringify(diagnostic));
  throw new Error(
   "Brak szablonu wiadomości: "+code+
   " | DIAGNOSTYKA: projekt="+projectRef+
   "; dostępne kody=["+availableCodes.join(", ")+"]"+
   (templateError?"; błąd odczytu="+describeEmailError(templateError):"")+
   (diagnosticError?"; błąd diagnostyczny="+describeEmailError(diagnosticError):"")
  );
 }
 const recipient=String(rental.email||"").trim();
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient))throw new Error("Nieprawidłowy adres e-mail klienta.");
 const productName=(rental.products as {name?:string}|null)?.name||"Sprzęt DIAGRENT";
 const fmt=(value:string)=>new Date(value).toLocaleString("pl-PL",{timeZone:"Europe/Warsaw"});
 const money=(value:unknown)=>Number(value||0).toLocaleString("pl-PL",{style:"currency",currency:"PLN"});
 const vars:Record<string,string>={
  customer_name:[rental.first_name,rental.last_name].filter(Boolean).join(" "),
  product_name:productName,start_date:fmt(rental.start_at),end_date:fmt(rental.end_at),
  total_price:money(rental.total_price),deposit:money(rental.deposit),
  company_phone:String(lessor?.phone||"536 277 162"),company_email:String(lessor?.email||"diagrent@gmail.com"),
  pickup_place:String(lessor?.postal_address||lessor?.default_pickup_place||"Adres do uzupełnienia w ustawieniach wynajmującego"),
  review_url:String(emailSettings?.review_url||"")
 };
 const render=(source:string)=>source.replace(/{{\s*([a-z_]+)\s*}}/gi,(_m,key)=>escapeHtml(vars[String(key).toLowerCase()]??""));
 const subject=render(template.subject).replace(/<[^>]*>/g,"").slice(0,200);
 let bodyTemplate=template.html_body;
 if(code==="documents"){bodyTemplate=bodyTemplate.replace("Grodzisk Wielkopolski. Dokładny adres i godziny przekażemy indywidualnie.","{{pickup_place}}").replace("<b>Odbiór i zwrot:</b>","<b>Adres odbioru:</b>").replace("W razie pytań: {{company_phone}} · {{company_email}}","Masz pytania? Skontaktuj się z nami:<br>Telefon: {{company_phone}}<br>Mail: {{company_email}}");}
 if(code==="completion"&&!vars.review_url)bodyTemplate=bodyTemplate.replace(/<p[^>]*>[\s\S]*?{{\s*review_url\s*}}[\s\S]*?<\/p>/i,"");
 const html=render(bodyTemplate);
 const {data:claim,error:claimError}=await admin.rpc("claim_rental_email",{p_rental_id:rentalId,p_event_key:eventKey,p_template_code:code,p_recipient:recipient,p_subject:subject});
 if(claimError)throw claimError;
 const reservation=Array.isArray(claim)?claim[0]:claim;
 if(!reservation?.claimed){const {data:existing}=await admin.from("rental_email_log").select("status,error").eq("event_key",eventKey).maybeSingle();return {sent:existing?.status==="sent",duplicate:true,status:existing?.status||"unknown",error:existing?.error||null};}
 const logId=reservation.log_id;
 try{
  if(attachments?.length){
   const endpoint=Deno.env.get("GOOGLE_APPS_SCRIPT_URL"),secret=Deno.env.get("DIAGRENT_MAIL_SECRET");
   if(!endpoint||!secret)throw new Error("Email service is not configured");
   const response=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({secret,to:recipient,subject,html,attachments}),redirect:"follow"});
   if(!response.ok)throw new Error("Email provider HTTP error: "+response.status);
   const result=await response.json();if(result?.success!==true)throw new Error("Email provider rejected the message");
  }else await sendEmail(recipient,subject,html);
  const {error}=await admin.rpc("finish_rental_email",{p_log_id:logId,p_success:true,p_error:null});if(error)throw error;
  return {sent:true,duplicate:false};
 }catch(error){
  await admin.rpc("finish_rental_email",{p_log_id:logId,p_success:false,p_error:describeEmailError(error)});
  throw error;
 }
}
