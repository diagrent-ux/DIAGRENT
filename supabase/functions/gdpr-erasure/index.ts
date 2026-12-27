import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { requireAdminAal2 } from "../_shared/admin-auth.ts";
import { corsHeaders, json, requiredEnv } from "../_shared/http.ts";

const normalizeEmail = (v: unknown) => String(v ?? "").trim().toLowerCase();
const normalizePhone = (v: unknown) => String(v ?? "").replace(/\D/g, "");
const sha256 = async (value: string) => {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
};
async function listFiles(bucket: any, prefix: string): Promise<string[]> {
  const paths: string[] = []; let offset = 0;
  while (true) {
    const { data, error } = await bucket.list(prefix, { limit: 100, offset, sortBy: { column: "name", order: "asc" } });
    if (error) throw error;
    const items = data ?? [];
    for (const item of items) {
      const path = prefix + "/" + item.name;
      if (item.id === null) paths.push(...await listFiles(bucket, path));
      else paths.push(path);
    }
    if (items.length < 100) break; offset += 100;
  }
  return paths;
}
Deno.serve(async req => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
    if (!token) return json({ error: "Brak autoryzacji." }, 401);
    const url = requiredEnv("SUPABASE_URL"), anon = requiredEnv("SUPABASE_ANON_KEY"), service = requiredEnv("SUPABASE_SERVICE_ROLE_KEY");
    const auth = createClient(url, anon);
    const db = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
    const authorization = await requireAdminAal2(auth, db, token);
    if (!authorization.ok) return json({ error: authorization.error }, authorization.status);
    const user = authorization.user;

    const body = await req.json();
    const action = String(body.action || "");
    const email = normalizeEmail(body.email), phone = normalizePhone(body.phone);
    const requestId = String(body.request_id || "");
    const findMatches = async () => {
      if (!email && !phone) throw new Error("Podaj e-mail lub numer telefonu klienta.");
      const rentalQuery = db.from("rental_inquiries").select("id,order_number,first_name,last_name,email,phone,status,created_at,end_at,closed_at").limit(500);
      const serviceQuery = db.from("service_inquiries").select("id,first_name,last_name,email,phone,status,created_at,closed_at,attachment_paths").limit(500);
      const or = [email ? "email.eq." + email.replace(/[(),]/g, "") : "", phone ? "phone.eq." + phone.replace(/[(),]/g, "") : ""].filter(Boolean).join(",");
      const [rentals, services] = await Promise.all([rentalQuery.or(or), serviceQuery.or(or)]);
      if (rentals.error) throw rentals.error; if (services.error) throw services.error;
      const rentalDetails = [];
      for (const r of rentals.data ?? []) {
        const [docs, contracts, protocols, invoices, receipts, ledger] = await Promise.all([
          db.from("rental_documents").select("id,document_type,storage_path").eq("inquiry_id", r.id),
          db.from("rental_contracts").select("contract_number").eq("inquiry_id", r.id),
          db.from("rental_protocols").select("protocol_number").eq("inquiry_id", r.id),
          db.from("rental_invoices").select("invoice_number").eq("inquiry_id", r.id),
          db.from("rental_receipts").select("receipt_number,storage_path").eq("inquiry_id", r.id),
          db.from("dn_records").select("id,document_number").eq("rental_inquiry_id", r.id)
        ]);
        for (const result of [docs,contracts,protocols,invoices,receipts,ledger]) if (result.error) throw result.error;
        const protectedReasons = [];
        if (["pending","confirmed"].includes(r.status)) protectedReasons.push("Wynajem jest nadal aktywny lub oczekuje na obsługę.");
        if (docs.data?.length || contracts.data?.length || protocols.data?.length) protectedReasons.push("W bazie istnieje umowa, protokół lub archiwum dokumentów — zachowaj dokumentację przez właściwy okres.");
        if (invoices.data?.length || receipts.data?.length || ledger.data?.length) protectedReasons.push("Istnieje faktura, rachunek lub wpis ewidencji — nie usuwaj dokumentacji księgowej.");
        rentalDetails.push({ id:r.id, order_number:r.order_number, customer:[r.first_name,r.last_name].filter(Boolean).join(" "), status:r.status, created_at:r.created_at, protected:protectedReasons.length>0, reasons:protectedReasons, documents:docs.data??[], receipts:receipts.data??[], service_files:[] });
      }
      return { rentals:rentalDetails, services:services.data??[] };
    };

    if (action === "search") {
      const matches = await findMatches();
      return json({ success:true, matches, counts:{ rentals:matches.rentals.length, services:matches.services.length } });
    }
    if (action === "create") {
      const matches = await findMatches();
      // Random opaque identifier: do not retain a deterministic hash of low-entropy contact data.
      const subjectHash = Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2, "0")).join("");
      const { data, error } = await db.from("gdpr_requests").insert({
        request_type:"erasure", status:"received", subject_name:String(body.name||"").trim().slice(0,200)||null,
        subject_email:email||null, subject_phone:phone||null, subject_hash:subjectHash, created_by:user.id
      }).select("id,received_at,due_at,status").single();
      if (error) throw error;
      return json({ success:true, request:data, counts:{ rentals:matches.rentals.length, services:matches.services.length } });
    }
    if (action === "list") {
      const { data, error } = await db.from("gdpr_requests").select("id,status,received_at,due_at,verified_at,completed_at,subject_name,subject_email,subject_phone,admin_notes,actions_summary").order("received_at",{ascending:false}).limit(100);
      if (error) throw error;
      return json({ success:true, requests:data??[] });
    }
    if (action === "verify" || action === "execute") {
      if (!/^[0-9a-f-]{36}$/i.test(requestId)) return json({error:"Nieprawidłowy identyfikator wniosku."},400);
      const { data: request, error: requestError } = await db.from("gdpr_requests").select("*").eq("id",requestId).maybeSingle();
      if (requestError) throw requestError; if (!request) return json({error:"Nie znaleziono wniosku."},404);
      if (!request.subject_email && !request.subject_phone) return json({error:"Wniosek nie zawiera danych identyfikacyjnych."},409);
      if (action === "verify") {
        const {error}=await db.from("gdpr_requests").update({status:"verified",verified_at:new Date().toISOString(),updated_at:new Date().toISOString()}).eq("id",requestId);
        if(error)throw error; return json({success:true});
      }
      if (request.status !== "verified") return json({error:"Najpierw potwierdź tożsamość klienta i oznacz wniosek jako zweryfikowany."},409);
      if (String(body.confirmation||"") !== "USUWAM DANE") return json({error:"Wymagane potwierdzenie: USUWAM DANE."},400);
      const matches = await findMatchesForRequest(db, request);
      let deletedRentals=0, anonymizedRentals=0, deletedServices=0, protectedServices=0, deletedFiles=0;
      const rentalBucket=db.storage.from("rental-documents");
      for (const r of matches.rentals) {
        const related = await classifyRental(db,r.id,r.status);
        if (related.protected) {
          const marker="usunieto-"+r.id+"@privacy.invalid";
          const {error}=await db.from("rental_inquiries").update({
            first_name:"Dane usunięte",last_name:"",email:marker,phone:"USUNIĘTO",
            street:null,house_number:null,apartment_number:null,city:null,notes:null,admin_note:null
          }).eq("id",r.id);
          if(error)throw error;
          const {error:emailLogError}=await db.from("rental_email_log").update({recipient:marker,subject:"Dane odbiorcy zanonimizowane",error:null}).eq("rental_id",r.id);
          if(emailLogError)throw emailLogError;
          const {error:ledgerError}=await db.from("dn_records").update({customer_name:"Dane usunięte",notes:"Dane osobowe klienta zanonimizowane na wniosek."}).eq("rental_inquiry_id",r.id);
          if(ledgerError)throw ledgerError;
          anonymizedRentals++;
        } else {
          const paths=await listFiles(rentalBucket,r.id);
          if(paths.length){const {error}=await rentalBucket.remove(paths);if(error)throw error;deletedFiles+=paths.length;}
          const [docsError,contractsError,protocolsError,emailsError,extensionsError,deleteError]=await Promise.all([
            db.from("rental_documents").delete().eq("inquiry_id",r.id),
            db.from("rental_contracts").delete().eq("inquiry_id",r.id),
            db.from("rental_protocols").delete().eq("inquiry_id",r.id),
            db.from("rental_email_log").delete().eq("rental_id",r.id),
            db.from("rental_extension_requests").delete().eq("rental_id",r.id),
            db.from("rental_inquiries").delete().eq("id",r.id)
          ]);
          for(const result of [docsError,contractsError,protocolsError,emailsError,extensionsError,deleteError])if(result.error)throw result.error;
          deletedRentals++;
        }
      }
      const serviceBucket=db.storage.from("service-attachments");
      for(const s of matches.services){
        const paths=(s.attachment_paths||[]).filter(Boolean);
        if(paths.length){const {error}=await serviceBucket.remove(paths);if(error)throw error;deletedFiles+=paths.length;}
        if(["new","in_progress"].includes(s.status)){
          const marker="usunieto-"+s.id+"@privacy.invalid";
          const {error}=await db.from("service_inquiries").update({
            first_name:"Dane usunięte",last_name:"",email:marker,phone:"USUNIĘTO",
            property_address:"Dane usunięte",description:"Dane osobowe zanonimizowane na wniosek.",
            attachment_paths:[],admin_note:null
          }).eq("id",s.id);
          if(error)throw error;protectedServices++;
        }else{
          const {error}=await db.from("service_inquiries").delete().eq("id",s.id);
          if(error)throw error;deletedServices++;
        }
      }
      const keys=[request.subject_email?"email:"+normalizeEmail(request.subject_email):"",request.subject_phone?"phone:"+normalizePhone(request.subject_phone):""].filter(Boolean);
      if(keys.length){const {error}=await db.from("rental_customer_details").delete().in("customer_key",keys);if(error)throw error;}
      const summary={deleted_rentals:deletedRentals,anonymized_rentals:anonymizedRentals,deleted_service_inquiries:deletedServices,protected_service_inquiries:protectedServices,deleted_storage_files:deletedFiles,protected_rental_reasons:"Umowy, protokoły, dokumenty księgowe i aktywne wynajmy pozostawiono; dane kontaktowe w chronionych rekordach zanonimizowano."};
      const finalStatus=(anonymizedRentals||protectedServices)?"partially_completed":"completed";
      const {error:finishError}=await db.from("gdpr_requests").update({
        status:finalStatus,completed_at:new Date().toISOString(),actions_summary:summary,
        subject_name:null,subject_email:null,subject_phone:null,admin_notes:String(body.admin_notes||"").slice(0,2000),
        updated_at:new Date().toISOString()
      }).eq("id",requestId);
      if(finishError)throw finishError;
      return json({success:true,summary,status:finalStatus});
    }
    return json({error:"Nieobsługiwana operacja."},400);
  } catch(error) {
    console.error("gdpr-erasure:",error);
    return json({error:error instanceof Error?error.message:"Błąd obsługi wniosku RODO."},500);
  }
});

