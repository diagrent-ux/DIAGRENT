import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { requireAdminAal2 } from "../_shared/admin-auth.ts";
import { corsHeaders, json, requiredEnv } from "../_shared/http.ts";

const sha256 = async (value: string) => {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
};
function jwtClaims(token: string): Record<string, unknown> {
  const part = token.split(".")[1];
  if (!part) throw new Error("Nieprawidłowa sesja.");
  const normalized = part.replace(/-/g, "+").replace(/_/g, "/");
  const decoded = atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "="));
  return JSON.parse(new TextDecoder().decode(Uint8Array.from(decoded, c => c.charCodeAt(0))));
}
function makeCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("").toUpperCase();
  return hex.match(/.{1,8}/g)!.join("-");
}
Deno.serve(async req => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\\s+/i, "").trim();
    if (!token) return json({ error: "Brak autoryzacji." }, 401);
    const url = requiredEnv("SUPABASE_URL");
    const anon = requiredEnv("SUPABASE_ANON_KEY");
    const service = requiredEnv("SUPABASE_SERVICE_ROLE_KEY");
    const auth = createClient(url, anon);
    const db = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: { user }, error: authError } = await auth.auth.getUser(token);
    if (authError || !user?.id) return json({ error: "Nieprawidłowa sesja." }, 401);
    const { data: profile, error: profileError } = await db.from("profiles").select("role").eq("id", user.id).maybeSingle();
    if (profileError) throw profileError;
    if (String(profile?.role ?? "").toLowerCase() !== "admin") return json({ error: "Brak uprawnień administratora." }, 403);
    const body = await req.json();
    if (body.action === "generate") {
      const authorization = await requireAdminAal2(auth, db, token);
      if (!authorization.ok) return json({ error: authorization.error }, authorization.status);
      const codes = Array.from({ length: 5 }, makeCode);
      const rows = await Promise.all(codes.map(async code => ({ user_id: user.id, code_hash: await sha256(code.replace(/-/g, "")) })));
      const { error: deleteError } = await db.from("admin_mfa_recovery_codes").delete().eq("user_id", user.id);
      if (deleteError) throw deleteError;
      const { error: insertError } = await db.from("admin_mfa_recovery_codes").insert(rows);
      if (insertError) throw insertError;
      await db.from("admin_mfa_recovery_attempts").upsert({ user_id: user.id, failed_attempts: 0, locked_until: null, updated_at: new Date().toISOString() });
      return json({ success: true, codes });
    }
    if (body.action === "recover") {
      const claims = jwtClaims(token);
      if (claims.sub !== user.id || claims.aal !== "aal1") return json({ error: "Odzyskiwanie jest dostępne wyłącznie po zalogowaniu hasłem, przed MFA." }, 403);
      const code = String(body.code ?? "").toUpperCase().replace(/[^A-F0-9]/g, "");
      if (!/^[A-F0-9]{32}$/.test(code)) return json({ error: "Wpisz prawidłowy kod awaryjny." }, 400);
      const codeHash = await sha256(code);
      const { data: consumed, error: consumeError } = await db.rpc("consume_admin_mfa_recovery_code", { p_user_id: user.id, p_code_hash: codeHash });
      if (consumeError) throw consumeError;
      if (consumed !== true) return json({ error: "Kod jest nieprawidłowy, wykorzystany lub tymczasowo zablokowany. Po pięciu błędnych próbach odczekaj 15 minut." }, 401);
      const { data: factors, error: factorsError } = await db.auth.admin.mfa.listFactors({ userId: user.id });
      if (factorsError) {
        await db.from("admin_mfa_recovery_codes").update({ used_at: null }).eq("user_id", user.id).eq("code_hash", codeHash);
        throw factorsError;
      }
      for (const factor of (factors?.factors ?? []).filter((item: any) => item.status === "verified")) {
        const { error } = await db.auth.admin.mfa.deleteFactor({ userId: user.id, id: factor.id });
        if (error) {
          await db.from("admin_mfa_recovery_codes").update({ used_at: null }).eq("user_id", user.id).eq("code_hash", codeHash);
          throw error;
        }
      }
      return json({ success: true, message: "Kod wykorzystany. Skonfiguruj teraz nowy czynnik MFA." });
    }
    return json({ error: "Nieobsługiwana operacja." }, 400);
  } catch (error) {
    console.error("admin-mfa-recovery:", error);
    return json({ error: error instanceof Error ? error.message : "Błąd obsługi kodu awaryjnego." }, 500);
  }
});
