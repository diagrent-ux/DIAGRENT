import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders, json, requiredEnv, sendEmail, escapeHtml, validEmail } from "../_shared/http.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const token=(req.headers.get("Authorization")??"").replace(/^Bearer\s+/i,"");if(!token)return json({error:"Brak autoryzacji."},401);
    const url=requiredEnv("SUPABASE_URL"),anonKey=requiredEnv("SUPABASE_ANON_KEY"),serviceKey=requiredEnv("SUPABASE_SERVICE_ROLE_KEY");
    const authClient=createClient(url,anonKey);const {data:{user},error:authError}=await authClient.auth.getUser(token);if(authError||!user)return json({error:"Nieprawidłowa sesja."},401);
    const admin=createClient(url,serviceKey);const {data:profile}=await admin.from("profiles").select("role").eq("id",user.id).single();if(profile?.role!=="admin")return json({error:"Brak uprawnień administratora."},403);
    const {inquiry_id,status}=await req.json();if(!inquiry_id||!["confirmed","rejected","completed"].includes(status))return json({error:"Nieprawidłowy identyfikator lub status."},400);
    const {data:inquiry,error:fetchError}=await admin.from("rental_inquiries").select("*,products(name)").eq("id",inquiry_id).single();if(fetchError||!inquiry)return json({error:"Nie znaleziono zapytania."},404);
    if(status==="confirmed"){
      const {data:overlaps,error:overlapError}=await admin.from("rental_inquiries").select("id").eq("product_id",inquiry.product_id).eq("status","confirmed").neq("id",inquiry_id).lt("start_at",inquiry.end_at).gt("end_at",inquiry.start_at).limit(1);
      if(overlapError)throw overlapError;
      const {data:blocks,error:blockError}=await admin.from("availability_blocks").select("id").or(`product_id.is.null,product_id.eq.${inquiry.product_id}`).lt("starts_at",inquiry.end_at).gt("ends_at",inquiry.start_at).limit(1);
      if(blockError)throw blockError;
      if(overlaps?.length||blocks?.length)return json({error:"Nie można potwierdzić wynajmu: termin koliduje z innym potwierdzonym wynajmem lub blokadą dostępności."},409);
    }
    const {error:updateError}=await admin.from("rental_inquiries").update({status}).eq("id",inquiry_id);if(updateError)throw updateError;
    if(status==="confirmed"){const productName=(inquiry.products as {name:string}|null)?.name??"Sprzęt DIAGRENT";if(!validEmail(inquiry.email))throw new Error("Invalid customer email");await sendEmail(inquiry.email,"Potwierdzenie wynajmu – DIAGRENT", `<h2>Potwierdzamy wynajem!</h2><p>Produkt: ${escapeHtml(productName)}</p><p>Termin od: ${escapeHtml(new Date(inquiry.start_at).toLocaleString("pl-PL"))}</p><p>Termin do: ${escapeHtml(new Date(inquiry.end_at).toLocaleString("pl-PL"))}</p><p>Liczba dób: ${inquiry.rental_days}</p><p>Cena całkowita: ${Number(inquiry.total_price).toFixed(2)} zł</p><p>Kaucja: ${Number(inquiry.deposit).toFixed(2)} zł</p><p>Odbiór osobisty: Grodzisk Wielkopolski. Dokładny adres odbioru przekażemy w kontakcie bezpośrednim.</p><p>Kontakt: 536 277 162, diagrent@gmail.com</p>`);}
    return json({success:true,status});
  }catch(error){console.error("confirm-rental:",error);return json({error:"Nie udało się zmienić statusu wynajmu."},500);}
});
