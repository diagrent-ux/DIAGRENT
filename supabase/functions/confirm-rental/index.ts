import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders, json, requiredEnv, sendEmail, escapeHtml, validEmail } from "../_shared/http.ts";
import { sendRentalTemplateEmail } from "../_shared/rental-emails.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const token=(req.headers.get("Authorization")??"").replace(/^Bearer\s+/i,"");if(!token)return json({error:"Brak autoryzacji."},401);
    const url=requiredEnv("SUPABASE_URL"),anonKey=requiredEnv("SUPABASE_ANON_KEY"),serviceKey=requiredEnv("SUPABASE_SERVICE_ROLE_KEY");
    const authClient=createClient(url,anonKey);const {data:{user},error:authError}=await authClient.auth.getUser(token);if(authError||!user)return json({error:"Nieprawidłowa sesja."},401);
    const admin=createClient(url,serviceKey);const {data:profile,error:profileError}=await admin.from("profiles").select("role").eq("id",user.id).maybeSingle();if(profileError)throw profileError;const userRole=String(profile?.role??"").trim().toLowerCase();if(userRole!=="admin")return json({error:"Brak uprawnień administratora. Konto: "+user.email+"; ID: "+user.id+"; odczytana rola: "+(userRole||"brak profilu")},403);
    const {inquiry_id,status}=await req.json();if(!inquiry_id||!["confirmed","rejected","completed"].includes(status))return json({error:"Nieprawidłowy identyfikator lub status."},400);
    const {data:inquiry,error:fetchError}=await admin.from("rental_inquiries").select("*,products(name)").eq("id",inquiry_id).single();if(fetchError||!inquiry)return json({error:"Nie znaleziono zapytania."},404);
    if(status==="confirmed"){
      const {data:result,error:confirmError}=await admin.rpc("confirm_rental_atomic",{p_inquiry_id:inquiry_id});
      if(confirmError)throw confirmError;
      const outcome=result?.result;
      if(outcome==="rental_conflict"||outcome==="availability_block")return json({error:"Nie można potwierdzić wynajmu: termin koliduje z innym potwierdzonym wynajmem lub blokadą dostępności."},409);
      if(outcome==="not_found")return json({error:"Nie znaleziono zapytania."},404);
      if(outcome==="already_confirmed")return json({success:true,status:"confirmed",already_confirmed:true});
      if(outcome==="invalid_status"||outcome==="state_changed")return json({error:"Status zapytania zmienił się. Odśwież panel i sprawdź aktualny status."},409);
      if(outcome!=="confirmed")throw new Error("Unexpected confirmation result");
    } else {
      const expectedStatus=status==="rejected"?"pending":"confirmed";
      const {data:updated,error:updateError}=await admin.from("rental_inquiries").update({status}).eq("id",inquiry_id).eq("status",expectedStatus).select("id");
      if(updateError)throw updateError;
      if(!updated?.length)return json({error:"Status zapytania zmienił się. Odśwież panel i sprawdź aktualny status."},409);
    }
    if(status==="confirmed"||status==="completed"||status==="rejected"){
      const code=status==="confirmed"?"confirmation":status==="completed"?"completion":"rejection";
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
            await sendEmail(inquiry.email,"Twój wynajem jest potwierdzony! – DIAGRENT",`<div style="margin:0 auto;max-width:620px;background:#f7f4ef;padding:28px 14px;font-family:Arial,sans-serif;color:#292929"><div style="background:#292929;padding:22px 26px;border-radius:16px 16px 0 0;color:#fff"><div style="font-size:23px;font-weight:800;letter-spacing:2px">DIA<span style="color:#f28b35">G</span>RENT</div><h1 style="font-size:24px;color:#fff">Twój wynajem jest potwierdzony!</h1></div><div style="background:#fff;padding:26px;border:1px solid #e8e1d8;border-radius:0 0 16px 16px"><p>Dzień dobry ${escapeHtml(inquiry.first_name||"")},</p><p>Potwierdzamy wynajem sprzętu <b>${escapeHtml(productName)}</b>.</p><div style="background:#fff8f1;padding:18px;border-radius:12px;line-height:1.9"><b>Termin:</b> ${escapeHtml(new Date(inquiry.start_at).toLocaleString("pl-PL",{timeZone:"Europe/Warsaw"}))} – ${escapeHtml(new Date(inquiry.end_at).toLocaleString("pl-PL",{timeZone:"Europe/Warsaw"}))}<br><b>Cena:</b> ${Number(inquiry.total_price).toFixed(2)} zł<br><b>Kaucja:</b> ${Number(inquiry.deposit).toFixed(2)} zł</div><p>Odbiór i zwrot osobisty w Grodzisku Wielkopolskim. Dokładny adres i godziny ustalimy bezpośrednio.</p><p>Kontakt: 536 277 162 · diagrent@gmail.com</p><p><b>Zespół DIAGRENT</b></p></div></div>`);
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
      if(status==="confirmed"){
        let documentsEmailStatus:"sent"|"failed"="failed";
        let documentsEmailError:string|null=null;
        try{
          const endpoint=(url.endsWith("/")?url.slice(0,-1):url)+"/functions/v1/send-rental-documents";
          const response=await fetch(endpoint,{method:"POST",headers:{"Authorization":"Bearer "+token,"apikey":anonKey,"Content-Type":"application/json"},body:JSON.stringify({rental_id:inquiry_id,request_id:inquiry_id})});
          const result=await response.json().catch(()=>({}));
          if(response.ok&&result?.success===true)documentsEmailStatus="sent";
          else if(response.status===409&&result?.already_sent===true)documentsEmailStatus="sent";
          else documentsEmailError=String(result?.error||"Nie udało się wysłać pakietu dokumentów.").slice(0,1000);
        }catch(documentsError){
          documentsEmailError=documentsError instanceof Error?documentsError.message.slice(0,1000):"Unknown documents email error";
        }
        await admin.from("rental_inquiries").update({
          customer_documents_status:documentsEmailStatus,
          customer_documents_error:documentsEmailError,
          customer_documents_last_attempt_at:new Date().toISOString()
        }).eq("id",inquiry_id);
        if(documentsEmailStatus==="failed")return json({success:true,status,email_sent:emailStatus==="sent",documents_email_sent:false,message:"Wynajem potwierdzony, ale pakiet dokumentów nie został wysłany. Sprawdź ustawienia i ponów wysyłkę.",documents_error:documentsEmailError});
      }
      if(emailStatus==="failed")return json({success:true,status,email_sent:false,message:"Status zmieniony, ale e-mail do klienta nie został wysłany.",email_error:emailError});
    }
    return json({success:true,status});
  }catch(error){console.error("confirm-rental:",error);return json({error:"Nie udało się zmienić statusu wynajmu."},500);}
});
