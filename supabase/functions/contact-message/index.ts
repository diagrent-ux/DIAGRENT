import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders, json, requiredEnv, verifyTurnstile, escapeHtml, validEmail, enforceRateLimit } from "../_shared/http.ts";
import { renderDiagrentEmail, sendEmailWithLessorBcc } from "../_shared/rental-emails.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const body = await req.json();
    const name = String(body.name ?? "").trim();
    const email = String(body.email ?? "").trim();
    const message = String(body.message ?? "").trim();
    const token = String(body.turnstile_token ?? "");
    if (!name || name.length > 100 || !validEmail(email) || !message || message.length > 3000 || !token) {
      return json({ error: "Uzupełnij poprawnie wymagane pola." }, 400);
    }
    if (!await verifyTurnstile(token, req.headers.get("CF-Connecting-IP") ?? undefined)) {
      return json({ error: "Weryfikacja antyspamowa nie powiodła się." }, 400);
    }
    const supabase = createClient(requiredEnv("SUPABASE_URL"), requiredEnv("SUPABASE_SERVICE_ROLE_KEY"));
    if (!await enforceRateLimit(supabase, req, "contact-message", 5, 900)) {
      return json({ error: "Wysłano już kilka wiadomości. Spróbuj ponownie za 15 minut." }, 429);
    }
    await sendEmailWithLessorBcc(
      supabase,
      Deno.env.get("ADMIN_NOTIFICATION_EMAIL") ?? "diagrent@gmail.com",
      "Nowa wiadomość z formularza kontaktowego – DIAGRENT",
      renderDiagrentEmail("Nowa wiadomość z formularza kontaktowego", `<p><b>Imię:</b> ${escapeHtml(name)}</p><p><b>E-mail:</b> ${escapeHtml(email)}</p><p><b>Treść wiadomości:</b><br>${escapeHtml(message).replace(/\\n/g, "<br>")}</p>`)
    );
    return json({ message: "Dziękujemy za wiadomość. Skontaktujemy się z Tobą." });
  } catch (error) {
    console.error("Contact message failed:", error);
    return json({ error: "Nie udało się wysłać wiadomości. Spróbuj ponownie później." }, 500);
  }
});
