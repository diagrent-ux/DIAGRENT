import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders, json, requiredEnv, verifyTurnstile, escapeHtml, validEmail, enforceRateLimit } from "../_shared/http.ts";
import { renderDiagrentEmail, sendEmailWithLessorBcc } from "../_shared/rental-emails.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const form = await req.formData();
    const firstName = String(form.get("first_name") ?? "").trim(), lastName = String(form.get("last_name") ?? "").trim(), phone = String(form.get("phone") ?? "").trim(), email = String(form.get("email") ?? "").trim(), propertyAddress = String(form.get("property_address") ?? "").trim(), buildingType = String(form.get("building_type") ?? "").trim(), preferredDate = String(form.get("preferred_date") ?? "").trim(), description = String(form.get("description") ?? "").trim(), serviceId = String(form.get("service_id") ?? ""), captchaToken = String(form.get("turnstile_token") ?? "");
    if (!firstName || !lastName || !phone || !validEmail(email) || !propertyAddress || !buildingType || !description || !captchaToken) return json({ error: "Uzupełnij poprawnie wszystkie wymagane pola." }, 400);
    if ([firstName,lastName,phone,propertyAddress,description].some(v=>v.length>2000)) return json({ error: "Przekroczono dozwoloną długość danych." }, 400);
    if (!await verifyTurnstile(captchaToken, req.headers.get("CF-Connecting-IP") ?? undefined)) return json({ error: "Weryfikacja antyspamowa nie powiodła się." }, 400);
    const supabase = createClient(requiredEnv("SUPABASE_URL"), requiredEnv("SUPABASE_SERVICE_ROLE_KEY"));
    if (!await enforceRateLimit(supabase, req, "service-inquiry", 3, 900)) return json({ error: "Wysłano już kilka zgłoszeń. Spróbuj ponownie za 15 minut." }, 429);
    const attachmentPaths:string[]=[]; const files=form.getAll("attachments").filter((item):item is File=>item instanceof File);
    if(files.length>5)return json({error:"Można dodać maksymalnie 5 załączników."},400);
    for(const file of files){if(file.size>8*1024*1024)return json({error:"Każdy załącznik może mieć maksymalnie 8 MB."},400);if(!["image/jpeg","image/png","image/webp","application/pdf"].includes(file.type))return json({error:"Dozwolone są pliki JPG, PNG, WEBP i PDF."},400);}
    try {
      for(const file of files){
        const safeName=file.name.replace(/[^a-zA-Z0-9._-]/g,"_").slice(-100);
        const path=crypto.randomUUID()+"-"+safeName;
        const {error}=await supabase.storage.from("service-attachments").upload(path,file,{contentType:file.type,upsert:false});
        if(error) throw error;
        attachmentPaths.push(path);
      }
    } catch(uploadError) {
      if(attachmentPaths.length){
        const {error:cleanupError}=await supabase.storage.from("service-attachments").remove(attachmentPaths);
        if(cleanupError) console.error("Could not clean up partially uploaded attachments:",cleanupError);
      }
      throw uploadError;
    }
    const {data:service}=serviceId?await supabase.from("services").select("id,name").eq("id",serviceId).eq("active",true).maybeSingle():{data:null};
    const {data:inquiry,error:insertError}=await supabase.from("service_inquiries").insert({service_id:service?.id??null,first_name:firstName,last_name:lastName,phone,email,property_address:propertyAddress,building_type:buildingType,preferred_date:preferredDate,description,attachment_paths:attachmentPaths,status:"new",notification_status:"pending"}).select("id").single();if(insertError||!inquiry){if(attachmentPaths.length){const {error:cleanupError}=await supabase.storage.from("service-attachments").remove(attachmentPaths);if(cleanupError)console.error("Could not clean up orphaned service attachments:",cleanupError);}throw insertError??new Error("Service inquiry was not created");}
    let notificationStatus="sent";let notificationError:string|null=null;
    try {
      await sendEmailWithLessorBcc(supabase,Deno.env.get("ADMIN_NOTIFICATION_EMAIL")??"diagrent@gmail.com","Nowe zgłoszenie usługi – DIAGRENT",renderDiagrentEmail("Nowe zgłoszenie usługi", `<p><b>Usługa:</b> ${escapeHtml(service?.name??"Pomiary termowizyjne")}</p><p><b>Klient:</b> ${escapeHtml(firstName)} ${escapeHtml(lastName)}</p><p><b>Telefon:</b> ${escapeHtml(phone)}</p><p><b>E-mail:</b> ${escapeHtml(email)}</p><p><b>Adres nieruchomości:</b> ${escapeHtml(propertyAddress)}</p><p><b>Rodzaj budynku:</b> ${escapeHtml(buildingType)}</p><p><b>Preferowany termin:</b> ${escapeHtml(preferredDate)}</p><p><b>Opis:</b><br>${escapeHtml(description).replace(/\\n/g,"<br>")}</p><p><b>Liczba załączników:</b> ${attachmentPaths.length}</p>`));
    } catch(mailError) {
      notificationStatus="failed";
      notificationError=mailError instanceof Error?mailError.message.slice(0,1000):"Unknown email error";
      console.error("Service inquiry saved, but notification email failed:",mailError);
    }
    await supabase.from("service_inquiries").update({notification_status:notificationStatus,notification_error:notificationError,notification_attempts:1,notification_last_attempt_at:new Date().toISOString(),notification_next_attempt_at:notificationStatus==="failed"?new Date(Date.now()+5*60000).toISOString():null}).eq("id",inquiry.id);
    return json({success:true,notification_sent:notificationStatus==="sent",message:"Dziękujemy za zgłoszenie! Skontaktujemy się z Tobą w celu omówienia szczegółów."});
  }catch(error){console.error("service-inquiry:",error);return json({error:"Nie udało się wysłać zgłoszenia. Spróbuj ponownie później."},500);}
});
