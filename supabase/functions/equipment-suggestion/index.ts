import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders, json, requiredEnv, sendEmail, verifyTurnstile, escapeHtml, validEmail, enforceRateLimit } from "../_shared/http.ts";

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
    await sendEmail(
      Deno.env.get("ADMIN_NOTIFICATION_EMAIL") ?? "diagrent@gmail.com",
      "Nowa propozycja sprzętu – DIAGRENT",
      `<h2>Nowa propozycja sprzętu</h2><p>Imię: ${escapeHtml(name)}</p><p>E-mail: ${escapeHtml(email)}</p><p>Proponowany sprzęt: ${escapeHtml(equipment)}</p><p>Dodatkowe informacje: ${escapeHtml(details || "Brak")}</p>`
    );
    return json({ message: "Dziękujemy za propozycję! Weźmiemy ją pod uwagę przy rozwijaniu oferty." });
  } catch (error) {
    console.error("Equipment suggestion failed:", error);
    return json({ error: "Nie udało się wysłać propozycji. Spróbuj ponownie później." }, 500);
  }
});
