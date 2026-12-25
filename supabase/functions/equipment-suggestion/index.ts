import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders, json, requiredEnv, verifyTurnstile, escapeHtml, validEmail, enforceRateLimit } from "../_shared/http.ts";
import { renderDiagrentEmail, sendEmailWithLessorBcc } from "../_shared/rental-emails.ts";

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const body = await req.json();
    const name = String(body.name ?? "").trim();
    const email = String(body.email ?? "").trim();
    const equipment = String(body.equipment ?? "").trim();
    const details = String(body.details ?? "").trim();
    const token = String(body.turnstile_token ?? "");
    if (!name || name.length > 100 || !validEmail(email) || !equipment || equipment.length > 200 || details.length > 2000 || !token) {
      return json({ error: "Uzupełnij poprawnie wymagane pola." }, 400);
    }
    if (!await verifyTurnstile(token, req.headers.get("CF-Connecting-IP") ?? undefined)) {
      return json({ error: "Weryfikacja antyspamowa nie powiodła się." }, 400);
    }
    const supabase = createClient(requiredEnv("SUPABASE_URL"), requiredEnv("SUPABASE_SERVICE_ROLE_KEY"));
    if (!await enforceRateLimit(supabase, req, "equipment-suggestion", 3, 900)) {
      return json({ error: "Wysłano już kilka propozycji. Spróbuj ponownie za 15 minut." }, 429);
    }
    const notificationId = crypto.randomUUID();
    const emailHtml = renderDiagrentEmail(
      "Nowa propozycja sprzętu",
      `<p><b>Imię:</b> ${escapeHtml(name)}</p><p><b>E-mail:</b> ${escapeHtml(email)}</p><p><b>Proponowany sprzęt:</b> ${escapeHtml(equipment)}</p><p><b>Dodatkowe informacje:</b><br>${escapeHtml(details || "Brak").replace(/\\n/g, "<br>")}</p>`
    );
    const notificationTask = sendEmailWithLessorBcc(supabase,
      Deno.env.get("ADMIN_NOTIFICATION_EMAIL") ?? "diagrent@gmail.com",
      "Nowa propozycja sprzętu – DIAGRENT",
      emailHtml
    ).then((providerMessageId) => {
      console.info(JSON.stringify({
        event: "EQUIPMENT_SUGGESTION_NOTIFICATION_SENT",
        notification_id: notificationId,
        provider_message_id: providerMessageId,
      }));
    }).catch((mailError) => {
      console.error("Equipment suggestion accepted, but admin notification email failed:", {
        notification_id: notificationId,
        error: mailError instanceof Error ? mailError.message.slice(0, 1000) : "Unknown email error",
      });
    });
    EdgeRuntime.waitUntil(notificationTask);
    return json({
      success: true,
      notification_pending: true,
      message: "Dziękujemy za propozycję! Weźmiemy ją pod uwagę przy rozwijaniu oferty."
    });
  } catch (error) {
    console.error("Equipment suggestion failed:", error);
    return json({ error: "Nie udało się wysłać propozycji. Spróbuj ponownie później." }, 500);
  }
});
