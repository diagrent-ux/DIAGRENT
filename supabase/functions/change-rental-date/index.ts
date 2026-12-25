import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders, json, requiredEnv } from "../_shared/http.ts";
import { sendRentalTemplateEmail } from "../_shared/rental-emails.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const token=(req.headers.get("Authorization")??"").replace(/^Bearer\\s+/i,"");
    if(!token)return json({error:"Brak autoryzacji."},401);
    const url=requiredEnv("SUPABASE_URL"),anonKey=requiredEnv("SUPABASE_ANON_KEY"),serviceKey=requiredEnv("SUPABASE_SERVICE_ROLE_KEY");
    const authClient=createClient(url,anonKey);
    const {data:{user},error:authError}=await authClient.auth.getUser(token);
    if(authError||!user)return json({error:"Nieprawidłowa sesja."},401);
    const admin=createClient(url,serviceKey);
    const {data:profile,error:profileError}=await admin.from("profiles").select("role").eq("id",user.id).maybeSingle();
    if(profileError)throw profileError;
    if(String(profile?.role??"").toLowerCase()!=="admin")return json({error:"Brak uprawnień administratora."},403);
    const body=await req.json();
    const id=String(body.inquiry_id||"");
    const startAt=new Date(body.start_at),endAt=new Date(body.end_at);
    if(!/^[0-9a-f-]{36}$/i.test(id)||!Number.isFinite(startAt.getTime())||!Number.isFinite(endAt.getTime())||endAt<=startAt)return json({error:"Nieprawidłowy identyfikator lub zakres dat."},400);
    const {data:updated,error:updateError}=await admin.from("rental_inquiries").update({start_at:startAt.toISOString(),end_at:endAt.toISOString()}).eq("id",id).eq("status","confirmed").select("id");
    if(updateError)throw updateError;
    if(!updated?.length)return json({error:"Można zmienić termin wyłącznie dla potwierdzonego wynajmu. Odśwież panel."},409);
    try{
      const eventKey="date_changed:"+id+":"+startAt.toISOString()+":"+endAt.toISOString();
      const email=await sendRentalTemplateEmail(admin,id,"date_changed",eventKey);
      return json({success:true,email_sent:!!email.sent,email_error:email.sent?null:(email.error||"Wiadomość nie została wysłana.")});
    }catch(error){
      return json({success:true,email_sent:false,email_error:error instanceof Error?error.message:"Błąd wysyłki e-maila"});
    }
  } catch(error) {
    const detail = error instanceof Error ? error.message : "";
    if (detail.includes("GLOBAL_RENTAL_TIME_BLOCK_CONFLICT")) {
      return json({error:"Nie można ustawić tego terminu. Godzina odbioru lub zwrotu jest zablokowana dla całego sprzętu."},409);
    }
    if (detail.includes("RENTAL_CALENDAR_DAY_CONFLICT") || detail.includes("RENTAL_CALENDAR_BLOCK_CONFLICT")) {
      return json({error:"Nie można ustawić tego terminu. Dzień odbioru i dzień zwrotu są blokowane w całości, a wybrany okres koliduje z innym wynajmem lub blokadą."},409);
    }
    return json({error:detail || "Nie udało się zmienić terminu."},500);
  }
});
