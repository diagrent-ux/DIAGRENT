import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders, json, requiredEnv, escapeHtml } from "../_shared/http.ts";
import { sendRentalTemplateEmail, renderDiagrentEmail, sendEmailWithLessorBcc } from "../_shared/rental-emails.ts";

const delays = [5, 30, 120, 360];
const retryAt = (attempt: number) => new Date(Date.now() + delays[Math.min(attempt - 1, delays.length - 1)] * 60000).toISOString();

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const url = requiredEnv("SUPABASE_URL");
    const serviceKey = requiredEnv("SUPABASE_SERVICE_ROLE_KEY");
    const admin = createClient(url, serviceKey);
    const auth = req.headers.get("authorization") ?? "";
    const secretCall = auth === "Bearer " + requiredEnv("DIAGRENT_BACKUP_SECRET");
    let manualIds: string[] = [];
    let manualCustomerConfirmationIds: string[] = [];
    if (!secretCall) {
      const token = auth.replace(/^Bearer\s+/i, "");
      if (!token) return json({ error: "Unauthorized" }, 401);
      const authClient = createClient(url, requiredEnv("SUPABASE_ANON_KEY"));
      const { data: { user }, error } = await authClient.auth.getUser(token);
      if (error || !user) return json({ error: "Unauthorized" }, 401);
      const { data: profile } = await admin.from("profiles").select("role").eq("id", user.id).single();
      if (profile?.role !== "admin") return json({ error: "Forbidden" }, 403);
      const body = await req.json().catch(() => ({}));
      manualIds = Array.isArray(body.ids) ? body.ids.filter((x: unknown) => typeof x === "string").slice(0, 20) : [];
      manualCustomerConfirmationIds = Array.isArray(body.customer_confirmation_ids) ? body.customer_confirmation_ids.filter((x: unknown) => typeof x === "string").slice(0, 20) : [];
      if (!manualIds.length && !manualCustomerConfirmationIds.length) return json({ error: "Podaj identyfikatory zgłoszeń do ponowienia." }, 400);
    }

    const results: Array<{ table: string; id: string; status: string; error?: string }> = [];
    for (const table of ["rental_inquiries", "service_inquiries"]) {
      const relation = table === "rental_inquiries" ? "*,products(name)" : "*,services(name)";
      let query = admin.from(table).select(relation).in("notification_status", ["pending", "failed"]);
      if (secretCall) query = query.lt("notification_attempts", 5).lte("notification_next_attempt_at", new Date().toISOString());
      else query = query.in("id", manualIds);
      const { data: rows, error } = await query.limit(20);
      if (error) throw error;
      for (const row of rows ?? []) {
        // Automatic retries increment the counter; a manual resend starts a fresh retry cycle.
        const attempt = secretCall ? Number(row.notification_attempts ?? 0) + 1 : 1;
        const now = new Date().toISOString();
        // Claim this attempt before sending, so parallel scheduler invocations do not normally duplicate it.
        const { data: claimed, error: claimError } = await admin.from(table).update({
          notification_status: "pending",
          notification_attempts: attempt,
          notification_last_attempt_at: now,
          notification_next_attempt_at: retryAt(attempt),
          notification_error: null
        }).eq("id", row.id).in("notification_status", ["pending", "failed"]).eq("notification_attempts", Number(row.notification_attempts ?? 0)).select("id");
        if (claimError) throw claimError;
        if (!claimed?.length) continue;
        try {
          let subject = "";
          let html = "";
          if (table === "rental_inquiries") {
            subject = "Nowe zapytanie o wynajem – DIAGRENT";
            html = `<h2>Nowe zapytanie o wynajem</h2><p>Produkt: ${escapeHtml(row.products?.name ?? "—")}</p><p>Klient: ${escapeHtml(row.first_name)} ${escapeHtml(row.last_name)}</p><p>Telefon: ${escapeHtml(row.phone)}</p><p>E-mail: ${escapeHtml(row.email)}</p><p>Termin: ${escapeHtml(new Date(row.start_at).toLocaleString("pl-PL"))} – ${escapeHtml(new Date(row.end_at).toLocaleString("pl-PL"))}</p><p>Liczba dni: ${row.rental_days}</p><p>Cena: ${Number(row.total_price).toFixed(2)} zł</p><p>Kaucja: ${Number(row.deposit).toFixed(2)} zł</p>`;
          } else {
            subject = "Nowe zgłoszenie usługi – DIAGRENT";
            html = `<h2>Nowe zgłoszenie usługi</h2><p>Usługa: ${escapeHtml(row.services?.name ?? "Pomiary termowizyjne")}</p><p>Klient: ${escapeHtml(row.first_name)} ${escapeHtml(row.last_name)}</p><p>Telefon: ${escapeHtml(row.phone)}</p><p>E-mail: ${escapeHtml(row.email)}</p><p>Adres nieruchomości: ${escapeHtml(row.property_address)}</p><p>Rodzaj budynku: ${escapeHtml(row.building_type)}</p><p>Preferowany termin: ${escapeHtml(row.preferred_date)}</p><p>Opis: ${escapeHtml(row.description)}</p><p>Liczba załączników: ${(row.attachment_paths ?? []).length}</p>`;
          }
          const emailTitle = table === "rental_inquiries" ? "Nowe zapytanie o wynajem" : "Nowe zgłoszenie usługi";
          await sendEmailWithLessorBcc(admin, Deno.env.get("ADMIN_NOTIFICATION_EMAIL") ?? "diagrent@gmail.com", subject, renderDiagrentEmail(emailTitle, html));
          await admin.from(table).update({ notification_status: "sent", notification_error: null, notification_next_attempt_at: null }).eq("id", row.id);
          results.push({ table, id: row.id, status: "sent" });
        } catch (mailError) {
          const message = mailError instanceof Error ? mailError.message.slice(0, 1000) : "Unknown email error";
          await admin.from(table).update({ notification_status: attempt >= 5 ? "failed" : "pending", notification_error: message }).eq("id", row.id);
          results.push({ table, id: row.id, status: attempt >= 5 ? "failed" : "retry_scheduled", error: message });
        }
      }
    }
    // Retry customer confirmation emails independently from admin notifications.
    if (secretCall || manualCustomerConfirmationIds.length) {
      const now = new Date().toISOString();
      let confirmationQuery = admin
        .from("rental_inquiries")
        .select("id,email,first_name,last_name,start_at,end_at,rental_days,total_price,deposit,products(name),customer_confirmation_attempts")
        .eq("status", "confirmed")
        .in("customer_confirmation_status", ["pending", "failed"]);
      if (secretCall) {
        confirmationQuery = confirmationQuery.lt("customer_confirmation_attempts", 5).lte("customer_confirmation_next_attempt_at", now);
      } else {
        confirmationQuery = confirmationQuery.in("id", manualCustomerConfirmationIds);
      }
      const { data: confirmations, error: confirmationError } = await confirmationQuery.limit(20);
      if (confirmationError) throw confirmationError;
      for (const row of confirmations ?? []) {
        const attempt = secretCall ? Number(row.customer_confirmation_attempts ?? 0) + 1 : 1;
        const { data: claimed, error: claimError } = await admin.from("rental_inquiries").update({
          customer_confirmation_status: "pending",
          customer_confirmation_attempts: attempt,
          customer_confirmation_last_attempt_at: now,
          customer_confirmation_next_attempt_at: retryAt(attempt),
          customer_confirmation_error: null
        }).eq("id", row.id)
          .in("customer_confirmation_status", ["pending", "failed"])
          .eq("customer_confirmation_attempts", Number(row.customer_confirmation_attempts ?? 0))
          .select("id");
        if (claimError) throw claimError;
        if (!claimed?.length) continue;
        try {
          const result=await sendRentalTemplateEmail(admin,row.id,"confirmation","confirmation:"+row.id);
          if(!result.sent)throw new Error(result.error||"Wiadomość nie została wysłana — trwa już wysyłka lub osiągnięto limit prób.");
          await admin.from("rental_inquiries").update({
            customer_confirmation_status:"sent",
            customer_confirmation_error:null,
            customer_confirmation_next_attempt_at:null
          }).eq("id",row.id);
          results.push({table:"rental_inquiries",id:row.id,status:result.duplicate?"customer_confirmation_already_sent":"customer_confirmation_sent"});
        } catch (mailError) {
          const message=mailError instanceof Error?mailError.message.slice(0,1000):"Unknown email error";
          await admin.from("rental_inquiries").update({
            customer_confirmation_status:attempt>=5?"failed":"pending",
            customer_confirmation_error:message
          }).eq("id",row.id);
          results.push({table:"rental_inquiries",id:row.id,status:attempt>=5?"customer_confirmation_failed":"customer_confirmation_retry_scheduled",error:message});
        }
      }
    }
    if(secretCall){
      // Retry customer-facing status emails that do not require re-uploading PDF attachments.
      for (const templateCode of ["received", "completion", "rejection", "cancellation"] as const) {
        const {data:failedEmails,error:failedEmailsError}=await admin.from("rental_email_log")
          .select("rental_id,event_key,attempts,updated_at")
          .eq("template_code",templateCode).in("status",["failed","sending"]).lt("attempts",5)
          .or(`and(status.eq.failed,next_attempt_at.lte.${new Date().toISOString()}),and(status.eq.sending,updated_at.lte.${new Date(Date.now()-15*60000).toISOString()})`)
          .order("created_at",{ascending:true}).limit(20);
        if(failedEmailsError)throw failedEmailsError;
        for(const row of failedEmails||[]){
          try{
            const result=await sendRentalTemplateEmail(admin,row.rental_id,templateCode,row.event_key);
            if(!result.sent)throw new Error(result.error||"Wiadomość nie została wysłana — osiągnięto limit prób.");
            results.push({table:"rental_email_log",id:row.rental_id,status:templateCode+"_email_sent"});
          }catch(mailError){
            results.push({table:"rental_email_log",id:row.rental_id,status:templateCode+"_email_retry_failed",error:mailError instanceof Error?mailError.message.slice(0,500):"Unknown error"});
          }
        }
      }
    }
    return json({ success: true, processed: results.length, results });
  } catch (error) {
    console.error("retry-notifications:", error);
    return json({ error: "Notification retry failed" }, 500);
  }
});
