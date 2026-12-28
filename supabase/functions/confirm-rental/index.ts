import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { requireAdminAal2 } from "../_shared/admin-auth.ts";
import { corsHeaders, json, requiredEnv, sendEmail, escapeHtml, validEmail } from "../_shared/http.ts";
import { sendRentalTemplateEmail, renderDiagrentEmail, resolveRentalPickupPlace } from "../_shared/rental-emails.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const token=(req.headers.get("Authorization")??"").replace(/^Bearer\s+/i,"");if(!token)return json({error:"Brak autoryzacji."},401);
    const url=requiredEnv("SUPABASE_URL"),anonKey=requiredEnv("SUPABASE_ANON_KEY"),serviceKey=requiredEnv("SUPABASE_SERVICE_ROLE_KEY");
    const authClient=createClient(url,anonKey);
    const admin=createClient(url,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
    const authorization=await requireAdminAal2(authClient,admin,token);
    if(!authorization.ok)return json({error:authorization.error},authorization.status);
    const user=authorization.user;
    const body=await req.json();
    const {inquiry_id,status,action}=body;
    const allowGlobalVacationOverride=body.allow_global_vacation_override===true;
    const savePickupOnly=action==="save_pickup_location";
    if(!inquiry_id||(!savePickupOnly&&!["confirmed","rejected","completed","cancelled"].includes(status)))return json({error:"Nieprawidłowy identyfikator lub status."},400);
    const {data:inquiry,error:fetchError}=await admin.from("rental_inquiries").select("*,products(name)").eq("id",inquiry_id).single();
    if(fetchError||!inquiry)return json({error:"Nie znaleziono zapytania."},404);

    const pickupWasProvided=Object.prototype.hasOwnProperty.call(body,"pickup_location_id")||Object.prototype.hasOwnProperty.call(body,"pickup_place");
    if(savePickupOnly||(status==="confirmed"&&pickupWasProvided)){
      if(savePickupOnly&&!["confirmed","completed"].includes(String(inquiry.status)))return json({error:"Miejsce odbioru można zmienić po potwierdzeniu wynajmu."},409);
      const pickupLocationId=String(body.pickup_location_id??"").trim()||null;
      let pickupPlace=String(body.pickup_place??"").trim();
      if(pickupLocationId){
        const {data:location,error:locationError}=await admin.from("pickup_locations").select("id,address").eq("id",pickupLocationId).eq("active",true).maybeSingle();
        if(locationError)throw locationError;
        if(!location)return json({error:"Wybrana lokalizacja jest nieaktywna lub nie istnieje. Odśwież listę lokalizacji."},400);
        pickupPlace=String(location.address??"").trim();
      }
      if(!pickupPlace)return json({error:"Wybierz aktywną lokalizację albo wpisz adres odbioru."},400);
      const {data:pickupUpdate,error:pickupUpdateError}=await admin.from("rental_inquiries")
        .update({pickup_location_id:pickupLocationId,pickup_place:pickupPlace})
        .eq("id",inquiry_id)
        .select("id,pickup_location_id,pickup_place")
        .maybeSingle();
      if(pickupUpdateError)throw pickupUpdateError;
      if(!pickupUpdate)return json({error:"Nie udało się zapisać miejsca odbioru. Odśwież zamówienie i spróbuj ponownie."},409);
      inquiry.pickup_location_id=pickupUpdate.pickup_location_id;
      inquiry.pickup_place=pickupUpdate.pickup_place;
      if(savePickupOnly)return json({success:true,pickup_location_id:pickupUpdate.pickup_location_id,pickup_place:pickupUpdate.pickup_place});
    }

    if(status==="confirmed"){
      const {data:result,error:confirmError}=await admin.rpc("confirm_rental_atomic_admin",{
        p_inquiry_id:inquiry_id,
        p_allow_global_vacation_override:allowGlobalVacationOverride,
        p_override_by:allowGlobalVacationOverride?user.id:null
      });
      if(confirmError)throw confirmError;
      const outcome=result?.result;
      if(outcome==="rental_conflict")return json({error:"Nie można potwierdzić wynajmu: termin koliduje z innym potwierdzonym wynajmem."},409);
      if(outcome==="availability_block")return json({error:allowGlobalVacationOverride?"Wyjątek dotyczy wyłącznie globalnego urlopu DIAGRENT. Termin koliduje również z inną blokadą dostępności produktu lub kalendarza.":"Nie można potwierdzić wynajmu: termin koliduje z blokadą dostępności."},409);
      if(outcome==="override_not_applicable")return json({error:"Nie znaleziono aktywnej globalnej blokady urlopowej dla tego terminu. Odśwież zgłoszenie."},409);
      if(outcome==="invalid_override_actor")return json({error:"Nie udało się potwierdzić tożsamości administratora dla wyjątku urlopowego."},403);
      if(outcome==="not_found")return json({error:"Nie znaleziono zapytania."},404);
      if(outcome==="already_confirmed")return json({success:true,status:"confirmed",already_confirmed:true});
      if(outcome==="invalid_status"||outcome==="state_changed")return json({error:"Status zapytania zmienił się. Odśwież panel i sprawdź aktualny status."},409);
      if(outcome!=="confirmed")throw new Error("Unexpected confirmation result");
    } else {
      const expectedStatus=status==="rejected"?"pending":"confirmed";
      const {data:updated,error:updateError}=await admin.from("rental_inquiries").update({status}).eq("id",inquiry_id).eq("status",expectedStatus).select("id");
      if(updateError)throw updateError;
      if(!updated?.length){
        // A cancellation can be retried safely if the first request changed the
        // status but its HTTP response never reached the browser.
        if(status!=="cancelled")return json({error:"Status zapytania zmienił się. Odśwież panel i sprawdź aktualny status."},409);
        const {data:latestStatus,error:latestStatusError}=await admin.from("rental_inquiries").select("status").eq("id",inquiry_id).maybeSingle();
        if(latestStatusError)throw latestStatusError;
        if(latestStatus?.status!=="cancelled")return json({error:"Status zapytania zmienił się. Odśwież panel i sprawdź aktualny status."},409);
        console.info(JSON.stringify({event:"RENTAL_CANCELLATION_ALREADY_APPLIED",inquiry_id}));
      }else if(status==="cancelled"){
        console.info(JSON.stringify({event:"RENTAL_CANCELLATION_APPLIED",inquiry_id}));
      }
    }
    if(status==="confirmed"||status==="completed"||status==="rejected"||status==="cancelled"){
      const code=status==="confirmed"?"confirmation":status==="completed"?"completion":status==="cancelled"?"cancellation":"rejection";
      let emailStatus="sent",emailError:string|null=null;
      try{
        const result=await sendRentalTemplateEmail(admin,inquiry_id,code,code+":"+inquiry_id);
        if(!result.sent){emailStatus="failed";emailError=result.error||"Wiadomość nie została wysłana — sprawdź historię wysyłek."; }
      }catch(mailError){
        const message=mailError instanceof Error?mailError.message:"Unknown email error";
        // Keep the existing confirmation email working until the email-template migration is applied.
        if(code==="confirmation"&&message.startsWith("Brak szablonu wiadomości:")){
          try{
            if(!validEmail(inquiry.email))throw new Error("Invalid customer email");
            const productName=(inquiry.products as {name:string}|null)?.name??"Sprzęt DIAGRENT";
            const {data:lessor}=await admin.from("lessor_settings").select("postal_address,phone,email").eq("id",1).maybeSingle();
            const {data:pickupLocation,error:pickupLocationError}=inquiry.pickup_location_id
              ? await admin.from("pickup_locations").select("id,name,address").eq("id",inquiry.pickup_location_id).maybeSingle()
              : {data:null,error:null};
            if(pickupLocationError)throw pickupLocationError;
            const pickupPlace=resolveRentalPickupPlace(inquiry,pickupLocation);
            await sendEmail(inquiry.email,"Potwierdzenie wynajmu – DIAGRENT",renderDiagrentEmail("Wynajem został potwierdzony",`<p style="margin:0 0 14px">Dzień dobry ${escapeHtml(inquiry.first_name||"")},</p><p style="margin:0 0 16px">Potwierdzamy rezerwację sprzętu <b>${escapeHtml(productName)}</b>.</p><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;background:#fff8f1;border:1px solid #f1dfcf"><tr><td style="padding:15px 16px"><p style="margin:0 0 8px;font-size:12px;font-weight:bold;color:#8b6a51;text-transform:uppercase">Szczegóły wynajmu</p><p style="margin:0;font-size:14px;line-height:1.7"><b>Od:</b> ${escapeHtml(new Date(inquiry.start_at).toLocaleString("pl-PL",{timeZone:"Europe/Warsaw"}))}<br><b>Do:</b> ${escapeHtml(new Date(inquiry.end_at).toLocaleString("pl-PL",{timeZone:"Europe/Warsaw"}))}<br><b>Cena wynajmu:</b> ${Number(inquiry.total_price).toLocaleString("pl-PL",{minimumFractionDigits:2,maximumFractionDigits:2})} zł<br><b>Kaucja:</b> ${Number(inquiry.deposit).toLocaleString("pl-PL",{minimumFractionDigits:2,maximumFractionDigits:2})} zł</p></td></tr></table><p style="margin:16px 0 0"><b>Adres odbioru:</b><br>${escapeHtml(pickupPlace)}</p><div style="margin:14px 0 0;padding:13px 15px;border:1px solid #f0c49f;border-left:4px solid #e8792d;border-radius:8px;background:#fff8f1"><p style="margin:0 0 5px;font-weight:700;color:#7e4218">Ważne przy odbiorze sprzętu</p><p style="margin:0;line-height:1.55">Prosimy o zabranie ze sobą dokumentu tożsamości ze zdjęciem (np. dowodu osobistego lub paszportu). Będzie on potrzebny do potwierdzenia, że sprzęt odbiera osoba wskazana w rezerwacji.</p></div>`,lessor?.phone||"536 277 162",lessor?.email||"diagrent@gmail.com"));
            emailStatus="sent";
          }catch(fallbackError){
            emailStatus="failed";
            emailError=fallbackError instanceof Error?fallbackError.message.slice(0,1000):"Unknown email fallback error";
          }
        }else{
          emailStatus="failed";
          emailError=message.slice(0,1000);
        }
      }
      if(status==="confirmed"){
        await admin.from("rental_inquiries").update({
          customer_confirmation_status:emailStatus,
          customer_confirmation_error:emailError,
          customer_confirmation_attempts:1,
          customer_confirmation_last_attempt_at:new Date().toISOString(),
          customer_confirmation_next_attempt_at:emailStatus==="failed"?new Date(Date.now()+5*60000).toISOString():null
        }).eq("id",inquiry_id);
      }
      if(emailStatus==="failed")return json({success:true,status,email_sent:false,message:"Status zmieniony, ale e-mail do klienta nie został wysłany.",email_error:emailError});
    }
    return json({success:true,status,...(status==="cancelled"?{email_sent:true}:{}),...(status==="confirmed"&&allowGlobalVacationOverride?{availability_override_applied:true}:{})});
  }catch(error){
    console.error("confirm-rental:",error);
    const detail=error instanceof Error?error.message:"";
    if(detail.includes("GLOBAL_RENTAL_TIME_BLOCK_CONFLICT"))return json({error:"Nie można potwierdzić wynajmu. Godzina odbioru lub zwrotu jest zablokowana dla całego sprzętu."},409);
    return json({error:"Nie udało się zmienić statusu wynajmu."},500);
  }
});