async function findMatchesForRequest(db:any,request:any){
 const email=normalizeEmail(request.subject_email),phone=normalizePhone(request.subject_phone);
 const or=[email?"email.eq."+email.replace(/[(),]/g,""):"",phone?"phone.eq."+phone.replace(/[(),]/g,""):""].filter(Boolean).join(",");
 const [rentals,services]=await Promise.all([
  db.from("rental_inquiries").select("id,status").or(or).limit(500),
  db.from("service_inquiries").select("id,status,attachment_paths").or(or).limit(500)
 ]);
 if(rentals.error)throw rentals.error;if(services.error)throw services.error;
 return {rentals:rentals.data??[],services:services.data??[]};
}
async function classifyRental(db:any,id:string,status:string){
 const [docs,contracts,protocols,invoices,receipts,ledger]=await Promise.all([
  db.from("rental_documents").select("id").eq("inquiry_id",id),
  db.from("rental_contracts").select("inquiry_id").eq("inquiry_id",id),
  db.from("rental_protocols").select("inquiry_id").eq("inquiry_id",id),
  db.from("rental_invoices").select("id").eq("inquiry_id",id),
  db.from("rental_receipts").select("inquiry_id").eq("inquiry_id",id),
  db.from("dn_records").select("id").eq("rental_inquiry_id",id)
 ]);
 for(const x of [docs,contracts,protocols,invoices,receipts,ledger])if(x.error)throw x.error;
 return {protected:["pending","confirmed"].includes(status)||[docs,contracts,protocols,invoices,receipts,ledger].some(x=>(x.data??[]).length>0)};
}
