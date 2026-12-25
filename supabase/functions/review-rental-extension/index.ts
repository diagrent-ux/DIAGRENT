import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders, json, requiredEnv } from "../_shared/http.ts";
import { sendRentalTemplateEmail } from "../_shared/rental-emails.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
    if (!token) return json({ error: "Brak autoryzacji." }, 401);

    const url = requiredEnv("SUPABASE_URL");
    const anonKey = requiredEnv("SUPABASE_ANON_KEY");
    const serviceKey = requiredEnv("SUPABASE_SERVICE_ROLE_KEY");
    const authClient = createClient(url, anonKey);
    const { data: { user }, error: authError } = await authClient.auth.getUser(token);
    if (authError || !user) return json({ error: "Nieprawidłowa sesja." }, 401);

    const admin = createClient(url, serviceKey);
    const { data: profile, error: profileError } = await admin.from("profiles")
      .select("role").eq("id", user.id).maybeSingle();
    if (profileError) throw profileError;
    if (String(profile?.role ?? "").trim().toLowerCase() !== "admin") {
      return json({ error: "Brak uprawnień administratora." }, 403);
    }

    const body = await req.json();
    const requestId = String(body.request_id ?? "").trim();
    const decision = String(body.decision ?? "").trim().toLowerCase();
    const adminNote = String(body.admin_note ?? "").trim();
    if (!/^[0-9a-f-]{36}$/i.test(requestId) || !["approve", "reject"].includes(decision)) {
      return json({ error: "Nieprawidłowy identyfikator lub decyzja." }, 400);
    }
    if (adminNote.length > 1000) return json({ error: "Notatka może zawierać maksymalnie 1000 znaków." }, 400);

    const { data: result, error: reviewError } = await admin.rpc("review_rental_extension", {
      p_request_id: requestId,
      p_decision: decision,
      p_admin_note: adminNote || null,
    });
    if (reviewError) throw reviewError;

    const outcome = String(result?.result ?? "");
    const errors: Record<string, { status: number; message: string }> = {
      invalid_decision: { status: 400, message: "Nieprawidłowa decyzja." },
      request_not_found: { status: 404, message: "Nie znaleziono prośby o przedłużenie." },
      request_already_reviewed: { status: 409, message: "Ta prośba została już rozpatrzona. Odśwież panel." },
      rental_not_found: { status: 404, message: "Nie znaleziono wynajmu." },
      rental_not_confirmed: { status: 409, message: "Wynajem nie jest już aktywny. Nie można go przedłużyć." },
      rental_changed: { status: 409, message: "Dane wynajmu zmieniły się od chwili złożenia prośby. Odśwież panel i zweryfikuj termin." },
      rental_expired: { status: 409, message: "Obecny termin zwrotu już minął. Nie można zatwierdzić przedłużenia." },
      availability_conflict: { status: 409, message: "Nie można zatwierdzić przedłużenia: sprzęt jest już zarezerwowany w tym okresie." },
      availability_block: { status: 409, message: "Nie można zatwierdzić przedłużenia: w tym okresie istnieje blokada dostępności." },
      product_not_found: { status: 404, message: "Nie znaleziono produktu przypisanego do wynajmu." },
    };
    if (errors[outcome]) return json({ error: errors[outcome].message, result: outcome }, errors[outcome].status);
    if (!["approved", "rejected"].includes(outcome)) {
      throw new Error("Nieoczekiwany wynik rozpatrywania prośby: " + (outcome || "brak"));
    }

    const rentalId = String(result?.rental_id ?? "");
    const templateCode = outcome === "approved" ? "extension_approved" : "extension_rejected";
    let emailSent = false;
    let emailError: string | null = null;
    try {
      const email = await sendRentalTemplateEmail(
        admin,
        rentalId,
        templateCode,
        "rental-extension:" + outcome + ":" + requestId,
      );
      emailSent = Boolean(email.sent);
      if (!emailSent) emailError = email.error || "Wiadomość nie została wysłana.";
    } catch (error) {
      emailError = error instanceof Error ? error.message : "Nie udało się wysłać wiadomości e-mail.";
    }

    return json({
      success: true,
      decision: outcome,
      email_sent: emailSent,
      email_error: emailError,
      rental: outcome === "approved" ? {
        end_at: result.end_at,
        rental_days: result.rental_days,
        previous_total_price: result.previous_total_price,
        total_price: result.new_total_price,
        additional_price: result.additional_price,
      } : null,
      message: outcome === "approved"
        ? "Przedłużenie zatwierdzone. Termin i cena zostały zaktualizowane."
        : "Prośba o przedłużenie została odrzucona. Termin wynajmu pozostał bez zmian.",
    });
  } catch (error) {
    console.error("Rental extension review failed:", error);
    const detail = error instanceof Error ? error.message : "";
    if (detail.includes("GLOBAL_RENTAL_TIME_BLOCK_CONFLICT")) {
      return json({ error: "Nie można zatwierdzić przedłużenia. Nowa godzina zwrotu przypada w zablokowanym przedziale." }, 409);
    }
    return json({
      error: detail || "Nie udało się rozpatrzyć prośby o przedłużenie.",
    }, 500);
  }
});
