import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders, json, requiredEnv, verifyTurnstile, enforceRateLimit, recordRequestRateLimit } from "../_shared/http.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const payload = await req.json();
    const code = String(payload.code ?? "").trim().toUpperCase();
    const captchaToken = String(payload.turnstile_token ?? "");

    if (!/^[A-Z0-9-]{1,24}$/.test(code)) {
      return json({ error: "Wpisz poprawny kod rabatowy." }, 400);
    }

    const supabase = createClient(requiredEnv("SUPABASE_URL"), requiredEnv("SUPABASE_SERVICE_ROLE_KEY"));

    // Keep a hard abuse limit, but make CAPTCHA conditional on rapid repeated attempts.
    if (!await enforceRateLimit(supabase, req, "coupon-validation", 10, 900)) {
      return json({ error: "Wykonano zbyt wiele prób. Spróbuj ponownie za 15 minut." }, 429);
    }
    const recentAttempts = await recordRequestRateLimit(supabase, req, "coupon-validation-burst", 10);
    if (recentAttempts > 3 && !captchaToken) {
      return json({ captcha_required: true });
    }
    if (captchaToken && !await verifyTurnstile(captchaToken, req.headers.get("CF-Connecting-IP") ?? undefined)) {
      return json({ error: "Weryfikacja antyspamowa nie powiodła się. Spróbuj ponownie." }, 400);
    }

    const { data: coupon, error } = await supabase
      .from("rental_coupons")
      .select("discount_percent")
      .eq("code", code)
      .eq("active", true)
      .or("expires_at.is.null,expires_at.gt." + new Date().toISOString())
      .maybeSingle();

    if (error) throw error;
    if (!coupon) {
      return json({ valid: false, message: "Kod jest nieprawidłowy lub wygasł." });
    }

    return json({ valid: true, discount_percent: Number(coupon.discount_percent) });
  } catch (error) {
    console.error("validate-coupon:", error);
    return json({ error: "Nie udało się sprawdzić kodu. Spróbuj ponownie później." }, 500);
  }
});
